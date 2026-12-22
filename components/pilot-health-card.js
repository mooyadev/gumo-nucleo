"use client";

import { useState } from "react";
import Link from "next/link";
import { PilotStatusIcon } from "@/components/icons";

const COLLAPSED_ROWS = 5;

/** Data fixa em America/Cuiaba: mesma saída no servidor e no navegador (sem erro de hidratação). */
function formatActivityDate(iso) {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/Cuiaba",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

function lastActivityText(row) {
  if (row.status.key === "unknown") return "Aguardando telemetria";
  if (!row.lastActivityAt) return "Nenhuma ação ainda";
  const when =
    row.daysSince === 0 ? "hoje" : row.daysSince === 1 ? "há 1 dia" : `há ${row.daysSince} dias`;
  return `${row.lastActivityKind ? `${row.lastActivityKind} · ` : ""}${when}`;
}

function actionsText(row) {
  if (row.actions7d === null || row.actions7d === undefined) return "—";
  return `${row.actions7d} ${row.actions7d === 1 ? "ação" : "ações"}/semana`;
}

/**
 * Card "Saúde dos Pilotos" (Cockpit): clientes provisionados no Flow/Bid, em risco primeiro.
 * Status sempre com ícone + texto (nunca só a cor) e cores com contraste ≥ 4.5:1 nos dois temas.
 */
export function PilotHealthCard({ rows = [], error = null }) {
  const [expanded, setExpanded] = useState(false);
  const counts = rows.reduce((acc, row) => ({ ...acc, [row.status.key]: (acc[row.status.key] || 0) + 1 }), {});
  const visible = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);

  return (
    <section className="card pilot-health" aria-labelledby="pilot-health-title">
      <div className="section-header pilot-health-header">
        <div>
          <h2 className="section-title" id="pilot-health-title">
            Saúde dos Pilotos
          </h2>
          <p className="section-desc">
            Uso real no Flow (pedidos e produtos) e no Bid (licitações e propostas), atualizado a cada
            15 min.
          </p>
        </div>
        {rows.length > 0 && (
          <ul className="pilot-health-summary" aria-label="Resumo por status">
            {[
              ["risk", "em risco", "em risco"],
              ["attention", "em atenção", "em atenção"],
              ["active", "ativo", "ativos"],
            ].map(([key, one, many]) => (
              <li key={key} className={`pilot-status pilot-status--${key}`}>
                <PilotStatusIcon status={key} /> {counts[key] || 0} {(counts[key] || 0) === 1 ? one : many}
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && (
        <p className="pilot-health-empty" role="status">
          Não foi possível calcular a saúde dos pilotos agora.
        </p>
      )}

      {!error && rows.length === 0 && (
        <p className="pilot-health-empty">
          Nenhum cliente provisionado no Flow ou no Bid ainda.{" "}
          <Link href="/clientes">Abrir carteira →</Link>
        </p>
      )}

      {rows.length > 0 && (
        <ul className="pilot-health-list">
          {visible.map((row) => (
            <li key={row.key} className="pilot-health-row">
              <span
                className={`pilot-status pilot-status--${row.status.key}`}
                title={row.reason}
              >
                <PilotStatusIcon status={row.status.key} /> {row.status.label}
              </span>
              <div className="pilot-health-company">
                <strong>{row.companyName}</strong>
                <span className={`pilot-product pilot-product--${row.product.key}`}>{row.product.label}</span>
              </div>
              <div className="pilot-health-meta">
                <span title={formatActivityDate(row.lastActivityAt) || row.reason}>{lastActivityText(row)}</span>
                <span className="mono">{actionsText(row)}</span>
              </div>
              {row.whatsappUrl ? (
                <a
                  className="btn btn-sm pilot-health-wa"
                  href={row.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Abrir WhatsApp de ${row.contactName || row.companyName}`}
                >
                  WhatsApp
                </a>
              ) : (
                <Link
                  className="btn btn-sm pilot-health-wa is-missing"
                  href="/clientes"
                  aria-label={`Cadastrar telefone de ${row.companyName}`}
                >
                  Sem telefone
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}

      {rows.length > COLLAPSED_ROWS && (
        <button
          type="button"
          className="btn btn-sm pilot-health-more"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          {expanded ? "Mostrar menos" : `Ver todos (${rows.length})`}
        </button>
      )}
    </section>
  );
}
