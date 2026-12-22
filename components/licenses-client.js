"use client";

import { useEffect, useMemo, useState } from "react";
import {
  LICENSE_PLANS,
  ISSUABLE_LICENSE_PRODUCTS,
  LICENSE_PRODUCTS,
  LICENSE_PRODUCT_MAP,
  computeLicenseKpis,
} from "@/lib/licenses-crypto";
import { CheckIcon, CloseIcon } from "@/components/icons";

const STATUS_META = {
  active: { label: "Ativa", className: "pill-success" },
  revoked: { label: "Revogada", className: "pill-danger" },
  expired: { label: "Expirada", className: "pill-warning" },
  suspended: { label: "Suspensa", className: "pill-warning" },
};

const EVENT_LABELS = {
  created: { label: "Emitida", className: "pill-accent" },
  verified_ok: { label: "Verificação OK", className: "pill-success" },
  verified_denied: { label: "Verificação Negada", className: "pill-danger" },
  revoked: { label: "Revogada / Suspensa", className: "pill-danger" },
  reactivated: { label: "Reativada", className: "pill-success" },
  machine_reset: { label: "Máquina Resetada", className: "pill-cyan" },
  extended: { label: "Atualizada / Estendida", className: "pill-accent" },
};

const VALIDITY_PRESETS = [
  { id: "30d", label: "30 dias", days: 30 },
  { id: "90d", label: "90 dias", days: 90 },
  { id: "365d", label: "1 ano", days: 365 },
  { id: "lifetime", label: "Vitalícia", days: null },
  { id: "custom", label: "Data customizada", days: "custom" },
];

const INITIAL_FORM = {
  product_slug: "gumo-flow",
  license_type: "web",
  customer_name: "",
  customer_email: "",
  customer_doc: "",
  plan: "pro",
  max_seats: 1,
  machine_id: "",
  validityPreset: "365d",
  customDate: "",
  notes: "",
};

function formatDateBr(isoString, withTime = false) {
  if (!isoString) return "Vitalícia";
  try {
    const date = new Date(isoString);
    return new Intl.DateTimeFormat(
      "pt-BR",
      withTime
        ? {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          }
        : {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          }
    ).format(date);
  } catch {
    return isoString;
  }
}

function getEffectiveStatus(license) {
  if (
    license.status === "active" &&
    license.expires_at &&
    Date.parse(license.expires_at) <= Date.now()
  ) {
    return "expired";
  }
  return license.status || "active";
}

export function LicensesClient({
  initialLicenses = [],
  initialKpis = null,
  initialKeyMeta = null,
  dbReady = true,
  dbError = null,
}) {
  const [licenses, setLicenses] = useState(initialLicenses);
  const [kpis, setKpis] = useState(initialKpis || computeLicenseKpis(initialLicenses));
  const [keyMeta, setKeyMeta] = useState(initialKeyMeta);

  // Filtros
  const [searchQuery, setSearchQuery] = useState("");
  const [productFilter, setProductFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  // Modal de emissão
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueForm, setIssueForm] = useState(INITIAL_FORM);
  const [issuing, setIssuing] = useState(false);

  // Drawer de auditoria e edição
  const [auditLicense, setAuditLicense] = useState(null);
  const [auditEvents, setAuditEvents] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [editMetaForm, setEditMetaForm] = useState({ plan: "pro", max_seats: 1, notes: "" });

  // Estados gerais de feedback e cópia
  const [busyId, setBusyId] = useState("");
  const [copiedTag, setCopiedTag] = useState("");
  const [feedback, setFeedback] = useState({ type: "", text: "" });

  // Chave pública + Snippets + Testador da API
  const [snippetTab, setSnippetTab] = useState("web");
  const [originUrl, setOriginUrl] = useState("https://nucleo.gumovibetech.com.br");
  const [testerKey, setTesterKey] = useState(initialLicenses[0]?.license_key || "");
  const [testerProduct, setTesterProduct] = useState(
    initialLicenses[0]?.product_slug || "gumo-flow"
  );
  const [testerMachineId, setTesterMachineId] = useState(
    initialLicenses[0]?.machine_id || "DESKTOP-TEST-01"
  );
  const [testingApi, setTestingApi] = useState(false);
  const [testerResponse, setTesterResponse] = useState(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOriginUrl(window.location.origin);
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get("prefill") === "1") {
          const slug = params.get("product") || "gumo-bid";
          const known = LICENSE_PRODUCT_MAP[slug] || LICENSE_PRODUCT_MAP["gumo-bid"];
          setIssueForm((prev) => ({
            ...prev,
            product_slug: known?.slug || "gumo-bid",
            license_type: params.get("type") || known?.defaultType || "desktop",
            customer_name: params.get("name") || "",
            customer_email: params.get("email") || "",
            customer_doc: params.get("doc") || "",
            plan: LICENSE_PLANS.includes(String(params.get("plan") || "").toLowerCase())
              ? String(params.get("plan")).toLowerCase()
              : "pro",
          }));
          setIssueOpen(true);
        }
      } catch {
        // ignora erro de query params
      }
    }
  }, []);

  useEffect(() => {
    if (!testerKey && licenses.length > 0) {
      setTesterKey(licenses[0].license_key);
      setTesterProduct(licenses[0].product_slug);
    }
  }, [licenses, testerKey]);

  const filteredLicenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return licenses.filter((lic) => {
      if (productFilter !== "all" && lic.product_slug !== productFilter) return false;
      if (typeFilter !== "all" && lic.license_type !== typeFilter) return false;
      const effectiveStatus = getEffectiveStatus(lic);
      if (statusFilter !== "all" && effectiveStatus !== statusFilter) return false;
      if (q) {
        const hay = [
          lic.license_key,
          lic.customer_name,
          lic.customer_email,
          lic.customer_doc,
          lic.machine_id,
          lic.product_slug,
          lic.plan,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [licenses, searchQuery, productFilter, typeFilter, statusFilter]);

  const copyText = async (tag, value) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTag(tag);
      setTimeout(() => {
        setCopiedTag((prev) => (prev === tag ? "" : prev));
      }, 1800);
    } catch {
      setFeedback({ type: "danger", text: "Não foi possível copiar para a área de transferência." });
    }
  };

  const refreshAll = async () => {
    try {
      const res = await fetch("/api/licenses", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.licenses)) setLicenses(data.licenses);
      if (data.kpis) setKpis(data.kpis);
      if (data.key) setKeyMeta(data.key);
    } catch {
      // mantém estado atual em caso de rede instável
    }
  };

  const handleIssueSubmit = async (event) => {
    event.preventDefault();
    if (!issueForm.customer_name.trim() || issuing) return;
    setIssuing(true);
    setFeedback({ type: "", text: "" });

    let expires_at = null;
    if (issueForm.validityPreset === "custom") {
      if (!issueForm.customDate) {
        setFeedback({ type: "danger", text: "Selecione uma data de validade customizada." });
        setIssuing(false);
        return;
      }
      expires_at = new Date(`${issueForm.customDate}T23:59:59.000Z`).toISOString();
    } else if (issueForm.validityPreset !== "lifetime") {
      const preset = VALIDITY_PRESETS.find((p) => p.id === issueForm.validityPreset);
      if (preset && typeof preset.days === "number") {
        expires_at = new Date(Date.now() + preset.days * 24 * 60 * 60 * 1000).toISOString();
      }
    }

    try {
      const res = await fetch("/api/licenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_slug: issueForm.product_slug,
          license_type: issueForm.license_type,
          customer_name: issueForm.customer_name,
          customer_email: issueForm.customer_email,
          customer_doc: issueForm.customer_doc,
          plan: issueForm.plan,
          max_seats: Number(issueForm.max_seats) || 1,
          machine_id: issueForm.license_type === "desktop" ? issueForm.machine_id : "",
          expires_at,
          notes: issueForm.notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao emitir licença." });
      } else {
        setLicenses((prev) => [data.license, ...prev]);
        setKpis(data.kpis || computeLicenseKpis([data.license, ...licenses]));
        setTesterKey(data.license.license_key);
        setTesterProduct(data.license.product_slug);
        setIssueForm(INITIAL_FORM);
        setIssueOpen(false);
        setFeedback({
          type: "info",
          text: `Licença ${data.license.license_key} emitida e assinada em Ed25519.`,
        });
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao emitir licença." });
    } finally {
      setIssuing(false);
    }
  };

  const runLicenseAction = async (license, payload, successMsg) => {
    if (busyId) return;
    setBusyId(license.id);
    setFeedback({ type: "", text: "" });

    try {
      const res = await fetch(`/api/licenses/${encodeURIComponent(license.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao atualizar licença." });
      } else {
        setLicenses((prev) => prev.map((item) => (item.id === license.id ? data.license : item)));
        if (data.kpis) setKpis(data.kpis);
        if (auditLicense?.id === license.id) {
          setAuditLicense(data.license);
          loadAuditEvents(data.license);
        }
        setFeedback({ type: "info", text: successMsg });
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao executar ação na licença." });
    } finally {
      setBusyId("");
    }
  };

  const loadAuditEvents = async (license) => {
    setAuditLicense(license);
    setEditMetaForm({
      plan: license.plan || "pro",
      max_seats: Number(license.max_seats) || 1,
      notes: license.notes || "",
    });
    setAuditLoading(true);
    try {
      const res = await fetch(`/api/licenses/${encodeURIComponent(license.id)}/events`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (res.ok) {
        if (data.license) setAuditLicense(data.license);
        setAuditEvents(Array.isArray(data.events) ? data.events : []);
      } else {
        setAuditEvents([]);
      }
    } catch {
      setAuditEvents([]);
    } finally {
      setAuditLoading(false);
    }
  };

  const handleTestVerify = async () => {
    if (testingApi) return;
    setTestingApi(true);
    setTesterResponse(null);
    try {
      const isToken = testerKey.trim().includes(".");
      const body = isToken
        ? {
            signed_token: testerKey.trim(),
            product_slug: testerProduct,
            machine_id: testerMachineId.trim() || undefined,
          }
        : {
            license_key: testerKey.trim(),
            product_slug: testerProduct,
            machine_id: testerMachineId.trim() || undefined,
          };

      const res = await fetch("/api/licenses/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      setTesterResponse({ status: res.status, ok: res.ok, data });
      await refreshAll();
    } catch (err) {
      setTesterResponse({
        status: 0,
        ok: false,
        data: { error: err?.message || "Falha de rede ao chamar /api/licenses/verify" },
      });
    } finally {
      setTestingApi(false);
    }
  };

  const webSnippet = `// Verificação Online (Web / SaaS — ex.: Gumô Flow)
const res = await fetch("${originUrl}/api/licenses/verify", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    license_key: "${testerKey || "GUMO-FLOW-XXXX-XXXX-XXXX"}",
    product_slug: "${testerProduct || "gumo-flow"}"
  })
});
const data = await res.json();
if (!res.ok || !data.valid) throw new Error(data.code || "LICENSE_INVALID");`;

  const desktopSnippet = `// Verificação Offline Ed25519 (Desktop — Node.js / Electron / Tauri)
// 1. Embuta a chave pública JWK retornada em GET ${originUrl}/api/licenses/public-key
const publicKey = await crypto.subtle.importKey(
  "jwk",
  ${JSON.stringify(keyMeta?.public_key_jwk || { kty: "OKP", crv: "Ed25519", x: "..." })},
  { name: "Ed25519" },
  false,
  ["verify"]
);

const [payloadB64, sigB64] = signedToken.split(".");
const ok = await crypto.subtle.verify(
  { name: "Ed25519" },
  publicKey,
  Buffer.from(sigB64, "base64url"),
  new TextEncoder().encode(payloadB64)
);
if (!ok) throw new Error("INVALID_SIGNATURE");
const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));`;

  return (
    <div>
      <div className="page-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <span className="pill pill-accent mono">Ed25519 · Web Crypto</span>
            <span className="pill mono">Web + Desktop Offline</span>
          </div>
          <h1 className="page-title">Licenças &amp; API</h1>
          <p className="page-subtitle">
            Emissão assinada em Ed25519, vínculo de máquina Desktop, auditoria de verificações e
            endpoints públicos para o ecossistema Gumô.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          disabled={!dbReady}
          onClick={() => setIssueOpen(true)}
        >
          + Emitir Licença
        </button>
      </div>

      {!dbReady && dbError && (
        <div className="alert-banner" role="status">
          <strong>Motor de licenças aguardando D1:</strong> {dbError}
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
      <section className="kpi-grid" aria-label="Indicadores de licenciamento">
        <article className="kpi-card" style={{ "--kpi-accent": "#10B981" }}>
          <div className="kpi-label">
            <span>Licenças Ativas</span>
            <span className="pill pill-success mono">Online</span>
          </div>
          <div className="kpi-value mono">{kpis.activeCount}</div>
          <div className="kpi-meta">{kpis.totalCount} emitidas no total</div>
        </article>

        <article className="kpi-card" style={{ "--kpi-accent": "#F59E0B" }}>
          <div className="kpi-label">
            <span>Expirando em 15 dias</span>
            <span className="pill pill-warning mono">Atenção</span>
          </div>
          <div className="kpi-value mono">{kpis.expiringSoonCount}</div>
          <div className="kpi-meta">Renovações próximas de licenças ativas</div>
        </article>

        <article className="kpi-card" style={{ "--kpi-accent": "#EF4444" }}>
          <div className="kpi-label">
            <span>Revogadas / Suspensas</span>
            <span className="pill pill-danger mono">Bloqueio</span>
          </div>
          <div className="kpi-value mono">{kpis.revokedOrSuspendedCount}</div>
          <div className="kpi-meta">Negadas automaticamente na verificação</div>
        </article>

        <article className="kpi-card" style={{ "--kpi-accent": "#06B6D4" }}>
          <div className="kpi-label">
            <span>Verificações Totais</span>
            <span className="pill pill-cyan mono">API Edge</span>
          </div>
          <div className="kpi-value mono">{kpis.totalVerifications}</div>
          <div className="kpi-meta">Chamadas aprovadas em POST /api/licenses/verify</div>
        </article>
      </section>

      {/* Barra de controles */}
      <section className="card" style={{ marginBottom: 20 }} aria-label="Filtros e tabela de licenças">
        <div className="license-controls">
          <input
            type="search"
            className="input"
            placeholder="Buscar por cliente, e-mail, chave GUMO-... ou machine_id..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Buscar licenças"
          />

          <select
            className="select"
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            aria-label="Filtrar por produto"
          >
            <option value="all">Todos os produtos</option>
            {LICENSE_PRODUCTS.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filtrar por tipo"
          >
            <option value="all">Web &amp; Desktop</option>
            <option value="web">Web</option>
            <option value="desktop">Desktop</option>
          </select>

          <select
            className="select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar por status"
          >
            <option value="all">Todos os status</option>
            <option value="active">Ativa</option>
            <option value="expired">Expirada</option>
            <option value="revoked">Revogada</option>
            <option value="suspended">Suspensa</option>
          </select>
        </div>

        {/* Tabela de licenças */}
        <div className="table-wrap">
          {filteredLicenses.length === 0 ? (
            <div className="license-empty">
              <p style={{ margin: "0 0 12px 0", fontWeight: 600 }}>
                {licenses.length === 0
                  ? "Nenhuma licença emitida ainda."
                  : "Nenhuma licença corresponde aos filtros aplicados."}
              </p>
              {licenses.length === 0 && dbReady && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setIssueOpen(true)}
                >
                  + Emitir primeira licença Ed25519
                </button>
              )}
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Chave &amp; Cliente</th>
                  <th>Produto &amp; Tipo</th>
                  <th>Status</th>
                  <th>Máquina (Desktop)</th>
                  <th>Validade &amp; Checks</th>
                  <th>Ações Rápidas</th>
                </tr>
              </thead>
              <tbody>
                {filteredLicenses.map((lic) => {
                  const prodMeta = LICENSE_PRODUCT_MAP[lic.product_slug] || {
                    name: lic.product_slug,
                    accent: "#7C3AED",
                  };
                  const effStatus = getEffectiveStatus(lic);
                  const statusInfo = STATUS_META[effStatus] || {
                    label: effStatus,
                    className: "",
                  };
                  const isBusy = busyId === lic.id;

                  return (
                    <tr key={lic.id}>
                      <td>
                        <div className="license-key-row">
                          <code className="license-key-code mono">{lic.license_key}</code>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => copyText(`key-${lic.id}`, lic.license_key)}
                          >
                            {copiedTag === `key-${lic.id}` ? <><CheckIcon /> Copiada</> : "Copiar"}
                          </button>
                        </div>
                        <div style={{ fontWeight: 600, marginTop: 4 }}>{lic.customer_name}</div>
                        {(lic.customer_email || lic.customer_doc) && (
                          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            {[lic.customer_email, lic.customer_doc].filter(Boolean).join(" · ")}
                          </div>
                        )}
                      </td>

                      <td>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          <span
                            className="pill"
                            style={{
                              borderColor: `${prodMeta.accent}66`,
                              backgroundColor: `${prodMeta.accent}1A`,
                              color: "var(--text)",
                            }}
                          >
                            <span
                              className="pill-dot"
                              style={{ backgroundColor: prodMeta.accent }}
                            />
                            {prodMeta.name}
                          </span>
                          <span className="pill mono">
                            {lic.license_type === "desktop" ? "Desktop" : "Web"}
                          </span>
                          <span className="pill mono">{lic.plan}</span>
                        </div>
                      </td>

                      <td>
                        <span className={`pill ${statusInfo.className}`}>
                          <span className="pill-dot" />
                          {statusInfo.label}
                        </span>
                      </td>

                      <td>
                        {lic.license_type === "desktop" ? (
                          lic.machine_id ? (
                            <span className="mono" style={{ fontSize: 12 }}>
                              {lic.machine_id}
                            </span>
                          ) : (
                            <span style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
                              Aguardando 1ª ativação
                            </span>
                          )
                        ) : (
                          <span style={{ fontSize: 12, color: "var(--text-tertiary)" }}>
                            N/A (Web · {lic.max_seats} seat{lic.max_seats > 1 ? "s" : ""})
                          </span>
                        )}
                      </td>

                      <td>
                        <div className="mono" style={{ fontSize: 12.5, fontWeight: 600 }}>
                          {formatDateBr(lic.expires_at)}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                          {lic.verify_count || 0} checks
                          {lic.last_verified_at
                            ? ` · último ${formatDateBr(lic.last_verified_at, true)}`
                            : ""}
                        </div>
                      </td>

                      <td>
                        <div className="license-actions-wrap">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => copyText(`tok-${lic.id}`, lic.signed_token)}
                          >
                            {copiedTag === `tok-${lic.id}` ? <><CheckIcon /> Token</> : "Copiar Token Offline"}
                          </button>

                          {lic.license_type === "desktop" && lic.machine_id && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={isBusy}
                              onClick={() =>
                                runLicenseAction(
                                  lic,
                                  { action: "reset_machine" },
                                  `Vínculo de máquina resetado para ${lic.license_key}.`
                                )
                              }
                            >
                              Resetar Máquina
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={isBusy}
                            onClick={() =>
                              runLicenseAction(
                                lic,
                                { action: "extend", add_days: 30 },
                                `Validade de ${lic.license_key} estendida em +30 dias.`
                              )
                            }
                          >
                            +30d
                          </button>

                          {effStatus === "active" ? (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={isBusy}
                              onClick={() =>
                                runLicenseAction(
                                  lic,
                                  { action: "revoke" },
                                  `Licença ${lic.license_key} revogada.`
                                )
                              }
                            >
                              Revogar
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={isBusy}
                              onClick={() =>
                                runLicenseAction(
                                  lic,
                                  { action: "reactivate" },
                                  `Licença ${lic.license_key} reativada.`
                                )
                              }
                            >
                              Reativar
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => loadAuditEvents(lic)}
                          >
                            Auditoria
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Seção: Chave Pública Ed25519 & Testador da API */}
      <section className="license-bottom-grid" aria-label="Chave Pública Ed25519 e Testador da API">
        <div className="card">
          <div className="section-header" style={{ marginBottom: 12 }}>
            <div>
              <h2 className="section-title">Chave Pública Ed25519</h2>
              <p className="section-desc">
                Endpoint público: <code className="mono">GET /api/licenses/public-key</code>
              </p>
            </div>
            <span
              className={`pill mono ${
                keyMeta?.source === "env" ? "pill-success" : "pill-cyan"
              }`}
            >
              {keyMeta?.source === "env" ? "Env Secret" : "Chave D1"}
            </span>
          </div>

          <p style={{ margin: "0 0 12px 0", fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.55 }}>
            {keyMeta?.source === "env"
              ? "Assinando licenças com a variável segura LICENSE_PRIVATE_KEY_JWK configurada no Worker."
              : "Usando par Ed25519 gerado automaticamente no servidor (fallback funcional). Opcionalmente, defina LICENSE_PRIVATE_KEY_JWK no painel da Cloudflare para fixar uma chave externa."}
          </p>

          <pre className="license-code-box mono">
            {keyMeta?.public_key_pem || "Conecte o banco D1 para gerar a chave pública Ed25519."}
          </pre>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12, marginBottom: 18 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!keyMeta?.public_key_pem}
              onClick={() => copyText("pub-pem", keyMeta?.public_key_pem)}
            >
              {copiedTag === "pub-pem" ? <><CheckIcon /> PEM Copiado</> : "Copiar PEM"}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!keyMeta?.public_key_jwk}
              onClick={() =>
                copyText("pub-jwk", JSON.stringify(keyMeta?.public_key_jwk, null, 2))
              }
            >
              {copiedTag === "pub-jwk" ? <><CheckIcon /> JWK Copiado</> : "Copiar JWK"}
            </button>
          </div>

          <div className="infra-tabs" style={{ marginBottom: 10 }}>
            <button
              type="button"
              className={`infra-tab ${snippetTab === "web" ? "is-active" : ""}`}
              onClick={() => setSnippetTab("web")}
            >
              Snippet Web (fetch)
            </button>
            <button
              type="button"
              className={`infra-tab ${snippetTab === "desktop" ? "is-active" : ""}`}
              onClick={() => setSnippetTab("desktop")}
            >
              Desktop Offline (Ed25519)
            </button>
          </div>

          <pre className="license-code-box mono">
            {snippetTab === "web" ? webSnippet : desktopSnippet}
          </pre>
        </div>

        <div className="card">
          <div className="section-header" style={{ marginBottom: 12 }}>
            <div>
              <h2 className="section-title">Testador da API de Verificação</h2>
              <p className="section-desc">
                Dispara <code className="mono">POST /api/licenses/verify</code> real (público + CORS).
              </p>
            </div>
            <span className="pill mono">POST /verify</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="field">
              <label htmlFor="tester-key">Chave (GUMO-...) ou Signed Token</label>
              <input
                id="tester-key"
                className="input mono"
                placeholder="GUMO-FLOW-XXXX-XXXX-XXXX"
                value={testerKey}
                onChange={(e) => setTesterKey(e.target.value)}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div className="field">
                <label htmlFor="tester-product">Produto (product_slug)</label>
                <select
                  id="tester-product"
                  className="select"
                  value={testerProduct}
                  onChange={(e) => setTesterProduct(e.target.value)}
                >
                  {LICENSE_PRODUCTS.map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {p.name} ({p.slug})
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="tester-machine">Machine ID (obrigatório p/ Desktop)</label>
                <input
                  id="tester-machine"
                  className="input mono"
                  placeholder="DESKTOP-WIN-01"
                  value={testerMachineId}
                  onChange={(e) => setTesterMachineId(e.target.value)}
                />
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              disabled={testingApi || !testerKey.trim() || !dbReady}
              onClick={handleTestVerify}
            >
              {testingApi ? "Verificando na API..." : "Testar Verificação Agora"}
            </button>

            {testerResponse && (
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
                    Resposta JSON
                  </span>
                  <span
                    className={`pill mono ${
                      testerResponse.ok ? "pill-success" : "pill-danger"
                    }`}
                  >
                    HTTP {testerResponse.status}
                  </span>
                </div>
                <pre className="license-code-box mono">
                  {JSON.stringify(testerResponse.data, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Modal: Emitir Nova Licença */}
      {issueOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Emitir nova licença Ed25519"
          onClick={() => setIssueOpen(false)}
        >
          <form
            className="license-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleIssueSubmit}
          >
            <div className="ai-drawer-header">
              <div>
                <h2 className="section-title">Emitir Nova Licença Ed25519</h2>
                <p className="section-desc">
                  Gera chave única e token assinado verificável online e offline.
                </p>
              </div>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 34, height: 34, padding: 0 }}
                onClick={() => setIssueOpen(false)}
                aria-label="Fechar modal"
              >
                <CloseIcon />
              </button>
            </div>

            <div className="license-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
                <div className="field">
                  <label htmlFor="lic-product">Produto *</label>
                  <select
                    id="lic-product"
                    className="select"
                    value={issueForm.product_slug}
                    onChange={(e) => {
                      const slug = e.target.value;
                      const prod = LICENSE_PRODUCT_MAP[slug];
                      setIssueForm((prev) => ({
                        ...prev,
                        product_slug: slug,
                        license_type: prod?.defaultType || prev.license_type,
                      }));
                    }}
                  >
                    {ISSUABLE_LICENSE_PRODUCTS.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name} ({p.slug})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="lic-type">Tipo de Licença *</label>
                  <select
                    id="lic-type"
                    className="select"
                    value={issueForm.license_type}
                    onChange={(e) =>
                      setIssueForm({ ...issueForm, license_type: e.target.value })
                    }
                  >
                    <option value="web">Web (SaaS / Cloud)</option>
                    <option value="desktop">Desktop (Auto-bind Machine ID + Offline)</option>
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="lic-customer">Cliente / Empresa *</label>
                  <input
                    id="lic-customer"
                    className="input"
                    required
                    placeholder="Ex: Empresa Exemplo Ltda"
                    value={issueForm.customer_name}
                    onChange={(e) =>
                      setIssueForm({ ...issueForm, customer_name: e.target.value })
                    }
                  />
                </div>

                <div className="field">
                  <label htmlFor="lic-email">E-mail do Cliente</label>
                  <input
                    id="lic-email"
                    type="email"
                    className="input"
                    placeholder="cliente@empresa.com.br"
                    value={issueForm.customer_email}
                    onChange={(e) =>
                      setIssueForm({ ...issueForm, customer_email: e.target.value })
                    }
                  />
                </div>

                <div className="field">
                  <label htmlFor="lic-doc">CPF / CNPJ</label>
                  <input
                    id="lic-doc"
                    className="input mono"
                    placeholder="00.000.000/0001-00"
                    value={issueForm.customer_doc}
                    onChange={(e) =>
                      setIssueForm({ ...issueForm, customer_doc: e.target.value })
                    }
                  />
                </div>

                <div className="field">
                  <label htmlFor="lic-plan">Plano</label>
                  <select
                    id="lic-plan"
                    className="select"
                    value={issueForm.plan}
                    onChange={(e) => setIssueForm({ ...issueForm, plan: e.target.value })}
                  >
                    {LICENSE_PLANS.map((plan) => (
                      <option key={plan} value={plan}>
                        {plan.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="lic-seats">Assentos (max_seats)</label>
                  <input
                    id="lic-seats"
                    type="number"
                    min={1}
                    max={1000}
                    className="input mono"
                    value={issueForm.max_seats}
                    onChange={(e) =>
                      setIssueForm({ ...issueForm, max_seats: e.target.value })
                    }
                  />
                </div>

                {issueForm.license_type === "desktop" && (
                  <div className="field">
                    <label htmlFor="lic-machine">Machine ID inicial (opcional)</label>
                    <input
                      id="lic-machine"
                      className="input mono"
                      placeholder="Deixe vazio para auto-bind na 1ª ativação"
                      value={issueForm.machine_id}
                      onChange={(e) =>
                        setIssueForm({ ...issueForm, machine_id: e.target.value })
                      }
                    />
                  </div>
                )}
              </div>

              <div className="field" style={{ marginTop: 14 }}>
                <label>Validade</label>
                <div className="ai-prompt-chips">
                  {VALIDITY_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`btn btn-sm ${
                        issueForm.validityPreset === preset.id ? "btn-primary" : ""
                      }`}
                      onClick={() =>
                        setIssueForm({ ...issueForm, validityPreset: preset.id })
                      }
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                {issueForm.validityPreset === "custom" && (
                  <input
                    type="date"
                    className="input mono"
                    style={{ marginTop: 8, maxWidth: 220 }}
                    required
                    value={issueForm.customDate}
                    onChange={(e) =>
                      setIssueForm({ ...issueForm, customDate: e.target.value })
                    }
                  />
                )}
              </div>

              <div className="field" style={{ marginTop: 14 }}>
                <label htmlFor="lic-notes">Notas internas</label>
                <input
                  id="lic-notes"
                  className="input"
                  placeholder="Observações comerciais ou técnicas..."
                  value={issueForm.notes}
                  onChange={(e) => setIssueForm({ ...issueForm, notes: e.target.value })}
                />
              </div>
            </div>

            <div className="license-modal-footer">
              <button type="button" className="btn" onClick={() => setIssueOpen(false)}>
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={issuing || !issueForm.customer_name.trim()}
              >
                {issuing ? "Assinando Ed25519..." : "Emitir & Assinar Licença"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Drawer lateral: Auditoria & Edição da Licença */}
      {auditLicense && (
        <>
          <div
            className="drawer-backdrop"
            onClick={() => setAuditLicense(null)}
            aria-hidden="true"
          />
          <aside
            className="ai-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Auditoria da licença"
          >
            <div className="ai-drawer-header">
              <div style={{ minWidth: 0 }}>
                <div className="mono" style={{ fontWeight: 700, fontSize: 13.5 }}>
                  {auditLicense.license_key}
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  {auditLicense.customer_name} · {auditLicense.product_slug}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 34, height: 34, padding: 0 }}
                onClick={() => setAuditLicense(null)}
                aria-label="Fechar auditoria"
              >
                <CloseIcon />
              </button>
            </div>

            <div className="ai-drawer-body">
              <div className="ai-notice-card">
                <strong>Editar plano / assentos / notas (re-assina Ed25519)</strong>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <select
                    className="select input-sm"
                    value={editMetaForm.plan}
                    onChange={(e) => setEditMetaForm({ ...editMetaForm, plan: e.target.value })}
                  >
                    {LICENSE_PLANS.map((p) => (
                      <option key={p} value={p}>
                        {p.toUpperCase()}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    className="input input-sm mono"
                    value={editMetaForm.max_seats}
                    onChange={(e) =>
                      setEditMetaForm({ ...editMetaForm, max_seats: e.target.value })
                    }
                  />
                </div>
                <input
                  className="input input-sm"
                  placeholder="Notas da licença..."
                  value={editMetaForm.notes}
                  onChange={(e) => setEditMetaForm({ ...editMetaForm, notes: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busyId === auditLicense.id}
                  onClick={() =>
                    runLicenseAction(
                      auditLicense,
                      {
                        plan: editMetaForm.plan,
                        max_seats: Number(editMetaForm.max_seats) || 1,
                        notes: editMetaForm.notes,
                      },
                      `Metadados da licença ${auditLicense.license_key} salvos e re-assinados.`
                    )
                  }
                >
                  Salvar &amp; Re-assinar Token
                </button>
              </div>

              <div>
                <div className="sidebar-section-title" style={{ paddingLeft: 0 }}>
                  Linha do Tempo de Auditoria ({auditEvents.length})
                </div>

                {auditLoading ? (
                  <div className="skeleton-block" style={{ height: 96, width: "100%" }} />
                ) : auditEvents.length === 0 ? (
                  <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                    Nenhum evento registrado.
                  </p>
                ) : (
                  <div className="audit-timeline">
                    {auditEvents.map((evt) => {
                      const meta = EVENT_LABELS[evt.event_type] || {
                        label: evt.event_type,
                        className: "",
                      };
                      return (
                        <div key={evt.id} className="audit-event-card">
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              marginBottom: 6,
                            }}
                          >
                            <span className={`pill ${meta.className}`}>{meta.label}</span>
                            <span className="mono" style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
                              {formatDateBr(evt.created_at, true)}
                            </span>
                          </div>
                          {evt.detail && (
                            <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                              {evt.detail}
                            </div>
                          )}
                          {evt.machine_id && (
                            <div className="mono" style={{ fontSize: 11.5, marginTop: 4, color: "var(--cyan)" }}>
                              machine_id: {evt.machine_id}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
