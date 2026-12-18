import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  CATALOG_PRODUCT_BID,
  CATALOG_PRODUCT_DOCS,
  CATALOG_PRODUCT_IA,
  CATALOG_REVISION,
  findCatalogMatch,
  syncProductCatalog,
} from "../lib/catalog.js";
import { calculateProductHealthSummary } from "../lib/metrics.js";
import { syncDetectedVersions } from "../lib/monitor.js";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

function createCatalogD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE products (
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

  return { sqlite, prepare: (sql) => makeStatement(sql) };
}

function insertLegacy(db, row) {
  db.sqlite
    .prepare(
      `INSERT INTO products (id, slug, name, version, status, prod_url, repo, health_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(row.id, row.slug, row.name, row.version, row.status, row.prod_url, row.repo, row.health_url);
}

test("1. Catálogo: corrige banco legado (Lances -> Bid, Córtex -> Gumô IA, Docs incluído) sem duplicar", async () => {
  const db = createCatalogD1();
  insertLegacy(db, {
    id: "prod-gumo-lances",
    slug: "gumo-lances",
    name: "Gumô Lances",
    version: "v0.4.0",
    status: "desenvolvimento",
    prod_url: "",
    repo: "mooyadev/gumo-lances",
    health_url: "",
  });
  insertLegacy(db, {
    id: "prod-gumo-cortex",
    slug: "gumo-cortex",
    name: "Gumô Córtex",
    version: "v0.2.0",
    status: "piloto",
    prod_url: "",
    repo: "mooyadev/gumo-cortex",
    health_url: "",
  });

  const first = await syncProductCatalog(db);
  assert.equal(first.applied, true);

  const bid = db.sqlite.prepare("SELECT * FROM products WHERE id = 'prod-gumo-lances'").get();
  assert.equal(bid.name, "Gumô Bid");
  assert.equal(bid.slug, "gumo-bid");
  assert.equal(bid.version, "v4.3.0");
  assert.equal(bid.status, "producao");
  assert.equal(bid.repo, "mooyadev/gumo-lances-web");
  assert.equal(bid.prod_url, "https://bid.gumovibetech.com.br");
  assert.equal(bid.health_url, "https://bid.gumovibetech.com.br/api/health");

  const docs = db.sqlite.prepare("SELECT * FROM products WHERE id = 'prod-gumo-docs'").get();
  assert.equal(docs.name, "Gumô Docs");
  assert.equal(docs.repo, "mooyadev/gumo-docs");
  assert.equal(docs.version, "v1.0.0");
  assert.equal(docs.health_url, "https://docs.gumovibetech.com.br");

  const ia = db.sqlite.prepare("SELECT * FROM products WHERE id = 'prod-gumo-cortex'").get();
  assert.equal(ia.name, "Gumô IA");
  assert.equal(ia.repo, "");
  assert.equal(
    db.sqlite.prepare("SELECT COUNT(*) AS n FROM products WHERE repo = 'mooyadev/gumo-cortex'").get().n,
    0
  );

  // Idempotente: segunda execução não reaplica nem duplica
  const second = await syncProductCatalog(db);
  assert.equal(second.applied, false);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM products").get().n, 3);
  assert.equal(
    db.sqlite.prepare("SELECT value FROM app_meta WHERE key = 'catalog_revision'").get().value,
    String(CATALOG_REVISION)
  );
});

test("2. Catálogo: reaproveita produto criado manualmente pela URL e respeita slug UNIQUE", async () => {
  const db = createCatalogD1();
  insertLegacy(db, {
    id: "prod-manual-docs",
    slug: "docs",
    name: "Docs",
    version: "v0.9.0",
    status: "producao",
    prod_url: "https://docs.gumovibetech.com.br/",
    repo: "",
    health_url: "",
  });
  insertLegacy(db, {
    id: "prod-outro",
    slug: "gumo-bid",
    name: "Outro produto com slug gumo-bid",
    version: "v0.1.0",
    status: "planejado",
    prod_url: "",
    repo: "",
    health_url: "",
  });

  assert.equal(
    findCatalogMatch(db.sqlite.prepare("SELECT * FROM products").all(), {
      ids: [],
      slugs: [],
      repos: [],
      urlHosts: ["docs.gumovibetech.com.br"],
    })?.id,
    "prod-manual-docs"
  );

  await syncProductCatalog(db);

  // Docs manual atualizado (não duplicado)
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM products WHERE name = 'Gumô Docs'").get().n, 1);
  const docs = db.sqlite.prepare("SELECT * FROM products WHERE id = 'prod-manual-docs'").get();
  assert.equal(docs.health_url, CATALOG_PRODUCT_DOCS.health_url);

  // O slug gumo-bid já existia: a linha "prod-outro" é reconhecida como o Bid e corrigida
  const bid = db.sqlite.prepare("SELECT * FROM products WHERE name = 'Gumô Bid'").all();
  assert.equal(bid.length, 1);
  assert.equal(bid[0].health_url, CATALOG_PRODUCT_BID.health_url);

  // Gumô IA inserido do zero sem referência ao repo arquivado
  const ia = db.sqlite.prepare("SELECT * FROM products WHERE id = ?").get(CATALOG_PRODUCT_IA.id);
  assert.equal(ia.repo, "");
});

test("3. Cron 24h sincroniza Docs no catálogo mesmo com barra final divergente na health_url", async () => {
  const db = createCatalogD1();
  await syncProductCatalog(db);
  await syncDetectedVersions(db, [
    {
      url: "https://docs.gumovibetech.com.br/",
      http_status: 200,
      latency_ms: 120,
      checked_at: "2026-12-18T10:00:00.000Z",
      version: null,
    },
  ]);
  const docs = db.sqlite.prepare("SELECT * FROM products WHERE id = 'prod-gumo-docs'").get();
  assert.equal(docs.last_http_status, 200);
});

test("4. KPI Saúde dos Produtos: fração só com monitoráveis (4/4) e planejados como detalhe", () => {
  const health = calculateProductHealthSummary([
    { status: "producao", health_url: "https://flow.gumovibetech.com.br/api/health", last_http_status: 200 },
    { status: "producao", health_url: "https://gumovibetech.com.br/api/health", last_http_status: 200 },
    { status: "producao", health_url: "https://bid.gumovibetech.com.br/api/health", last_http_status: 200 },
    { status: "producao", health_url: "https://docs.gumovibetech.com.br", last_http_status: 200 },
    { status: "piloto", health_url: "", last_http_status: null },
    { status: "planejado", health_url: "", last_http_status: null },
    { status: "planejado", health_url: "", last_http_status: null },
  ]);
  assert.equal(`${health.onlineCount}/${health.monitoredCount}`, "4/4");
  assert.equal(health.plannedCount, 2);
  assert.equal(health.uncheckedCount, 0);
  assert.equal(health.unmonitoredCount, 3);
});

test("5. Marca e navegação: wordmark oficial, sem selo HQ, Pilotos & Radar e ação única de uptime", () => {
  const brand = read("components/brand-marks.js");
  for (const d of [
    "M 0 45.50 A 45.50 45.50 0 0 1 45.50 0 L 45.50 18.50 A 27.00 27.00 0 0 0 18.50 45.50 Z",
    "M 100 0 A 45.50 45.50 0 0 1 54.50 45.50 L 54.50 27.00 A 27.00 27.00 0 0 0 81.50 0 Z",
    "M 0 54.50 A 45.50 45.50 0 0 1 45.50 100 L 27.00 100 A 27.00 27.00 0 0 0 0 73.00 Z",
    "M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z",
  ]) {
    assert.ok(brand.includes(d), `path 04A ausente: ${d}`);
  }
  // v1.3.0: wordmark vetorial (paths do "Gumô" como Flow/Bid) com circunflexo #7C3AED.
  assert.match(brand, /brand-wordmark-circ/);
  assert.match(brand, /GUMO_WORDMARK_GLYPHS/);
  assert.match(brand, /accent = "#7C3AED"/);
  assert.equal(/brand-hq-badge|showBadge/.test(brand), false);

  const css = read("app/globals.css");
  assert.match(css, /\.brand-wordmark-gumo\s*\{\s*font-weight:\s*700;/);
  assert.match(css, /\.brand-wordmark-nucleo\s*\{\s*font-weight:\s*400;/);
  assert.match(css, /\(hover: none\), \(pointer: coarse\)/);

  for (const rel of ["components/app-shell.js", "app/login/page.js"]) {
    assert.equal(read(rel).includes("showBadge"), false, `selo HQ ainda em ${rel}`);
  }

  const nav = read("lib/navigation.js");
  assert.match(nav, /href: "\/cortex",\s*label: "Pilotos & Radar"/);
  assert.equal(nav.includes("Córtex & Pilotos"), false);

  const cockpit = read("components/cockpit-client.js");
  assert.equal(cockpit.includes("Atualizar checks"), false);
  assert.equal((cockpit.match(/onClick=\{\(\) => handleCheckUptime\(\)\}/g) || []).length, 1);

  for (const rel of ["components/brand-marks.js", "components/app-shell.js", "lib/catalog.js"]) {
    assert.equal(read(rel).includes("dangerouslySetInnerHTML"), false);
  }
  assert.equal(/\bPRAGMA\s+/i.test(read("lib/catalog.js")), false);
});
