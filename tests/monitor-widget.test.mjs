import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  ALERT_COOLDOWN_MS,
  DAILY_SUMMARY_ROW_ID,
  MONITOR_SCHEMA_STATEMENTS,
  MONITOR_SERVICES,
  buildWidgetPayload,
  classifyCheck,
  decideAlert,
  getMonitorSnapshot,
  handleMonitorCronRequest,
  handleWidgetStatusRequest,
  isValidSecretToken,
  runMonitorCycle,
  sendTestNotification,
  shouldSendDailySummary,
} from "../lib/monitor.js";
import { buildNtfyRequest, encodeHeaderValue, sendNtfy } from "../lib/notify-mobile.js";

const repoRoot = new URL("..", import.meta.url).pathname;
const NTFY_URL = "https://ntfy.sh/gumo-nucleo-teste";
const ENV = { NTFY_TOPIC_URL: NTFY_URL, NTFY_TOKEN: "tk_ntfy_secreto" };

function createMonitorD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE products (
      id TEXT PRIMARY KEY, slug TEXT, name TEXT, version TEXT NOT NULL DEFAULT 'v0.1.0',
      health_url TEXT NOT NULL DEFAULT '', last_http_status INTEGER, last_latency_ms INTEGER,
      last_checked_at TEXT
    );
    CREATE TABLE clients (
      id TEXT PRIMARY KEY, status TEXT, mrr_cents INTEGER, billing_cycle TEXT
    );
    CREATE TABLE ai_telemetry_snapshots (
      id TEXT PRIMARY KEY, product_id TEXT, tenant_name TEXT, month_key TEXT,
      messages_used INTEGER, messages_limit INTEGER, captured_at TEXT
    );
  `);
  for (const sql of MONITOR_SCHEMA_STATEMENTS) sqlite.exec(sql);
  // Idempotência: rodar a migração v7 duas vezes não pode falhar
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

  return {
    sqlite,
    prepare(sql) {
      return makeStatement(sql);
    },
  };
}

/**
 * fetch mockado: serviços respondem conforme `state[serviceId]` e chamadas ntfy são gravadas.
 */
function createFetchMock(state = {}) {
  const ntfyCalls = [];
  const emailCalls = [];
  const byUrl = Object.fromEntries(MONITOR_SERVICES.map((s) => [s.url, s.id]));
  const versions = { site: "2.7.1", flow: "1.6.0", bid: "0.9.0" };

  async function fetchImpl(url, init = {}) {
    if (url === NTFY_URL) {
      ntfyCalls.push({ url, init });
      return new Response("{}", { status: 200 });
    }
    if (url === "https://api.resend.com/emails") {
      emailCalls.push({ url, init });
      return new Response("{}", { status: 200 });
    }
    const id = byUrl[url];
    const mode = state[id] || "up";
    if (mode === "timeout") {
      const err = new Error("The operation was aborted due to timeout");
      err.name = "TimeoutError";
      throw err;
    }
    if (mode === "500") return new Response("erro", { status: 500 });
    if (id === "docs") {
      return new Response("<html>docs</html>", { status: 200, headers: { "content-type": "text/html" } });
    }
    return new Response(JSON.stringify({ status: "ok", version: versions[id] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }

  return { fetchImpl, ntfyCalls, emailCalls };
}

const at = (iso) => new Date(iso);

test("1. classifica up/degraded/down e decide transições up → down → up", async () => {
  assert.equal(classifyCheck({ httpStatus: 200, latencyMs: 120 }), "up");
  assert.equal(classifyCheck({ httpStatus: 200, latencyMs: 2500 }), "degraded");
  assert.equal(classifyCheck({ httpStatus: 503, latencyMs: 80 }), "down");
  assert.equal(classifyCheck({ httpStatus: null, latencyMs: 8000 }), "down");

  const db = createMonitorD1();
  const state = {};
  const mock = createFetchMock(state);

  // Ciclo 1 (10:00 UTC = 06:00 AMT, antes do resumo): tudo online, sem alertas
  const r1 = await runMonitorCycle({ db, env: ENV, fetchImpl: mock.fetchImpl, now: at("2026-12-17T10:00:00Z") });
  assert.equal(r1.online_count, 4);
  assert.equal(r1.notifications.length, 0);
  assert.equal(mock.ntfyCalls.length, 0);
  assert.equal(r1.checks.find((c) => c.service_id === "site").version, "v2.7.1");
  assert.equal(r1.checks.find((c) => c.service_id === "docs").version, null);

  // Ciclo 2: Flow cai (HTTP 500) → alerta imediato urgente + e-mail crítico quando Resend configurado
  state.flow = "500";
  const envWithEmail = { ...ENV, RESEND_API_KEY: "re_teste" };
  const r2 = await runMonitorCycle({ db, env: envWithEmail, fetchImpl: mock.fetchImpl, now: at("2026-12-17T10:15:00Z") });
  assert.equal(r2.online_count, 3);
  assert.equal(r2.notifications.length, 1);
  assert.equal(r2.notifications[0].type, "down");
  assert.equal(r2.notifications[0].service_id, "flow");
  assert.equal(mock.ntfyCalls.length, 1);
  assert.equal(mock.ntfyCalls[0].init.headers.Priority, "urgent");
  assert.equal(mock.emailCalls.length, 1);
  const emailBody = JSON.parse(mock.emailCalls[0].init.body);
  assert.deepEqual(emailBody.to, ["gustavo@gumovibetech.com.br"]);

  // Ciclo 3: Flow volta → "Flow voltou ao ar"
  state.flow = "up";
  const r3 = await runMonitorCycle({ db, env: ENV, fetchImpl: mock.fetchImpl, now: at("2026-12-17T10:30:00Z") });
  assert.equal(r3.notifications.length, 1);
  assert.equal(r3.notifications[0].type, "recovery");
  assert.equal(r3.notifications[0].title, "Flow voltou ao ar");
  assert.equal(mock.ntfyCalls.length, 2);

  // Persistência: 12 checks gravados e estado final up
  const count = db.sqlite.prepare("SELECT COUNT(*) AS n FROM monitor_checks").get().n;
  assert.equal(count, 12);
  const flowState = db.sqlite.prepare("SELECT last_status FROM monitor_alerts WHERE service_id = 'flow'").get();
  assert.equal(flowState.last_status, "up");

  // degraded → up não gera alerta (zero spam)
  assert.equal(decideAlert({ last_status: "degraded" }, "up"), null);
  assert.equal(decideAlert({ last_status: "up" }, "degraded"), null);
});

test("2. cooldown anti-spam de 60 min enquanto o serviço permanece fora", async () => {
  const db = createMonitorD1();
  const state = { bid: "timeout" };
  const mock = createFetchMock(state);
  const run = (iso) => runMonitorCycle({ db, env: ENV, fetchImpl: mock.fetchImpl, now: at(iso) });

  const first = await run("2026-12-17T09:00:00Z");
  assert.deepEqual(first.notifications.map((n) => n.type), ["down"]);
  assert.match(first.checks.find((c) => c.service_id === "bid").error_message, /Timeout \(8s\)/);

  // 15, 30 e 45 min depois: silêncio
  for (const iso of ["2026-12-17T09:15:00Z", "2026-12-17T09:30:00Z", "2026-12-17T09:45:00Z"]) {
    const r = await run(iso);
    assert.equal(r.notifications.length, 0, `sem alerta em ${iso}`);
  }

  // 60 min depois: lembrete de alta prioridade
  const reminder = await run("2026-12-17T10:00:00Z");
  assert.deepEqual(reminder.notifications.map((n) => n.type), ["down_reminder"]);
  assert.equal(mock.ntfyCalls.at(-1).init.headers.Priority, "high");
  assert.equal(mock.ntfyCalls.length, 2);

  // Regra pura
  const now = at("2026-12-17T12:00:00Z");
  const recent = new Date(now.getTime() - ALERT_COOLDOWN_MS + 60_000).toISOString();
  const old = new Date(now.getTime() - ALERT_COOLDOWN_MS).toISOString();
  assert.equal(decideAlert({ last_status: "down", last_alert_at: recent }, "down", now), null);
  assert.equal(decideAlert({ last_status: "down", last_alert_at: old }, "down", now), "down_reminder");
  assert.equal(decideAlert(undefined, "down", now), "down");
});

test("3. resumo diário enviado 1x por dia a partir das 08:00 AMT (12:00 UTC)", async () => {
  assert.equal(shouldSendDailySummary(null, at("2026-12-17T11:59:00Z")).send, false);
  assert.deepEqual(shouldSendDailySummary(null, at("2026-12-17T12:00:00Z")), {
    send: true,
    dateKey: "2026-12-17",
  });
  assert.equal(shouldSendDailySummary("2026-12-17", at("2026-12-17T23:00:00Z")).send, false);
  // 02:00 UTC do dia 18 ainda é 22:00 AMT do dia 17
  assert.equal(shouldSendDailySummary("2026-12-17", at("2026-12-18T02:00:00Z")).send, false);
  assert.equal(shouldSendDailySummary("2026-12-17", at("2026-12-18T12:15:00Z")).send, true);

  const db = createMonitorD1();
  db.sqlite
    .prepare("INSERT INTO ai_telemetry_snapshots VALUES ('a', 'prod-gumo-flow', 'Cliente A', '2026-12', 90, 200, '2026-12-17')")
    .run();
  db.sqlite
    .prepare("INSERT INTO ai_telemetry_snapshots VALUES ('b', 'prod-gumo-flow', 'Cliente B', '2026-12', 10, 200, '2026-12-17')")
    .run();
  const mock = createFetchMock({});
  const run = (iso) => runMonitorCycle({ db, env: ENV, fetchImpl: mock.fetchImpl, now: at(iso) });

  const before = await run("2026-12-17T11:45:00Z");
  assert.equal(before.daily_summary_sent, false);

  const summary = await run("2026-12-17T12:00:00Z");
  assert.equal(summary.daily_summary_sent, true);
  const n = summary.notifications.find((x) => x.type === "daily_summary");
  assert.ok(n);
  assert.match(n.title, /4\/4 online/);
  const body = mock.ntfyCalls.at(-1).init.body;
  assert.match(body, /Site · \d+ ms · v2\.7\.1/);
  assert.match(body, /Gumô IA: 25% da cota mensal/);

  for (const iso of ["2026-12-17T12:15:00Z", "2026-12-17T18:00:00Z", "2026-12-18T03:00:00Z"]) {
    const r = await run(iso);
    assert.equal(r.daily_summary_sent, false, `sem resumo duplicado em ${iso}`);
  }

  const nextDay = await run("2026-12-18T12:00:00Z");
  assert.equal(nextDay.daily_summary_sent, true);
  const row = db.sqlite
    .prepare("SELECT last_daily_summary_date FROM monitor_alerts WHERE service_id = ?")
    .get(DAILY_SUMMARY_ROW_ID);
  assert.equal(row.last_daily_summary_date, "2026-12-18");
});

test("4. payload ntfy mockado: headers Title/Priority/Tags/Click/Authorization e falha graciosa", async () => {
  const req = buildNtfyRequest(ENV, {
    title: "Resumo diário Gumô · 4/4 online",
    message: "Flow está online novamente.",
    priority: "default",
    tags: ["white_check_mark"],
  });
  assert.equal(req.url, NTFY_URL);
  assert.equal(req.init.method, "POST");
  assert.equal(req.init.headers.Priority, "default");
  assert.equal(req.init.headers.Tags, "white_check_mark");
  assert.equal(req.init.headers.Click, "https://nucleo.gumovibetech.com.br");
  assert.equal(req.init.headers.Authorization, "Bearer tk_ntfy_secreto");
  assert.equal(req.init.body, "Flow está online novamente.");
  // Título UTF-8 codificado em RFC 2047 (headers precisam ser ByteString)
  assert.match(req.init.headers.Title, /^=\?UTF-8\?B\?.+\?=$/);
  const decoded = new TextDecoder().decode(
    Uint8Array.from(atob(req.init.headers.Title.slice(10, -2)), (c) => c.charCodeAt(0))
  );
  assert.equal(decoded, "Resumo diário Gumô · 4/4 online");
  assert.equal(encodeHeaderValue("Gumo Nucleo"), "Gumo Nucleo");
  // Headers válidos para fetch real
  assert.doesNotThrow(() => new Headers(req.init.headers));

  // Sem NTFY_TOKEN não envia Authorization
  const noToken = buildNtfyRequest({ NTFY_TOPIC_URL: NTFY_URL }, { title: "x", message: "y" });
  assert.equal("Authorization" in noToken.init.headers, false);

  // Sem NTFY_TOPIC_URL: aviso claro, sem lançar exceção e sem chamar fetch
  let called = false;
  const res = await sendNtfy({}, { title: "x", message: "y" }, { fetchImpl: async () => { called = true; } });
  assert.equal(res.ok, false);
  assert.equal(res.configured, false);
  assert.match(res.error, /NTFY_TOPIC_URL não configurado/);
  assert.equal(called, false);

  // URL insegura (http) também é recusada
  const insecure = await sendNtfy({ NTFY_TOPIC_URL: "http://ntfy.sh/x" }, { title: "x" });
  assert.equal(insecure.configured, false);

  // Notificação de teste do painel
  const mock = createFetchMock({});
  const test1 = await sendTestNotification(ENV, { fetchImpl: mock.fetchImpl, now: at("2026-12-17T15:30:00Z") });
  assert.equal(test1.ok, true);
  assert.equal(mock.ntfyCalls.length, 1);
  assert.match(mock.ntfyCalls[0].init.body, /11:30 AMT/);
  const test2 = await sendTestNotification({}, { fetchImpl: mock.fetchImpl });
  assert.equal(test2.ok, false);
  assert.equal(test2.ntfy.configured, false);
});

test("5. /api/widget/status: autenticação constant-time (401 sem token / 200 com token)", async () => {
  const db = createMonitorD1();
  const mock = createFetchMock({});
  await runMonitorCycle({ db, env: ENV, fetchImpl: mock.fetchImpl, now: at("2026-12-17T10:00:00Z") });
  const widgetToken = "wgt_9f3c2a7d1e8b4c6f";
  const base = "https://nucleo.gumovibetech.com.br/api/widget/status";
  const now = at("2026-12-17T10:05:00Z");

  const noToken = await handleWidgetStatusRequest(new Request(base), { db, widgetToken, now });
  assert.equal(noToken.status, 401);
  assert.equal("services" in noToken.body, false);

  const wrong = await handleWidgetStatusRequest(new Request(`${base}?token=errado`), { db, widgetToken, now });
  assert.equal(wrong.status, 401);

  const prefix = await handleWidgetStatusRequest(new Request(`${base}?token=wgt_9f3c`), { db, widgetToken, now });
  assert.equal(prefix.status, 401);

  // Fail-closed: WIDGET_TOKEN não configurado recusa até token vazio
  const notConfigured = await handleWidgetStatusRequest(new Request(`${base}?token=`), { db, widgetToken: "", now });
  assert.equal(notConfigured.status, 401);

  const viaQuery = await handleWidgetStatusRequest(new Request(`${base}?token=${widgetToken}`), { db, widgetToken, now });
  assert.equal(viaQuery.status, 200);

  const viaBearer = await handleWidgetStatusRequest(
    new Request(base, { headers: { Authorization: `Bearer ${widgetToken}` } }),
    { db, widgetToken, now }
  );
  assert.equal(viaBearer.status, 200);

  assert.equal(await isValidSecretToken(widgetToken, widgetToken), true);
  assert.equal(await isValidSecretToken(`${widgetToken}x`, widgetToken), false);
  assert.equal(await isValidSecretToken("", ""), false);

  // A implementação usa comparação constant-time (SHA-256 + XOR) — nunca === direto
  const src = readFileSync(join(repoRoot, "lib/monitor.js"), "utf8");
  assert.match(src, /timingSafeEqualStrings\(cleanProvided, cleanExpected\)/);

  // Cron interno também exige NUCLEO_SYNC_TOKEN
  const cronDenied = await handleMonitorCronRequest(
    new Request("https://nucleo.gumovibetech.com.br/api/internal/monitor/cron", { method: "POST" }),
    { db, env: ENV, expectedToken: "sync_tok", fetchImpl: mock.fetchImpl, now }
  );
  assert.equal(cronDenied.status, 401);
  const cronOk = await handleMonitorCronRequest(
    new Request("https://nucleo.gumovibetech.com.br/api/internal/monitor/cron", {
      method: "POST",
      headers: { Authorization: "Bearer sync_tok" },
    }),
    { db, env: ENV, expectedToken: "sync_tok", fetchImpl: mock.fetchImpl, now }
  );
  assert.equal(cronOk.status, 200);
  assert.equal(cronOk.body.total_count, 4);
});

test("6. formato do JSON do widget (KWGT) e snapshot do painel", async () => {
  const db = createMonitorD1();
  db.sqlite.prepare("INSERT INTO clients VALUES ('c1', 'active', 49900, 'monthly')").run();
  db.sqlite.prepare("INSERT INTO clients VALUES ('c2', 'active', 120000, 'yearly')").run();
  db.sqlite.prepare("INSERT INTO clients VALUES ('c3', 'lead', 99900, 'monthly')").run();
  db.sqlite
    .prepare("INSERT INTO ai_telemetry_snapshots VALUES ('a', 'prod-gumo-flow', 'A', '2026-12', 50, 200, '2026-12-17')")
    .run();

  const state = { docs: "500" };
  const mock = createFetchMock(state);
  await runMonitorCycle({ db, env: ENV, fetchImpl: mock.fetchImpl, now: at("2026-12-17T09:00:00Z") });
  state.docs = "up";
  await runMonitorCycle({ db, env: ENV, fetchImpl: mock.fetchImpl, now: at("2026-12-17T09:15:00Z") });

  const { status, body } = await handleWidgetStatusRequest(
    new Request("https://nucleo.gumovibetech.com.br/api/widget/status?token=t0k3n"),
    { db, widgetToken: "t0k3n", now: at("2026-12-17T09:20:00Z") }
  );
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), [
    "ai_usage_pct",
    "checked_at",
    "mrr_brl",
    "online_count",
    "overall",
    "services",
    "summary",
    "total_count",
    "uptime_24h_pct",
  ]);
  assert.deepEqual(Object.keys(body.services).sort(), ["bid", "docs", "flow", "site"]);
  assert.equal(body.overall, "up");
  assert.equal(body.online_count, 4);
  assert.equal(body.total_count, 4);
  assert.equal(body.uptime_24h_pct, 87.5); // 7 de 8 checks online
  assert.equal(body.services.docs.uptime_24h_pct, 50);
  assert.equal(body.services.site.uptime_24h_pct, 100);
  assert.equal(body.services.site.status, "up");
  assert.equal(body.services.site.icon, "🟢");
  assert.equal(body.services.flow.version, "v1.6.0");
  assert.equal(typeof body.services.site.latency_ms, "number");
  assert.equal(body.mrr_brl, 599); // 499,00 + 1200,00/12
  assert.equal(body.ai_usage_pct, 25);
  assert.equal(body.checked_at, "2026-12-17T09:15:00.000Z");
  assert.match(body.summary, /^🟢 4\/4 online · 87\.5% 24h$/);

  // Snapshot do painel traz histórico recente por serviço
  const snap = await getMonitorSnapshot(db, { now: at("2026-12-17T09:20:00Z") });
  const docs = snap.services.find((s) => s.id === "docs");
  assert.equal(docs.history.length, 2);
  assert.deepEqual(docs.history.map((h) => h.status), ["up", "down"]);

  // Banco vazio: status unknown sem quebrar
  const empty = buildWidgetPayload(await getMonitorSnapshot(createMonitorD1()), {});
  assert.equal(empty.overall, "unknown");
  assert.equal(empty.online_count, 0);
  assert.equal(empty.mrr_brl, 0);
  assert.equal(empty.ai_usage_pct, null);
});

test("7. retenção de 7 dias em monitor_checks e versão detectada sincronizada no catálogo", async () => {
  const db = createMonitorD1();
  db.sqlite
    .prepare("INSERT INTO products (id, slug, name, version, health_url) VALUES (?, ?, ?, ?, ?)")
    .run("prod-gumo-flow", "gumo-flow", "Gumô Flow", "v1.4.0", "https://flow.gumovibetech.com.br/api/health");
  db.sqlite
    .prepare(
      "INSERT INTO monitor_checks (id, service_id, service_name, url, status, checked_at) VALUES ('old', 'site', 'Site', 'x', 'up', '2026-12-01T00:00:00.000Z')"
    )
    .run();
  const mock = createFetchMock({});
  await runMonitorCycle({ db, env: ENV, fetchImpl: mock.fetchImpl, now: at("2026-12-17T10:00:00Z") });

  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM monitor_checks WHERE id = 'old'").get().n, 0);
  const flow = db.sqlite.prepare("SELECT version, last_http_status FROM products WHERE id = 'prod-gumo-flow'").get();
  assert.equal(flow.version, "v1.6.0");
  assert.equal(flow.last_http_status, 200);
});

test("8. guardrails v1.2.x: versões, SCHEMA v7 sem PRAGMA, cron no wrangler, worker-entry e force-dynamic", () => {
  const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
  const manifest = JSON.parse(readFileSync(join(repoRoot, "gumo.manifest.json"), "utf8"));
  assert.match(pkg.version, /^1\.(2|3|4|5)\.\d+$/);
  assert.equal(manifest.version, pkg.version);
  assert.ok(readFileSync(join(repoRoot, "lib/health.js"), "utf8").includes(`cachedVersion = "${pkg.version}"`));

  const dbSrc = readFileSync(join(repoRoot, "lib/db.js"), "utf8");
  assert.match(dbSrc, /export const SCHEMA_VERSION = 7;/);
  assert.match(dbSrc, /MONITOR_SCHEMA_STATEMENTS/);
  const monitorSrc = readFileSync(join(repoRoot, "lib/monitor.js"), "utf8");
  assert.match(monitorSrc, /CREATE TABLE IF NOT EXISTS monitor_checks/);
  assert.match(monitorSrc, /CREATE TABLE IF NOT EXISTS monitor_alerts/);
  assert.match(monitorSrc, /monitor_checks\(service_id, checked_at DESC\)/);
  for (const src of [dbSrc, monitorSrc]) {
    assert.equal(/\bPRAGMA\s+/i.test(src), false);
  }

  const wrangler = JSON.parse(
    readFileSync(join(repoRoot, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "")
  );
  assert.equal(wrangler.name, "gumo-nucleo");
  assert.equal(wrangler.keep_vars, true);
  assert.equal(wrangler.main, "worker-entry.mjs");
  assert.deepEqual(wrangler.triggers, { crons: ["*/15 * * * *"] });
  assert.equal(wrangler.d1_databases?.[0]?.binding, "DB");
  assert.equal(wrangler.r2_buckets?.[0]?.binding, "ASSETS_BUCKET");
  assert.equal(wrangler.assets?.binding, "ASSETS");
  assert.equal(wrangler.services?.[0]?.binding, "WORKER_SELF_REFERENCE");

  const entry = readFileSync(join(repoRoot, "worker-entry.mjs"), "utf8");
  assert.match(entry, /from "\.\/\.open-next\/worker\.js"/);
  assert.match(entry, /async scheduled\(event, env, ctx\)/);
  assert.match(entry, /\/api\/internal\/monitor\/cron/);
  // O runtime do Workers recusa named exports que não sejam handlers/classes (ex.: constantes)
  assert.equal(/^export\s+(const|let|var|async\s+function|function)\b/m.test(entry), false);
  const namedReexports = [...entry.matchAll(/^export\s*\{([^}]+)\}/gm)].flatMap((m) =>
    m[1].split(",").map((x) => x.trim())
  );
  assert.deepEqual(namedReexports.sort(), ["BucketCachePurge", "DOQueueHandler", "DOShardedTagCache"]);

  // Todas as rotas de API declaram force-dynamic
  const routes = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === "route.js") routes.push(full);
    }
  };
  walk(join(repoRoot, "app/api"));
  assert.ok(routes.length > 30);
  for (const route of routes) {
    assert.match(readFileSync(route, "utf8"), /export const dynamic = "force-dynamic";/, route);
  }

  // Painel /infra sem dangerouslySetInnerHTML
  const panel = readFileSync(join(repoRoot, "components/monitor-panel.js"), "utf8");
  assert.equal(panel.includes("dangerouslySetInnerHTML"), false);
  assert.match(panel, /Verificar agora/);
  assert.match(panel, /Testar notificação no celular/);
  assert.match(panel, /api\/widget\/status\?token=SEU_WIDGET_TOKEN/);
});
