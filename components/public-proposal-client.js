"use client";

import { useState } from "react";
import { Symbol04A } from "@/components/brand-marks";
import { buildWhatsAppLink } from "@/lib/clients-engine";
import { formatBRLFromCents } from "@/lib/metrics";

function formatDateBr(dateStr) {
  if (!dateStr) return null;
  const raw = String(dateStr);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split("-");
    return `${d}/${m}/${y}`;
  }
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(raw));
  } catch {
    return raw;
  }
}

export function PublicProposalClient({ initialProposal }) {
  const [proposal, setProposal] = useState(initialProposal);
  const [responderName, setResponderName] = useState("");
  const [responderEmail, setResponderEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const whatsappHref = buildWhatsAppLink(
    "",
    `Olá equipe Gumô Vibe Tech! Estou analisando a proposta "${proposal.title}" (${proposal.client_name}).`
  );

  const handleRespond = async (action) => {
    if (submitting) return;
    if (!responderName.trim()) {
      setErrorMsg("Informe seu nome completo para confirmar a resposta.");
      return;
    }

    setSubmitting(true);
    setErrorMsg("");
    setSuccessMsg("");

    try {
      const res = await fetch(
        `/api/proposals/public/${encodeURIComponent(proposal.slug)}/respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            responder_name: responderName.trim(),
            responder_email: responderEmail.trim() || undefined,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || "Não foi possível registrar sua resposta.");
        if (data?.proposal) setProposal(data.proposal);
      } else {
        setProposal(data.proposal);
        setSuccessMsg(
          action === "accept"
            ? "Proposta aprovada com sucesso! Nossa equipe entrará em contato para iniciar o onboarding."
            : "Resposta registrada. Caso deseje ajustar escopo ou valores, fale conosco no WhatsApp."
        );
      }
    } catch {
      setErrorMsg("Erro de conexão ao registrar resposta. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="proposal-public-page" data-theme="dark">
      <div className="proposal-public-bg-glow" aria-hidden="true" />

      <div className="proposal-public-container">
        {/* Cabeçalho oficial Gumô Vibe Tech com símbolo 04A */}
        <header className="proposal-public-header">
          <div className="proposal-brand-lockup">
            <span className="proposal-brand-tile" aria-hidden="true">
              <Symbol04A size={24} accent="#7C3AED" />
            </span>
            <div>
              <div className="proposal-brand-name">
                Gumô <span>Vibe Tech</span>
              </div>
              <div className="proposal-brand-sub mono">PROPOSTA COMERCIAL</div>
            </div>
          </div>

          <span
            className={`pill ${
              proposal.status === "accepted"
                ? "pill-success"
                : proposal.status === "declined"
                ? "pill-danger"
                : proposal.is_expired
                ? "pill-warning"
                : "pill-cyan"
            }`}
          >
            <span className="pill-dot" />
            {proposal.status === "accepted"
              ? "Proposta Aprovada"
              : proposal.status === "declined"
              ? "Proposta Recusada"
              : proposal.is_expired
              ? "Proposta Vencida"
              : "Aguardando Aprovação"}
          </span>
        </header>

        {/* Hero da proposta */}
        <section className="proposal-card proposal-hero">
          <div className="proposal-meta-row">
            <span className="pill pill-accent">{proposal.product_name}</span>
            <span className="mono proposal-meta-text">
              Preparada para <strong>{proposal.client_name}</strong>
            </span>
            {proposal.valid_until && (
              <span className="mono proposal-meta-text">
                · Válida até {formatDateBr(proposal.valid_until)}
              </span>
            )}
          </div>

          <h1 className="proposal-title">{proposal.title}</h1>
          <p className="proposal-summary">{proposal.summary}</p>

          {/* Investimento */}
          <div className="proposal-pricing-grid">
            <div className="proposal-price-box">
              <div className="metric-mini-label">Implantação / Setup</div>
              <div className="proposal-price-val mono">
                {proposal.setup_cents > 0
                  ? formatBRLFromCents(proposal.setup_cents)
                  : "Isento"}
              </div>
              <div className="proposal-price-note">Pagamento único na contratação</div>
            </div>

            <div className="proposal-price-box is-featured">
              <div className="metric-mini-label">Mensalidade Recorrente</div>
              <div className="proposal-price-val mono">
                {proposal.mrr_cents > 0
                  ? `${formatBRLFromCents(proposal.mrr_cents)}/mês`
                  : "Projeto fechado"}
              </div>
              <div className="proposal-price-note">
                Cobrança via Pix com emissão automática e suporte contínuo
              </div>
            </div>
          </div>
        </section>

        {/* Escopo e Entregas */}
        {Array.isArray(proposal.deliverables) && proposal.deliverables.length > 0 && (
          <section className="proposal-card">
            <h2 className="section-title" style={{ marginBottom: 14 }}>
              Escopo &amp; Entregas Inclusas
            </h2>
            <ul className="proposal-deliverables">
              {proposal.deliverables.map((item, idx) => (
                <li key={`${idx}-${item}`} className="proposal-deliverable-item">
                  <span className="proposal-check-badge mono">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Bloco de Aprovação */}
        <section className="proposal-card">
          {errorMsg && (
            <div className="alert-banner is-danger" role="alert">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="alert-banner is-info" role="status">
              {successMsg}
            </div>
          )}

          {proposal.status === "accepted" ? (
            <div className="proposal-status-box is-accepted">
              <h2 className="section-title" style={{ color: "#10B981", marginBottom: 6 }}>
                Proposta aprovada ✓
              </h2>
              <p style={{ margin: "0 0 14px 0", color: "var(--text-secondary)", fontSize: 14 }}>
                Aprovada por <strong>{proposal.accepted_by || proposal.client_name}</strong>
                {proposal.accepted_at ? ` em ${formatDateBr(proposal.accepted_at)}` : ""}.
              </p>
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                Falar no WhatsApp
              </a>
            </div>
          ) : proposal.status === "declined" ? (
            <div className="proposal-status-box">
              <h2 className="section-title" style={{ marginBottom: 6 }}>
                Proposta marcada como recusada
              </h2>
              <p style={{ margin: "0 0 14px 0", color: "var(--text-secondary)", fontSize: 14 }}>
                Registrada por <strong>{proposal.accepted_by || proposal.client_name}</strong>. Se
                quiser revisar o escopo ou negociar condições, chame a gente no WhatsApp.
              </p>
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                Falar no WhatsApp
              </a>
            </div>
          ) : proposal.is_expired ? (
            <div className="proposal-status-box" role="status">
              <h2 className="section-title" style={{ marginBottom: 6 }}>
                Proposta vencida
              </h2>
              <p style={{ margin: "0 0 14px 0", color: "var(--text-secondary)", fontSize: 14 }}>
                Esta proposta era válida até{" "}
                <strong>{proposal.valid_until ? formatDateBr(proposal.valid_until) : "a data combinada"}</strong>{" "}
                e não pode mais ser aprovada online. Fale com a gente para receber uma versão
                atualizada.
              </p>
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                Falar no WhatsApp
              </a>
            </div>
          ) : (
            <div>
              <h2 className="section-title" style={{ marginBottom: 6 }}>
                Aprovação Online
              </h2>
              <p className="section-desc" style={{ marginBottom: 18 }}>
                Confirme seu nome completo para formalizar o aceite desta proposta e iniciar a
                implantação com a Gumô Vibe Tech.
              </p>

              <div
                className="form-grid"
                style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", marginBottom: 18 }}
              >
                <div className="field">
                  <label htmlFor="pub-name">Seu nome completo *</label>
                  <input
                    id="pub-name"
                    className="input"
                    value={responderName}
                    onChange={(e) => setResponderName(e.target.value)}
                    placeholder="Ex.: Maria Oliveira"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="pub-email">Seu e-mail (opcional)</label>
                  <input
                    id="pub-email"
                    type="email"
                    className="input"
                    value={responderEmail}
                    onChange={(e) => setResponderEmail(e.target.value)}
                    placeholder="maria@empresa.com.br"
                  />
                </div>
              </div>

              <div className="proposal-action-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={submitting}
                  onClick={() => handleRespond("accept")}
                >
                  {submitting ? "Confirmando..." : "Aprovar Proposta"}
                </button>
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn"
                >
                  Falar no WhatsApp
                </a>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={submitting}
                  onClick={() => handleRespond("decline")}
                >
                  Recusar
                </button>
              </div>
            </div>
          )}
        </section>

        <footer className="proposal-public-footer mono">
          Gumô Vibe Tech · Engenharia de Software &amp; Produtos Digitais
        </footer>
      </div>
    </div>
  );
}
