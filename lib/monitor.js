import { timingSafeEqualStrings } from "./auth-core.js";
import { extractBearerToken, getCurrentMonthKey, syncAllAiUsage } from "./governance-engine.js";
import { extractVersionFromHealthPayload, readBoundedText } from "./health.js";
import { calculateActiveMrrCents } from "./metrics.js";
import { notifyMobile } from "./notify-mobile.js";
import { recordProductUptime } from "./product-uptime.js";

/**
 * Motor de Monitoramento Automático 24h do Gumô Núcleo (v1.2.0).
 * - Checa os 4 serviços oficiais em paralelo (timeout 8s cada).
 * - Persiste em monitor_checks (retenção de 7 dias) e sincroniza versões detectadas.
 * - Alertas inteligentes (queda, cooldown 60 min, recuperação e resumo diário 08:00 AMT).
 * Todas as dependências (db, env, fetch, relógio) são injetáveis para testes.
 */

export const MONITOR_SERVICES = [
  { id: "site", name: "Site", url: "https://gumovibetech.com.br/api/health", productId: "prod-site-gumo-vibe-tech" },
  { id: "flow", name: "Flow", url: "https://flow.gumovibetech.com.br/api/health", productId: "prod-gumo-flow" },
  { id: "bid", name: "Bid", url: "https://bid.gumovibetech.com.br/api/health", productId: "prod-gumo-bid" },
  { id: "docs", name: "Docs", url: "https://docs.gumovibetech.com.br/", productId: "prod-gumo-docs" },
];

export const MONITOR_TIMEOUT_MS = 8000;
export const DEGRADED_LATENCY_MS = 2500;
export const ALERT_COOLDOWN_MS = 60 * 60 * 1000;
export const MONITOR_RETENTION_DAYS = 7;
/** Amazon Time (AMT, UTC-4): 08:00 AMT = 12:00 UTC. */
export const AMT_OFFSET_HOURS = -4;
export const DAILY_SUMMARY_LOCAL_HOUR = 8;
export const DAILY_SUMMARY_ROW_ID = "__daily_summary__";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Só no JSON do widget externo (KWGT não renderiza SVG); nunca usar na interface nem nos alertas. */
const STATUS_ICON = { up: "🟢", degraded: "🟡", down: "🔴", unknown: "⚪" };

/**
 * Migração v7 (sem PRAGMA, 100% idempotente) — aplicada por lib/db.js via app_meta.
 */
export const MONITOR_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS monitor_checks (
    id TEXT PRIMARY KEY,
    service_id TEXT NOT NULL,
    service_name TEXT NOT NULL,
    url TEXT NOT NULL,
    status TEXT NOT NULL,
    http_status INTEGER,
    latency_ms INTEGER,
    version TEXT,
    error_message TEXT,
    checked_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_monitor_checks_service_checked ON monitor_checks(service_id, checked_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_monitor_checks_checked_at ON monitor_checks(checked_at)`,
  `CREATE TABLE IF NOT EXISTS monitor_alerts (
    service_id TEXT PRIMARY KEY,
    last_status TEXT NOT NULL,
    last_alert_at TEXT,
    last_daily_summary_date TEXT
  )`,
];

function toDate(now) {
  if (now instanceof Date) return now;
  if (typeof now === "function") return toDate(now());
  return now === undefined ? new Date() : new Date(now);
}

/**
 * Classifica um check: up (200 e < 2500ms), degraded (200 e >= 2500ms) ou down.
 */
export function classifyCheck({ httpStatus, latencyMs } = {}) {
  if (Number(httpStatus) !== 200) return "down";
  return Number(latencyMs) >= DEGRADED_LATENCY_MS ? "degraded" : "up";
}

/**
 * Converte um instante para o horário local AMT (UTC-4): { dateKey: YYYY-MM-DD, hour, hhmm }.
 */
export function toAmtParts(now = new Date()) {
  const local = new Date(toDate(now).getTime() + AMT_OFFSET_HOURS * 60 * 60 * 1000);
  const iso = local.toISOString();
  return { dateKey: iso.slice(0, 10), hour: local.getUTCHours(), hhmm: iso.slice(11, 16) };
}

/**
 * Executa o check HTTP de um serviço.
 */
export async function probeService(
  service,
  { fetchImpl = globalThis.fetch, timeoutMs = MONITOR_TIMEOUT_MS, now = () => new Date() } = {}
) {
  const startedAt = Date.now();
  const checkedAt = toDate(now).toISOString();
  const base = {
    id: `mchk-${globalThis.crypto.randomUUID()}`,
    service_id: service.id,
    service_name: service.name,
    url: service.url,
    product_id: service.productId || null,
    checked_at: checkedAt,
  };

  try {
    const response = await fetchImpl(service.url, {
      method: "GET",
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: "application/json, text/html;q=0.8, */*;q=0.1",
        "User-Agent": "GumoNucleo-Monitor/1.2",
      },
    });

    let version = null;
    if (response.status === 200) {
      const contentType = response.headers?.get?.("content-type") || "";
      const snippet = await readBoundedText(response);
      version = extractVersionFromHealthPayload(snippet, contentType);
    } else if (response.body && typeof response.body.cancel === "function") {
      await response.body.cancel().catch(() => {});
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);
    const status = classifyCheck({ httpStatus: response.status, latencyMs });
    return {
      ...base,
      status,
      http_status: response.status,
      latency_ms: latencyMs,
      version,
      error_message: response.status === 200 ? null : `HTTP ${response.status}`,
    };
  } catch (error) {
    const isTimeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    return {
      ...base,
      status: "down",
      http_status: null,
      latency_ms: Math.max(1, Date.now() - startedAt),
      version: null,
      error_message: isTimeout
        ? `Timeout (${Math.round(timeoutMs / 1000)}s)`
        : String(error?.message || "Falha de rede").slice(0, 200),
    };
  }
}

/**
 * Decide o alerta para um serviço (zero spam):
 * - qualquer → down: "down" (imediato)
 * - down → down: "down_reminder" somente após 60 min do último alerta
 * - down → up/degraded: "recovery"
 */
export function decideAlert(previous, currentStatus, now = new Date()) {
  const prevStatus = previous?.last_status || "unknown";
  if (currentStatus === "down") {
    if (prevStatus !== "down") return "down";
    const lastAlertMs = previous?.last_alert_at ? Date.parse(previous.last_alert_at) : NaN;
    if (!Number.isFinite(lastAlertMs) || toDate(now).getTime() - lastAlertMs >= ALERT_COOLDOWN_MS) {
      return "down_reminder";
    }
    return null;
  }
  if (prevStatus === "down" && (currentStatus === "up" || currentStatus === "degraded")) {
    return "recovery";
  }
  return null;
}

/**
 * Resumo diário: 1x por dia a partir das 08:00 AMT (12:00 UTC).
 */
export function shouldSendDailySummary(lastSummaryDate, now = new Date()) {
  const { dateKey, hour } = toAmtParts(now);
  return { send: hour >= DAILY_SUMMARY_LOCAL_HOUR && lastSummaryDate !== dateKey, dateKey };
}

export function buildAlertNotification(type, check, now = new Date()) {
  const { hhmm } = toAmtParts(now);
  const reason = check.error_message || `HTTP ${check.http_status ?? "—"}`;
  if (type === "down" || type === "down_reminder") {
    const verb = type === "down" ? "caiu" : "continua fora do ar";
    return {
      type,
      service_id: check.service_id,
      title: `${check.service_name} ${type === "down" ? "fora do ar" : "continua fora do ar"}`,
      message: `${check.service_name} ${verb} (${reason}).\n${check.url}\nVerificado às ${hhmm} AMT.`,
      priority: type === "down" ? "urgent" : "high",
      tags: ["rotating_light"],
      critical: true,
    };
  }
  return {
    type,
    service_id: check.service_id,
    title: `${check.service_name} voltou ao ar`,
    message: `${check.service_name} está online novamente (${check.latency_ms} ms${
      check.version ? ` · ${check.version}` : ""
    }).\nVerificado às ${hhmm} AMT.`,
    priority: "default",
    tags: ["white_check_mark"],
    critical: false,
  };
}

export function buildDailySummaryNotification(checks, { aiUsagePct = null, uptimeByService = {} } = {}) {
  const online = checks.filter((c) => c.status === "up" || c.status === "degraded").length;
  const lines = checks.map((c) => {
    const parts = [c.service_name];
    parts.push(c.status === "down" ? "fora do ar" : `${c.latency_ms} ms${c.status === "degraded" ? " (lento)" : ""}`);
    if (c.version) parts.push(c.version);
    const uptime = uptimeByService[c.service_id];
    if (uptime !== null && uptime !== undefined) parts.push(`${uptime}% 24h`);
    return parts.join(" · ");
  });
  lines.push(
    `Gumô IA: ${aiUsagePct === null || aiUsagePct === undefined ? "sem telemetria" : `${aiUsagePct}% da cota mensal`}`
  );
  return {
    type: "daily_summary",
    service_id: null,
    title: `Resumo diário Gumô · ${online}/${checks.length} online`,
    message: lines.join("\n"),
    priority: online === checks.length ? "default" : "high",
    tags: ["sunny", "bar_chart"],
    critical: false,
  };
}

/* ============================================================================
   Persistência (D1)
   ============================================================================ */

async function runBatch(db, statements) {
  if (statements.length === 0) return;
  if (typeof db.batch === "function") {
    await db.batch(statements);
    return;
  }
  for (const stmt of statements) {
    await stmt.run();
  }
}

export async function saveMonitorChecks(db, checks, { now = new Date() } = {}) {
  const insert = db.prepare(
    `INSERT INTO monitor_checks
      (id, service_id, service_name, url, status, http_status, latency_ms, version, error_message, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  await runBatch(
    db,
    checks.map((c) =>
      insert.bind(
        c.id,
        c.service_id,
        c.service_name,
        c.url,
        c.status,
        c.http_status ?? null,
        c.latency_ms ?? null,
        c.version ?? null,
        c.error_message ?? null,
        c.checked_at
      )
    )
  );

  const cutoff = new Date(toDate(now).getTime() - MONITOR_RETENTION_DAYS * DAY_MS).toISOString();
  await db.prepare("DELETE FROM monitor_checks WHERE checked_at < ?").bind(cutoff).run();
}

/**
 * Sincroniza versão/uptime detectados no catálogo de produtos.
 * - Serviço oficial com `product_id` → recordProductUptime (mantém products.version e a
 *   live_version da governança sempre atuais a cada cron de 15 min).
 * - Demais linhas do catálogo com o mesmo health_url (cadastradas à mão) → match por URL.
 */
export async function syncDetectedVersions(db, checks) {
  for (const c of checks) {
    if (c.product_id) {
      try {
        await recordProductUptime(db, c.product_id, {
          httpStatus: c.http_status ?? 0,
          latencyMs: c.latency_ms,
          checkedAt: c.checked_at,
          version: c.version,
        });
      } catch {
        // catálogo de produtos indisponível não interrompe o monitor
      }
    }
    try {
      if (c.version) {
        await db
          .prepare(
            `UPDATE products
             SET last_http_status = ?, last_latency_ms = ?, last_checked_at = ?, version = ?
             WHERE rtrim(health_url, '/') = rtrim(?, '/')`
          )
          .bind(c.http_status ?? 0, c.latency_ms, c.checked_at, c.version, c.url)
          .run();
        try {
          await db
            .prepare(
              `UPDATE repo_registry_sync SET live_version = ?
               WHERE product_id IN (SELECT id FROM products WHERE rtrim(health_url, '/') = rtrim(?, '/'))`
            )
            .bind(c.version, c.url)
            .run();
        } catch {
          // bancos sem tabela v6
        }
      } else {
        await db
          .prepare(
            `UPDATE products SET last_http_status = ?, last_latency_ms = ?, last_checked_at = ?
             WHERE rtrim(health_url, '/') = rtrim(?, '/')`
          )
          .bind(c.http_status ?? 0, c.latency_ms, c.checked_at, c.url)
          .run();
      }
    } catch {
      // catálogo de produtos indisponível não interrompe o monitor
    }
  }
}

export async function listAlertStates(db) {
  const { results } = await db
    .prepare("SELECT service_id, last_status, last_alert_at, last_daily_summary_date FROM monitor_alerts")
    .all();
  return Object.fromEntries((results || []).map((row) => [row.service_id, row]));
}

async function upsertAlertState(db, { serviceId, lastStatus, lastAlertAt, lastDailySummaryDate = null }) {
  await db
    .prepare(
      `INSERT INTO monitor_alerts (service_id, last_status, last_alert_at, last_daily_summary_date)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(service_id) DO UPDATE SET
         last_status = excluded.last_status,
         last_alert_at = excluded.last_alert_at,
         last_daily_summary_date = COALESCE(excluded.last_daily_summary_date, monitor_alerts.last_daily_summary_date)`
    )
    .bind(serviceId, lastStatus, lastAlertAt ?? null, lastDailySummaryDate)
    .run();
}

export async function getUptimeByService(db, { now = new Date() } = {}) {
  const since = new Date(toDate(now).getTime() - DAY_MS).toISOString();
  const { results } = await db
    .prepare(
      `SELECT service_id,
              COUNT(*) AS total,
              SUM(CASE WHEN status IN ('up', 'degraded') THEN 1 ELSE 0 END) AS ok
       FROM monitor_checks
       WHERE checked_at >= ?
       GROUP BY service_id`
    )
    .bind(since)
    .all();
  const map = {};
  for (const row of results || []) {
    const total = Number(row.total || 0);
    map[row.service_id] = {
      total,
      ok: Number(row.ok || 0),
      pct: total > 0 ? Math.round((Number(row.ok || 0) / total) * 1000) / 10 : null,
    };
  }
  return map;
}

export async function getAiUsagePct(db, { now = new Date() } = {}) {
  try {
    const row = await db
      .prepare(
        `SELECT SUM(messages_used) AS used, SUM(messages_limit) AS lim
         FROM ai_telemetry_snapshots WHERE month_key = ?`
      )
      .bind(getCurrentMonthKey(toDate(now)))
      .first();
    const used = Number(row?.used || 0);
    const lim = Number(row?.lim || 0);
    if (!lim) return null;
    return Math.round((used / lim) * 100);
  } catch {
    return null;
  }
}

export async function getActiveMrrCents(db) {
  try {
    const { results } = await db
      .prepare("SELECT status, mrr_cents, billing_cycle FROM clients")
      .all();
    return calculateActiveMrrCents(results || []);
  } catch {
    return 0;
  }
}

/* ============================================================================
   Ciclo completo
   ============================================================================ */

/**
 * Executa um ciclo de monitoramento: checa, persiste, decide alertas e notifica.
 */
export async function runMonitorCycle({
  db,
  env = {},
  fetchImpl = globalThis.fetch,
  now = new Date(),
  services = MONITOR_SERVICES,
  timeoutMs = MONITOR_TIMEOUT_MS,
} = {}) {
  const nowDate = toDate(now);
  const nowIso = nowDate.toISOString();

  const checks = await Promise.all(
    services.map((service) => probeService(service, { fetchImpl, timeoutMs, now: nowDate }))
  );

  const notifications = [];
  let dailySummarySent = false;

  let aiUsageSync = null;
  if (db) {
    await saveMonitorChecks(db, checks, { now: nowDate });
    await syncDetectedVersions(db, checks);

    // Uso da Gumô IA (Flow + Bid) a cada ciclo; falha aqui nunca derruba o monitor.
    const syncToken = String(env?.NUCLEO_SYNC_TOKEN || "").trim();
    if (syncToken) {
      try {
        const res = await syncAllAiUsage({
          db,
          syncToken,
          env,
          monthKey: getCurrentMonthKey(nowDate),
          fetchImpl,
          nowIso,
        });
        aiUsageSync = {
          ok: res.ok,
          synced_count: res.syncedCount,
          errors: res.errors.map((e) => ({ product: e.product, status: e.statusCode })),
        };
      } catch (error) {
        aiUsageSync = { ok: false, synced_count: 0, errors: [{ product: "all", message: String(error?.message || error).slice(0, 200) }] };
      }
    }

    const states = await listAlertStates(db);
    for (const check of checks) {
      const previous = states[check.service_id];
      const alertType = decideAlert(previous, check.status, nowDate);
      if (alertType) {
        notifications.push(buildAlertNotification(alertType, check, nowDate));
      }
      await upsertAlertState(db, {
        serviceId: check.service_id,
        lastStatus: check.status,
        lastAlertAt: alertType ? nowIso : previous?.last_alert_at ?? null,
      });
    }

    const daily = shouldSendDailySummary(
      states[DAILY_SUMMARY_ROW_ID]?.last_daily_summary_date ?? null,
      nowDate
    );
    if (daily.send) {
      const [uptime, aiUsagePct] = await Promise.all([
        getUptimeByService(db, { now: nowDate }),
        getAiUsagePct(db, { now: nowDate }),
      ]);
      const uptimeByService = Object.fromEntries(
        Object.entries(uptime).map(([id, u]) => [id, u.pct])
      );
      notifications.push(buildDailySummaryNotification(checks, { aiUsagePct, uptimeByService }));
      await upsertAlertState(db, {
        serviceId: DAILY_SUMMARY_ROW_ID,
        lastStatus: "summary",
        lastAlertAt: nowIso,
        lastDailySummaryDate: daily.dateKey,
      });
      dailySummarySent = true;
    }
  }

  const delivered = await Promise.all(
    notifications.map(async (n) => ({
      type: n.type,
      service_id: n.service_id,
      title: n.title,
      result: await notifyMobile(env, n, { fetchImpl }),
    }))
  );

  const onlineCount = checks.filter((c) => c.status !== "down").length;
  return {
    checked_at: nowIso,
    online_count: onlineCount,
    total_count: checks.length,
    checks,
    notifications: delivered,
    daily_summary_sent: dailySummarySent,
    ai_usage_sync: aiUsageSync,
  };
}

/**
 * Snapshot para o painel: último check, uptime 24h e histórico recente por serviço.
 */
export async function getMonitorSnapshot(
  db,
  { now = new Date(), historyLimit = 24, services = MONITOR_SERVICES } = {}
) {
  const nowDate = toDate(now);
  const uptime = await getUptimeByService(db, { now: nowDate });

  const histories = await Promise.all(
    services.map(async (service) => {
      const { results } = await db
        .prepare(
          `SELECT status, http_status, latency_ms, version, error_message, checked_at
           FROM monitor_checks
           WHERE service_id = ?
           ORDER BY checked_at DESC
           LIMIT ?`
        )
        .bind(service.id, historyLimit)
        .all();
      return results || [];
    })
  );

  const items = services.map((service, idx) => {
    const history = histories[idx];
    const latest = history[0] || null;
    const u = uptime[service.id];
    return {
      id: service.id,
      name: service.name,
      url: service.url,
      status: latest?.status || "unknown",
      http_status: latest?.http_status ?? null,
      latency_ms: latest?.latency_ms ?? null,
      version: latest?.version || null,
      error_message: latest?.error_message || null,
      checked_at: latest?.checked_at || null,
      uptime_24h_pct: u?.pct ?? null,
      checks_24h: u?.total ?? 0,
      history: history.map((h) => ({
        status: h.status,
        latency_ms: h.latency_ms,
        checked_at: h.checked_at,
      })),
    };
  });

  const totals = Object.values(uptime).reduce(
    (acc, u) => ({ total: acc.total + u.total, ok: acc.ok + u.ok }),
    { total: 0, ok: 0 }
  );
  const onlineCount = items.filter((i) => i.status === "up" || i.status === "degraded").length;
  const checkedTimes = items.map((i) => i.checked_at).filter(Boolean).sort();

  let overall = "up";
  if (items.every((i) => i.status === "unknown")) overall = "unknown";
  else if (items.some((i) => i.status === "down")) overall = "down";
  else if (items.some((i) => i.status !== "up")) overall = "degraded";

  return {
    overall,
    online_count: onlineCount,
    total_count: items.length,
    uptime_24h_pct: totals.total > 0 ? Math.round((totals.ok / totals.total) * 1000) / 10 : null,
    checked_at: checkedTimes.length ? checkedTimes[checkedTimes.length - 1] : null,
    services: items,
  };
}

/**
 * JSON compacto para KWGT / widgets Android.
 */
export function buildWidgetPayload(snapshot, { mrrCents = 0, aiUsagePct = null } = {}) {
  const services = {};
  for (const s of snapshot.services) {
    services[s.id] = {
      name: s.name,
      status: s.status,
      icon: STATUS_ICON[s.status] || STATUS_ICON.unknown,
      latency_ms: s.latency_ms,
      version: s.version,
      uptime_24h_pct: s.uptime_24h_pct,
    };
  }
  const uptimeText = snapshot.uptime_24h_pct === null ? "" : ` · ${snapshot.uptime_24h_pct}% 24h`;
  return {
    summary: `${STATUS_ICON[snapshot.overall] || STATUS_ICON.unknown} ${snapshot.online_count}/${snapshot.total_count} online${uptimeText}`,
    overall: snapshot.overall,
    online_count: snapshot.online_count,
    total_count: snapshot.total_count,
    uptime_24h_pct: snapshot.uptime_24h_pct,
    services,
    mrr_brl: Math.round(Number(mrrCents || 0)) / 100,
    ai_usage_pct: aiUsagePct,
    checked_at: snapshot.checked_at,
  };
}

/* ============================================================================
   Handlers HTTP (testáveis sem Next.js)
   ============================================================================ */

export function extractWidgetToken(request) {
  const fromHeader = extractBearerToken(request.headers.get("authorization") || "");
  if (fromHeader) return fromHeader;
  try {
    return (new URL(request.url).searchParams.get("token") || "").trim();
  } catch {
    return "";
  }
}

/**
 * Validação constant-time (SHA-256 + XOR) fail-closed: secret vazio sempre recusa.
 */
export async function isValidSecretToken(provided, expected) {
  const cleanExpected = String(expected || "").trim();
  const cleanProvided = String(provided || "").trim();
  if (!cleanExpected || !cleanProvided) return false;
  return timingSafeEqualStrings(cleanProvided, cleanExpected);
}

/**
 * GET /api/widget/status — token via `Authorization: Bearer` ou `?token=` contra WIDGET_TOKEN.
 */
export async function handleWidgetStatusRequest(request, { db, widgetToken, now = new Date() } = {}) {
  const provided = extractWidgetToken(request);
  if (!(await isValidSecretToken(provided, widgetToken))) {
    return { status: 401, body: { error: "Token de widget ausente ou inválido." } };
  }
  if (!db) {
    return { status: 503, body: { error: "Binding D1 (DB) não configurado neste ambiente." } };
  }
  return { status: 200, body: await getWidgetStatusPayload(db, { now }) };
}

/**
 * Payload compacto do widget (compartilhado por GET /api/widget/status e pela página /widget).
 */
export async function getWidgetStatusPayload(db, { now = new Date() } = {}) {
  const [snapshot, mrrCents, aiUsagePct] = await Promise.all([
    getMonitorSnapshot(db, { now, historyLimit: 1 }),
    getActiveMrrCents(db),
    getAiUsagePct(db, { now }),
  ]);
  return buildWidgetPayload(snapshot, { mrrCents, aiUsagePct });
}

/**
 * Regra de acesso da página visual /widget (mesma regra do endpoint JSON):
 * token inválido ou WIDGET_TOKEN ausente → { authorized: false } sem tocar no D1.
 * `getDb` é chamado somente após o token ser validado em tempo constante.
 */
export async function resolveWidgetAccess({ token, widgetToken, getDb, now = new Date() } = {}) {
  if (!(await isValidSecretToken(typeof token === "string" ? token : "", widgetToken))) {
    return { authorized: false, payload: null };
  }
  let db = null;
  try {
    db = typeof getDb === "function" ? await getDb() : null;
  } catch {
    db = null;
  }
  if (!db) {
    return { authorized: true, payload: null, error: "Banco D1 indisponível no momento." };
  }
  return { authorized: true, payload: await getWidgetStatusPayload(db, { now }) };
}

/**
 * POST /api/internal/monitor/cron — protegido por NUCLEO_SYNC_TOKEN (Bearer).
 */
export async function handleMonitorCronRequest(
  request,
  { db, env = {}, expectedToken, fetchImpl = globalThis.fetch, now = new Date() } = {}
) {
  const provided = extractBearerToken(request.headers.get("authorization") || "");
  if (!(await isValidSecretToken(provided, expectedToken))) {
    return { status: 401, body: { error: "Token NUCLEO_SYNC_TOKEN ausente ou inválido." } };
  }
  if (!db) {
    return { status: 503, body: { error: "Binding D1 (DB) não configurado neste ambiente." } };
  }
  const result = await runMonitorCycle({ db, env, fetchImpl, now });
  return { status: 200, body: { ok: true, ...result } };
}

/**
 * Notificação de teste disparada pelo painel /infra.
 */
export async function sendTestNotification(env = {}, { fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const { hhmm } = toAmtParts(now);
  return notifyMobile(
    env,
    {
      type: "test",
      title: "Teste Gumô Núcleo",
      message: `Notificações do Gumô Núcleo funcionando no seu celular (${hhmm} AMT).`,
      priority: "default",
      tags: ["bell"],
      critical: false,
    },
    { fetchImpl }
  );
}
