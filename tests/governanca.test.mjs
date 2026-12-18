import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  buildGithubDocLinks,
  buildGovernanceMatrix,
  computeDriftStatus,
  handleRegistrySyncRequest,
  isAuthorizedBearerToken,
  listAiTelemetrySnapshots,
  listRegistrySyncs,
  summarizeAiTelemetry,
  syncFlowAiUsage,
  upsertAiTelemetrySnapshot,
  upsertRegistrySync,
} from "../lib/governance-engine.js";
import { buildExecutiveSnapshot, buildGumoIASystemInstruction } from "../lib/gumo-ia.js";
import { createClient } from "../lib/clients-engine.js";
import { getOrCreateLicenseKeyMaterial } from "../lib/licenses-engine.js";
import { provisionClientOneClick, resolveDefaultProvisionMode } from "../lib/provisioning-engine.js";

function createInMemoryGovernanceD1() {
  const sqlite = new DatabaseSync(":memory:");

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      accent TEXT NOT NULL DEFAULT '#7C3AED',
      type TEXT NOT NULL DEFAULT 'SaaS',
      version TEXT NOT NULL DEFAULT 'v0.1.0',
      status TEXT NOT NULL DEFAULT 'planejado',
      prod_url TEXT NOT NULL DEFAULT '',
      repo TEXT NOT NULL DEFAULT '',
      health_url TEXT NOT NULL DEFAULT '',
      last_http_status INTEGER,
      last_latency_ms INTEGER,
      last_checked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS infra_costs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      cost_cents INTEGER NOT NULL DEFAULT 0,
      cycle TEXT NOT NULL DEFAULT 'mensal',
      renew_info TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ativo',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS licenses (
      id TEXT PRIMARY KEY,
      license_key TEXT UNIQUE NOT NULL,
      product_slug TEXT NOT NULL,
      license_type TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_email TEXT,
      customer_doc TEXT,
      plan TEXT NOT NULL DEFAULT 'pro',
      status TEXT NOT NULL DEFAULT 'active',
      max_seats INTEGER NOT NULL DEFAULT 1,
      machine_id TEXT,
      expires_at TEXT,
      signed_token TEXT NOT NULL,
      notes TEXT,
      last_verified_at TEXT,
      verify_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS license_events (
      id TEXT PRIMARY KEY,
      license_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      machine_id TEXT,
      detail TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS clients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      contact_name TEXT,
      email TEXT,
      phone TEXT,
      document TEXT,
      product_slug TEXT NOT NULL,
      plan_name TEXT NOT NULL DEFAULT 'Pro',
      mrr_cents INTEGER NOT NULL DEFAULT 0,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      billing_day INTEGER NOT NULL DEFAULT 10,
      status TEXT NOT NULL DEFAULT 'active',
      contract_status TEXT NOT NULL DEFAULT 'pending',
      license_id TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS content_items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      product_slug TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'instagram',
      status TEXT NOT NULL DEFAULT 'idea',
      scheduled_for TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS ideas (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      product_slug TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'feature',
      impact INTEGER NOT NULL DEFAULT 3,
      effort INTEGER NOT NULL DEFAULT 3,
      priority_score INTEGER NOT NULL DEFAULT 50,
      status TEXT NOT NULL DEFAULT 'inbox',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS pilot_feedbacks (
      id TEXT PRIMARY KEY,
      product_slug TEXT NOT NULL,
      client_name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'melhoria',
      severity TEXT NOT NULL DEFAULT 'media',
      status TEXT NOT NULL DEFAULT 'aberto',
      summary TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS competitors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      product_slug TEXT NOT NULL,
      threat_level TEXT NOT NULL DEFAULT 'medio',
      pricing_summary TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS repo_registry_sync (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      repo TEXT NOT NULL,
      manifest_version TEXT NOT NULL DEFAULT '',
      live_version TEXT NOT NULL DEFAULT '',
      commit_sha TEXT NOT NULL DEFAULT '',
      changelog_excerpt TEXT NOT NULL DEFAULT '',
      guardrails_ok INTEGER NOT NULL DEFAULT 1,
      synced_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_repo_registry_sync_product ON repo_registry_sync(product_id);
    CREATE TABLE IF NOT EXISTS ai_telemetry_snapshots (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      tenant_name TEXT NOT NULL,
      month_key TEXT NOT NULL,
      messages_used INTEGER NOT NULL DEFAULT 0,
      messages_limit INTEGER NOT NULL DEFAULT 200,
      captured_at TEXT NOT NULL,
      tenant_ref TEXT,
      limit_scope TEXT,
      limit_source TEXT,
      limit_locked INTEGER NOT NULL DEFAULT 0
    );
    -- v1.3.0 (lib/integrity-migrations.js): telemetria por ID estável
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_telemetry_unique_ref ON ai_telemetry_snapshots(product_id, tenant_ref, month_key);
  `);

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

  return {
    prepare(sql) {
      return makeStatement(sql);
    },
  };
}

test("1. POST /api/registry/sync valida Bearer REGISTRY_SYNC_TOKEN (401), grava repo_registry_sync e atualiza produto", async () => {
  const db = createInMemoryGovernanceD1();
  const nowIso = "2026-12-17T14:00:00.000Z";

  await db
    .prepare(
      `INSERT INTO products (id, slug, name, accent, version, status, repo, health_url, last_checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      "prod-gumo-flow",
      "gumo-flow",
      "Gumô Flow",
      "#2563EB",
      "v1.5.0",
      "producao",
      "mooyadev/gumoflow",
      "https://flow.gumovibetech.com.br/api/health",
      "2026-12-17T12:00:00.000Z"
    )
    .run();

  // Fail-closed quando REGISTRY_SYNC_TOKEN está vazio
  assert.equal(isAuthorizedBearerToken("Bearer abc", ""), false);
  const reqNoSecret = new Request("https://nucleo.gumovibetech.com.br/api/registry/sync", {
    method: "POST",
    headers: { Authorization: "Bearer abc", "Content-Type": "application/json" },
    body: JSON.stringify({ id: "gumoflow", version: "1.5.1" }),
  });
  const resNoSecret = await handleRegistrySyncRequest(reqNoSecret, { db, expectedToken: "" });
  assert.equal(resNoSecret.status, 401);

  // Header ausente -> 401
  const reqNoAuth = new Request("https://nucleo.gumovibetech.com.br/api/registry/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "gumoflow", version: "1.5.1" }),
  });
  const resNoAuth = await handleRegistrySyncRequest(reqNoAuth, {
    db,
    expectedToken: "sync-secret-2026",
  });
  assert.equal(resNoAuth.status, 401);

  // Token inválido -> 401
  const reqBadToken = new Request("https://nucleo.gumovibetech.com.br/api/registry/sync", {
    method: "POST",
    headers: { Authorization: "Bearer errado", "Content-Type": "application/json" },
    body: JSON.stringify({ id: "gumoflow", version: "1.5.1" }),
  });
  const resBadToken = await handleRegistrySyncRequest(reqBadToken, {
    db,
    expectedToken: "sync-secret-2026",
  });
  assert.equal(resBadToken.status, 401);

  // Token válido -> grava repo_registry_sync e detecta drift (manifest v1.5.1 vs live v1.5.0)
  const reqValid = new Request("https://nucleo.gumovibetech.com.br/api/registry/sync", {
    method: "POST",
    headers: {
      Authorization: "Bearer sync-secret-2026",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      id: "gumoflow",
      repo: "mooyadev/gumoflow",
      version: "1.5.1",
      commitSha: "abcdef1234567890",
      changelogExcerpt: "Adiciona endpoint interno /api/internal/ai-usage",
      healthUrl: "https://flow.gumovibetech.com.br/api/health",
      guardrailsOk: true,
    }),
  });
  const resValid = await handleRegistrySyncRequest(reqValid, {
    db,
    expectedToken: "sync-secret-2026",
    nowIso,
  });

  assert.equal(resValid.status, 200);
  assert.equal(resValid.body.ok, true);
  assert.equal(resValid.body.sync.product_id, "prod-gumo-flow");
  assert.equal(resValid.body.sync.manifest_version, "v1.5.1");
  assert.equal(resValid.body.sync.live_version, "v1.5.0");
  assert.equal(resValid.body.sync.commit_sha, "abcdef1234567890");
  assert.equal(resValid.body.sync.guardrails_ok, 1);
  assert.equal(resValid.body.drift.status, "drift");
  assert.equal(resValid.body.drift.label, "Drift detectado");

  // Confirma que a rota real existe e usa handleRegistrySyncRequest
  const routeSrc = readFileSync(
    new URL("../app/api/registry/sync/route.js", import.meta.url),
    "utf8"
  );
  assert.match(routeSrc, /export async function POST/);
  assert.match(routeSrc, /REGISTRY_SYNC_TOKEN/);
  assert.match(routeSrc, /handleRegistrySyncRequest/);
});

test("2. Detecção de Drift (Sincronizado, Drift detectado, Sem sync) e links de documentação GitHub", async () => {
  assert.equal(computeDriftStatus("1.5.1", "v1.5.1").status, "synced");
  assert.equal(computeDriftStatus("v1.5.1", "1.5.1").label, "Sincronizado");
  assert.equal(computeDriftStatus("v1.5.1", "v1.5.0").status, "drift");
  assert.equal(computeDriftStatus("v1.5.1", "v1.5.0").label, "Drift detectado");
  assert.equal(computeDriftStatus("", "v1.5.0").status, "no_sync");
  assert.equal(computeDriftStatus("v1.5.1", "").status, "no_sync");

  const docs = buildGithubDocLinks("mooyadev/gumoflow");
  assert.equal(
    docs.architectureUrl,
    "https://github.com/mooyadev/gumoflow/blob/main/docs/ARCHITECTURE.md"
  );
  assert.equal(
    docs.changelogUrl,
    "https://github.com/mooyadev/gumoflow/blob/main/docs/CHANGELOG.md"
  );

  const matrix = buildGovernanceMatrix(
    [
      {
        id: "prod-gumo-flow",
        slug: "gumo-flow",
        name: "Gumô Flow",
        repo: "mooyadev/gumoflow",
        version: "v1.5.1",
        last_checked_at: "2026-12-17T13:00:00.000Z",
      },
      {
        id: "prod-site",
        slug: "site",
        name: "Site Gumô",
        repo: "mooyadev/site-gumo-vibe-tech",
        version: "v2.7.0",
        last_checked_at: "2026-12-17T13:00:00.000Z",
      },
      {
        id: "prod-radar",
        slug: "gumo-radar",
        name: "Gumô Radar",
        repo: "mooyadev/gumo-radar",
        version: "v0.1.0",
        last_checked_at: null,
      },
    ],
    [
      {
        id: "sync-1",
        product_id: "prod-gumo-flow",
        repo: "mooyadev/gumoflow",
        manifest_version: "v1.5.1",
        live_version: "v1.5.1",
        commit_sha: "1111111",
        guardrails_ok: 1,
        synced_at: "2026-12-17T13:00:00.000Z",
      },
      {
        id: "sync-2",
        product_id: "prod-site",
        repo: "mooyadev/site-gumo-vibe-tech",
        manifest_version: "v2.8.0",
        live_version: "v2.7.0",
        commit_sha: "2222222",
        guardrails_ok: 0,
        synced_at: "2026-12-17T13:00:00.000Z",
      },
    ]
  );

  assert.equal(matrix.summary.syncedCount, 1);
  assert.equal(matrix.summary.driftCount, 1);
  assert.equal(matrix.summary.noSyncCount, 1);
  assert.equal(matrix.summary.failingGuardrailsCount, 1);
});

test("3. Telemetria Gumô IA: sincronização do Gumô Flow, alertas >= 80% (200 msgs/mês) e contexto na Gumô IA", async () => {
  const db = createInMemoryGovernanceD1();
  const monthKey = "2026-12";
  const nowIso = "2026-12-17T14:30:00.000Z";

  await db
    .prepare(
      `INSERT INTO products (id, slug, name, version, status, repo, health_url, last_checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      "prod-gumo-flow",
      "gumo-flow",
      "Gumô Flow",
      "v1.5.0",
      "producao",
      "mooyadev/gumoflow",
      "https://flow.gumovibetech.com.br/api/health",
      nowIso
    )
    .run();

  await upsertRegistrySync(
    db,
    {
      id: "gumoflow",
      repo: "mooyadev/gumoflow",
      version: "1.5.1",
      commitSha: "9999aaa",
      guardrailsOk: true,
    },
    { nowIso }
  );

  // Sem NUCLEO_SYNC_TOKEN -> erro amigável 503
  const missingTokenRes = await syncFlowAiUsage({ db, syncToken: "", monthKey });
  assert.equal(missingTokenRes.ok, false);
  assert.equal(missingTokenRes.configured, false);
  assert.equal(missingTokenRes.statusCode, 503);

  // Sync com mock HTTP do endpoint GET /api/internal/ai-usage do Gumô Flow
  let capturedAuth = "";
  const syncRes = await syncFlowAiUsage({
    db,
    syncToken: "flow-sync-token",
    monthKey,
    nowIso,
    fetchImpl: async (url, init) => {
      capturedAuth = init.headers.Authorization;
      assert.ok(url.includes("flow.gumovibetech.com.br/api/internal/ai-usage"));
      return new Response(
        JSON.stringify({
          product: "gumoflow",
          month_key: monthKey,
          messages_limit: 200,
          companies: [
            {
              company_id: 1,
              company_name: "Distribuidora Sol",
              month_key: monthKey,
              messages_used: 170,
              messages_limit: 200,
            },
            {
              company_id: 2,
              company_name: "Padaria Central",
              month_key: monthKey,
              messages_used: 45,
              messages_limit: 200,
            },
          ],
          captured_at: nowIso,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
  });

  assert.equal(capturedAuth, "Bearer flow-sync-token");
  assert.equal(syncRes.ok, true);
  assert.equal(syncRes.syncedCount, 2);
  assert.equal(syncRes.summary.totalMessagesUsed, 215);
  assert.equal(syncRes.summary.totalTenants, 2);
  assert.equal(syncRes.summary.alertCount, 1);
  assert.equal(syncRes.summary.alertTenants[0].tenant_name, "Distribuidora Sol");
  assert.equal(syncRes.summary.alertTenants[0].usagePct, 85);
  assert.equal(syncRes.summary.alertTenants[0].isAlert, true);

  // Confirma persistência no D1
  const persisted = await listAiTelemetrySnapshots(db, { monthKey });
  assert.equal(persisted.length, 2);
  const summary = summarizeAiTelemetry(persisted, monthKey);
  assert.equal(summary.alertCount, 1);

  // Garante injeção de repo_registry_sync e ai_telemetry_snapshots na Gumô IA
  const snapshot = await buildExecutiveSnapshot(db);
  assert.equal(snapshot.governance.summary.driftCount, 1);
  assert.equal(snapshot.aiTelemetry.totalMessagesUsed, 215);
  assert.equal(snapshot.aiTelemetry.alertCount, 1);

  const instruction = buildGumoIASystemInstruction(snapshot, {
    contextRoute: "/infra",
    contextTitle: "Docs & Governança",
  });
  assert.ok(instruction.includes("repo_registry_sync"));
  assert.ok(instruction.includes("Drift detectado"));
  assert.ok(instruction.includes("ai_telemetry_snapshots"));
  assert.ok(instruction.includes("Distribuidora Sol"));
  assert.ok(instruction.includes("[ALERTA >=80%]"));
});

test("4. Fluxo Comercial 1-Clique: emissão Ed25519 (Gumô Bid) e provisionamento Tenant + Cota IA (Gumô Flow)", async () => {
  const db = createInMemoryGovernanceD1();
  const keyMaterial = await getOrCreateLicenseKeyMaterial(db, "");
  const nowIso = "2026-12-17T15:00:00.000Z";

  // v1.3.0: tela e servidor usam o mesmo padrão (Bid → tenant no Bid, Flow → tenant no Flow)
  assert.equal(resolveDefaultProvisionMode("gumo-bid"), "bid_tenant");
  assert.equal(resolveDefaultProvisionMode("gumo-flow"), "flow_tenant");
  assert.equal(resolveDefaultProvisionMode("gumo-hive"), "license");

  // Caso A: licença Ed25519 do Gumô Bid (modo explícito) sai como Web — o Bid é 100% nuvem
  const bidClient = await createClient(
    db,
    {
      name: "Construtora Horizonte",
      email: "ti@horizonte.com.br",
      product_slug: "gumo-bid",
      plan_name: "Pro",
      mrr_cents: 49900,
      status: "active",
    },
    { nowIso }
  );

  const bidProv = await provisionClientOneClick(db, bidClient.id, { mode: "license" }, keyMaterial, { nowIso });
  assert.equal(bidProv.mode, "license");
  assert.ok(bidProv.license.license_key.startsWith("GUMO-BIDX-"));
  assert.equal(bidProv.license.license_type, "web");
  assert.equal(bidProv.client.license_id, bidProv.license.id);

  // Caso B: Cliente Gumô Flow -> chama o Flow de verdade (mock HTTP) e grava o companyId + cota
  const flowClient = await createClient(
    db,
    {
      name: "Comercial Aurora",
      email: "dono@aurora.com.br",
      product_slug: "gumo-flow",
      plan_name: "Pro",
      mrr_cents: 19900,
      status: "active",
    },
    { nowIso }
  );

  const flowCalls = [];
  const flowFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    flowCalls.push({ url, body, auth: init.headers.Authorization });
    return new Response(
      JSON.stringify({
        ok: true,
        product: "gumoflow",
        tenantId: "77",
        companyId: 77,
        tenantName: body.tenantName,
        ownerEmail: body.ownerEmail,
        alreadyExisted: flowCalls.length > 1,
        inviteEmailSent: flowCalls.length === 1,
        ai_monthly_limit: body.ai_monthly_limit,
        messagesLimit: body.ai_monthly_limit,
        loginUrl: "https://flow.gumovibetech.com.br/login",
      }),
      { status: flowCalls.length > 1 ? 200 : 201, headers: { "Content-Type": "application/json" } }
    );
  };

  const flowProv = await provisionClientOneClick(
    db,
    flowClient.id,
    { messages_limit: 200 },
    keyMaterial,
    { nowIso, flowSyncToken: "flow-tok", fetchImpl: flowFetch }
  );
  assert.equal(flowProv.mode, "flow_tenant");
  assert.equal(flowCalls[0].url, "https://flow.gumovibetech.com.br/api/internal/provision-tenant");
  assert.equal(flowCalls[0].auth, "Bearer flow-tok");
  assert.equal(flowCalls[0].body.ai_monthly_limit, 200);
  assert.equal(flowProv.flowProvision.companyId, 77);
  assert.equal(flowProv.telemetrySnapshot.tenant_name, "Comercial Aurora");
  assert.equal(flowProv.telemetrySnapshot.tenant_ref, "77");
  assert.equal(flowProv.telemetrySnapshot.messages_limit, 200);
  assert.ok(flowProv.client.notes.includes("[Tenant Flow provisionado: #77"));
  assert.ok(flowProv.client.notes.includes("Cota Gumô IA: 200 msgs/mês"));

  // Preserva consumo existente ao re-provisionar e atualiza a cota pelo novo provisionamento
  await upsertAiTelemetrySnapshot(db, {
    productId: "prod-gumo-flow",
    tenantName: "Comercial Aurora",
    tenantRef: "77",
    monthKey: flowProv.telemetrySnapshot.month_key,
    messagesUsed: 120,
    messagesLimit: 200,
    capturedAt: nowIso,
  });
  const flowReprov = await provisionClientOneClick(
    db,
    flowClient.id,
    { messages_limit: 250 },
    keyMaterial,
    { nowIso, flowSyncToken: "flow-tok", fetchImpl: flowFetch }
  );
  assert.equal(flowReprov.telemetrySnapshot.messages_used, 120);
  assert.equal(flowReprov.telemetrySnapshot.messages_limit, 250);
  assert.equal((flowReprov.client.notes.match(/Tenant Flow provisionado/g) || []).length, 1);
});

test("5. Migration v6+ e versão sincronizada (manifesto/package/health) sem PRAGMA", async () => {
  const dbSrc = readFileSync(new URL("../lib/db.js", import.meta.url), "utf8");
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const manifest = JSON.parse(
    readFileSync(new URL("../gumo.manifest.json", import.meta.url), "utf8")
  );
  const healthSrc = readFileSync(new URL("../lib/health.js", import.meta.url), "utf8");

  const schemaMatch = dbSrc.match(/export const SCHEMA_VERSION = (\d+);/);
  assert.ok(schemaMatch && Number(schemaMatch[1]) >= 6);
  assert.match(dbSrc, /CREATE TABLE IF NOT EXISTS repo_registry_sync/);
  assert.match(dbSrc, /CREATE TABLE IF NOT EXISTS ai_telemetry_snapshots/);
  assert.equal(/\bPRAGMA\s+/i.test(dbSrc), false);

  assert.equal(manifest.version, pkg.version);
  assert.ok(healthSrc.includes(`cachedVersion = "${pkg.version}"`));

  // Confirma que listRegistrySyncs retorna lista limpa em banco vazio
  const emptyDb = createInMemoryGovernanceD1();
  assert.deepEqual(await listRegistrySyncs(emptyDb), []);
});
