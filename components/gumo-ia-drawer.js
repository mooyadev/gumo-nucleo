"use client";

import { useEffect, useState } from "react";
import { BrandIconGumoIA } from "@/components/brand-marks";
import { getRouteMeta } from "@/lib/navigation";

const CONTEXT_PROMPTS = [
  "Resuma a saúde operacional dos produtos ativos agora.",
  "Quais custos de infra mais pesam no meu resultado mensal?",
  "Crie um checklist rápido de deploy da Onda 1 no Cloudflare Workers.",
];

export function GumoIADrawer({ open, onClose, pathname, hasGeminiKey }) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const routeMeta = getRouteMeta(pathname);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const sendMessage = async (textOverride) => {
    const prompt = String(textOverride ?? input).trim();
    if (!prompt || loading) return;

    setInput("");
    setError("");
    const userMsg = { role: "user", text: prompt };
    setMessages((prev) => [...prev, userMsg]);

    if (!hasGeminiKey) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: "A chave GEMINI_API_KEY ainda não está configurada neste Worker. Adicione o secret na Cloudflare (wrangler secret put GEMINI_API_KEY) ou em .dev.vars para ativar respostas ao vivo da Gumô IA.",
        },
      ]);
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          contextRoute: pathname,
          contextTitle: routeMeta.label,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Não foi possível obter resposta da Gumô IA.");
      } else {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", text: data.reply || "Sem resposta retornada." },
        ]);
      }
    } catch {
      setError("Falha de rede ao consultar /api/ai/chat.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        className="ai-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Drawer contextual Gumô IA"
      >
        <div className="ai-drawer-header">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <BrandIconGumoIA size={26} />
            <span className="pill mono">{routeMeta.label}</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 34, height: 34, padding: 0 }}
            onClick={onClose}
            aria-label="Fechar Gumô IA"
          >
            ✕
          </button>
        </div>

        <div className="ai-drawer-body">
          {!hasGeminiKey ? (
            <div className="ai-notice-card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <strong>GEMINI_API_KEY não configurada</strong>
                <span className="pill pill-warning mono">Standby</span>
              </div>
              <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                O drawer contextual da <strong>Gumô IA</strong> já está integrado ao Cockpit. Para
                ativar respostas em tempo real com Gemini, configure o secret no Cloudflare
                Workers ou em <code>.dev.vars</code>:
              </p>
              <div className="ai-code-block">npx wrangler secret put GEMINI_API_KEY</div>
            </div>
          ) : (
            <div className="ai-notice-card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <strong>Gumô IA conectada</strong>
                <span className="pill pill-success mono">Ativa</span>
              </div>
              <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                Assistente contextual ciente da rota atual (<strong>{routeMeta.label}</strong>) e
                dos dados operacionais do D1.
              </p>
            </div>
          )}

          <div>
            <div className="sidebar-section-title" style={{ paddingLeft: 0 }}>
              Sugestões rápidas
            </div>
            <div className="ai-prompt-chips">
              {CONTEXT_PROMPTS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="ai-chip"
                  onClick={() => sendMessage(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>

          {messages.length > 0 && (
            <div className="ai-messages">
              {messages.map((msg, idx) => (
                <div
                  key={`${msg.role}-${idx}`}
                  className={`ai-bubble ${msg.role === "user" ? "is-user" : "is-assistant"}`}
                >
                  {msg.text}
                </div>
              ))}
            </div>
          )}

          {error && (
            <div className="alert-banner is-danger" style={{ marginBottom: 0 }}>
              {error}
            </div>
          )}
        </div>

        <form
          className="ai-drawer-footer"
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
        >
          <input
            type="text"
            className="input"
            placeholder={
              hasGeminiKey
                ? "Pergunte algo para a Gumô IA..."
                : "Teste o fluxo ou configure GEMINI_API_KEY..."
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
          />
          <button type="submit" className="btn btn-primary" disabled={loading || !input.trim()}>
            {loading ? "..." : "Enviar"}
          </button>
        </form>
      </aside>
    </>
  );
}
