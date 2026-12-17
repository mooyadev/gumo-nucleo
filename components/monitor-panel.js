"use client";

import { useState } from "react";

export const WIDGET_URL_TEMPLATE =
  "https://nucleo.gumovibetech.com.br/api/widget/status?token=SEU_WIDGET_TOKEN";
export const WIDGET_VISUAL_URL_TEMPLATE =
  "https://nucleo.gumovibetech.com.br/widget?token=SEU_WIDGET_TOKEN";

const WIDGET_URLS = [
  {
    id: "visual",
    label: "Página visual (app Web Widget, 4x2 / 4x3)",
    url: WIDGET_VISUAL_URL_TEMPLATE,
  },
  {
    id: "json",
    label: "JSON (KWGT / widgets com fonte HTTP)",
    url: WIDGET_URL_TEMPLATE,
  },
];

const STATUS_LABEL = {
  up: "Online",
  degraded: "Lento",
  down: "Fora do ar",
  unknown: "Sem dados",
};

const STATUS_PILL = {
  up: "pill-success",
  degraded: "pill-warning",
  down: "pill-danger",
  unknown: "",
};

const EMPTY_SNAPSHOT = {
  overall: "unknown",
  online_count: 0,
  total_count: 4,
  uptime_24h_pct: null,
  checked_at: null,
  services: [],
};

function formatTime(iso) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

function formatPct(value) {
  return value === null || value === undefined ? "—" : `${value}%`;
}

export function MonitorPanel({ initialSnapshot = EMPTY_SNAPSHOT, dbReady = true }) {
  const [snapshot, setSnapshot] = useState(initialSnapshot || EMPTY_SNAPSHOT);
  const [running, setRunning] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const [feedback, setFeedback] = useState({ type: "", text: "" });

  const notify = (type, text) => setFeedback({ type, text });

  const handleRunNow = async () => {
    setRunning(true);
    notify("", "");
    try {
      const res = await fetch("/api/monitor/run", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify("danger", data?.error || "Falha ao executar a verificação.");
        return;
      }
      if (data?.snapshot) setSnapshot(data.snapshot);
      const sent = Array.isArray(data?.notifications) ? data.notifications.length : 0;
      notify(
        "info",
        `Verificação concluída: ${data.online_count}/${data.total_count} online${
          sent > 0 ? ` · ${sent} notificação(ões) disparada(s)` : ""
        }.`
      );
    } catch {
      notify("danger", "Falha de rede ao executar a verificação.");
    } finally {
      setRunning(false);
    }
  };

  const handleTestAlert = async () => {
    setTesting(true);
    notify("", "");
    try {
      const res = await fetch("/api/monitor/test-alert", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify("danger", data?.error || "Falha ao enviar notificação de teste.");
        return;
      }
      notify("info", data?.message || "Notificação de teste enviada.");
    } catch {
      notify("danger", "Falha de rede ao enviar notificação de teste.");
    } finally {
      setTesting(false);
    }
  };

  const handleCopy = async (id, url) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId(""), 2000);
    } catch {
      notify("danger", "Não foi possível copiar. Selecione o texto manualmente.");
    }
  };

  const services = Array.isArray(snapshot?.services) ? snapshot.services : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {feedback.text && (
        <div
          className={`alert-banner ${feedback.type === "danger" ? "is-danger" : "is-info"}`}
          role="status"
        >
          {feedback.text}
        </div>
      )}

      <section className="card">
        <div className="section-header" style={{ marginBottom: 14 }}>
          <div>
            <h2 className="section-title">Status ao vivo do ecossistema</h2>
            <p className="section-desc">
              Checagem automática a cada 15 min (Cron Trigger) ·{" "}
              <span className="mono">
                {snapshot?.online_count ?? 0}/{snapshot?.total_count ?? 4} online
              </span>{" "}
              · uptime 24h <span className="mono">{formatPct(snapshot?.uptime_24h_pct)}</span> ·
              última checagem <span className="mono">{formatTime(snapshot?.checked_at)}</span>
            </p>
          </div>
          <div className="table-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={running || !dbReady}
              onClick={handleRunNow}
            >
              {running ? "Verificando..." : "Verificar agora"}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={testing}
              onClick={handleTestAlert}
            >
              {testing ? "Enviando..." : "Testar notificação no celular"}
            </button>
          </div>
        </div>

        <div className="monitor-grid">
          {services.map((service) => {
            const status = service.status || "unknown";
            return (
              <article key={service.id} className="monitor-card" data-status={status}>
                <div className="monitor-card-head">
                  <span className={`monitor-dot is-${status}`} aria-hidden="true" />
                  <strong>{service.name}</strong>
                  <span className={`pill mono ${STATUS_PILL[status] || ""}`}>
                    {STATUS_LABEL[status] || status}
                  </span>
                </div>
                <dl className="monitor-metrics">
                  <div>
                    <dt>Latência</dt>
                    <dd className="mono">
                      {service.latency_ms === null || service.latency_ms === undefined
                        ? "—"
                        : `${service.latency_ms} ms`}
                    </dd>
                  </div>
                  <div>
                    <dt>Versão</dt>
                    <dd className="mono">{service.version || "—"}</dd>
                  </div>
                  <div>
                    <dt>Uptime 24h</dt>
                    <dd className="mono">{formatPct(service.uptime_24h_pct)}</dd>
                  </div>
                </dl>
                {Array.isArray(service.history) && service.history.length > 0 && (
                  <div className="monitor-history" aria-label={`Histórico recente de ${service.name}`}>
                    {[...service.history].reverse().map((h, idx) => (
                      <span
                        key={`${h.checked_at}-${idx}`}
                        className={`monitor-history-bar is-${h.status}`}
                        title={`${formatTime(h.checked_at)} · ${STATUS_LABEL[h.status] || h.status}${
                          h.latency_ms ? ` · ${h.latency_ms} ms` : ""
                        }`}
                      />
                    ))}
                  </div>
                )}
                {service.error_message && status === "down" && (
                  <p className="monitor-error mono">{service.error_message}</p>
                )}
                <p className="monitor-url mono">{service.url}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h2 className="section-title" style={{ marginBottom: 8 }}>
          Widget no Android
        </h2>
        <ol className="monitor-steps">
          <li>
            Gere um token forte e salve como secret:{" "}
            <code className="mono">npx wrangler secret put WIDGET_TOKEN</code>
          </li>
          <li>
            No app <strong>Web Widget</strong> do Android, cole a URL visual abaixo trocando{" "}
            <code className="mono">SEU_WIDGET_TOKEN</code> (tamanho 4x2 ou 4x3, atualiza a cada 5
            min).
          </li>
          <li>
            Prefere montar o layout? Use a URL JSON no KWGT com os campos{" "}
            <code className="mono">summary</code>, <code className="mono">services.site.icon</code>,{" "}
            <code className="mono">mrr_brl</code> e <code className="mono">ai_usage_pct</code>.
          </li>
        </ol>
        <div className="copy-field-list">
          {WIDGET_URLS.map((item) => (
            <div key={item.id} className="field">
              <label htmlFor={`widget-url-${item.id}`}>
                {item.label}
              </label>
              <div className="copy-field">
                <input
                  id={`widget-url-${item.id}`}
                  className="input mono"
                  readOnly
                  value={item.url}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleCopy(item.id, item.url)}
                >
                  {copiedId === item.id ? "Copiado!" : "Copiar"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
