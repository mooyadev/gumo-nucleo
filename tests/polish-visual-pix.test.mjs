import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  CATALOG_REVISION,
  OFFICIAL_PRODUCT_ACCENTS,
  syncProductCatalog,
} from "../lib/catalog.js";
import { computeClientsFinanceKpis, deleteInvoice, listInvoices } from "../lib/clients-engine.js";
import { ISSUABLE_LICENSE_PRODUCTS, LICENSE_PRODUCTS } from "../lib/licenses-crypto.js";
import { buildUnmonitoredLegend } from "../lib/metrics.js";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

function wrapSqlite(sqlite) {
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
  return { sqlite, prepare: (sql) => makeStatement(sql) };
}

function createCatalogD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE products (
      id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      accent TEXT NOT NULL DEFAULT '#7C3AED', type TEXT NOT NULL DEFAULT 'SaaS',
      version TEXT NOT NULL DEFAULT 'v0.1.0', status TEXT NOT NULL DEFAULT 'planejado',
      prod_url TEXT NOT NULL DEFAULT '', repo TEXT NOT NULL DEFAULT '',
      health_url TEXT NOT NULL DEFAULT '', last_http_status INTEGER, last_latency_ms INTEGER,
      last_checked_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return wrapSqlite(sqlite);
}

const EXPECTED_ACCENTS = {
  "Site Gumô Vibe Tech": "#7C3AED",
  "Gumô Flow": "#2563EB",
  "Gumô Bid": "#10B981",
  "Gumô Docs": "#64748B",
  "Gumô IA": "#06B6D4",
  "Gumô Radar": "#D97706",
  "Gumô Hive": "#DB2777",
};

test("1. Catálogo revisão 2: cores oficiais v2.7 aplicadas no D1 já existente (revisão 1)", async () => {
  // v1.3.0: revisão 3 (versões Flow 1.9.0 / Bid 4.3.0) roda junto e nunca rebaixa versão.
  assert.equal(CATALOG_REVISION, 3);
  assert.equal(OFFICIAL_PRODUCT_ACCENTS.length, 7);

  const db = createCatalogD1();
  const insert = db.sqlite.prepare(
    "INSERT INTO products (id, slug, name, accent, status, prod_url, repo, health_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  );
  // Estado de produção após a revisão 1 (cores antigas)
  insert.run("prod-gumo-flow", "gumo-flow", "Gumô Flow", "#7C3AED", "producao", "https://flow.gumovibetech.com.br", "mooyadev/gumoflow", "https://flow.gumovibetech.com.br/api/health");
  insert.run("prod-site-gumo-vibe-tech", "site-gumo-vibe-tech", "Site Gumô Vibe Tech", "#06B6D4", "producao", "https://gumovibetech.com.br", "mooyadev/site-gumo-vibe-tech", "https://gumovibetech.com.br/api/health");
  insert.run("prod-gumo-lances", "gumo-bid", "Gumô Bid", "#10B981", "producao", "https://bid.gumovibetech.com.br", "mooyadev/gumo-lances-web", "https://bid.gumovibetech.com.br/api/health");
  insert.run("prod-gumo-docs", "gumo-docs", "Gumô Docs", "#94A3B8", "producao", "https://docs.gumovibetech.com.br", "mooyadev/gumo-docs", "https://docs.gumovibetech.com.br");
  insert.run("prod-gumo-cortex", "gumo-ia", "Gumô IA", "#06B6D4", "piloto", "", "", "");
  insert.run("prod-gumo-radar", "gumo-radar", "Gumô Radar", "#10B981", "planejado", "", "mooyadev/gumo-radar", "");
  insert.run("prod-gumo-hive", "gumo-hive", "Gumô Hive", "#F59E0B", "planejado", "", "mooyadev/gumo-hive", "");
  db.sqlite.prepare("INSERT INTO app_meta (key, value) VALUES ('catalog_revision', '1')").run();
  // Edição manual posterior à revisão 1 não pode ser desfeita pela revisão 1 de novo
  db.sqlite.prepare("UPDATE products SET version = 'v4.9.9' WHERE id = 'prod-gumo-lances'").run();

  const res = await syncProductCatalog(db);
  assert.equal(res.applied, true);

  const rows = db.sqlite.prepare("SELECT name, accent, version FROM products").all();
  for (const row of rows) {
    assert.equal(row.accent, EXPECTED_ACCENTS[row.name], `cor de ${row.name}`);
  }
  assert.equal(rows.find((r) => r.name === "Gumô Bid").version, "v4.9.9");
  assert.equal(rows.length, 7);
  assert.equal(
    db.sqlite.prepare("SELECT value FROM app_meta WHERE key = 'catalog_revision'").get().value,
    "3"
  );
  assert.equal((await syncProductCatalog(db)).applied, false);
});

test("2. Seed inicial já nasce com as cores oficiais", () => {
  const dbSrc = read("lib/db.js");
  // v1.3.0: o Flow do seed vem do catálogo oficial (CATALOG_PRODUCT_FLOW).
  assert.match(dbSrc, /CATALOG_PRODUCT_FLOW/);
  assert.match(read("lib/catalog.js"), /name: "Gumô Flow",\s*accent: "#2563EB"/);
  assert.match(dbSrc, /name: "Site Gumô Vibe Tech",\s*accent: "#7C3AED"/);
  assert.match(dbSrc, /name: "Gumô Radar",\s*accent: "#D97706"/);
  assert.match(dbSrc, /name: "Gumô Hive",\s*accent: "#DB2777"/);
  assert.match(read("lib/catalog.js"), /name: "Gumô Docs",[\s\S]*?accent: "#64748B"/);
  assert.match(dbSrc, /export const SCHEMA_VERSION = 7;/);
});

test("3. KPI Saúde dos Produtos: legenda dinâmica por status (2 planejados · 1 piloto)", () => {
  const legend = buildUnmonitoredLegend([
    { status: "producao", health_url: "https://flow.gumovibetech.com.br/api/health" },
    { status: "piloto", health_url: "" },
    { status: "planejado", health_url: "" },
    { status: "planejado", health_url: "" },
  ]);
  assert.equal(legend.join(" · "), "2 planejados · 1 piloto");
  assert.deepEqual(buildUnmonitoredLegend([]), []);

  const cockpit = read("components/cockpit-client.js");
  assert.equal(cockpit.includes("sem URL`"), false);
  assert.match(cockpit, /products-grid is-production/);
  assert.match(cockpit, /products-grid is-roadmap/);
  assert.match(cockpit, /Pilotos &amp; Roadmap/);

  const css = read("app/globals.css");
  assert.match(css, /\.products-grid\.is-production\s*\{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(css, /\.products-grid\.is-roadmap\s*\{\s*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
  assert.match(css, /\.product-metrics-row \.pill\s*\{\s*white-space: nowrap;/);
});

function createInvoicesD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE clients (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, contact_name TEXT, email TEXT, phone TEXT,
      document TEXT, product_slug TEXT NOT NULL, plan_name TEXT NOT NULL DEFAULT 'Pro',
      mrr_cents INTEGER NOT NULL DEFAULT 0, billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      billing_day INTEGER NOT NULL DEFAULT 10, status TEXT NOT NULL DEFAULT 'active',
      contract_status TEXT NOT NULL DEFAULT 'pending', license_id TEXT, notes TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE invoices (
      id TEXT PRIMARY KEY, client_id TEXT NOT NULL, reference_month TEXT NOT NULL,
      description TEXT NOT NULL, amount_cents INTEGER NOT NULL, due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', paid_at TEXT, pix_payload TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
  `);
  return wrapSqlite(sqlite);
}

test("4. DELETE de cobrança Pix: remove a linha (inclusive órfã) e os KPIs são recalculados", async () => {
  const db = createInvoicesD1();
  const now = "2026-12-18T12:00:00.000Z";
  db.sqlite
    .prepare("INSERT INTO clients (id, name, product_slug, mrr_cents, created_at, updated_at) VALUES ('cli-1', 'Cliente Real', 'gumo-flow', 29700, ?, ?)")
    .run(now, now);
  const insertInv = db.sqlite.prepare(
    "INSERT INTO invoices (id, client_id, reference_month, description, amount_cents, due_date, status, created_at, updated_at) VALUES (?, ?, '2026-12', 'Mensalidade', ?, '2026-12-28', 'pending', ?, ?)"
  );
  insertInv.run("inv-real", "cli-1", 29700, now, now);
  insertInv.run("inv-orfa", "cli-removido", 100, now, now);

  const before = await listInvoices(db);
  assert.equal(before.allInvoices.length, 2);
  const kpisBefore = computeClientsFinanceKpis([], before.allInvoices, []);

  assert.equal(await deleteInvoice(db, "inv-orfa"), true);
  assert.equal(await deleteInvoice(db, "inv-orfa"), false);
  assert.equal(await deleteInvoice(db, ""), false);

  const after = await listInvoices(db);
  assert.deepEqual(after.allInvoices.map((i) => i.id), ["inv-real"]);
  const kpisAfter = computeClientsFinanceKpis([], after.allInvoices, []);
  assert.equal(kpisBefore.pendingCents - kpisAfter.pendingCents, 100);
});

test("5. Rota DELETE /api/invoices/[id] autenticada e botão Excluir com confirmação em /clientes", () => {
  const route = read("app/api/invoices/[id]/route.js");
  assert.match(route, /export async function DELETE\(_request, \{ params \}\)/);
  const deleteBlock = route.slice(route.indexOf("export async function DELETE"));
  assert.match(deleteBlock, /const user = await getUser\(\);\s*if \(!user\)/);
  assert.match(deleteBlock, /status: 401/);
  assert.match(deleteBlock, /deleteInvoice\(db, id\)/);
  assert.match(deleteBlock, /status: 404/);
  assert.match(deleteBlock, /kpis/);

  const ui = read("components/clients-client.js");
  assert.match(ui, /const handleDeleteInvoice = async/);
  // v1.3.0: confirmação no modal v2.7 (components/confirm-dialog.js), sem window.confirm.
  assert.match(ui, /confirmAction\(\{ title: "Excluir a cobrança Pix\?"/);
  assert.equal(ui.includes("window.confirm"), false);
  assert.match(ui, /fetch\(`\/api\/invoices\/\$\{inv\.id\}`, \{ method: "DELETE" \}\)/);
  assert.match(ui, /setInvoices\(\(prev\) => prev\.filter/);
  assert.match(ui, /if \(data\?\.kpis\) setKpis\(data\.kpis\)/);
  assert.equal(ui.includes("dangerouslySetInnerHTML"), false);
});

test("6. Copy sem jargões internos e sem nomes legados na UI", () => {
  const forbidden = [
    ["components/cockpit-client.js", "Soma real de infra_costs"],
    ["components/cockpit-client.js", "Soma real de clientes ativos"],
    ["components/clients-client.js", "Ed25519 da Onda 2"],
    ["components/clients-client.js", "app_meta.pix_config"],
    ["components/clients-client.js", "Gumô Lances"],
    ["components/licenses-client.js", "emitidas no total no D1"],
    ["components/licenses-client.js", "na tabela app_meta"],
    ["lib/assets-engine.js", "Assistente & Agentes"],
    ["components/content-client.js", "prontos para o Muse"],
    ["components/cortex-client.js", "Córtex de Ideias ("],
    ["components/cortex-client.js", "Ideias no Córtex"],
  ];
  for (const [rel, text] of forbidden) {
    assert.equal(read(rel).includes(text), false, `"${text}" ainda em ${rel}`);
  }
  assert.match(read("components/cockpit-client.js"), /Custos mensais \+ anuais ÷ 12/);
  assert.match(read("components/cockpit-client.js"), /Clientes ativos \(mensal \+ anual ÷ 12\)/);
  assert.match(read("components/cortex-client.js"), /Banco de Ideias \(\{ideas\.length\}\)/);
  assert.match(read("components/cortex-client.js"), /<span>Total de Ideias<\/span>/);

  // Nenhum produto de licença exibe "Gumô Lances"; o slug legado não aparece na emissão
  assert.equal(LICENSE_PRODUCTS.some((p) => p.name === "Gumô Lances"), false);
  assert.equal(ISSUABLE_LICENSE_PRODUCTS.some((p) => p.slug === "gumo-lances"), false);
  assert.ok(LICENSE_PRODUCTS.some((p) => p.slug === "gumo-lances"), "slug legado mantido para verificar chaves LANC");

  // Fontes continuam via <link> e rota /cortex intacta
  assert.equal(/from "next\/font/.test(read("app/layout.js")), false);
  assert.match(read("app/layout.js"), /rel="stylesheet"/);
  assert.match(read("lib/navigation.js"), /href: "\/cortex"/);
});
