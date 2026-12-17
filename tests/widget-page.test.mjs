import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { MONITOR_SCHEMA_STATEMENTS, resolveWidgetAccess, runMonitorCycle } from "../lib/monitor.js";
import {
  WIDGET_REFRESH_SECONDS,
  buildWidgetViewModel,
  formatWidgetTime,
} from "../lib/widget-view.js";

const repoRoot = new URL("..", import.meta.url).pathname;
const read = (rel) => readFileSync(join(repoRoot, rel), "utf8");
const WIDGET_TOKEN = "wgt_visual_7c3aed_09090f";

function createDb() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE products (id TEXT PRIMARY KEY, version TEXT, health_url TEXT, last_http_status INTEGER, last_latency_ms INTEGER, last_checked_at TEXT);
    CREATE TABLE clients (id TEXT PRIMARY KEY, status TEXT, mrr_cents INTEGER, billing_cycle TEXT);
    CREATE TABLE ai_telemetry_snapshots (id TEXT PRIMARY KEY, product_id TEXT, tenant_name TEXT, month_key TEXT, messages_used INTEGER, messages_limit INTEGER, captured_at TEXT);
  `);
  for (const sql of MONITOR_SCHEMA_STATEMENTS) sqlite.exec(sql);
  const stmt = (sql, params = []) => ({
    bind: (...args) => stmt(sql, args),
    first: async () => sqlite.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
    run: async () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...params).changes ?? 0) } }),
  });
  return { sqlite, prepare: (sql) => stmt(sql) };
}

async function fakeFetch(url) {
  if (url.startsWith("https://bid.")) return new Response("erro", { status: 503 });
  if (url.startsWith("https://docs.")) return new Response("<html></html>", { status: 200 });
  return new Response(JSON.stringify({ version: "1.2.1" }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

test("1. /widget valida ?token= em tempo constante e não toca no D1 sem token válido", async () => {
  let dbCalls = 0;
  const getDb = async () => {
    dbCalls += 1;
    return createDb();
  };

  for (const token of ["", "errado", WIDGET_TOKEN.slice(0, -1), `${WIDGET_TOKEN}x`, undefined, null]) {
    const res = await resolveWidgetAccess({ token, widgetToken: WIDGET_TOKEN, getDb });
    assert.equal(res.authorized, false, `token ${String(token)} deve ser recusado`);
    assert.equal(res.payload, null);
  }

  // Fail-closed: sem WIDGET_TOKEN configurado nada é liberado
  assert.equal((await resolveWidgetAccess({ token: "", widgetToken: "", getDb })).authorized, false);
  assert.equal((await resolveWidgetAccess({ token: "x", widgetToken: undefined, getDb })).authorized, false);
  assert.equal(dbCalls, 0, "D1 só pode ser consultado após token válido");

  const db = createDb();
  db.sqlite.prepare("INSERT INTO clients VALUES ('c1', 'active', 49900, 'monthly')").run();
  await runMonitorCycle({ db, env: {}, fetchImpl: fakeFetch, now: new Date("2026-12-17T20:16:00Z") });

  const ok = await resolveWidgetAccess({ token: WIDGET_TOKEN, widgetToken: WIDGET_TOKEN, getDb: async () => db });
  assert.equal(ok.authorized, true);
  assert.equal(ok.payload.online_count, 3);
  assert.equal(ok.payload.services.bid.status, "down");
  assert.equal(ok.payload.mrr_brl, 499);

  // Mesmo código de comparação do endpoint JSON (isValidSecretToken → timingSafeEqualStrings)
  const monitorSrc = read("lib/monitor.js");
  assert.match(monitorSrc, /resolveWidgetAccess[\s\S]*?isValidSecretToken\(/);

  // D1 indisponível: autorizado, mas sem dados e sem quebrar
  const noDb = await resolveWidgetAccess({ token: WIDGET_TOKEN, widgetToken: WIDGET_TOKEN, getDb: async () => null });
  assert.equal(noDb.authorized, true);
  assert.equal(noDb.payload, null);
});

test("2. view-model do widget: pill geral, horário America/Cuiaba, grid 2x2 e rodapé", () => {
  // Cuiabá = UTC-4
  assert.equal(formatWidgetTime("2026-12-17T20:16:00Z"), "16:16");
  assert.equal(formatWidgetTime("2026-12-18T02:05:00Z"), "22:05");
  assert.equal(formatWidgetTime(null), "--:--");
  assert.equal(WIDGET_REFRESH_SECONDS, 300);

  const up = buildWidgetViewModel({
    overall: "up",
    online_count: 4,
    total_count: 4,
    uptime_24h_pct: 99.5,
    mrr_brl: 1599.9,
    ai_usage_pct: 42,
    checked_at: "2026-12-17T12:00:00Z",
    services: {
      docs: { name: "Docs", status: "up", latency_ms: 90, version: null },
      site: { name: "Site", status: "up", latency_ms: 210, version: "v2.7.1" },
      bid: { name: "Bid", status: "up", latency_ms: 150, version: "v0.9.0" },
      flow: { name: "Flow", status: "up", latency_ms: 300, version: "v1.6.0" },
    },
  });
  assert.equal(up.overallLabel, "4/4 Online");
  assert.equal(up.overallTone, "success");
  assert.equal(up.checkedTime, "08:00");
  assert.deepEqual(up.services.map((s) => s.id), ["site", "flow", "bid", "docs"]);
  assert.deepEqual(up.services[0], {
    id: "site",
    name: "Site",
    status: "up",
    tone: "success",
    version: "v2.7.1",
    latency: "210 ms",
  });
  assert.equal(up.services[3].version, "—");
  assert.equal(up.footer.mrr.replace(/\s/g, " "), "R$ 1.599,90");
  assert.equal(up.footer.ai, "42%");
  assert.equal(up.footer.uptime, "99,5%");

  const degraded = buildWidgetViewModel({ overall: "degraded", online_count: 4, total_count: 4, services: {} });
  assert.equal(degraded.overallTone, "warning");
  const down = buildWidgetViewModel({
    overall: "down",
    online_count: 3,
    total_count: 4,
    services: { bid: { status: "down", latency_ms: 8000 } },
  });
  assert.equal(down.overallTone, "danger");
  assert.equal(down.overallLabel, "3/4 Online");
  assert.equal(down.services[2].latency, "—");

  const empty = buildWidgetViewModel(null);
  assert.equal(empty.overallLabel, "Sem dados");
  assert.equal(empty.footer.ai, "—");
  assert.equal(empty.services.length, 4);
});

test("3. rota app/widget/page.js: pública por token, full-bleed, sem vazamento e sem cache no SW", () => {
  const pagePath = "app/widget/page.js";
  assert.equal(existsSync(join(repoRoot, pagePath)), true);
  // Fora do grupo (app): não herda sidebar/navbar nem requireUser()
  assert.equal(existsSync(join(repoRoot, "app/(app)/widget")), false);
  const page = read(pagePath);

  assert.match(page, /export const dynamic = "force-dynamic";/);
  assert.equal(page.includes("dangerouslySetInnerHTML"), false);
  assert.equal(/requireUser|getUser/.test(page), false);
  assert.match(page, /resolveWidgetAccess\(/);
  assert.match(page, /widgetToken: env\.WIDGET_TOKEN/);
  assert.match(page, /getDb: getReadyDb/);

  // Bloqueado: apenas o card discreto, retornado antes de montar qualquer dado
  const lockedIdx = page.indexOf("Acesso restrito — token inválido");
  const viewIdx = page.indexOf("buildWidgetViewModel(access.payload)");
  assert.ok(lockedIdx > 0 && viewIdx > lockedIdx);
  const lockedBlock = page.slice(page.indexOf("if (!access.authorized)"), viewIdx);
  assert.equal(/view\.|payload|mrr|services/.test(lockedBlock.replace("access.authorized", "")), false);

  // Layout do widget
  assert.match(page, /<Symbol04A /);
  assert.match(page, /Gumô Núcleo/);
  assert.match(page, /httpEquiv="refresh"/);
  assert.match(page, /https:\/\/nucleo\.gumovibetech\.com\.br/);
  assert.match(page, /referrer: "no-referrer"/);
  assert.match(page, /MRR/);
  assert.match(page, /Gumô IA/);
  assert.match(page, /Uptime 24h/);

  // Símbolo 04A com os 4 paths exatos e L em #7C3AED
  const marks = read("components/brand-marks.js");
  for (const d of [
    "M 0 45.50 A 45.50 45.50 0 0 1 45.50 0 L 45.50 18.50 A 27.00 27.00 0 0 0 18.50 45.50 Z",
    "M 100 0 A 45.50 45.50 0 0 1 54.50 45.50 L 54.50 27.00 A 27.00 27.00 0 0 0 81.50 0 Z",
    "M 0 54.50 A 45.50 45.50 0 0 1 45.50 100 L 27.00 100 A 27.00 27.00 0 0 0 0 73.00 Z",
    "M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z",
  ]) {
    assert.ok(marks.includes(d));
  }
  assert.match(marks, /accent = "#7C3AED"/);

  // CSS full-bleed sem scroll, Paleta H2 Dark fixa
  const css = read("app/globals.css");
  const gwRoot = css.slice(css.indexOf(".gw-root {"), css.indexOf("}", css.indexOf(".gw-root {")));
  // Compacto no topo (AnyWidget abre ~800px): nada de tela cheia/esticada
  assert.equal(/position: fixed|100dvh|100vh|inset: 0/.test(gwRoot), false);
  assert.match(gwRoot, /height: auto/);
  assert.match(gwRoot, /overflow: hidden/);
  assert.match(gwRoot, /background: #09090F/);
  assert.match(css, /body:has\(\.gw-root\) \{\s*background: #09090F;\s*overflow: hidden;/);
  const gwGrid = css.slice(css.indexOf(".gw-grid {"), css.indexOf("}", css.indexOf(".gw-grid {")));
  assert.equal(gwGrid.includes("flex: 1"), false);
  assert.match(gwGrid, /grid-template-rows: auto auto/);
  assert.match(css, /\.gw-card \{[\s\S]*?padding: 7px 10px/);
  assert.match(css, /\.gw-card \{[\s\S]*?background: #12131F/);
  assert.match(css, /border: 1px solid #232436/);

  // Nenhum middleware exige sessão para /widget
  for (const mw of ["middleware.js", "middleware.ts", "middleware.mjs"]) {
    if (existsSync(join(repoRoot, mw))) {
      assert.match(read(mw), /\/widget/, `${mw} precisa liberar /widget`);
    }
  }

  // Service Worker nunca intercepta/cacheia /widget
  const sw = read("public/sw.js");
  const fnSrc = sw.slice(sw.indexOf("function isBypassedPath"), sw.indexOf("function isStaticCacheableAsset"));
  const isBypassedPath = new Function(`${fnSrc}; return isBypassedPath;`)();
  assert.equal(isBypassedPath("/widget"), true);
  assert.equal(isBypassedPath("/widget/"), true);
  assert.equal(isBypassedPath("/api/widget/status"), true);
  assert.equal(isBypassedPath("/"), false);
});

test("4. atalho em /infra e versão 1.2.1 sincronizada", () => {
  const panel = read("components/monitor-panel.js");
  assert.match(panel, /https:\/\/nucleo\.gumovibetech\.com\.br\/widget\?token=SEU_WIDGET_TOKEN/);
  assert.match(panel, /https:\/\/nucleo\.gumovibetech\.com\.br\/api\/widget\/status\?token=SEU_WIDGET_TOKEN/);
  assert.match(panel, /Web Widget/);

  const pkg = JSON.parse(read("package.json"));
  const manifest = JSON.parse(read("gumo.manifest.json"));
  assert.equal(pkg.version, "1.2.1");
  assert.equal(manifest.version, "1.2.1");
  assert.match(read("lib/health.js"), /cachedVersion = "1\.2\.1"/);
  assert.match(read("docs/CHANGELOG.md"), /## \[1\.2\.1\]/);
});
