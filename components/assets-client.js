"use client";

import { useMemo, useRef, useState } from "react";
import { Symbol04A } from "@/components/brand-marks";
import {
  ASSET_CATEGORIES,
  ASSET_CATEGORY_MAP,
  BRAND_PALETTE_SWATCHES,
  BRAND_PRODUCTS,
  BRAND_PRODUCT_MAP,
  MAX_ASSET_BYTES,
  buildOfficial04ASvg,
  formatBytes,
  isPreviewableImageMime,
} from "@/lib/assets-engine";
import { useConfirmDialog } from "@/components/confirm-dialog";
import { CheckIcon } from "@/components/icons";

function formatDateBr(isoStr) {
  if (!isoStr) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(isoStr));
  } catch {
    return isoStr;
  }
}

export function AssetsClient({
  initialAssets = [],
  initialStats = { totalCount: 0, totalBytes: 0, filteredCount: 0, filteredBytes: 0 },
  r2Configured = false,
  dbReady = true,
  dbError = null,
}) {
  const [confirmAction, confirmDialog] = useConfirmDialog();
  const [assets, setAssets] = useState(initialAssets);
  const [stats, setStats] = useState(initialStats);

  // Bloco 1: Cofre Visual v2.7 (SVG 04A oficial por produto)
  const [svgProductSlug, setSvgProductSlug] = useState("gumo-vibe-tech");
  const [copiedTag, setCopiedTag] = useState("");
  const [feedback, setFeedback] = useState({ type: "", text: "" });

  // Bloco 2: Upload Drag & Drop R2
  const fileInputRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploadForm, setUploadForm] = useState({
    product_slug: "gumo-vibe-tech",
    category: "logo",
    title: "",
    tags: "",
    notes: "",
  });
  const [uploading, setUploading] = useState(false);

  // Filtros do cofre R2
  const [searchQuery, setSearchQuery] = useState("");
  const [productFilter, setProductFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");

  // Modal de edição de metadados
  const [editAsset, setEditAsset] = useState(null);
  const [editForm, setEditForm] = useState({
    title: "",
    product_slug: "gumo-vibe-tech",
    category: "other",
    tags: "",
    notes: "",
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [busyId, setBusyId] = useState("");

  const selectedSvgProduct =
    BRAND_PRODUCT_MAP[svgProductSlug] || BRAND_PRODUCTS[0];

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((asset) => {
      if (productFilter !== "all" && asset.product_slug !== productFilter) return false;
      if (categoryFilter !== "all" && asset.category !== categoryFilter) return false;
      if (q) {
        const hay = [
          asset.title,
          asset.file_name,
          asset.tags,
          asset.notes,
          asset.product_slug,
          asset.category,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assets, searchQuery, productFilter, categoryFilter]);

  const copyText = async (tag, value, message = "") => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTag(tag);
      if (message) setFeedback({ type: "info", text: message });
      setTimeout(() => {
        setCopiedTag((prev) => (prev === tag ? "" : prev));
      }, 1800);
    } catch {
      setFeedback({ type: "danger", text: "Não foi possível copiar para a área de transferência." });
    }
  };

  const refreshAssets = async () => {
    try {
      const res = await fetch("/api/assets", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.assets)) setAssets(data.assets);
      if (data.stats) setStats(data.stats);
    } catch {
      // mantém estado atual
    }
  };

  const pickFile = (file) => {
    if (!file) return;
    if (file.size > MAX_ASSET_BYTES) {
      setFeedback({
        type: "danger",
        text: `Arquivo excede o limite de 25 MB (${formatBytes(file.size)}).`,
      });
      return;
    }
    setSelectedFile(file);
    setUploadForm((prev) => ({
      ...prev,
      title: prev.title || file.name.replace(/\.[^.]+$/, ""),
    }));
  };

  const handleUploadSubmit = async (event) => {
    event.preventDefault();
    if (!selectedFile || uploading) return;

    setUploading(true);
    setFeedback({ type: "", text: "" });

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("product_slug", uploadForm.product_slug);
      formData.append("category", uploadForm.category);
      formData.append("title", uploadForm.title.trim() || selectedFile.name);
      formData.append("tags", uploadForm.tags.trim());
      formData.append("notes", uploadForm.notes.trim());

      const res = await fetch("/api/assets", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();

      if (!res.ok) {
        setFeedback({
          type: "danger",
          text: data?.error || "Erro ao enviar arquivo para o Cloudflare R2.",
        });
      } else {
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        setUploadForm((prev) => ({
          ...prev,
          title: "",
          tags: "",
          notes: "",
        }));
        setFeedback({
          type: "info",
          text: `Ativo "${data.asset.title}" enviado para o R2 (${formatBytes(data.asset.size_bytes)}).`,
        });
        await refreshAssets();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao enviar arquivo." });
    } finally {
      setUploading(false);
    }
  };

  const openEditModal = (asset) => {
    setEditAsset(asset);
    setEditForm({
      title: asset.title || "",
      product_slug: asset.product_slug || "gumo-vibe-tech",
      category: asset.category || "other",
      tags: asset.tags || "",
      notes: asset.notes || "",
    });
  };

  const handleSaveEdit = async (event) => {
    event.preventDefault();
    if (!editAsset || !editForm.title.trim() || savingEdit) return;
    setSavingEdit(true);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch(`/api/assets/${editAsset.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editForm),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao atualizar ativo." });
      } else {
        setEditAsset(null);
        setFeedback({ type: "info", text: `Metadados de "${data.asset.title}" atualizados.` });
        await refreshAssets();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao atualizar ativo." });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteAsset = async (asset) => {
    if (busyId) return;
    if (!(await confirmAction({ title: `Excluir "${asset.title}"?`, message: "O arquivo é removido do D1 e do Cloudflare R2. Esta ação não pode ser desfeita.", confirmLabel: "Excluir arquivo", tone: "danger" }))) return;
    setBusyId(asset.id);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch(`/api/assets/${asset.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao excluir ativo." });
      } else {
        setFeedback({ type: "info", text: `Ativo "${asset.title}" removido do R2 e do D1.` });
        await refreshAssets();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao excluir ativo." });
    } finally {
      setBusyId("");
    }
  };

  const handleDownloadOfficialSvg = () => {
    const svgCode = buildOfficial04ASvg(selectedSvgProduct.accent);
    const blob = new Blob([svgCode], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `04a-${selectedSvgProduct.slug}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Brand Kit &amp; Cloudflare R2</h1>
          <p className="page-subtitle">
            Cofre oficial da identidade visual Gumô Vibe Tech v2.7 (símbolo 04A + paleta) e
            repositório de arquivos no Cloudflare R2.
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span className={`pill ${r2Configured ? "pill-success" : "pill-warning"}`}>
            <span className="pill-dot" />
            {r2Configured ? "R2 Conectado" : "R2 Pendente"}
          </span>
          <span className="pill mono">
            {stats.totalCount} arquivo{stats.totalCount === 1 ? "" : "s"} ·{" "}
            {formatBytes(stats.totalBytes)}
          </span>
        </div>
      </div>

      {!dbReady && dbError && (
        <div className="alert-banner" role="status">
          <strong>Modo somente leitura (D1 pendente):</strong> {dbError}
        </div>
      )}

      {!r2Configured && (
        <div className="alert-banner" role="status">
          <strong>Bucket R2 ainda não vinculado:</strong> para habilitar uploads, associe um bucket
          R2 com o nome de variável <code className="mono">ASSETS_BUCKET</code> em{" "}
          <strong>Cloudflare Dashboard → Workers &amp; Pages → gumo-nucleo → Configurações → Associações</strong>.
          O Cofre Visual v2.7 e a listagem continuam funcionando normalmente.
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

      {/* ====================================================================
          BLOCO 1 — COFRE VISUAL v2.7
         ==================================================================== */}
      <section className="card" style={{ marginBottom: 24 }} aria-label="Cofre Visual v2.7">
        <div className="section-header">
          <div>
            <h2 className="section-title">Cofre Visual v2.7 · Paleta Oficial &amp; Símbolo 04A</h2>
            <p className="section-desc">
              Clique em qualquer cor para copiar o HEX exato ou gere o SVG oficial 04A (Modular
              Engine) na cor do produto.
            </p>
          </div>
        </div>

        <div className="brand-vault-grid">
          {/* Swatches copiáveis em 1 clique */}
          <div className="swatch-grid">
            {BRAND_PALETTE_SWATCHES.map((swatch) => {
              const isCopied = copiedTag === `swatch-${swatch.id}`;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  className="swatch-card"
                  onClick={() =>
                    copyText(
                      `swatch-${swatch.id}`,
                      swatch.hex,
                      `Cor ${swatch.name} (${swatch.hex}) copiada.`
                    )
                  }
                  title={`Copiar ${swatch.hex}`}
                >
                  <span
                    className="swatch-preview"
                    style={{ backgroundColor: swatch.hex }}
                    aria-hidden="true"
                  />
                  <span className="swatch-meta">
                    <span className="swatch-name">{swatch.name}</span>
                    <span className="swatch-hex mono">
                      {isCopied ? <><CheckIcon /> Copiado</> : swatch.hex}
                    </span>
                    <span className="swatch-note">{swatch.note}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Gerador / Copiador do SVG 04A Oficial */}
          <div className="svg-vault-panel">
            <div className="svg-vault-preview-box">
              <div className="svg-vault-tile" aria-hidden="true">
                <Symbol04A size={68} accent={selectedSvgProduct.accent} />
              </div>
              <div>
                <div className="metric-mini-label">Símbolo Oficial 04A</div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{selectedSvgProduct.name}</div>
                <div className="mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Accent: {selectedSvgProduct.accent} · {selectedSvgProduct.role}
                </div>
              </div>
            </div>

            <div className="field">
              <label htmlFor="svg-product-select">Produto para gerar o SVG 04A</label>
              <select
                id="svg-product-select"
                className="select"
                value={svgProductSlug}
                onChange={(e) => setSvgProductSlug(e.target.value)}
              >
                {BRAND_PRODUCTS.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name} ({p.accent})
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  copyText(
                    "svg-04a",
                    buildOfficial04ASvg(selectedSvgProduct.accent),
                    `SVG oficial 04A de ${selectedSvgProduct.name} (${selectedSvgProduct.accent}) copiado.`
                  )
                }
              >
                {copiedTag === "svg-04a" ? <><CheckIcon /> SVG Copiado</> : "Copiar SVG 04A Oficial"}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  copyText(
                    "svg-04a-raw",
                    buildOfficial04ASvg(selectedSvgProduct.accent, { includeTile: false }),
                    `SVG 04A sem fundo (${selectedSvgProduct.name}) copiado.`
                  )
                }
              >
                {copiedTag === "svg-04a-raw" ? <><CheckIcon /> Copiado</> : "Copiar Sem Fundo"}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleDownloadOfficialSvg}
              >
                Baixar .svg
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          BLOCO 2 — ARQUIVOS NO CLOUDFLARE R2
         ==================================================================== */}
      <section className="card" aria-label="Arquivos no Cloudflare R2">
        <div className="section-header">
          <div>
            <h2 className="section-title">Arquivos no Cloudflare R2</h2>
            <p className="section-desc">
              Armazenamento privado de logos, social kits, decks e mídias (máx. 25 MB por arquivo).
            </p>
          </div>
        </div>

        {/* Formulário de Upload Drag & Drop */}
        <form onSubmit={handleUploadSubmit} className="r2-upload-box">
          <div
            className={`r2-dropzone ${dragOver ? "is-dragover" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer?.files?.[0];
              if (file) pickFile(file);
            }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) pickFile(file);
              }}
            />
            {selectedFile ? (
              <div>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{selectedFile.name}</div>
                <div className="mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  {formatBytes(selectedFile.size)} · {selectedFile.type || "arquivo"} · clique para
                  trocar
                </div>
              </div>
            ) : (
              <div>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>
                  Arraste um arquivo aqui ou clique para selecionar
                </div>
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                  PNG, SVG, JPG, WebP, PDF, ZIP ou vídeo curto · até 25 MB
                </div>
              </div>
            )}
          </div>

          <div className="form-grid" style={{ marginTop: 14 }}>
            <div className="field">
              <label htmlFor="up-product">Produto</label>
              <select
                id="up-product"
                className="select"
                value={uploadForm.product_slug}
                onChange={(e) =>
                  setUploadForm({ ...uploadForm, product_slug: e.target.value })
                }
              >
                {BRAND_PRODUCTS.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="up-category">Categoria</label>
              <select
                id="up-category"
                className="select"
                value={uploadForm.category}
                onChange={(e) => setUploadForm({ ...uploadForm, category: e.target.value })}
              >
                {ASSET_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="up-title">Título do Ativo</label>
              <input
                id="up-title"
                className="input"
                value={uploadForm.title}
                onChange={(e) => setUploadForm({ ...uploadForm, title: e.target.value })}
                placeholder="Ex.: Logo Horizontal Dark Gumô Flow"
              />
            </div>
            <div className="field">
              <label htmlFor="up-tags">Tags (separadas por vírgula)</label>
              <input
                id="up-tags"
                className="input"
                value={uploadForm.tags}
                onChange={(e) => setUploadForm({ ...uploadForm, tags: e.target.value })}
                placeholder="v2.7, dark, instagram"
              />
            </div>
            <div className="field" style={{ gridColumn: "span 2" }}>
              <label htmlFor="up-notes">Observações (opcional)</label>
              <input
                id="up-notes"
                className="input"
                value={uploadForm.notes}
                onChange={(e) => setUploadForm({ ...uploadForm, notes: e.target.value })}
                placeholder="Uso recomendado ou referência de versão"
              />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14, gap: 10 }}>
            {selectedFile && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSelectedFile(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
              >
                Limpar arquivo
              </button>
            )}
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!dbReady || !selectedFile || uploading}
            >
              {uploading ? "Enviando para o R2..." : "Enviar para o R2"}
            </button>
          </div>
        </form>

        {/* Filtros */}
        <div className="clients-controls" style={{ marginTop: 22 }}>
          <input
            type="search"
            className="input"
            placeholder="Buscar ativo por título, arquivo ou tag..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <select
            className="select"
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            aria-label="Filtrar ativos por produto"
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
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filtrar ativos por categoria"
          >
            <option value="all">Todas as categorias</option>
            {ASSET_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        {/* Grid de Ativos */}
        {filteredAssets.length === 0 ? (
          <div className="license-empty">
            <p style={{ margin: 0 }}>
              {assets.length === 0
                ? "Nenhum arquivo enviado ainda para o cofre R2."
                : "Nenhum ativo encontrado para os filtros aplicados."}
            </p>
          </div>
        ) : (
          <div className="assets-grid">
            {filteredAssets.map((asset) => {
              const product = BRAND_PRODUCT_MAP[asset.product_slug];
              const category = ASSET_CATEGORY_MAP[asset.category];
              const isImg = isPreviewableImageMime(asset.mime_type);
              const inlineUrl = `/api/assets/${asset.id}/download?inline=1`;
              const downloadUrl = `/api/assets/${asset.id}/download?download=1`;

              return (
                <article key={asset.id} className="asset-card">
                  <div className="asset-preview-frame">
                    {isImg && r2Configured ? (
                      <img
                        src={inlineUrl}
                        alt={asset.title}
                        className="asset-preview-img"
                        loading="lazy"
                      />
                    ) : (
                      <div className="asset-file-badge mono">
                        {(asset.file_name?.split(".").pop() || "FILE").toUpperCase().slice(0, 6)}
                      </div>
                    )}
                    <span className="pill asset-cat-pill">
                      {category?.label || asset.category}
                    </span>
                  </div>

                  <div className="asset-card-body">
                    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <span
                        className="product-accent-dot"
                        style={{ backgroundColor: product?.accent || "#7C3AED" }}
                      />
                      <span style={{ fontSize: 12, color: "var(--text-secondary)", fontWeight: 600 }}>
                        {product?.name || asset.product_slug}
                      </span>
                    </div>

                    <h3 className="asset-title">{asset.title}</h3>
                    <div className="mono" style={{ fontSize: 11.5, color: "var(--text-tertiary)" }}>
                      {asset.file_name} · {formatBytes(asset.size_bytes)} ·{" "}
                      {formatDateBr(asset.created_at)}
                    </div>

                    {asset.tags && (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {String(asset.tags)
                          .split(",")
                          .map((t) => t.trim())
                          .filter(Boolean)
                          .map((tag) => (
                            <span key={tag} className="pill" style={{ fontSize: 10.5, padding: "2px 7px" }}>
                              #{tag}
                            </span>
                          ))}
                      </div>
                    )}

                    <div className="asset-card-actions">
                      <a href={downloadUrl} className="btn btn-sm">
                        Baixar
                      </a>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => openEditModal(asset)}
                        disabled={!dbReady}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => handleDeleteAsset(asset)}
                        disabled={!dbReady || busyId === asset.id}
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal de Edição de Metadados */}
      {editAsset && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Editar ativo"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditAsset(null);
          }}
        >
          <form className="license-modal" onSubmit={handleSaveEdit}>
            <div
              className="section-header"
              style={{
                padding: "18px 20px",
                marginBottom: 0,
                borderBottom: "1px solid var(--border)",
              }}
            >
              <div>
                <h2 className="section-title">Editar Metadados do Ativo</h2>
                <p className="section-desc mono">{editAsset.r2_key}</p>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setEditAsset(null)}>
                Fechar
              </button>
            </div>

            <div className="license-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="ed-title">Título *</label>
                  <input
                    id="ed-title"
                    className="input"
                    required
                    value={editForm.title}
                    onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ed-product">Produto</label>
                  <select
                    id="ed-product"
                    className="select"
                    value={editForm.product_slug}
                    onChange={(e) => setEditForm({ ...editForm, product_slug: e.target.value })}
                  >
                    {BRAND_PRODUCTS.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ed-category">Categoria</label>
                  <select
                    id="ed-category"
                    className="select"
                    value={editForm.category}
                    onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                  >
                    {ASSET_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="ed-tags">Tags</label>
                  <input
                    id="ed-tags"
                    className="input"
                    value={editForm.tags}
                    onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })}
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="ed-notes">Observações</label>
                  <textarea
                    id="ed-notes"
                    className="textarea"
                    rows={3}
                    value={editForm.notes}
                    onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  />
                </div>
              </div>
            </div>

            <div className="license-modal-footer">
              <button type="button" className="btn" onClick={() => setEditAsset(null)}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingEdit}>
                {savingEdit ? "Salvando..." : "Salvar Alterações"}
              </button>
            </div>
          </form>
        </div>
      )}
      {confirmDialog}
    </div>
  );
}
