// Onda 3 (v1.3.0): provisionamento real do Flow (mock HTTP), telemetria Flow + Bid por ID
// preservando a cota, proposta pública (slug aleatório, vencida e resposta concorrente),
// exclusão de cliente sem cobranças órfãs, versão atualizada pelo cron, migração de
// integridade e travas de produção. SQLite real (node:sqlite) no formato do D1.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  createClient,
  createInvoice,
  createProposal,
  deleteClient,
  getClientDeletionImpact,
  isProposalExpired,
  parseFlowProvisionInfo,
  respondToPublicProposal,
} from "../lib/clients-engine.js";
import {
  AI_USAGE_SOURCES,
  listAiTelemetrySnapshots,
  syncAllAiUsage,
  syncProductAiUsage,
  upsertAiTelemetrySnapshot,
} from "../lib/governance-engine.js";
import { describeFlowProvision, flowProvisionHeading } from "../lib/provision-messages.js";
import { applyIntegrityMigrations, INTEGRITY_REVISION } from "../lib/integrity-migrations.js";
import { getOrCreateLicenseKeyMaterial } from "../lib/licenses-engine.js";
import { LICENSE_PRODUCT_MAP } from "../lib/licenses-crypto.js";
import { MONITOR_SCHEMA_STATEMENTS, runMonitorCycle } from "../lib/monitor.js";
import {
  provisionClientOnFlow,
  provisionClientOneClick,
  resolveDefaultProvisionMode,
  resolveProvisionToken,
} from "../lib/provisioning-engine.js";
import { CATALOG_REVISION, compareVersions, syncProductCatalog } from "../lib/catalog.js";
import { normalizeThemePref, resolveEffectiveTheme, THEME_PREFS } from "../lib/theme.js";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const NOW = "2026-12-18T15:00:00.000Z";
const MONTH = "2026-12";

// ---------------------------------------------------------------------------
// D1 em memória com o schema real das tabelas usadas (telemetria no formato v6 antigo)
// ---------------------------------------------------------------------------
function createD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE products (
      id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      accent TEXT NOT NULL DEFAULT '#7C3AED', type TEXT NOT NULL DEFAULT 'SaaS',
      version TEXT NOT NULL DEFAULT 'v0.1.0', status TEXT NOT NULL DEFAULT 'planejado',
      prod_url TEXT NOT NULL DEFAULT '', repo TEXT NOT NULL DEFAULT '', health_url TEXT NOT NULL DEFAULT '',
      last_http_status INTEGER, last_latency_ms INTEGER, last_checked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE licenses (
      id TEXT PRIMARY KEY, license_key TEXT UNIQUE NOT NULL, product_slug TEXT NOT NULL,
      license_type TEXT NOT NULL, customer_name TEXT NOT NULL, customer_email TEXT, customer_doc TEXT,
      plan TEXT NOT NULL DEFAULT 'pro', status TEXT NOT NULL DEFAULT 'active', max_seats INTEGER NOT NULL DEFAULT 1,
      machine_id TEXT, expires_at TEXT, signed_token TEXT NOT NULL, notes TEXT, last_verified_at TEXT,
      verify_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE license_events (
      id TEXT PRIMARY KEY, license_id TEXT NOT NULL, event_type TEXT NOT NULL,
      machine_id TEXT, detail TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE clients (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, contact_name TEXT, email TEXT, phone TEXT, document TEXT,
      product_slug TEXT NOT NULL, plan_name TEXT NOT NULL DEFAULT 'Pro', mrr_cents INTEGER NOT NULL DEFAULT 0,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly', billing_day INTEGER NOT NULL DEFAULT 10,
      status TEXT NOT NULL DEFAULT 'active', contract_status TEXT NOT NULL DEFAULT 'pending',
      license_id TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE invoices (
      id TEXT PRIMARY KEY, client_id TEXT NOT NULL, reference_month TEXT NOT NULL, description TEXT NOT NULL,
      amount_cents INTEGER NOT NULL, due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      paid_at TEXT, pix_payload TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE proposals (
      id TEXT PRIMARY KEY, slug TEXT NOT NULL, client_id TEXT, client_name TEXT NOT NULL,
      product_slug TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL, deliverables_json TEXT NOT NULL,
      setup_cents INTEGER NOT NULL DEFAULT 0, mrr_cents INTEGER NOT NULL DEFAULT 0, valid_until TEXT,
      status TEXT NOT NULL DEFAULT 'sent', accepted_at TEXT, accepted_by TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE repo_registry_sync (
      id TEXT PRIMARY KEY, product_id TEXT NOT NULL, repo TEXT NOT NULL, manifest_version TEXT NOT NULL DEFAULT '',
      live_version TEXT NOT NULL DEFAULT '', commit_sha TEXT NOT NULL DEFAULT '', changelog_excerpt TEXT NOT NULL DEFAULT '',
      guardrails_ok INTEGER NOT NULL DEFAULT 1, synced_at TEXT NOT NULL
    );
    CREATE TABLE ai_telemetry_snapshots (
      id TEXT PRIMARY KEY, product_id TEXT NOT NULL, tenant_name TEXT NOT NULL, month_key TEXT NOT NULL,
      messages_used INTEGER NOT NULL DEFAULT 0, messages_limit INTEGER NOT NULL DEFAULT 200, captured_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX idx_ai_telemetry_unique_tenant ON ai_telemetry_snapshots(product_id, tenant_name, month_key);
  `);
  for (const sql of MONITOR_SCHEMA_STATEMENTS) sqlite.exec(sql);

  function makeStatement(sql, params = []) {
    return {
      bind(...args) {
        return makeStatement(sql, args);
      },
      async first() {
        return sqlite.prepare(sql).get(...params) ?? null;
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...params) };
      },
      async run() {
        const info = sqlite.prepare(sql).run(...params);
        return { success: true, meta: { changes: Number(info.changes ?? 0) } };
      },
    };
  }
  return { prepare: (sql) => makeStatement(sql), sqlite };
}

async function freshDb() {
  const db = createD1();
  await applyIntegrityMigrations(db);
  return db;
}

const indexNames = (db) =>
  db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((r) => r.name);

async function seedFlowClient(db, overrides = {}) {
  return createClient(
    db,
    {
      name: "Distribuidora Boa Safra",
      contact_name: "Marina Alves",
      email: "Marina@BoaSafra.com.br",
      document: "12.345.678/0001-90",
      product_slug: "gumo-flow",
      plan_name: "Pro",
      mrr_cents: 19900,
      status: "lead",
      ...overrides,
    },
    { nowIso: NOW }
  );
}

function flowProvisionMock({ status = 201, body = null, throwError = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    if (throwError) throw throwError;
    const payload = calls[calls.length - 1].body;
    const responseBody =
      body ??
      {
        ok: true,
        product: "gumoflow",
        tenantId: "42",
        companyId: 42,
        tenantName: payload.tenantName,
        ownerEmail: payload.ownerEmail.toLowerCase(),
        alreadyExisted: calls.length > 1,
        inviteEmailSent: calls.length === 1,
        inviteSkippedReason: calls.length > 1 ? "pending_invite" : null,
        ai_monthly_limit: payload.ai_monthly_limit,
        messagesLimit: payload.ai_monthly_limit,
        loginUrl: "https://flow.gumovibetech.com.br/login",
      };
    return new Response(JSON.stringify(responseBody), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { calls, fetchImpl };
}

// ---------------------------------------------------------------------------
// 1. Provisionamento real do Gumô Flow
// ---------------------------------------------------------------------------
test("provisionamento Flow: chama o Flow com token, envia ai_monthly_limit e grava o companyId real", async () => {
  const db = await freshDb();
  const client = await seedFlowClient(db);
  const mock = flowProvisionMock();

  const res = await provisionClientOneClick(
    db,
    client.id,
    { ai_monthly_limit: 500 },
    null,
    { nowIso: NOW, flowSyncToken: "tok-flow", fetchImpl: mock.fetchImpl }
  );

  assert.equal(res.ok, true);
  assert.equal(res.mode, "flow_tenant", "cliente Flow sem mode → flow_tenant (mesmo padrão da tela)");
  assert.equal(res.statusCode, 201);
  assert.equal(mock.calls.length, 1);
  assert.equal(mock.calls[0].url, "https://flow.gumovibetech.com.br/api/internal/provision-tenant");
  assert.equal(mock.calls[0].init.method, "POST");
  assert.equal(mock.calls[0].init.headers.Authorization, "Bearer tok-flow");
  assert.ok(mock.calls[0].init.signal, "timeout aplicado");
  assert.deepEqual(mock.calls[0].body, {
    tenantName: "Distribuidora Boa Safra",
    ownerName: "Marina Alves",
    ownerEmail: "marina@boasafra.com.br",
    cnpj: "12.345.678/0001-90",
    ai_monthly_limit: 500,
    sendInviteEmail: true,
  });

  assert.equal(res.flowProvision.companyId, 42);
  assert.equal(res.flowProvision.inviteEmailSent, true);
  assert.equal(res.client.status, "active");
  assert.deepEqual(parseFlowProvisionInfo(res.client), {
    provisioned: true,
    companyId: 42,
    ownerEmail: "marina@boasafra.com.br",
    aiMonthlyLimit: 500,
  });
  assert.equal(res.telemetrySnapshot.tenant_ref, "42");
  assert.equal(res.telemetrySnapshot.messages_limit, 500);
  assert.equal(Number(res.telemetrySnapshot.limit_locked), 1);

  // Reprovisionar (idempotente no Flow) não duplica a marcação nem a telemetria.
  const again = await provisionClientOneClick(db, client.id, { ai_monthly_limit: 500 }, null, {
    nowIso: NOW,
    flowSyncToken: "tok-flow",
    fetchImpl: mock.fetchImpl,
  });
  assert.equal(again.statusCode, 200);
  assert.equal(again.flowProvision.alreadyExisted, true);
  assert.equal((again.client.notes.match(/Tenant Flow provisionado/g) || []).length, 1);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM ai_telemetry_snapshots").get().n, 1);
});

test("provisionamento Flow: sem confirmação do Flow nada é gravado no Núcleo", async () => {
  const cases = [
    { name: "401", mock: flowProvisionMock({ status: 401, body: { error: "Token inválido" } }), status: 502 },
    { name: "500", mock: flowProvisionMock({ status: 500, body: { error: "boom" } }), status: 502 },
    { name: "sem companyId", mock: flowProvisionMock({ status: 201, body: { ok: true } }), status: 502 },
    { name: "ok=false", mock: flowProvisionMock({ status: 200, body: { ok: false, companyId: 9 } }), status: 502 },
    {
      name: "timeout",
      mock: flowProvisionMock({ throwError: Object.assign(new Error("t"), { name: "TimeoutError" }) }),
      status: 504,
    },
  ];
  for (const c of cases) {
    const db = await freshDb();
    const client = await seedFlowClient(db);
    const res = await provisionClientOnFlow(db, client.id, {}, null, {
      nowIso: NOW,
      syncToken: "tok",
      fetchImpl: c.mock.fetchImpl,
    });
    assert.equal(res.ok, false, c.name);
    assert.equal(res.statusCode, c.status, c.name);
    const row = db.sqlite.prepare("SELECT status, notes FROM clients WHERE id = ?").get(client.id);
    assert.equal(row.status, "lead", `${c.name}: cliente não muda`);
    assert.equal(row.notes, null, `${c.name}: sem marcação de tenant`);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM ai_telemetry_snapshots").get().n, 0, c.name);
  }

  // Sem token: 503 sem chamar o Flow; e-mail inválido: 400.
  const db = await freshDb();
  const client = await seedFlowClient(db);
  const mock = flowProvisionMock();
  const noToken = await provisionClientOnFlow(db, client.id, {}, null, { syncToken: "", fetchImpl: mock.fetchImpl });
  assert.equal(noToken.statusCode, 503);
  const badEmail = await provisionClientOnFlow(db, client.id, { ownerEmail: "x" }, null, {
    syncToken: "t",
    fetchImpl: mock.fetchImpl,
  });
  assert.equal(badEmail.statusCode, 400);
  assert.equal(mock.calls.length, 0);
});

test("tokens: overrides dedicados são opcionais e NUCLEO_SYNC_TOKEN segue como fallback", () => {
  assert.equal(resolveProvisionToken({ NUCLEO_SYNC_TOKEN: "sync" }, "flow"), "sync");
  assert.equal(resolveProvisionToken({ NUCLEO_SYNC_TOKEN: "sync" }, "bid"), "sync");
  assert.equal(resolveProvisionToken({ NUCLEO_SYNC_TOKEN: "sync", FLOW_PROVISION_TOKEN: "f" }, "flow"), "f");
  assert.equal(resolveProvisionToken({ NUCLEO_SYNC_TOKEN: "sync", FLOW_PROVISION_TOKEN: "f" }, "bid"), "sync");
  assert.equal(resolveProvisionToken({ NUCLEO_SYNC_TOKEN: "sync", BID_PROVISION_TOKEN: "b" }, "bid"), "b");
  assert.equal(resolveProvisionToken({}, "flow"), "");

  const route = read("app/api/clients/[id]/provision/route.js");
  assert.match(route, /getEnvVar\("NUCLEO_SYNC_TOKEN"/);
  assert.match(route, /FLOW_PROVISION_TOKEN/);
  assert.match(route, /BID_PROVISION_TOKEN/);
});

test("modo padrão e tipo de licença: Bid → bid_tenant e licença web; tela usa o mesmo padrão", async () => {
  assert.equal(resolveDefaultProvisionMode("gumo-bid"), "bid_tenant");
  assert.equal(resolveDefaultProvisionMode("gumo-flow"), "flow_tenant");
  assert.equal(resolveDefaultProvisionMode("gumo-radar"), "license");
  assert.equal(LICENSE_PRODUCT_MAP["gumo-bid"].defaultType, "web");
  assert.equal(LICENSE_PRODUCT_MAP["gumo-lances"].defaultType, "desktop", "slug legado continua desktop");

  const db = await freshDb();
  const keyMaterial = await getOrCreateLicenseKeyMaterial(db, "");
  const bidClient = await createClient(
    db,
    { name: "Construtora Horizonte", email: "ti@horizonte.com.br", product_slug: "gumo-bid", status: "active" },
    { nowIso: NOW }
  );
  const lic = await provisionClientOneClick(db, bidClient.id, { mode: "license" }, keyMaterial, { nowIso: NOW });
  assert.equal(lic.license.license_type, "web");

  const ui = read("components/clients-client.js");
  assert.match(ui, /: isBid\s*\?\s*"bid_tenant"/);
  assert.match(ui, /ai_monthly_limit: quota/);
  assert.match(ui, /if \(!flow\?\.companyId\)/, "sucesso do Flow só com companyId confirmado");
});

// ---------------------------------------------------------------------------
// 2. Telemetria Flow + Bid por ID, preservando a cota do provisionamento
// ---------------------------------------------------------------------------
function usageMock(byHost) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), auth: init.headers.Authorization });
    const host = new URL(url).hostname;
    const handler = byHost[host];
    if (!handler) return new Response("{}", { status: 404 });
    const { status = 200, body } = handler(calls.length);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  };
  return { calls, fetchImpl };
}

test("telemetria: Flow por company_id preserva a cota provisionada e não duplica ao renomear", async () => {
  const db = await freshDb();
  // Provisionamento travou 500 msgs/mês para a company 42.
  await upsertAiTelemetrySnapshot(db, {
    productId: "prod-gumo-flow",
    tenantName: "Boa Safra",
    tenantRef: 42,
    monthKey: MONTH,
    messagesLimit: 500,
    lockLimit: true,
    capturedAt: NOW,
  });

  const mock = usageMock({
    "flow.gumovibetech.com.br": () => ({
      body: {
        product: "gumoflow",
        month_key: MONTH,
        companies: [
          // Renomeada no Flow; Flow ainda reporta o limite padrão (200) — a cota travada vence.
          { company_id: 42, company_name: "Boa Safra Distribuidora", month_key: MONTH, messages_used: 450, messages_limit: 200, limit_scope: "company", limit_source: "default" },
          // Duas empresas com o mesmo nome e IDs diferentes não se sobrescrevem.
          { company_id: 7, company_name: "Empresa sem nome", month_key: MONTH, messages_used: 10, messages_limit: 200, limit_scope: "company", limit_source: "default" },
          { company_id: 8, company_name: "Empresa sem nome", month_key: MONTH, messages_used: 20, messages_limit: 300, limit_scope: "company", limit_source: "company" },
        ],
      },
    }),
  });

  const res = await syncProductAiUsage({ db, source: AI_USAGE_SOURCES[0], syncToken: "sync", monthKey: MONTH, fetchImpl: mock.fetchImpl, nowIso: NOW });
  assert.equal(res.ok, true);
  assert.equal(res.syncedCount, 3);
  assert.equal(mock.calls[0].auth, "Bearer sync");

  const rows = db.sqlite.prepare("SELECT * FROM ai_telemetry_snapshots ORDER BY tenant_ref").all();
  assert.equal(rows.length, 3, "renomear não cria outra linha; nomes iguais com IDs diferentes ficam separados");
  const boaSafra = rows.find((r) => r.tenant_ref === "42");
  assert.equal(boaSafra.tenant_name, "Boa Safra Distribuidora");
  assert.equal(boaSafra.messages_used, 450);
  assert.equal(boaSafra.messages_limit, 500, "cota do provisionamento preservada");
  assert.equal(boaSafra.limit_locked, 1);
  assert.equal(boaSafra.limit_source, "provision");
  assert.equal(boaSafra.limit_scope, "company");
  assert.equal(rows.find((r) => r.tenant_ref === "8").messages_limit, 300);
  assert.equal(rows.find((r) => r.tenant_ref === "8").limit_source, "company");

  // Mês seguinte: a linha nova herda a cota travada.
  await upsertAiTelemetrySnapshot(db, {
    productId: "prod-gumo-flow",
    tenantName: "Boa Safra Distribuidora",
    tenantRef: "42",
    monthKey: "2027-01",
    messagesUsed: 3,
    messagesLimit: 200,
    capturedAt: NOW,
  });
  const jan = db.sqlite.prepare("SELECT messages_limit, limit_locked FROM ai_telemetry_snapshots WHERE tenant_ref = '42' AND month_key = '2027-01'").get();
  assert.equal(jan.messages_limit, 500);
  assert.equal(jan.limit_locked, 1);
});

test("telemetria: linha antiga gravada por nome é adotada pelo ID estável", async () => {
  const db = createD1();
  // Banco antigo (antes da migração): linha só com nome.
  db.sqlite.prepare("INSERT INTO ai_telemetry_snapshots (id, product_id, tenant_name, month_key, messages_used, messages_limit, captured_at) VALUES ('old', 'prod-gumo-flow', 'Padaria Central', ?, 30, 200, ?)").run(MONTH, NOW);
  await applyIntegrityMigrations(db);
  await upsertAiTelemetrySnapshot(db, { productId: "prod-gumo-flow", tenantName: "Padaria Central", tenantRef: 2, monthKey: MONTH, messagesUsed: 45, capturedAt: NOW });
  const rows = db.sqlite.prepare("SELECT id, tenant_ref, messages_used FROM ai_telemetry_snapshots").all();
  assert.deepEqual(rows.map((r) => ({ ...r })), [{ id: "old", tenant_ref: "2", messages_used: 45 }]);
});

test("telemetria: Flow + Bid juntos; falha num produto não impede o outro", async () => {
  const db = await freshDb();
  const flowBody = {
    product: "gumoflow",
    month_key: MONTH,
    companies: [{ company_id: 1, company_name: "Distribuidora Sol", month_key: MONTH, messages_used: 170, messages_limit: 200, limit_scope: "company", limit_source: "default" }],
  };
  const bidBody = {
    product: "gumo-bid",
    month_key: MONTH,
    messages_limit: 200,
    companies: [
      { company_id: "ten-a", company_name: "Construtora A", month_key: MONTH, messages_used: 50, messages_limit: 200 },
      // Mesmo nome que existe no Flow: produtos diferentes não colidem.
      { company_id: "ten-b", company_name: "Distribuidora Sol", month_key: MONTH, messages_used: 5, messages_limit: 200 },
    ],
  };
  const ok = usageMock({
    "flow.gumovibetech.com.br": () => ({ body: flowBody }),
    "bid.gumovibetech.com.br": () => ({ body: bidBody }),
  });
  const res = await syncAllAiUsage({ db, syncToken: "sync", monthKey: MONTH, fetchImpl: ok.fetchImpl, nowIso: NOW });
  assert.equal(res.ok, true);
  assert.equal(res.syncedCount, 3);
  assert.deepEqual(res.errors, []);
  assert.deepEqual(
    ok.calls.map((c) => new URL(c.url).hostname).sort(),
    ["bid.gumovibetech.com.br", "flow.gumovibetech.com.br"]
  );
  assert.equal(res.summary.totalTenants, 3);
  assert.equal(res.summary.byProduct["prod-gumo-bid"].tenants, 2);
  assert.equal(res.summary.byProduct["prod-gumo-flow"].messagesUsed, 170);
  const bidRow = db.sqlite.prepare("SELECT * FROM ai_telemetry_snapshots WHERE product_id = 'prod-gumo-bid' AND tenant_ref = 'ten-a'").get();
  assert.equal(bidRow.messages_used, 50);

  // Bid fora do ar: Flow segue sincronizando e o erro do Bid volta separado.
  const partial = usageMock({
    "flow.gumovibetech.com.br": () => ({ body: flowBody }),
    "bid.gumovibetech.com.br": () => ({ status: 503, body: { error: "manutenção" } }),
  });
  const res2 = await syncAllAiUsage({ db, syncToken: "sync", monthKey: MONTH, fetchImpl: partial.fetchImpl, nowIso: NOW });
  assert.equal(res2.ok, true);
  assert.equal(res2.errors.length, 1);
  assert.equal(res2.errors[0].product, "bid");

  // URLs configuráveis por env (overrides opcionais).
  const custom = usageMock({ "flow-staging.gumovibetech.com.br": () => ({ body: flowBody }), "bid.gumovibetech.com.br": () => ({ body: bidBody }) });
  await syncAllAiUsage({ db, syncToken: "sync", monthKey: MONTH, fetchImpl: custom.fetchImpl, env: { FLOW_AI_USAGE_URL: "https://flow-staging.gumovibetech.com.br/api/internal/ai-usage" } });
  assert.ok(custom.calls.some((c) => c.url.startsWith("https://flow-staging.gumovibetech.com.br/")));

  // Sem token: nada é chamado.
  const none = usageMock({});
  const res3 = await syncAllAiUsage({ db, syncToken: "", monthKey: MONTH, fetchImpl: none.fetchImpl });
  assert.equal(res3.ok, false);
  assert.equal(none.calls.length, 0);
});

// ---------------------------------------------------------------------------
// 3. Cron: versão atualizada e uso de IA sincronizado
// ---------------------------------------------------------------------------
test("cron de 15 min: recordProductUptime mantém products.version e sincroniza a IA do Flow e do Bid", async () => {
  const db = await freshDb();
  const insert = db.sqlite.prepare("INSERT INTO products (id, slug, name, version, status, health_url) VALUES (?, ?, ?, ?, 'producao', ?)");
  insert.run("prod-gumo-flow", "gumo-flow", "Gumô Flow", "v1.4.0", "https://flow.gumovibetech.com.br/api/health");
  // health_url diferente do serviço do monitor: o match agora é pelo ID do produto.
  insert.run("prod-gumo-bid", "gumo-bid", "Gumô Bid", "v4.2.1", "https://bid.gumovibetech.com.br/api/health/");
  db.sqlite.prepare("INSERT INTO repo_registry_sync (id, product_id, repo, live_version, synced_at) VALUES ('r1', 'prod-gumo-bid', 'mooyadev/gumo-lances-web', 'v4.2.1', ?)").run(NOW);

  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith("/api/internal/ai-usage") || u.includes("/api/internal/ai-usage?")) {
      return new Response(JSON.stringify({ month_key: MONTH, companies: [{ company_id: u.includes("bid.") ? "ten-1" : 1, company_name: "Cliente X", messages_used: 12, messages_limit: 200 }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.includes("flow.gumovibetech.com.br/api/health")) {
      return new Response(JSON.stringify({ status: "ok", version: "1.9.0" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.includes("bid.gumovibetech.com.br/api/health")) {
      return new Response(JSON.stringify({ status: "ok", version: "4.3.0" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response("<html>ok</html>", { status: 200, headers: { "Content-Type": "text/html" } });
  };

  const result = await runMonitorCycle({ db, env: { NUCLEO_SYNC_TOKEN: "sync" }, fetchImpl, now: new Date(NOW) });
  const versions = Object.fromEntries(db.sqlite.prepare("SELECT id, version FROM products").all().map((r) => [r.id, r.version]));
  assert.equal(versions["prod-gumo-flow"], "v1.9.0");
  assert.equal(versions["prod-gumo-bid"], "v4.3.0");
  assert.equal(db.sqlite.prepare("SELECT live_version FROM repo_registry_sync WHERE id = 'r1'").get().live_version, "v4.3.0");
  assert.equal(result.ai_usage_sync.ok, true);
  assert.equal(result.ai_usage_sync.synced_count, 2);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM ai_telemetry_snapshots").get().n, 2);

  // Sem NUCLEO_SYNC_TOKEN o cron não chama a telemetria.
  calls.length = 0;
  const r2 = await runMonitorCycle({ db, env: {}, fetchImpl, now: new Date(NOW) });
  assert.equal(r2.ai_usage_sync, null);
  assert.equal(calls.some((u) => u.includes("/api/internal/ai-usage")), false);

  assert.match(read("lib/monitor-server.js"), /"FLOW_AI_USAGE_URL"/);
  assert.match(read("lib/monitor-server.js"), /"BID_AI_USAGE_URL"/);
});

// ---------------------------------------------------------------------------
// 4. Proposta pública
// ---------------------------------------------------------------------------
async function newProposal(db, overrides = {}) {
  return createProposal(
    db,
    {
      client_name: "Prefeitura de Sinop",
      product_slug: "gumo-bid",
      title: "Gumô Bid · Licitações",
      summary: "Automação de licitações.",
      deliverables: ["Implantação"],
      setup_brl: "1000",
      mrr_brl: "499",
      status: "sent",
      ...overrides,
    },
    { nowIso: NOW }
  );
}

test("proposta: slug sempre com sufixo criptográfico, mesmo com nome único", async () => {
  const db = await freshDb();
  const a = await newProposal(db);
  const b = await newProposal(db);
  const custom = await newProposal(db, { slug: "minha-proposta" });
  for (const p of [a, b, custom]) {
    assert.match(p.slug, /-[a-z0-9]{10}$/);
  }
  assert.ok(a.slug.startsWith("prefeitura-de-sinop-gumo-bid-"));
  assert.ok(custom.slug.startsWith("minha-proposta-"));
  assert.notEqual(a.slug, b.slug);
  assert.notEqual(a.slug, "prefeitura-de-sinop-gumo-bid", "nunca só cliente-produto (adivinhável)");
  assert.ok(indexNames(db).includes("idx_proposals_slug_unique"));
  assert.throws(
    () => db.sqlite.prepare("UPDATE proposals SET slug = ? WHERE id = ?").run(a.slug, b.id),
    /UNIQUE/
  );
  assert.match(read("lib/clients-engine.js"), /crypto\.getRandomValues/);
});

test("proposta: vencida não aceita resposta (410) e a página mostra 'Proposta vencida'", async () => {
  const db = await freshDb();
  const expired = await newProposal(db, { valid_until: "2026-12-10" });
  assert.equal(isProposalExpired(expired, NOW), true);
  assert.equal(isProposalExpired({ valid_until: "2026-12-18" }, NOW), false, "válida até o fim do dia");

  const res = await respondToPublicProposal(db, expired.slug, { action: "accept", responder_name: "Ana" }, { nowIso: NOW });
  assert.equal(res.statusCode, 410);
  assert.equal(res.body.code, "PROPOSAL_EXPIRED");
  assert.equal(res.body.proposal.is_expired, true);
  assert.equal(db.sqlite.prepare("SELECT status FROM proposals WHERE id = ?").get(expired.id).status, "sent");

  const ui = read("components/public-proposal-client.js");
  assert.match(ui, /proposal\.is_expired/);
  assert.match(ui, /Proposta vencida/);
});

test("proposta: duas respostas simultâneas → só uma grava (guarda atômica por status)", async () => {
  const db = await freshDb();
  const p = await newProposal(db, { valid_until: "2027-01-31" });
  const [r1, r2] = await Promise.all([
    respondToPublicProposal(db, p.slug, { action: "accept", responder_name: "Ana" }, { nowIso: NOW }),
    respondToPublicProposal(db, p.slug, { action: "decline", responder_name: "Bruno" }, { nowIso: NOW }),
  ]);
  const statuses = [r1.statusCode, r2.statusCode].sort();
  assert.deepEqual(statuses, [200, 409]);
  const winner = r1.statusCode === 200 ? r1 : r2;
  const row = db.sqlite.prepare("SELECT status, accepted_by FROM proposals WHERE id = ?").get(p.id);
  assert.equal(row.status, winner.body.proposal.status);
  assert.equal(row.accepted_by, winner === r1 ? "Ana" : "Bruno");

  // Depois de respondida, nova tentativa recebe 409.
  const late = await respondToPublicProposal(db, p.slug, { action: "accept", responder_name: "Carla" }, { nowIso: NOW });
  assert.equal(late.statusCode, 409);
  assert.match(read("lib/clients-engine.js"), /WHERE id = \? AND status = \?/);
});

// ---------------------------------------------------------------------------
// 5. Exclusão de cliente
// ---------------------------------------------------------------------------
test("excluir cliente: cobranças em aberto saem junto, propostas desvinculadas e avisos de licença/tenant", async () => {
  const db = await freshDb();
  const keyMaterial = await getOrCreateLicenseKeyMaterial(db, "");
  const client = await seedFlowClient(db, { status: "active" });
  await provisionClientOneClick(db, client.id, { issue_web_license: true, ai_monthly_limit: 300 }, keyMaterial, {
    nowIso: NOW,
    flowSyncToken: "tok",
    fetchImpl: flowProvisionMock().fetchImpl,
  });
  await createInvoice(db, { client_id: client.id, amount_brl: "199", reference_month: MONTH }, { nowIso: NOW });
  await createInvoice(db, { client_id: client.id, amount_brl: "199", reference_month: "2026-11", status: "overdue" }, { nowIso: NOW });
  const proposal = await newProposal(db, { client_id: client.id });

  const impact = await getClientDeletionImpact(db, client.id);
  assert.equal(impact.unpaidInvoices, 2);
  assert.equal(impact.paidInvoices, 0);
  assert.equal(impact.proposals, 1);
  assert.equal(impact.license.status, "active");
  assert.equal(impact.flowTenant.companyId, 42);

  const res = await deleteClient(db, client.id);
  assert.equal(res.ok, true);
  assert.equal(res.body.removedInvoices, 2);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM invoices WHERE client_id = ?").get(client.id).n, 0, "nenhuma cobrança órfã");
  assert.equal(db.sqlite.prepare("SELECT client_id FROM proposals WHERE id = ?").get(proposal.id).client_id, null);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM clients").get().n, 0);
  assert.equal(res.body.warnings.length, 2);
  assert.match(res.body.warnings.join(" "), /licença .* continua ativa/i);
  assert.match(res.body.warnings.join(" "), /#42 continua ativa no Gumô Flow/);

  assert.equal((await deleteClient(db, client.id)).statusCode, 404);
});

test("excluir cliente: cobrança paga (histórico financeiro) impede a exclusão sem apagar nada", async () => {
  const db = await freshDb();
  const client = await seedFlowClient(db, { status: "active" });
  await createInvoice(db, { client_id: client.id, amount_brl: "199", reference_month: MONTH, status: "paid" }, { nowIso: NOW });
  await createInvoice(db, { client_id: client.id, amount_brl: "199", reference_month: "2027-01" }, { nowIso: NOW });

  const res = await deleteClient(db, client.id);
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, "CLIENT_HAS_PAID_INVOICES");
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM invoices").get().n, 2);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM clients").get().n, 1);

  const route = read("app/api/clients/[id]/route.js");
  assert.match(route, /export async function GET/);
  assert.match(route, /getClientDeletionImpact/);
});

// ---------------------------------------------------------------------------
// 6. Migração de integridade e catálogo
// ---------------------------------------------------------------------------
test("migração de integridade: UNIQUE em slug/chave, colunas de telemetria por ID e idempotente", async () => {
  const db = createD1();
  const first = await applyIntegrityMigrations(db);
  assert.equal(first.applied, true);
  const names = indexNames(db);
  for (const idx of ["idx_proposals_slug_unique", "idx_licenses_license_key_unique", "idx_ai_telemetry_unique_ref", "idx_ai_telemetry_tenant_name"]) {
    assert.ok(names.includes(idx), idx);
  }
  assert.ok(!names.includes("idx_ai_telemetry_unique_tenant"), "índice único por nome removido");
  const sql = db.sqlite.prepare("SELECT sql FROM sqlite_master WHERE name = 'ai_telemetry_snapshots'").get().sql;
  for (const col of ["tenant_ref", "limit_scope", "limit_source", "limit_locked"]) assert.match(sql, new RegExp(col));
  assert.equal(db.sqlite.prepare("SELECT value FROM app_meta WHERE key = 'integrity_revision'").get().value, String(INTEGRITY_REVISION));

  assert.equal((await applyIntegrityMigrations(db)).applied, false);
  db.sqlite.prepare("DELETE FROM app_meta WHERE key = 'integrity_revision'").run();
  assert.equal((await applyIntegrityMigrations(db)).applied, true, "reexecução segura (colunas já existem)");

  const src = read("lib/integrity-migrations.js");
  assert.equal(/\bPRAGMA\s+/i.test(src), false);
  assert.match(read("lib/db.js"), /export const SCHEMA_VERSION = 7;/);
  assert.match(read("lib/db.js"), /applyIntegrityMigrations\(db\)/);
});

test("catálogo revisão 3: Flow v1.9.0 e Bid v4.3.0 sem rebaixar versão maior", async () => {
  assert.equal(CATALOG_REVISION, 3);
  assert.equal(compareVersions("v4.2.1", "v4.3.0"), -1);
  assert.equal(compareVersions("4.10.0", "v4.3.0"), 1);
  const db = createD1();
  const insert = db.sqlite.prepare("INSERT INTO products (id, slug, name, version, prod_url, repo, health_url) VALUES (?, ?, ?, ?, ?, ?, ?)");
  insert.run("prod-gumo-flow", "gumo-flow", "Gumô Flow", "v1.4.0", "https://flow.gumovibetech.com.br", "mooyadev/gumoflow", "https://flow.gumovibetech.com.br/api/health");
  insert.run("prod-gumo-bid", "gumo-bid", "Gumô Bid", "v4.9.9", "https://bid.gumovibetech.com.br", "mooyadev/gumo-lances-web", "https://bid.gumovibetech.com.br/api/health");
  db.sqlite.prepare("INSERT INTO app_meta (key, value) VALUES ('catalog_revision', '2')").run();
  assert.equal((await syncProductCatalog(db)).applied, true);
  const versions = Object.fromEntries(db.sqlite.prepare("SELECT id, version FROM products").all().map((r) => [r.id, r.version]));
  assert.equal(versions["prod-gumo-flow"], "v1.9.0");
  assert.equal(versions["prod-gumo-bid"], "v4.9.9");
});

// ---------------------------------------------------------------------------
// 7. UX v2.7 e travas de produção
// ---------------------------------------------------------------------------
test("UX v2.7: sem window.confirm, modal acessível, menu de perfil com tema e wordmark vetorial", () => {
  const components = readdirSync(new URL("../components/", import.meta.url)).filter((f) => f.endsWith(".js"));
  for (const file of components) {
    const src = read(`components/${file}`).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.equal(src.includes("window.confirm("), false, `window.confirm em ${file}`);
  }
  const dialog = read("components/confirm-dialog.js");
  assert.match(dialog, /role="alertdialog"/);
  assert.match(dialog, /aria-modal="true"/);
  assert.match(dialog, /event\.key === "Escape"/);
  assert.match(dialog, /event\.target === event\.currentTarget/);

  const shell = read("components/app-shell.js");
  assert.match(shell, /aria-haspopup="menu"/);
  assert.match(shell, /role="menuitemradio"/);
  assert.match(shell, /THEME_PREFS\.map/);
  assert.match(shell, /handleLogout/);
  assert.deepEqual(THEME_PREFS.map((t) => t.label), ["Claro", "Escuro", "Automático"]);
  assert.equal(normalizeThemePref("system"), "system");
  assert.equal(normalizeThemePref("roxo"), "dark");
  assert.equal(resolveEffectiveTheme("system", "light"), "light");
  assert.equal(resolveEffectiveTheme("system", undefined), "dark");
  assert.equal(resolveEffectiveTheme("light", "dark"), "light");

  const brand = read("components/brand-marks.js");
  assert.match(brand, /GUMO_WORDMARK_GLYPHS/);
  assert.match(brand, /<polygon className="brand-wordmark-circ"/);
  assert.equal(brand.includes("brand-wordmark-o\""), false, "acento não depende mais da posição do texto");

  const css = read("app/globals.css");
  assert.equal((css.match(/^\.table-wrap\s*\{/gm) || []).length, 1, ".table-wrap definido uma única vez");
});

test("travas: sem next/font, /widget com ?token=, NUCLEO_SYNC_TOKEN como fallback e zero dangerouslySetInnerHTML", () => {
  const layout = read("app/layout.js");
  assert.equal(/from\s+["']next\/font/.test(layout), false);
  assert.match(layout, /fonts\.googleapis\.com\/css2/);

  const widgetPage = read("app/widget/page.js");
  assert.match(widgetPage, /params\.token/);
  assert.match(read("lib/monitor.js"), /searchParams\.get\("token"\)/);

  assert.match(read("app/api/governance/ai-usage/route.js"), /readEnv\("NUCLEO_SYNC_TOKEN"\)/);
  assert.match(read("worker-entry.mjs"), /NUCLEO_SYNC_TOKEN/);

  for (const rel of [
    "components/confirm-dialog.js",
    "components/app-shell.js",
    "components/brand-marks.js",
    "components/clients-client.js",
    "lib/integrity-migrations.js",
  ]) {
    assert.equal(read(rel).includes("dangerouslySetInnerHTML"), false, rel);
  }
});

// ---------------------------------------------------------------------------
// Nova empresa em conta existente do Flow (companyAccessEmailSent)
// ---------------------------------------------------------------------------
test("provisionamento Flow: lê ownerExisted e companyAccessEmailSent e mostra mensagem de nova empresa", async () => {
  const db = await freshDb();
  const client = await seedFlowClient(db);
  const mock = flowProvisionMock({
    body: {
      ok: true,
      companyId: 77,
      tenantName: "Distribuidora Boa Safra",
      ownerEmail: "marina@boasafra.com.br",
      alreadyExisted: false,
      ownerExisted: true,
      inviteEmailSent: false,
      companyAccessEmailSent: true,
      inviteSkippedReason: "owner_has_password",
      ai_monthly_limit: 300,
    },
  });

  const res = await provisionClientOneClick(db, client.id, { ai_monthly_limit: 300 }, null, {
    nowIso: NOW,
    flowSyncToken: "tok-flow",
    fetchImpl: mock.fetchImpl,
  });
  assert.equal(res.ok, true);
  assert.equal(res.flowProvision.ownerExisted, true);
  assert.equal(res.flowProvision.companyAccessEmailSent, true);
  assert.equal(res.flowProvision.alreadyExisted, false);

  const msg = describeFlowProvision(res.flowProvision);
  assert.match(msg, /adicionada à conta existente de marina@boasafra\.com\.br/);
  assert.match(msg, /enviado por e-mail para marina@boasafra\.com\.br/);
  assert.doesNotMatch(msg, /Convite não enviado/);
  assert.equal(
    flowProvisionHeading(res.flowProvision),
    "Nova empresa adicionada à conta existente no Gumô Flow:"
  );
});

test("mensagens do Flow: flags ausentes mantêm o comportamento anterior", () => {
  const base = { companyId: 42, tenantName: "Boa Safra", ownerEmail: "a@b.com", aiMonthlyLimit: 500 };
  assert.equal(
    describeFlowProvision({ ...base, inviteEmailSent: true }),
    'Empresa "Boa Safra" (#42) criada no Gumô Flow. Cota Gumô IA: 500 msgs/mês. Convite enviado para a@b.com.'
  );
  assert.match(describeFlowProvision(base), /Convite não enviado \(já tinha senha/);
  assert.match(describeFlowProvision({ ...base, alreadyExisted: true }), /já existia no Gumô Flow/);
  assert.equal(flowProvisionHeading({ ...base, alreadyExisted: true }), "Empresa já existente no Gumô Flow:");
  assert.equal(flowProvisionHeading(base), "Empresa criada no Gumô Flow:");
  // Dono já existente sem aviso enviado: não diz "convite não enviado (já tinha senha…)".
  const noMail = describeFlowProvision({ ...base, ownerExisted: true });
  assert.match(noMail, /adicionada à conta existente/);
  assert.doesNotMatch(noMail, /Convite não enviado/);
});
