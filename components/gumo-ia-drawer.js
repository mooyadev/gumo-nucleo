"use client";

import { useEffect, useRef, useState } from "react";
import { BrandIconGumoIA } from "@/components/brand-marks";
import { parseMarkdownBlocks } from "@/lib/markdown";
import { getRouteMeta } from "@/lib/navigation";
import { CheckIcon, CloseIcon } from "@/components/icons";

function renderInlineTokens(tokens, keyPrefix) {
  return tokens.map((tok, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (tok.type) {
      case "code":
        return (
          <code key={key} className="ai-md-code">
            {tok.text}
          </code>
        );
      case "link":
        return (
          <a
            key={key}
            href={tok.href}
            target="_blank"
            rel="noopener noreferrer"
            className="ai-md-link"
          >
            {tok.label}
          </a>
        );
      case "bold_italic":
        return (
          <strong key={key}>
            <em>{renderInlineTokens(tok.children || [], `${key}-bi`)}</em>
          </strong>
        );
      case "bold":
        return (
          <strong key={key} className="ai-md-strong">
            {renderInlineTokens(tok.children || [], `${key}-b`)}
          </strong>
        );
      case "italic":
        return (
          <em key={key}>{renderInlineTokens(tok.children || [], `${key}-i`)}</em>
        );
      case "text":
      default:
        return <span key={key}>{tok.text}</span>;
    }
  });
}

/**
 * Renderizador seguro de Markdown em React (elementos React puros, sem HTML cru).
 */
export function MarkdownContent({ text }) {
  const blocks = parseMarkdownBlocks(text);
  if (blocks.length === 0) return null;

  return (
    <div className="ai-md-root">
      {blocks.map((block, idx) => {
        const key = `ai-md-${idx}`;
        switch (block.type) {
          case "heading": {
            const content = renderInlineTokens(block.tokens, `${key}-h`);
            if (block.level <= 2) {
              return (
                <h2 key={key} className="ai-md-h2">
                  {content}
                </h2>
              );
            }
            if (block.level === 3) {
              return (
                <h3 key={key} className="ai-md-h3">
                  {content}
                </h3>
              );
            }
            return (
              <h4 key={key} className="ai-md-h4">
                {content}
              </h4>
            );
          }
          case "code_block":
            return (
              <pre key={key} className="ai-md-pre">
                <code>{block.code}</code>
              </pre>
            );
          case "hr":
            return <hr key={key} className="ai-md-hr" />;
          case "blockquote":
            return (
              <blockquote key={key} className="ai-md-quote">
                {block.lines.map((lineTokens, li) => (
                  <p key={`${key}-q-${li}`}>
                    {renderInlineTokens(lineTokens, `${key}-q-${li}`)}
                  </p>
                ))}
              </blockquote>
            );
          case "ul":
            return (
              <ul key={key} className="ai-md-list">
                {block.items.map((itemTokens, li) => (
                  <li key={`${key}-ul-${li}`}>
                    {renderInlineTokens(itemTokens, `${key}-ul-${li}`)}
                  </li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={key} className="ai-md-list is-ordered">
                {block.items.map((itemTokens, li) => (
                  <li key={`${key}-ol-${li}`}>
                    {renderInlineTokens(itemTokens, `${key}-ol-${li}`)}
                  </li>
                ))}
              </ol>
            );
          case "paragraph":
          default:
            return (
              <p key={key} className="ai-md-p">
                {(block.lines || []).map((lineTokens, li) => (
                  <span key={`${key}-p-${li}`}>
                    {li > 0 && <br />}
                    {renderInlineTokens(lineTokens, `${key}-p-${li}`)}
                  </span>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}

const QUICK_CHIPS = [
  {
    label: "Resumo executivo",
    prompt:
      "Faça um resumo executivo direto do estado atual da Gumô Vibe Tech com base nos números reais do D1 (MRR, custo de infra, lucro líquido, clientes, licenças, ideias, feedbacks e pautas).",
  },
  {
    label: "Priorizar ideias",
    prompt:
      "Analise o Banco de Ideias atual e recomende as 3 prioridades imediatas considerando Impacto × Esforço e foco em receita recorrente.",
  },
  {
    label: "Feedbacks críticos",
    prompt:
      "Liste os feedbacks de pilotos abertos mais críticos/urgentes e sugira o próximo prompt pronto para eu colar no Antigravity Remote.",
  },
  {
    label: "Criar pauta pro Muse",
    prompt:
      "Sugira uma pauta editorial de alto impacto no padrão v2.7 pronta para colar no Muse (com produto, cor oficial, canal, formato, gancho, roteiro e CTA).",
  },
];

export function GumoIADrawer({ open, onClose, pathname, hasGeminiKey }) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [configured, setConfigured] = useState(Boolean(hasGeminiKey));
  const [modelName, setModelName] = useState("gemini-4-hydrogen");
  const [copiedIndex, setCopiedIndex] = useState(-1);
  const messagesEndRef = useRef(null);
  const routeMeta = getRouteMeta(pathname);

  useEffect(() => {
    setConfigured(Boolean(hasGeminiKey));
  }, [hasGeminiKey]);

  useEffect(() => {
    if (!open) return undefined;

    let cancelled = false;
    fetch("/api/ai/chat", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.configured === "boolean") {
          setConfigured(data.configured);
          if (data.model) setModelName(data.model);
        }
      })
      .catch(() => {
        // mantém status atual vindo do SSR
      });

    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (open && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, loading, open]);

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;

  const copyReply = async (idx, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(idx);
      setTimeout(() => {
        setCopiedIndex((prev) => (prev === idx ? -1 : prev));
      }, 1800);
    } catch {
      // ignora erro de permissão de clipboard
    }
  };

  const sendMessage = async (textOverride) => {
    const messageText = String(textOverride ?? input).trim();
    if (!messageText || loading) return;

    const historySnapshot = messages.slice(-12).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setInput("");
    setError("");
    setMessages((prev) => [...prev, { role: "user", text: messageText }]);
    setLoading(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: messageText,
          history: historySnapshot,
          contextRoute: pathname,
          contextTitle: routeMeta.label,
        }),
      });
      const data = await res.json();

      if (typeof data?.configured === "boolean") {
        setConfigured(data.configured);
      }
      if (data?.model) {
        setModelName(data.model);
      }

      if (!res.ok) {
        setError(data?.error || "Não foi possível obter resposta da Gumô IA.");
      } else {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: data.reply || "Sem resposta retornada.",
            model: data.model || modelName,
          },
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
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <BrandIconGumoIA size={26} />
            <span
              className={`pill mono ${configured ? "pill-success" : "pill-warning"}`}
              style={{ fontSize: 11 }}
            >
              <span className="pill-dot" />
              {configured ? "Gemini Conectado" : "Chave API pendente"}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {messages.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setMessages([]);
                  setError("");
                }}
                title="Limpar conversa desta sessão"
              >
                Limpar
              </button>
            )}
            <button
              type="button"
              className="icon-btn ai-drawer-close-btn"
              onClick={onClose}
              aria-label="Fechar Gumô IA"
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        <div className="ai-drawer-body">
          {!configured ? (
            <div className="ai-notice-card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <strong>GEMINI_API_KEY pendente</strong>
                <span className="pill pill-warning mono">Chave API pendente</span>
              </div>
              <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                O co-piloto executivo <strong>Gumô IA</strong> já lê seu snapshot real do D1. Para
                ativar respostas ao vivo ({modelName}), configure o secret no Cloudflare Workers ou
                em <code>.dev.vars</code>:
              </p>
              <div className="ai-code-block">npx wrangler secret put GEMINI_API_KEY</div>
            </div>
          ) : (
            <div className="ai-notice-card">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <strong>Co-piloto Executivo Ativo</strong>
                <span className="pill pill-cyan mono" style={{ fontSize: 11 }}>
                  {modelName}
                </span>
              </div>
              <p style={{ margin: 0, color: "var(--text-secondary)" }}>
                Conectado ao snapshot read-only do D1 (MRR, infra, clientes, licenças,{" "}
                <code>/conteudo</code>, Córtex e pilotos). Tela atual:{" "}
                <strong>{routeMeta.label}</strong>.
              </p>
            </div>
          )}

          <div>
            <div className="sidebar-section-title" style={{ paddingLeft: 0 }}>
              Atalhos rápidos
            </div>
            <div className="ai-prompt-chips">
              {QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="ai-chip"
                  disabled={loading}
                  onClick={() => sendMessage(chip.prompt)}
                >
                  {chip.label}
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
                  {msg.role === "user" ? (
                    <div>{msg.text}</div>
                  ) : (
                    <>
                      <MarkdownContent text={msg.text} />
                      <div className="ai-bubble-actions">
                        <span className="mono" style={{ fontSize: 10.5, color: "var(--text-tertiary)" }}>
                          {msg.model || modelName}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm ai-copy-btn"
                          onClick={() => copyReply(idx, msg.text)}
                        >
                          {copiedIndex === idx ? <><CheckIcon /> Copiado</> : "Copiar"}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
              {loading && (
                <div className="ai-bubble is-assistant" style={{ opacity: 0.78 }}>
                  Analisando snapshot do D1...
                </div>
              )}
              <div ref={messagesEndRef} />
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
            enterKeyHint="send"
            autoComplete="off"
            placeholder={
              configured
                ? "Pergunte sobre MRR, ideias, pilotos ou peça um prompt..."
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
