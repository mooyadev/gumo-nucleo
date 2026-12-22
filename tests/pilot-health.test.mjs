// Health Score dos pilotos (Flow + Bid) no Cockpit: regras Ativo / Atenção / Em risco,
// ordenação por risco, gravação no sync de 15 min (só datas e contagem), leituras
// indexadas e card acessível (ícone + texto, contraste ≥ 4.5:1).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  PILOT_ACTIVITY_TABLE,
  buildPilotHealthRows,
  computePilotHealth,
  listPilotActivity,
  listPilotClients,
  summarizePilotHealth,
  upsertPilotActivity,
} from "../lib/pilot-health.js";
import { applyIntegrityMigrations, INTEGRITY_REVISION } from "../lib/integrity-migrations.js";
import { AI_USAGE_SOURCES, syncProductAiUsage } from "../lib/governance-engine.js";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const NOW = new Date("2026-12-21T15:00:00.000Z");
const daysAgo = (d) => new Date(NOW.getTime() - d * 24 * 60 * 60 * 1000).toISOString();
const hoursAgo = (h) => new Date(NOW.getTime() - h * 60 * 60 * 1000).toISOString();

function createD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE clients (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, contact_name TEXT, email TEXT, phone TEXT, document TEXT,
      product_slug TEXT NOT NULL, plan_name TEXT NOT NULL DEFAULT 'Pro', mrr_cents INTEGER NOT NULL DEFAULT 0,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly', billing_day INTEGER NOT NULL DEFAULT 10,
      status TEXT NOT NULL DEFAULT 'active', contract_status TEXT NOT NULL DEFAULT 'pending',
      license_id TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX idx_clients_status ON clients(status);
    CREATE INDEX idx_clients_product_slug ON clients(product_slug);
    CREATE TABLE ai_telemetry_snapshots (
      id TEXT PRIMARY KEY, product_id TEXT NOT NULL, tenant_name TEXT NOT NULL, month_key TEXT NOT NULL,
      messages_used INTEGER NOT NULL DEFAULT 0, messages_limit INTEGER NOT NULL DEFAULT 200, captured_at TEXT NOT NULL
    );
  `);
  const statement = (sql, params = []) => ({
    bind: (...args) => statement(sql, args),
    first: async () => sqlite.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
    run: async () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...params).changes ?? 0) } }),
  });
  const batch = async (statements) => {
    const out = [];
    for (const item of statements) out.push(await item.run());
    return out;
  };
  return { prepare: (sql) => statement(sql), batch, sqlite };
}

function addClient(db, { id, name, slug, notes, phone = "(65) 99988-7766", contact = "Maria Souza", status = "active" }) {
  db.sqlite
    .prepare(
      `INSERT INTO clients (id, name, contact_name, phone, product_slug, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, '2026-12-01', '2026-12-01')`
    )
    .run(id, name, contact, phone, slug, status, notes);
}

const activityRow = (over = {}) => ({
  product_id: "prod-gumo-flow",
  tenant_ref: "42",
  onboarded_at: daysAgo(30),
  last_activity_at: daysAgo(1),
  last_activity_kind: "pedido",
  actions_7d: 5,
  captured_at: NOW.toISOString(),
  ...over,
});

test("regras: Ativo ≤ 3 dias, Atenção 4–7 dias, Em risco > 7 dias", () => {
  const status = (d) => computePilotHealth(activityRow({ last_activity_at: daysAgo(d) }), { now: NOW }).status.key;
  assert.equal(status(0), "active");
  assert.equal(status(3), "active");
  assert.equal(status(3.5), "attention");
  assert.equal(status(4), "attention");
  assert.equal(status(7), "attention");
  assert.equal(status(7.1), "risk");
  assert.equal(status(30), "risk");
  assert.equal(computePilotHealth(activityRow({ last_activity_at: daysAgo(9) }), { now: NOW }).daysSince, 9);
});

test("regras: 0 ações desde o onboarding há 48 h+ → Em risco; antes de 48 h → Atenção; sem telemetria → Sem dados", () => {
  const none = (h) => computePilotHealth(activityRow({ last_activity_at: null, actions_7d: 0, onboarded_at: hoursAgo(h) }), { now: NOW });
  assert.equal(none(48).status.key, "risk");
  assert.equal(none(100).status.key, "risk");
  assert.equal(none(47).status.key, "attention");
  assert.equal(none(2).status.key, "attention");
  assert.equal(computePilotHealth(activityRow({ last_activity_at: null, onboarded_at: null }), { now: NOW }).status.key, "risk");
  const unknown = computePilotHealth(null, { now: NOW });
  assert.equal(unknown.status.key, "unknown", "nunca inventa score sem dado");
  assert.equal(unknown.status.label, "Sem dados");
});

test("card: cruza clientes provisionados (Flow #id / Bid tenant) e ordena em risco primeiro", () => {
  const clients = [
    { id: "c1", name: "Boa Safra", contact_name: "Maria Souza", phone: "(65) 99988-7766", notes: "[Tenant Flow provisionado: #42 · dono@boasafra.com.br · Cota Gumô IA: 500 msgs/mês]" },
    { id: "c2", name: "Licita MT", contact_name: "", phone: "", notes: "[Tenant Bid provisionado: ten-abc · x@y.com.br]" },
    { id: "c3", name: "Parada Ltda", contact_name: "João", phone: "65 3322-1100", notes: "[Tenant Flow provisionado: #7 · j@p.com.br]" },
    { id: "c4", name: "Sem provisionamento", phone: "65999887766", notes: "" },
    { id: "c5", name: "Nova Ltda", phone: "65999887766", notes: "[Tenant Flow provisionado: #9]" },
  ];
  const activity = [
    activityRow({ tenant_ref: "42", last_activity_at: daysAgo(1), actions_7d: 12 }),
    activityRow({ product_id: "prod-gumo-bid", tenant_ref: "ten-abc", last_activity_at: daysAgo(5), last_activity_kind: "licitacao", actions_7d: 1 }),
    activityRow({ tenant_ref: "7", last_activity_at: daysAgo(12), actions_7d: 0 }),
  ];
  const rows = buildPilotHealthRows(clients, activity, { now: NOW });
  assert.deepEqual(
    rows.map((r) => [r.companyName, r.status.key]),
    [
      ["Parada Ltda", "risk"],
      ["Licita MT", "attention"],
      ["Nova Ltda", "unknown"],
      ["Boa Safra", "active"],
    ]
  );
  const boa = rows.find((r) => r.clientId === "c1");
  assert.equal(boa.product.label, "Gumô Flow");
  assert.equal(boa.actions7d, 12);
  assert.equal(boa.lastActivityKind, "Pedido");
  assert.match(boa.whatsappUrl, /^https:\/\/wa\.me\/5565999887766\?text=Ol%C3%A1%2C%20Maria/);
  const bid = rows.find((r) => r.clientId === "c2");
  assert.equal(bid.product.label, "Gumô Bid");
  assert.equal(bid.lastActivityKind, "Licitação");
  assert.equal(bid.whatsappUrl, null, "sem telefone não monta link quebrado");
  assert.equal(rows.find((r) => r.clientId === "c5").actions7d, null);
  assert.deepEqual(summarizePilotHealth(rows), { total: 4, risk: 1, attention: 1, unknown: 1, active: 1 });
});

test("migração de integridade revisão 2 cria pilot_activity com chave (produto, tenant)", async () => {
  const db = createD1();
  await applyIntegrityMigrations(db);
  assert.ok(INTEGRITY_REVISION >= 2);
  const sql = db.sqlite.prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(PILOT_ACTIVITY_TABLE).sql;
  assert.match(sql, /PRIMARY KEY \(product_id, tenant_ref\)/);
  // Banco já na revisão 1 sobe só aplicando a 2 (idempotente).
  db.sqlite.prepare("UPDATE app_meta SET value = '1' WHERE key = 'integrity_revision'").run();
  assert.equal((await applyIntegrityMigrations(db)).applied, true);
  assert.equal(/PRAGMA\s/i.test(read("lib/pilot-health.js")), false);
});

test("sync de 15 min grava activity[] do Flow (uma linha por empresa, sem histórico) e tolera versão antiga", async () => {
  const db = createD1();
  await applyIntegrityMigrations(db);
  let body = {
    product: "gumoflow",
    month_key: "2026-12",
    companies: [],
    activity_window_days: 7,
    activity: [
      { company_id: 42, company_name: "Boa Safra", onboarded_at: daysAgo(30), last_activity_at: daysAgo(1), last_activity_kind: "pedido", actions_7d: 12 },
      { company_id: 7, company_name: "Parada", onboarded_at: daysAgo(40), last_activity_at: null, last_activity_kind: null, actions_7d: 0 },
      { company_name: "sem id é ignorada" },
    ],
  };
  const fetchImpl = async () => new Response(JSON.stringify(body), { status: 200 });
  const run = () =>
    syncProductAiUsage({ db, source: AI_USAGE_SOURCES[0], syncToken: "sync", monthKey: "2026-12", fetchImpl, nowIso: NOW.toISOString() });

  const first = await run();
  assert.equal(first.ok, true);
  assert.equal(first.activitySynced, 2);
  body.activity[0].actions_7d = 13;
  await run();
  const rows = await listPilotActivity(db);
  assert.equal(rows.length, 2, "UPSERT na chave: sem linhas duplicadas");
  assert.equal(rows.find((r) => r.tenant_ref === "42").actions_7d, 13);
  assert.equal(rows.find((r) => r.tenant_ref === "7").last_activity_at, null);

  // Flow/Bid ainda sem o campo novo: nada muda e o sync segue ok.
  body = { product: "gumoflow", month_key: "2026-12", companies: [] };
  const old = await run();
  assert.equal(old.ok, true);
  assert.equal(old.activitySynced, 0);
  assert.equal((await listPilotActivity(db)).length, 2);
});

test("gravação ignora produto desconhecido e não guarda nada além de datas e contagem", async () => {
  const db = createD1();
  await applyIntegrityMigrations(db);
  assert.equal(await upsertPilotActivity(db, { productId: "prod-outro", activity: [{ company_id: 1 }] }), 0);
  await upsertPilotActivity(db, {
    productId: "prod-gumo-bid",
    activity: [{ tenant_id: "ten-1", company_name: "X", last_activity_kind: "<script>", actions_7d: -5, objeto: "Material", valor: 999 }],
  });
  const [row] = await listPilotActivity(db);
  assert.equal(row.last_activity_kind, null, "tipo fora da lista vira null");
  assert.equal(row.actions_7d, 0);
  const cols = db.sqlite.prepare(`SELECT sql FROM sqlite_master WHERE name = '${PILOT_ACTIVITY_TABLE}'`).get().sql;
  for (const col of ["objeto", "valor", "email", "phone"]) assert.equal(cols.includes(col), false, col);
});

test("leituras do Cockpit: índice em clients.product_slug e chave primária em pilot_activity", async () => {
  const db = createD1();
  await applyIntegrityMigrations(db);
  addClient(db, { id: "c1", name: "A", slug: "gumo-flow", notes: "[Tenant Flow provisionado: #1]" });
  addClient(db, { id: "c2", name: "B", slug: "gumo-bid", notes: "[Tenant Bid provisionado: t2]", status: "churned" });
  addClient(db, { id: "c3", name: "C", slug: "site-gumo-vibe-tech", notes: "" });
  const clients = await listPilotClients(db);
  assert.deepEqual(clients.map((c) => c.id), ["c1"], "churned e outros produtos ficam de fora");

  const src = read("lib/pilot-health.js");
  const clientsSql = src.slice(src.indexOf("SELECT id, name, contact_name"), src.indexOf("LIMIT 500`"));
  const plan = db.sqlite.prepare(`EXPLAIN QUERY PLAN ${clientsSql}`).all().map((r) => r.detail).join("\n");
  assert.match(plan, /idx_clients_product_slug/, plan);
});

test("UI: card no Cockpit com ícone + texto, WhatsApp e contraste ≥ 4.5:1 nos dois temas", () => {
  const card = read("components/pilot-health-card.js");
  assert.match(card, /Saúde dos Pilotos/);
  assert.match(card, /<PilotStatusIcon status=\{row\.status\.key\} \/> \{row\.status\.label\}/, "ícone + texto, nunca só cor");
  assert.match(card, /Abrir WhatsApp de/);
  assert.match(card, /rel="noopener noreferrer"/);
  assert.match(card, /timeZone: "America\/Cuiaba"/, "data determinística (sem erro de hidratação)");
  assert.equal(card.includes("dangerouslySetInnerHTML"), false);
  assert.match(read("components/cockpit-client.js"), /<PilotHealthCard rows=\{pilotHealth\.rows\}/);
  assert.match(read("app/(app)/page.js"), /pilotHealth=\{pilotHealth\}/);

  // Contraste WCAG das cores dos selos sobre o fundo real (tinta sobre a superfície do card).
  const css = read("app/globals.css");
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lum = (c) => {
    const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };
  const blend = (rgb, a, bg) => rgb.map((v, i) => v * a + bg[i] * (1 - a));
  const surfaces = { dark: hex("#12131F"), light: hex("#FFFFFF") };
  for (const key of ["risk", "attention", "active", "unknown"]) {
    for (const theme of ["dark", "light"]) {
      const prefix = theme === "light" ? '\\[data-theme="light"\\] ' : "";
      const m = css.match(
        new RegExp(`${prefix}\\.pilot-status--${key} \\{ --pilot-fg: (#[0-9A-F]{6}); --pilot-bg: rgba\\((\\d+), (\\d+), (\\d+), ([\\d.]+)\\); \\}`)
      );
      assert.ok(m, `${theme} ${key}`);
      const bg = blend([m[2], m[3], m[4]].map((v) => Number(v) / 255), Number(m[5]), surfaces[theme]);
      assert.ok(ratio(hex(m[1]), bg) >= 4.5, `${theme} ${key}: ${ratio(hex(m[1]), bg).toFixed(2)}`);
    }
  }
});
