import { formatBRLFromCents } from "./metrics.js";

/**
 * View-model puro da página visual /widget (Web Widget Android 4x2 / 4x3).
 */

export const WIDGET_TIME_ZONE = "America/Cuiaba";
export const WIDGET_SERVICE_ORDER = ["site", "flow", "bid", "docs"];
export const WIDGET_REFRESH_SECONDS = 300;

const TONE_BY_STATUS = { up: "success", degraded: "warning", down: "danger" };
const DEFAULT_NAMES = { site: "Site", flow: "Flow", bid: "Bid", docs: "Docs" };

export function formatWidgetTime(iso, timeZone = WIDGET_TIME_ZONE) {
  if (!iso) return "--:--";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--:--";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

function formatPct(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  return `${String(Number(value)).replace(".", ",")}%`;
}

export function buildWidgetViewModel(payload, { timeZone = WIDGET_TIME_ZONE } = {}) {
  const overall = payload?.overall || "unknown";
  const online = Number(payload?.online_count ?? 0);
  const total = Number(payload?.total_count ?? 4);
  const services = WIDGET_SERVICE_ORDER.map((id) => {
    const s = payload?.services?.[id] || {};
    const status = s.status || "unknown";
    return {
      id,
      name: s.name || DEFAULT_NAMES[id],
      status,
      tone: TONE_BY_STATUS[status] || "muted",
      version: s.version || "—",
      latency:
        s.latency_ms === null || s.latency_ms === undefined || status === "down"
          ? "—"
          : `${s.latency_ms} ms`,
    };
  });

  return {
    overallTone: overall === "unknown" ? "muted" : TONE_BY_STATUS[overall] || "danger",
    overallLabel: overall === "unknown" ? "Sem dados" : `${online}/${total} Online`,
    checkedTime: formatWidgetTime(payload?.checked_at, timeZone),
    services,
    footer: {
      mrr: formatBRLFromCents(Math.round(Number(payload?.mrr_brl || 0) * 100)),
      ai: formatPct(payload?.ai_usage_pct),
      uptime: formatPct(payload?.uptime_24h_pct),
    },
  };
}
