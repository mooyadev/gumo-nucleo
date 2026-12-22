"use client";

import { useMemo, useState } from "react";
import { BRAND_PRODUCTS, BRAND_PRODUCT_MAP } from "@/lib/assets-engine";
import {
  CONTENT_CHANNELS,
  CONTENT_CHANNEL_MAP,
  CONTENT_FORMATS,
  CONTENT_FORMAT_MAP,
  CONTENT_STATUSES,
  CONTENT_STATUS_MAP,
  computeContentCounts,
  formatMuseBrief,
} from "@/lib/content-engine";
import { useConfirmDialog } from "@/components/confirm-dialog";
import { CheckIcon } from "@/components/icons";

const EMPTY_FORM = {
  id: "",
  title: "",
  product_slug: "gumo-vibe-tech",
  channel: "instagram",
  format: "carousel",
  status: "idea",
  scheduled_for: "",
  hook: "",
  caption: "",
  cta: "",
  published_url: "",
};

function formatDateBr(dateStr) {
  if (!dateStr) return "Sem data";
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) {
    const [y, m, d] = String(dateStr).split("-");
    return `${d}/${m}/${y}`;
  }
  return dateStr;
}

export function ContentClient({
  initialItems = [],
  initialCounts = null,
  dbReady = true,
  dbError = null,
}) {
  const [confirmAction, confirmDialog] = useConfirmDialog();
  const [items, setItems] = useState(initialItems);
  const [counts, setCounts] = useState(initialCounts || computeContentCounts(initialItems));
  const [viewMode, setViewMode] = useState("kanban"); // 'kanban' | 'list'

  // Filtros
  const [searchQuery, setSearchQuery] = useState("");
  const [productFilter, setProductFilter] = useState("all");
  const [channelFilter, setChannelFilter] = useState("all");

  // Modal de edição/criação
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [copiedTag, setCopiedTag] = useState("");
  const [feedback, setFeedback] = useState({ type: "", text: "" });

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (productFilter !== "all" && item.product_slug !== productFilter) return false;
      if (channelFilter !== "all" && item.channel !== channelFilter) return false;
      if (q) {
        const hay = [item.title, item.hook, item.caption, item.cta, item.product_slug, item.channel]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, searchQuery, productFilter, channelFilter]);

  const itemsByStatus = useMemo(() => {
    const grouped = Object.fromEntries(CONTENT_STATUSES.map((s) => [s.id, []]));
    for (const item of filteredItems) {
      const key = grouped[item.status] ? item.status : "idea";
      grouped[key].push(item);
    }
    return grouped;
  }, [filteredItems]);

  const copyBrief = async (tag, item) => {
    try {
      const brief = formatMuseBrief(item);
      await navigator.clipboard.writeText(brief);
      setCopiedTag(tag);
      setFeedback({
        type: "info",
        text: `Briefing de "${item.title || "pauta"}" copiado no padrão v2.7 pronto para colar no Muse.`,
      });
      setTimeout(() => {
        setCopiedTag((prev) => (prev === tag ? "" : prev));
      }, 1800);
    } catch {
      setFeedback({ type: "danger", text: "Não foi possível copiar o briefing." });
    }
  };

  const refreshContent = async () => {
    try {
      const res = await fetch("/api/content", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.items)) setItems(data.items);
      if (data.counts) setCounts(data.counts);
    } catch {
      // mantém estado atual
    }
  };

  const openNewModal = (defaultStatus = "idea") => {
    setForm({ ...EMPTY_FORM, status: defaultStatus });
    setModalOpen(true);
  };

  const openEditModal = (item) => {
    setForm({
      id: item.id,
      title: item.title || "",
      product_slug: item.product_slug || "gumo-vibe-tech",
      channel: item.channel || "instagram",
      format: item.format || "carousel",
      status: item.status || "idea",
      scheduled_for: item.scheduled_for || "",
      hook: item.hook || "",
      caption: item.caption || "",
      cta: item.cta || "",
      published_url: item.published_url || "",
    });
    setModalOpen(true);
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (!form.title.trim() || saving) return;
    setSaving(true);
    setFeedback({ type: "", text: "" });

    try {
      const isEdit = Boolean(form.id);
      const url = isEdit ? `/api/content/${form.id}` : "/api/content";
      const res = await fetch(url, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title.trim(),
          product_slug: form.product_slug,
          channel: form.channel,
          format: form.format,
          status: form.status,
          scheduled_for: form.scheduled_for || null,
          hook: form.hook.trim(),
          caption: form.caption.trim(),
          cta: form.cta.trim(),
          published_url: form.published_url.trim(),
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao salvar pauta." });
      } else {
        setModalOpen(false);
        setFeedback({
          type: "info",
          text: isEdit
            ? `Pauta "${data.item.title}" atualizada.`
            : `Pauta "${data.item.title}" criada no estúdio.`,
        });
        await refreshContent();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao salvar pauta." });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatusChange = async (item, nextStatus) => {
    if (busyId || item.status === nextStatus) return;
    setBusyId(item.id);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch(`/api/content/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao mover status." });
      } else {
        const label = CONTENT_STATUS_MAP[nextStatus]?.label || nextStatus;
        setFeedback({ type: "info", text: `"${item.title}" movido para ${label}.` });
        await refreshContent();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao atualizar status." });
    } finally {
      setBusyId("");
    }
  };

  const handleDelete = async (item) => {
    if (busyId) return;
    if (!(await confirmAction({ title: `Excluir a pauta "${item.title}"?`, message: "Esta ação não pode ser desfeita.", confirmLabel: "Excluir pauta", tone: "danger" }))) return;
    setBusyId(item.id);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch(`/api/content/${item.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao excluir pauta." });
      } else {
        setFeedback({ type: "info", text: `Pauta "${item.title}" removida.` });
        await refreshContent();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao excluir pauta." });
    } finally {
      setBusyId("");
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Estúdio de Conteúdo</h1>
          <p className="page-subtitle">
            Pipeline editorial da Gumô Vibe Tech — ideias, roteiros, agendamento e briefs v2.7.
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <div className="infra-tabs" style={{ marginBottom: 0 }} role="tablist" aria-label="Modo de visualização">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "kanban"}
              className={`infra-tab ${viewMode === "kanban" ? "is-active" : ""}`}
              onClick={() => setViewMode("kanban")}
            >
              Kanban
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "list"}
              className={`infra-tab ${viewMode === "list" ? "is-active" : ""}`}
              onClick={() => setViewMode("list")}
            >
              Lista
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openNewModal("idea")}
            disabled={!dbReady}
          >
            + Nova Pauta
          </button>
        </div>
      </div>

      {!dbReady && dbError && (
        <div className="alert-banner" role="status">
          <strong>Modo somente leitura (D1 pendente):</strong> {dbError}
        </div>
      )}

      {feedback.text && (
        <div
          className={`alert-banner ${feedback.type === "danger" ? "is-danger" : "is-info"}`}
          role="status"
        >
          {feedback.text}
        </div>
      )}

      {/* 4 KPI Cards */}
      <section className="kpi-grid" aria-label="Indicadores do Estúdio de Conteúdo">
        <article className="kpi-card" style={{ "--kpi-accent": "#7C3AED" }}>
          <div className="kpi-label">
            <span>Ideias / Rascunhos</span>
            <span className="pill mono">{counts.total} total</span>
          </div>
          <div className="kpi-value mono">{counts.ideasAndDrafts}</div>
          <div className="kpi-meta">
            {counts.idea} ideia{counts.idea === 1 ? "" : "s"} · {counts.draft} rascunho
            {counts.draft === 1 ? "" : "s"}
          </div>
        </article>

        <article className="kpi-card" style={{ "--kpi-accent": "#F59E0B" }}>
          <div className="kpi-label">
            <span>Em Revisão</span>
            <span className="pill mono pill-warning">Review</span>
          </div>
          <div className="kpi-value mono">{counts.review}</div>
          <div className="kpi-meta">Roteiros aguardando aprovação visual/copy</div>
        </article>

        <article className="kpi-card" style={{ "--kpi-accent": "#06B6D4" }}>
          <div className="kpi-label">
            <span>Agendados</span>
            <span className="pill mono pill-cyan">Calendário</span>
          </div>
          <div className="kpi-value mono">{counts.scheduled}</div>
          <div className="kpi-meta">Pautas prontas na fila de publicação</div>
        </article>

        <article className="kpi-card" style={{ "--kpi-accent": "#10B981" }}>
          <div className="kpi-label">
            <span>Publicados</span>
            <span className="pill mono pill-success">No ar</span>
          </div>
          <div className="kpi-value mono is-positive">{counts.published}</div>
          <div className="kpi-meta">Conteúdos publicados nos canais oficiais</div>
        </article>
      </section>

      {/* Filtros */}
      <div className="clients-controls">
        <input
          type="search"
          className="input"
          placeholder="Buscar pauta por título, gancho, legenda ou CTA..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <select
          className="select"
          value={productFilter}
          onChange={(e) => setProductFilter(e.target.value)}
          aria-label="Filtrar pautas por produto"
        >
          <option value="all">Todos os produtos</option>
          {BRAND_PRODUCTS.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.name}
            </option>
          ))}
        </select>
        <select
          className="select"
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          aria-label="Filtrar pautas por canal"
        >
          <option value="all">Todos os canais</option>
          {CONTENT_CHANNELS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {/* ====================================================================
          VISÃO KANBAN (5 COLUNAS)
         ==================================================================== */}
      {viewMode === "kanban" ? (
        <div className="kanban-board" aria-label="Quadro Kanban de Conteúdo">
          {CONTENT_STATUSES.map((col) => {
            const colItems = itemsByStatus[col.id] || [];
            return (
              <section key={col.id} className="kanban-col">
                <div className="kanban-col-head">
                  <span className={`pill ${col.pillClass}`}>
                    <span className="pill-dot" />
                    {col.label}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span className="mono" style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
                      {colItems.length}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ height: 24, padding: "0 7px", fontSize: 12 }}
                      title={`Nova pauta em ${col.label}`}
                      onClick={() => openNewModal(col.id)}
                      disabled={!dbReady}
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="kanban-col-list">
                  {colItems.length === 0 ? (
                    <div className="kanban-empty">Sem pautas</div>
                  ) : (
                    colItems.map((item) => {
                      const product = BRAND_PRODUCT_MAP[item.product_slug];
                      const channel = CONTENT_CHANNEL_MAP[item.channel];
                      const format = CONTENT_FORMAT_MAP[item.format];

                      return (
                        <article key={item.id} className="kanban-card">
                          <div className="kanban-card-top">
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                              <span
                                className="product-accent-dot"
                                style={{ backgroundColor: product?.accent || "#7C3AED" }}
                              />
                              <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-secondary)" }}>
                                {product?.name || item.product_slug}
                              </span>
                            </span>
                            {item.scheduled_for && (
                              <span className="mono" style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
                                {formatDateBr(item.scheduled_for)}
                              </span>
                            )}
                          </div>

                          <h3 className="kanban-card-title">{item.title}</h3>

                          {item.hook && (
                            <p className="kanban-card-hook">{item.hook}</p>
                          )}

                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <span className="pill" style={{ fontSize: 10.5, padding: "2px 7px" }}>
                              {channel?.label || item.channel}
                            </span>
                            <span className="pill" style={{ fontSize: 10.5, padding: "2px 7px" }}>
                              {format?.label || item.format}
                            </span>
                          </div>

                          <div className="kanban-card-controls">
                            <select
                              className="select input-sm"
                              style={{ flex: 1, minWidth: 110 }}
                              aria-label={`Mover status de ${item.title}`}
                              value={item.status}
                              disabled={!dbReady || busyId === item.id}
                              onChange={(e) => handleQuickStatusChange(item, e.target.value)}
                            >
                              {CONTENT_STATUSES.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => copyBrief(`brief-${item.id}`, item)}
                            >
                              {copiedTag === `brief-${item.id}` ? <><CheckIcon /> Brief</> : "Muse"}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => openEditModal(item)}
                            >
                              Editar
                            </button>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        /* ==================================================================
           VISÃO LISTA
           ================================================================== */
        <section className="card">
          {filteredItems.length === 0 ? (
            <div className="license-empty">
              <p style={{ margin: "0 0 12px 0" }}>
                Nenhuma pauta editorial cadastrada para os filtros atuais.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openNewModal("idea")}
                disabled={!dbReady}
              >
                + Nova Pauta
              </button>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Pauta / Gancho</th>
                    <th>Produto</th>
                    <th>Canal &amp; Formato</th>
                    <th>Data</th>
                    <th>Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((item) => {
                    const product = BRAND_PRODUCT_MAP[item.product_slug];
                    const channel = CONTENT_CHANNEL_MAP[item.channel];
                    const format = CONTENT_FORMAT_MAP[item.format];
                    const statusInfo = CONTENT_STATUS_MAP[item.status] || CONTENT_STATUSES[0];

                    return (
                      <tr key={item.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{item.title}</div>
                          {item.hook && (
                            <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                              {item.hook}
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                            <span
                              className="product-accent-dot"
                              style={{ backgroundColor: product?.accent || "#7C3AED" }}
                            />
                            <span style={{ fontWeight: 600 }}>
                              {product?.name || item.product_slug}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div>{channel?.label || item.channel}</div>
                          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            {format?.label || item.format}
                          </div>
                        </td>
                        <td className="mono">{formatDateBr(item.scheduled_for)}</td>
                        <td>
                          <span className={`pill ${statusInfo.pillClass}`}>
                            <span className="pill-dot" />
                            {statusInfo.label}
                          </span>
                        </td>
                        <td>
                          <div className="license-actions-wrap">
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => copyBrief(`brief-${item.id}`, item)}
                            >
                              {copiedTag === `brief-${item.id}`
                                ? <><CheckIcon /> Brief Copiado</>
                                : "Copiar Brief pro Muse"}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => openEditModal(item)}
                              disabled={!dbReady}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => handleDelete(item)}
                              disabled={!dbReady || busyId === item.id}
                            >
                              Excluir
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ====================================================================
          MODAL: NOVA / EDITAR PAUTA
         ==================================================================== */}
      {modalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={form.id ? "Editar pauta" : "Nova pauta"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <form className="license-modal" onSubmit={handleSave}>
            <div
              className="section-header"
              style={{
                padding: "18px 20px",
                marginBottom: 0,
                borderBottom: "1px solid var(--border)",
              }}
            >
              <div>
                <h2 className="section-title">
                  {form.id ? "Editar Pauta Editorial" : "Nova Pauta Editorial"}
                </h2>
                <p className="section-desc">
                  Estruture gancho, roteiro e CTA — e copie o briefing v2.7 pronto pro Muse em 1
                  clique.
                </p>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setModalOpen(false)}>
                Fechar
              </button>
            </div>

            <div className="license-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="cnt-title">Título da Pauta *</label>
                  <input
                    id="cnt-title"
                    className="input"
                    required
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Ex.: Como o Gumô Flow automatiza orçamento + Pix em 30s"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cnt-product">Produto</label>
                  <select
                    id="cnt-product"
                    className="select"
                    value={form.product_slug}
                    onChange={(e) => setForm({ ...form, product_slug: e.target.value })}
                  >
                    {BRAND_PRODUCTS.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name} ({p.accent})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cnt-channel">Canal</label>
                  <select
                    id="cnt-channel"
                    className="select"
                    value={form.channel}
                    onChange={(e) => setForm({ ...form, channel: e.target.value })}
                  >
                    {CONTENT_CHANNELS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cnt-format">Formato</label>
                  <select
                    id="cnt-format"
                    className="select"
                    value={form.format}
                    onChange={(e) => setForm({ ...form, format: e.target.value })}
                  >
                    {CONTENT_FORMATS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cnt-status">Status</label>
                  <select
                    id="cnt-status"
                    className="select"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                  >
                    {CONTENT_STATUSES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cnt-date">Data Agendada</label>
                  <input
                    id="cnt-date"
                    type="date"
                    className="input mono"
                    value={form.scheduled_for}
                    onChange={(e) => setForm({ ...form, scheduled_for: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="cnt-url">Link Publicado (opcional)</label>
                  <input
                    id="cnt-url"
                    type="url"
                    className="input"
                    value={form.published_url}
                    onChange={(e) => setForm({ ...form, published_url: e.target.value })}
                    placeholder="https://instagram.com/p/..."
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="cnt-hook">Gancho (Hook)</label>
                  <input
                    id="cnt-hook"
                    className="input"
                    value={form.hook}
                    onChange={(e) => setForm({ ...form, hook: e.target.value })}
                    placeholder="Frase de impacto da primeira tela / primeiros 3 segundos"
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="cnt-caption">Legenda / Roteiro</label>
                  <textarea
                    id="cnt-caption"
                    className="textarea"
                    rows={5}
                    value={form.caption}
                    onChange={(e) => setForm({ ...form, caption: e.target.value })}
                    placeholder={"Slide 1: Problema real...\nSlide 2: Como o produto resolve...\nSlide 3: Demonstração..."}
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="cnt-cta">CTA (Chamada para Ação)</label>
                  <input
                    id="cnt-cta"
                    className="input"
                    value={form.cta}
                    onChange={(e) => setForm({ ...form, cta: e.target.value })}
                    placeholder="Ex.: Comente FLOW para receber o link de demonstração."
                  />
                </div>
              </div>
            </div>

            <div
              className="license-modal-footer"
              style={{ justifyContent: "space-between", flexWrap: "wrap" }}
            >
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => copyBrief("modal-brief", form)}
                >
                  {copiedTag === "modal-brief" ? <><CheckIcon /> Brief Copiado</> : "Copiar Brief pro Muse"}
                </button>
                {form.id && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      await handleDelete({ id: form.id, title: form.title });
                      setModalOpen(false);
                    }}
                  >
                    Excluir
                  </button>
                )}
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Salvando..." : form.id ? "Salvar Pauta" : "Criar Pauta"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
      {confirmDialog}
    </div>
  );
}
