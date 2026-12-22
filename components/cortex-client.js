"use client";

import { useMemo, useState } from "react";
import {
  CORTEX_PRODUCTS,
  CORTEX_PRODUCT_MAP,
  FEEDBACK_CHANNELS,
  FEEDBACK_CHANNEL_MAP,
  FEEDBACK_SEVERITIES,
  FEEDBACK_SEVERITY_MAP,
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_MAP,
  FEEDBACK_TYPES,
  FEEDBACK_TYPE_MAP,
  IDEA_CATEGORIES,
  IDEA_CATEGORY_MAP,
  IDEA_STATUSES,
  IDEA_STATUS_MAP,
  THREAT_LEVELS,
  THREAT_LEVEL_MAP,
  buildAntigravityPromptFromFeedback,
  calculatePricingSimulation,
  computeFeedbacksStats,
  computeIdeasStats,
  computePriorityScore,
} from "@/lib/cortex-engine";
import { formatBRLFromCents, parseBRLToCents } from "@/lib/metrics";
import { useConfirmDialog } from "@/components/confirm-dialog";
import { CheckIcon, ExternalLinkIcon } from "@/components/icons";

const EMPTY_IDEA_FORM = {
  id: "",
  title: "",
  product_slug: "gumo-flow",
  category: "feature",
  impact: 4,
  effort: 2,
  status: "inbox",
  notes: "",
};

const EMPTY_FEEDBACK_FORM = {
  id: "",
  product_slug: "gumo-flow",
  client_name: "",
  channel: "whatsapp",
  type: "melhoria",
  severity: "media",
  status: "aberto",
  summary: "",
  details: "",
};

const EMPTY_COMPETITOR_FORM = {
  id: "",
  name: "",
  product_slug: "gumo-flow",
  website: "",
  pricing_summary: "",
  strengths: "",
  weaknesses: "",
  our_edge: "",
  threat_level: "medio",
  last_checked_at: "",
};

function centsToInputStr(cents = 0) {
  const num = (Math.max(0, Number(cents) || 0) / 100).toFixed(2);
  return num.replace(".", ",");
}

function getScoreBadgeClass(score) {
  if (score >= 75) return "pill-success";
  if (score >= 50) return "pill-cyan";
  if (score >= 30) return "pill-warning";
  return "pill-danger";
}

function safeExternalHref(rawUrl) {
  const str = String(rawUrl || "").trim();
  if (!str) return "";
  try {
    const u = new URL(str.startsWith("http") ? str : `https://${str}`);
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
  } catch {
    return "";
  }
  return "";
}

function formatDateBr(dateStr) {
  if (!dateStr) return "—";
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  return String(dateStr);
}

export function CortexClient({
  initialIdeas = [],
  initialIdeasStats = null,
  initialFeedbacks = [],
  initialFeedbacksStats = null,
  initialCompetitors = [],
  initialPricingScenarios = [],
  cockpitMonthlyInfraCents = 9699,
  dbReady = true,
  dbError = null,
}) {
  const [confirmAction, confirmDialog] = useConfirmDialog();
  const [activeTab, setActiveTab] = useState("ideas"); // 'ideas' | 'feedbacks' | 'competitors' | 'pricing'
  const [notice, setNotice] = useState({ type: "", text: "" });
  const [busyId, setBusyId] = useState("");

  /* ==========================================================================
     1. Estado — Córtex de Ideias
     ========================================================================== */
  const [ideas, setIdeas] = useState(initialIdeas);
  const [ideasStats, setIdeasStats] = useState(
    initialIdeasStats || computeIdeasStats(initialIdeas)
  );
  const [ideaSearch, setIdeaSearch] = useState("");
  const [ideaProductFilter, setIdeaProductFilter] = useState("all");
  const [ideaStatusFilter, setIdeaStatusFilter] = useState("all");
  const [ideaModalOpen, setIdeaModalOpen] = useState(false);
  const [ideaForm, setIdeaForm] = useState(EMPTY_IDEA_FORM);
  const [savingIdea, setSavingIdea] = useState(false);

  /* ==========================================================================
     2. Estado — Feedbacks de Pilotos
     ========================================================================== */
  const [feedbacks, setFeedbacks] = useState(initialFeedbacks);
  const [feedbacksStats, setFeedbacksStats] = useState(
    initialFeedbacksStats || computeFeedbacksStats(initialFeedbacks)
  );
  const [fbSearch, setFbSearch] = useState("");
  const [fbProductFilter, setFbProductFilter] = useState("all");
  const [fbSeverityFilter, setFbSeverityFilter] = useState("all");
  const [fbStatusFilter, setFbStatusFilter] = useState("all");
  const [fbModalOpen, setFbModalOpen] = useState(false);
  const [fbForm, setFbForm] = useState(EMPTY_FEEDBACK_FORM);
  const [savingFb, setSavingFb] = useState(false);
  const [generatedPromptModal, setGeneratedPromptModal] = useState(null); // { feedback, prompt, copied }

  /* ==========================================================================
     3. Estado — Radar de Concorrentes
     ========================================================================== */
  const [competitors, setCompetitors] = useState(initialCompetitors);
  const [compSearch, setCompSearch] = useState("");
  const [compProductFilter, setCompProductFilter] = useState("all");
  const [compThreatFilter, setCompThreatFilter] = useState("all");
  const [compModalOpen, setCompModalOpen] = useState(false);
  const [compForm, setCompForm] = useState(EMPTY_COMPETITOR_FORM);
  const [savingComp, setSavingComp] = useState(false);

  /* ==========================================================================
     4. Estado — Simulador de Precificação
     ========================================================================== */
  const [scenarios, setScenarios] = useState(initialPricingScenarios);
  const [simForm, setSimForm] = useState({
    id: "",
    name: "Cenário Base Gumô Flow",
    product_slug: "gumo-flow",
    setupFeeStr: "490,00",
    monthlyPriceStr: "197,00",
    estimatedClients: "10",
    variableCostStr: "15,00",
    fixedInfraStr: centsToInputStr(cockpitMonthlyInfraCents),
    churnRateStr: "3,5",
    notes: "",
  });
  const [savingScenario, setSavingScenario] = useState(false);

  /* ==========================================================================
     Filtros e Simulação Reativa
     ========================================================================== */
  const filteredIdeas = useMemo(() => {
    const q = ideaSearch.trim().toLowerCase();
    return ideas.filter((item) => {
      if (ideaProductFilter !== "all" && item.product_slug !== ideaProductFilter) return false;
      if (ideaStatusFilter !== "all" && item.status !== ideaStatusFilter) return false;
      if (q) {
        const hay = [item.title, item.notes, item.product_slug, item.category]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [ideas, ideaSearch, ideaProductFilter, ideaStatusFilter]);

  const filteredFeedbacks = useMemo(() => {
    const q = fbSearch.trim().toLowerCase();
    return feedbacks.filter((item) => {
      if (fbProductFilter !== "all" && item.product_slug !== fbProductFilter) return false;
      if (fbSeverityFilter !== "all" && item.severity !== fbSeverityFilter) return false;
      if (fbStatusFilter !== "all" && item.status !== fbStatusFilter) return false;
      if (q) {
        const hay = [item.client_name, item.summary, item.details, item.product_slug, item.channel]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [feedbacks, fbSearch, fbProductFilter, fbSeverityFilter, fbStatusFilter]);

  const filteredCompetitors = useMemo(() => {
    const q = compSearch.trim().toLowerCase();
    return competitors.filter((item) => {
      if (compProductFilter !== "all" && item.product_slug !== compProductFilter) return false;
      if (compThreatFilter !== "all" && item.threat_level !== compThreatFilter) return false;
      if (q) {
        const hay = [
          item.name,
          item.pricing_summary,
          item.strengths,
          item.weaknesses,
          item.our_edge,
          item.product_slug,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [competitors, compSearch, compProductFilter, compThreatFilter]);

  const liveSimulation = useMemo(() => {
    const churnNormalized = Number(String(simForm.churnRateStr || "0").replace(",", "."));
    return calculatePricingSimulation({
      setup_fee_cents: parseBRLToCents(simForm.setupFeeStr),
      monthly_price_cents: parseBRLToCents(simForm.monthlyPriceStr),
      estimated_clients: Math.max(0, Math.round(Number(simForm.estimatedClients) || 0)),
      variable_cost_cents: parseBRLToCents(simForm.variableCostStr),
      fixed_infra_cents: parseBRLToCents(simForm.fixedInfraStr),
      churn_rate_pct: Number.isFinite(churnNormalized) ? churnNormalized : 0,
    });
  }, [simForm]);

  /* ==========================================================================
     Refresh helpers
     ========================================================================== */
  const refreshIdeas = async () => {
    const res = await fetch("/api/cortex/ideas", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.ideas)) setIdeas(data.ideas);
      if (data.stats) setIdeasStats(data.stats);
    }
  };

  const refreshFeedbacks = async () => {
    const res = await fetch("/api/cortex/feedbacks", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.feedbacks)) setFeedbacks(data.feedbacks);
      if (data.stats) setFeedbacksStats(data.stats);
    }
  };

  const refreshCompetitors = async () => {
    const res = await fetch("/api/cortex/competitors", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.competitors)) setCompetitors(data.competitors);
    }
  };

  const refreshScenarios = async () => {
    const res = await fetch("/api/cortex/pricing", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.scenarios)) setScenarios(data.scenarios);
    }
  };

  /* ==========================================================================
     Handlers — Ideias
     ========================================================================== */
  const saveIdea = async (e) => {
    e.preventDefault();
    if (!ideaForm.title.trim() || savingIdea) return;
    setSavingIdea(true);
    setNotice({ type: "", text: "" });
    try {
      const isEdit = Boolean(ideaForm.id);
      const res = await fetch(isEdit ? `/api/cortex/ideas/${ideaForm.id}` : "/api/cortex/ideas", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: ideaForm.title.trim(),
          product_slug: ideaForm.product_slug,
          category: ideaForm.category,
          impact: Number(ideaForm.impact),
          effort: Number(ideaForm.effort),
          status: ideaForm.status,
          notes: ideaForm.notes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ type: "danger", text: data?.error || "Erro ao salvar ideia." });
      } else {
        setIdeaModalOpen(false);
        setNotice({
          type: "info",
          text: isEdit
            ? `Ideia "${data.idea.title}" atualizada (Score ${data.idea.priority_score}/100).`
            : `Ideia "${data.idea.title}" registrada com Score ${data.idea.priority_score}/100.`,
        });
        await refreshIdeas();
      }
    } catch {
      setNotice({ type: "danger", text: "Falha de rede ao salvar ideia." });
    } finally {
      setSavingIdea(false);
    }
  };

  const quickUpdateIdeaStatus = async (idea, nextStatus) => {
    if (busyId || idea.status === nextStatus) return;
    setBusyId(idea.id);
    try {
      const res = await fetch(`/api/cortex/ideas/${idea.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        await refreshIdeas();
      }
    } finally {
      setBusyId("");
    }
  };

  const removeIdea = async (idea) => {
    if (busyId) return;
    if (!(await confirmAction({ title: `Excluir a ideia "${idea.title}"?`, message: "Esta ação não pode ser desfeita.", confirmLabel: "Excluir ideia", tone: "danger" }))) return;
    setBusyId(idea.id);
    try {
      const res = await fetch(`/api/cortex/ideas/${idea.id}`, { method: "DELETE" });
      if (res.ok) {
        setNotice({ type: "info", text: `Ideia "${idea.title}" removida.` });
        await refreshIdeas();
      }
    } finally {
      setBusyId("");
    }
  };

  /* ==========================================================================
     Handlers — Feedbacks de Pilotos
     ========================================================================== */
  const saveFeedback = async (e) => {
    e.preventDefault();
    if (!fbForm.client_name.trim() || !fbForm.summary.trim() || savingFb) return;
    setSavingFb(true);
    setNotice({ type: "", text: "" });
    try {
      const isEdit = Boolean(fbForm.id);
      const res = await fetch(
        isEdit ? `/api/cortex/feedbacks/${fbForm.id}` : "/api/cortex/feedbacks",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            product_slug: fbForm.product_slug,
            client_name: fbForm.client_name.trim(),
            channel: fbForm.channel,
            type: fbForm.type,
            severity: fbForm.severity,
            status: fbForm.status,
            summary: fbForm.summary.trim(),
            details: fbForm.details.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setNotice({ type: "danger", text: data?.error || "Erro ao salvar feedback." });
      } else {
        setFbModalOpen(false);
        setNotice({
          type: "info",
          text: isEdit
            ? `Feedback de ${data.feedback.client_name} atualizado.`
            : `Feedback de ${data.feedback.client_name} registrado.`,
        });
        await refreshFeedbacks();
      }
    } catch {
      setNotice({ type: "danger", text: "Falha de rede ao salvar feedback." });
    } finally {
      setSavingFb(false);
    }
  };

  const quickUpdateFeedbackStatus = async (fb, nextStatus) => {
    if (busyId || fb.status === nextStatus) return;
    setBusyId(fb.id);
    try {
      const res = await fetch(`/api/cortex/feedbacks/${fb.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        await refreshFeedbacks();
        if (generatedPromptModal?.feedback?.id === fb.id) {
          setGeneratedPromptModal((prev) =>
            prev ? { ...prev, feedback: { ...prev.feedback, status: nextStatus } } : null
          );
        }
      }
    } finally {
      setBusyId("");
    }
  };

  const removeFeedback = async (fb) => {
    if (busyId) return;
    if (!(await confirmAction({ title: `Excluir o feedback de "${fb.client_name}"?`, message: "Esta ação não pode ser desfeita.", confirmLabel: "Excluir feedback", tone: "danger" }))) return;
    setBusyId(fb.id);
    try {
      const res = await fetch(`/api/cortex/feedbacks/${fb.id}`, { method: "DELETE" });
      if (res.ok) {
        setNotice({ type: "info", text: `Feedback de ${fb.client_name} removido.` });
        await refreshFeedbacks();
      }
    } finally {
      setBusyId("");
    }
  };

  const handleGeneratePrompt = async (fb) => {
    const prompt = buildAntigravityPromptFromFeedback(fb);
    let copied = false;
    try {
      await navigator.clipboard.writeText(prompt);
      copied = true;
    } catch {
      copied = false;
    }
    setGeneratedPromptModal({ feedback: fb, prompt, copied });
    setNotice({
      type: "info",
      text: copied
        ? `Prompt Antigravity gerado e copiado para "${fb.client_name}".`
        : `Prompt Antigravity gerado para "${fb.client_name}".`,
    });
  };

  /* ==========================================================================
     Handlers — Radar de Concorrentes
     ========================================================================== */
  const saveCompetitor = async (e) => {
    e.preventDefault();
    if (!compForm.name.trim() || savingComp) return;
    setSavingComp(true);
    setNotice({ type: "", text: "" });
    try {
      const isEdit = Boolean(compForm.id);
      const res = await fetch(
        isEdit ? `/api/cortex/competitors/${compForm.id}` : "/api/cortex/competitors",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: compForm.name.trim(),
            product_slug: compForm.product_slug,
            website: compForm.website.trim(),
            pricing_summary: compForm.pricing_summary.trim(),
            strengths: compForm.strengths.trim(),
            weaknesses: compForm.weaknesses.trim(),
            our_edge: compForm.our_edge.trim(),
            threat_level: compForm.threat_level,
            last_checked_at: compForm.last_checked_at || undefined,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setNotice({ type: "danger", text: data?.error || "Erro ao salvar concorrente." });
      } else {
        setCompModalOpen(false);
        setNotice({
          type: "info",
          text: isEdit
            ? `Concorrente "${data.competitor.name}" atualizado.`
            : `Concorrente "${data.competitor.name}" adicionado ao radar.`,
        });
        await refreshCompetitors();
      }
    } catch {
      setNotice({ type: "danger", text: "Falha de rede ao salvar concorrente." });
    } finally {
      setSavingComp(false);
    }
  };

  const removeCompetitor = async (comp) => {
    if (busyId) return;
    if (!(await confirmAction({ title: `Remover "${comp.name}" do radar?`, message: "O concorrente deixa de aparecer no radar competitivo.", confirmLabel: "Remover", tone: "danger" }))) return;
    setBusyId(comp.id);
    try {
      const res = await fetch(`/api/cortex/competitors/${comp.id}`, { method: "DELETE" });
      if (res.ok) {
        setNotice({ type: "info", text: `Concorrente "${comp.name}" removido.` });
        await refreshCompetitors();
      }
    } finally {
      setBusyId("");
    }
  };

  /* ==========================================================================
     Handlers — Simulador de Precificação
     ========================================================================== */
  const savePricingScenario = async (e) => {
    e.preventDefault();
    if (!simForm.name.trim() || savingScenario) return;
    setSavingScenario(true);
    setNotice({ type: "", text: "" });
    try {
      const isEdit = Boolean(simForm.id);
      const churnNormalized = Number(String(simForm.churnRateStr || "0").replace(",", "."));
      const payload = {
        name: simForm.name.trim(),
        product_slug: simForm.product_slug,
        setup_fee_cents: parseBRLToCents(simForm.setupFeeStr),
        monthly_price_cents: parseBRLToCents(simForm.monthlyPriceStr),
        estimated_clients: Math.max(0, Math.round(Number(simForm.estimatedClients) || 0)),
        variable_cost_cents: parseBRLToCents(simForm.variableCostStr),
        fixed_infra_cents: parseBRLToCents(simForm.fixedInfraStr),
        churn_rate_pct: Number.isFinite(churnNormalized) ? churnNormalized : 0,
        notes: simForm.notes.trim(),
      };
      const res = await fetch(
        isEdit ? `/api/cortex/pricing/${simForm.id}` : "/api/cortex/pricing",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setNotice({ type: "danger", text: data?.error || "Erro ao salvar cenário." });
      } else {
        setSimForm((prev) => ({ ...prev, id: data.scenario.id }));
        setNotice({
          type: "info",
          text: isEdit
            ? `Cenário "${data.scenario.name}" atualizado no D1.`
            : `Cenário "${data.scenario.name}" salvo no D1.`,
        });
        await refreshScenarios();
      }
    } catch {
      setNotice({ type: "danger", text: "Falha de rede ao salvar cenário." });
    } finally {
      setSavingScenario(false);
    }
  };

  const loadScenarioIntoCalculator = (sc) => {
    setSimForm({
      id: sc.id,
      name: sc.name || "",
      product_slug: sc.product_slug || "gumo-flow",
      setupFeeStr: centsToInputStr(sc.setup_fee_cents),
      monthlyPriceStr: centsToInputStr(sc.monthly_price_cents),
      estimatedClients: String(sc.estimated_clients ?? 1),
      variableCostStr: centsToInputStr(sc.variable_cost_cents),
      fixedInfraStr: centsToInputStr(sc.fixed_infra_cents),
      churnRateStr: String(sc.churn_rate_pct ?? 0).replace(".", ","),
      notes: sc.notes || "",
    });
    setNotice({ type: "info", text: `Cenário "${sc.name}" carregado no simulador.` });
  };

  const resetCalculator = () => {
    setSimForm({
      id: "",
      name: "Novo Cenário",
      product_slug: "gumo-flow",
      setupFeeStr: "490,00",
      monthlyPriceStr: "197,00",
      estimatedClients: "10",
      variableCostStr: "15,00",
      fixedInfraStr: centsToInputStr(cockpitMonthlyInfraCents),
      churnRateStr: "3,5",
      notes: "",
    });
  };

  const removeScenario = async (sc) => {
    if (busyId) return;
    if (!(await confirmAction({ title: `Excluir o cenário "${sc.name}"?`, message: "Esta ação não pode ser desfeita.", confirmLabel: "Excluir cenário", tone: "danger" }))) return;
    setBusyId(sc.id);
    try {
      const res = await fetch(`/api/cortex/pricing/${sc.id}`, { method: "DELETE" });
      if (res.ok) {
        if (simForm.id === sc.id) {
          setSimForm((prev) => ({ ...prev, id: "" }));
        }
        setNotice({ type: "info", text: `Cenário "${sc.name}" excluído.` });
        await refreshScenarios();
      }
    } finally {
      setBusyId("");
    }
  };

  const previewIdeaScore = computePriorityScore(ideaForm.impact, ideaForm.effort);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Pilotos &amp; Radar</h1>
          <p className="page-subtitle">
            Inteligência estratégica da Gumô Vibe Tech — ideias priorizadas, feedbacks de clientes
            piloto, radar competitivo e simulador financeiro SaaS.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {activeTab === "ideas" && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!dbReady}
              onClick={() => {
                setIdeaForm(EMPTY_IDEA_FORM);
                setIdeaModalOpen(true);
              }}
            >
              + Nova Ideia
            </button>
          )}
          {activeTab === "feedbacks" && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!dbReady}
              onClick={() => {
                setFbForm(EMPTY_FEEDBACK_FORM);
                setFbModalOpen(true);
              }}
            >
              + Registrar Feedback
            </button>
          )}
          {activeTab === "competitors" && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!dbReady}
              onClick={() => {
                setCompForm(EMPTY_COMPETITOR_FORM);
                setCompModalOpen(true);
              }}
            >
              + Novo Concorrente
            </button>
          )}
        </div>
      </div>

      {!dbReady && dbError && (
        <div className="alert-banner" role="status">
          <strong>Modo somente leitura (D1 pendente):</strong> {dbError}
        </div>
      )}

      {notice.text && (
        <div
          className={`alert-banner ${notice.type === "danger" ? "is-danger" : "is-info"}`}
          role="status"
        >
          {notice.text}
        </div>
      )}

      {/* Abas principais da Onda 5 */}
      <div className="infra-tabs cortex-tabs-wrap" role="tablist" aria-label="Módulos do Córtex">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "ideas"}
          className={`infra-tab ${activeTab === "ideas" ? "is-active" : ""}`}
          onClick={() => setActiveTab("ideas")}
        >
          Banco de Ideias ({ideas.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "feedbacks"}
          className={`infra-tab ${activeTab === "feedbacks" ? "is-active" : ""}`}
          onClick={() => setActiveTab("feedbacks")}
        >
          Feedbacks de Pilotos ({feedbacks.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "competitors"}
          className={`infra-tab ${activeTab === "competitors" ? "is-active" : ""}`}
          onClick={() => setActiveTab("competitors")}
        >
          Radar de Concorrentes ({competitors.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "pricing"}
          className={`infra-tab ${activeTab === "pricing" ? "is-active" : ""}`}
          onClick={() => setActiveTab("pricing")}
        >
          Simulador de Precificação
        </button>
      </div>

      {/* ====================================================================
          ABA 1 — CÓRTEX DE IDEIAS
         ==================================================================== */}
      {activeTab === "ideas" && (
        <div>
          <section className="kpi-grid" aria-label="KPIs do Banco de Ideias">
            <article className="kpi-card" style={{ "--kpi-accent": "#7C3AED" }}>
              <div className="kpi-label">
                <span>Total de Ideias</span>
                <span className="pill mono">{ideasStats.inbox} inbox</span>
              </div>
              <div className="kpi-value mono">{ideasStats.total}</div>
              <div className="kpi-meta">Score médio ativo: {ideasStats.avgScore}/100</div>
            </article>

            <article className="kpi-card" style={{ "--kpi-accent": "#10B981" }}>
              <div className="kpi-label">
                <span>Alta Prioridade</span>
                <span className="pill pill-success mono">Score ≥ 75</span>
              </div>
              <div className="kpi-value mono is-positive">{ideasStats.highPriorityCount}</div>
              <div className="kpi-meta">Alto impacto com baixo esforço</div>
            </article>

            <article className="kpi-card" style={{ "--kpi-accent": "#06B6D4" }}>
              <div className="kpi-label">
                <span>Aprovadas</span>
                <span className="pill pill-cyan mono">Prontas</span>
              </div>
              <div className="kpi-value mono">{ideasStats.aprovada}</div>
              <div className="kpi-meta">{ideasStats.avaliando} em avaliação técnica</div>
            </article>

            <article className="kpi-card" style={{ "--kpi-accent": "#8B5CF6" }}>
              <div className="kpi-label">
                <span>Em Construção</span>
                <span className="pill pill-accent mono">Fábrica</span>
              </div>
              <div className="kpi-value mono">{ideasStats.em_construcao}</div>
              <div className="kpi-meta">Em execução no roadmap ativo</div>
            </article>
          </section>

          <div className="clients-controls">
            <input
              type="search"
              className="input"
              placeholder="Buscar ideia por título, nota ou categoria..."
              value={ideaSearch}
              onChange={(e) => setIdeaSearch(e.target.value)}
            />
            <select
              className="select"
              value={ideaProductFilter}
              onChange={(e) => setIdeaProductFilter(e.target.value)}
              aria-label="Filtrar ideias por produto"
            >
              <option value="all">Todos os produtos</option>
              {CORTEX_PRODUCTS.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={ideaStatusFilter}
              onChange={(e) => setIdeaStatusFilter(e.target.value)}
              aria-label="Filtrar ideias por status"
            >
              <option value="all">Todos os status</option>
              {IDEA_STATUSES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </div>

          <section className="card">
            {filteredIdeas.length === 0 ? (
              <div className="license-empty">
                <p style={{ margin: "0 0 12px 0" }}>
                  Nenhuma ideia cadastrada para os filtros atuais.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!dbReady}
                  onClick={() => {
                    setIdeaForm(EMPTY_IDEA_FORM);
                    setIdeaModalOpen(true);
                  }}
                >
                  + Cadastrar primeira ideia
                </button>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Ideia</th>
                      <th>Produto</th>
                      <th>Categoria</th>
                      <th>Score (Impacto × Esforço)</th>
                      <th>Status</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredIdeas.map((idea) => {
                      const product = CORTEX_PRODUCT_MAP[idea.product_slug];
                      const cat = IDEA_CATEGORY_MAP[idea.category];
                      return (
                        <tr key={idea.id}>
                          <td>
                            <div style={{ fontWeight: 700 }}>{idea.title}</div>
                            {idea.notes && (
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "var(--text-secondary)",
                                  marginTop: 2,
                                  maxWidth: 380,
                                }}
                              >
                                {idea.notes.length > 120
                                  ? `${idea.notes.slice(0, 120)}...`
                                  : idea.notes}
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
                                {product?.name || idea.product_slug}
                              </span>
                            </div>
                          </td>
                          <td>
                            <span className="pill">{cat?.label || idea.category}</span>
                          </td>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <span
                                className={`pill mono ${getScoreBadgeClass(idea.priority_score)}`}
                              >
                                {idea.priority_score}/100
                              </span>
                              <span
                                className="mono"
                                style={{ fontSize: 11.5, color: "var(--text-tertiary)" }}
                              >
                                I{idea.impact} × E{idea.effort}
                              </span>
                            </div>
                          </td>
                          <td>
                            <select
                              className="select input-sm"
                              style={{ minWidth: 132 }}
                              aria-label={`Alterar status de ${idea.title}`}
                              value={idea.status}
                              disabled={!dbReady || busyId === idea.id}
                              onChange={(e) => quickUpdateIdeaStatus(idea, e.target.value)}
                            >
                              {IDEA_STATUSES.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <div className="license-actions-wrap">
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={!dbReady}
                                onClick={() => {
                                  setIdeaForm({
                                    id: idea.id,
                                    title: idea.title || "",
                                    product_slug: idea.product_slug || "gumo-flow",
                                    category: idea.category || "feature",
                                    impact: idea.impact ?? 3,
                                    effort: idea.effort ?? 3,
                                    status: idea.status || "inbox",
                                    notes: idea.notes || "",
                                  });
                                  setIdeaModalOpen(true);
                                }}
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-danger"
                                disabled={!dbReady || busyId === idea.id}
                                onClick={() => removeIdea(idea)}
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
        </div>
      )}

      {/* ====================================================================
          ABA 2 — FEEDBACKS DE PILOTOS
         ==================================================================== */}
      {activeTab === "feedbacks" && (
        <div>
          <section className="kpi-grid" aria-label="KPIs de Feedbacks de Pilotos">
            <article className="kpi-card" style={{ "--kpi-accent": "#F59E0B" }}>
              <div className="kpi-label">
                <span>Abertos</span>
                <span className="pill pill-warning mono">{feedbacksStats.triado} triados</span>
              </div>
              <div className="kpi-value mono">{feedbacksStats.aberto}</div>
              <div className="kpi-meta">Total registrado: {feedbacksStats.total}</div>
            </article>

            <article className="kpi-card" style={{ "--kpi-accent": "#EF4444" }}>
              <div className="kpi-label">
                <span>Críticos / Altos</span>
                <span className="pill pill-danger mono">Prioridade</span>
              </div>
              <div className="kpi-value mono">{feedbacksStats.criticalOrHighOpen}</div>
              <div className="kpi-meta">Feedbacks abertos/triados de alta severidade</div>
            </article>

            <article className="kpi-card" style={{ "--kpi-accent": "#7C3AED" }}>
              <div className="kpi-label">
                <span>Viraram Prompt</span>
                <span className="pill pill-accent mono">Antigravity</span>
              </div>
              <div className="kpi-value mono">{feedbacksStats.virou_prompt}</div>
              <div className="kpi-meta">Convertidos em tarefa para o Antigravity</div>
            </article>

            <article className="kpi-card" style={{ "--kpi-accent": "#10B981" }}>
              <div className="kpi-label">
                <span>Resolvidos</span>
                <span className="pill pill-success mono">Entregues</span>
              </div>
              <div className="kpi-value mono is-positive">{feedbacksStats.resolvido}</div>
              <div className="kpi-meta">Ciclo cliente piloto → produção concluído</div>
            </article>
          </section>

          <div className="license-controls">
            <input
              type="search"
              className="input"
              placeholder="Buscar por cliente piloto, resumo ou detalhes..."
              value={fbSearch}
              onChange={(e) => setFbSearch(e.target.value)}
            />
            <select
              className="select"
              value={fbProductFilter}
              onChange={(e) => setFbProductFilter(e.target.value)}
              aria-label="Filtrar feedbacks por produto"
            >
              <option value="all">Todos os produtos</option>
              {CORTEX_PRODUCTS.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={fbSeverityFilter}
              onChange={(e) => setFbSeverityFilter(e.target.value)}
              aria-label="Filtrar feedbacks por severidade"
            >
              <option value="all">Todas as severidades</option>
              {FEEDBACK_SEVERITIES.map((sv) => (
                <option key={sv.id} value={sv.id}>
                  {sv.label}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={fbStatusFilter}
              onChange={(e) => setFbStatusFilter(e.target.value)}
              aria-label="Filtrar feedbacks por status"
            >
              <option value="all">Todos os status</option>
              {FEEDBACK_STATUSES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </div>

          {filteredFeedbacks.length === 0 ? (
            <section className="card">
              <div className="license-empty">
                <p style={{ margin: "0 0 12px 0" }}>
                  Nenhum feedback de piloto encontrado para os filtros atuais.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!dbReady}
                  onClick={() => {
                    setFbForm(EMPTY_FEEDBACK_FORM);
                    setFbModalOpen(true);
                  }}
                >
                  + Registrar primeiro feedback
                </button>
              </div>
            </section>
          ) : (
            <div className="cortex-feedback-list">
              {filteredFeedbacks.map((fb) => {
                const product = CORTEX_PRODUCT_MAP[fb.product_slug];
                const channel = FEEDBACK_CHANNEL_MAP[fb.channel];
                const typeInfo = FEEDBACK_TYPE_MAP[fb.type] || FEEDBACK_TYPES[1];
                const severityInfo = FEEDBACK_SEVERITY_MAP[fb.severity] || FEEDBACK_SEVERITIES[1];

                return (
                  <article key={fb.id} className="cortex-feedback-card">
                    <div className="cortex-feedback-top">
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span
                          className="product-accent-dot"
                          style={{ backgroundColor: product?.accent || "#7C3AED" }}
                        />
                        <strong>{fb.client_name}</strong>
                        <span className="pill" style={{ fontSize: 11 }}>
                          {product?.name || fb.product_slug}
                        </span>
                        <span className="pill" style={{ fontSize: 11 }}>
                          {channel?.label || fb.channel}
                        </span>
                        <span className={`pill ${typeInfo.pillClass}`} style={{ fontSize: 11 }}>
                          {typeInfo.label}
                        </span>
                        <span className={`pill ${severityInfo.pillClass}`} style={{ fontSize: 11 }}>
                          <span className="pill-dot" />
                          {severityInfo.label}
                        </span>
                      </div>

                      <select
                        className="select input-sm"
                        style={{ width: 150 }}
                        aria-label={`Status do feedback de ${fb.client_name}`}
                        value={fb.status}
                        disabled={!dbReady || busyId === fb.id}
                        onChange={(e) => quickUpdateFeedbackStatus(fb, e.target.value)}
                      >
                        {FEEDBACK_STATUSES.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <h3 className="cortex-feedback-summary">{fb.summary}</h3>
                    {fb.details && <p className="cortex-feedback-details">{fb.details}</p>}

                    <div className="cortex-feedback-footer">
                      <span className="mono" style={{ fontSize: 11.5, color: "var(--text-tertiary)" }}>
                        Atualizado em {formatDateBr(fb.updated_at)}
                      </span>
                      <div className="license-actions-wrap">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleGeneratePrompt(fb)}
                        >
                          Gerar Prompt Antigravity
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={!dbReady}
                          onClick={() => {
                            setFbForm({
                              id: fb.id,
                              product_slug: fb.product_slug || "gumo-flow",
                              client_name: fb.client_name || "",
                              channel: fb.channel || "whatsapp",
                              type: fb.type || "melhoria",
                              severity: fb.severity || "media",
                              status: fb.status || "aberto",
                              summary: fb.summary || "",
                              details: fb.details || "",
                            });
                            setFbModalOpen(true);
                          }}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={!dbReady || busyId === fb.id}
                          onClick={() => removeFeedback(fb)}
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
        </div>
      )}

      {/* ====================================================================
          ABA 3 — RADAR DE CONCORRENTES
         ==================================================================== */}
      {activeTab === "competitors" && (
        <div>
          <div className="clients-controls">
            <input
              type="search"
              className="input"
              placeholder="Buscar concorrente, preço, diferencial ou fraqueza..."
              value={compSearch}
              onChange={(e) => setCompSearch(e.target.value)}
            />
            <select
              className="select"
              value={compProductFilter}
              onChange={(e) => setCompProductFilter(e.target.value)}
              aria-label="Filtrar concorrentes por produto"
            >
              <option value="all">Todos os produtos</option>
              {CORTEX_PRODUCTS.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={compThreatFilter}
              onChange={(e) => setCompThreatFilter(e.target.value)}
              aria-label="Filtrar concorrentes por nível de ameaça"
            >
              <option value="all">Todos os níveis de ameaça</option>
              {THREAT_LEVELS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          {filteredCompetitors.length === 0 ? (
            <section className="card">
              <div className="license-empty">
                <p style={{ margin: "0 0 12px 0" }}>
                  Nenhum concorrente mapeado para os filtros atuais.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!dbReady}
                  onClick={() => {
                    setCompForm(EMPTY_COMPETITOR_FORM);
                    setCompModalOpen(true);
                  }}
                >
                  + Mapear primeiro concorrente
                </button>
              </div>
            </section>
          ) : (
            <div className="competitors-grid">
              {filteredCompetitors.map((comp) => {
                const product = CORTEX_PRODUCT_MAP[comp.product_slug];
                const threat = THREAT_LEVEL_MAP[comp.threat_level] || THREAT_LEVELS[1];
                const safeSite = safeExternalHref(comp.website);

                return (
                  <article key={comp.id} className="competitor-card">
                    <div className="product-card-top">
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 4 }}>
                          <span
                            className="product-accent-dot"
                            style={{ backgroundColor: product?.accent || "#7C3AED" }}
                          />
                          <span style={{ fontSize: 12, color: "var(--text-secondary)", fontWeight: 600 }}>
                            {product?.name || comp.product_slug}
                          </span>
                        </div>
                        <h3 className="product-name">{comp.name}</h3>
                      </div>
                      <span className={`pill ${threat.pillClass}`}>
                        <span className="pill-dot" />
                        {threat.label}
                      </span>
                    </div>

                    {comp.pricing_summary && (
                      <div className="competitor-block">
                        <div className="metric-mini-label">Precificação</div>
                        <div className="competitor-text">{comp.pricing_summary}</div>
                      </div>
                    )}

                    <div className="competitor-sw-grid">
                      <div className="competitor-block">
                        <div className="metric-mini-label">Pontos Fortes</div>
                        <div className="competitor-text">{comp.strengths || "Não mapeado"}</div>
                      </div>
                      <div className="competitor-block">
                        <div className="metric-mini-label">Fraquezas</div>
                        <div className="competitor-text">{comp.weaknesses || "Não mapeado"}</div>
                      </div>
                    </div>

                    <div className="competitor-edge-box">
                      <div className="metric-mini-label" style={{ color: "var(--cyan)" }}>
                        Nosso Diferencial Gumô
                      </div>
                      <div className="competitor-text">
                        {comp.our_edge || "Defina nossa vantagem competitiva direta."}
                      </div>
                    </div>

                    <div className="product-card-actions">
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        {safeSite && (
                          <a
                            href={safeSite}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-sm"
                          >
                            Site <ExternalLinkIcon />
                          </a>
                        )}
                        <span className="mono" style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
                          Check: {formatDateBr(comp.last_checked_at)}
                        </span>
                      </div>
                      <div className="license-actions-wrap">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={!dbReady}
                          onClick={() => {
                            setCompForm({
                              id: comp.id,
                              name: comp.name || "",
                              product_slug: comp.product_slug || "gumo-flow",
                              website: comp.website || "",
                              pricing_summary: comp.pricing_summary || "",
                              strengths: comp.strengths || "",
                              weaknesses: comp.weaknesses || "",
                              our_edge: comp.our_edge || "",
                              threat_level: comp.threat_level || "medio",
                              last_checked_at: comp.last_checked_at || "",
                            });
                            setCompModalOpen(true);
                          }}
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={!dbReady || busyId === comp.id}
                          onClick={() => removeCompetitor(comp)}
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
        </div>
      )}

      {/* ====================================================================
          ABA 4 — SIMULADOR DE PRECIFICAÇÃO
         ==================================================================== */}
      {activeTab === "pricing" && (
        <div className="pricing-sim-layout">
          <div className="pricing-sim-grid">
            {/* Formulário Reativo */}
            <form className="card" onSubmit={savePricingScenario}>
              <div className="section-header" style={{ marginBottom: 14 }}>
                <div>
                  <h2 className="section-title">Parâmetros do Cenário</h2>
                  <p className="section-desc">
                    Ajuste valores e veja MRR, ARR, Break-even e LTV atualizados em tempo real.
                  </p>
                </div>
                {simForm.id && (
                  <button type="button" className="btn btn-sm" onClick={resetCalculator}>
                    + Novo
                  </button>
                )}
              </div>

              <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <div className="field">
                  <label htmlFor="sim-name">Nome do Cenário *</label>
                  <input
                    id="sim-name"
                    className="input"
                    required
                    value={simForm.name}
                    onChange={(e) => setSimForm({ ...simForm, name: e.target.value })}
                    placeholder="Ex.: Gumô Flow Pro — Meta 20 clientes"
                  />
                </div>
                <div className="field">
                  <label htmlFor="sim-product">Produto</label>
                  <select
                    id="sim-product"
                    className="select"
                    value={simForm.product_slug}
                    onChange={(e) => setSimForm({ ...simForm, product_slug: e.target.value })}
                  >
                    {CORTEX_PRODUCTS.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="sim-setup">Taxa de Setup (R$)</label>
                  <input
                    id="sim-setup"
                    className="input mono"
                    value={simForm.setupFeeStr}
                    onChange={(e) => setSimForm({ ...simForm, setupFeeStr: e.target.value })}
                    placeholder="490,00"
                  />
                </div>
                <div className="field">
                  <label htmlFor="sim-monthly">Mensalidade / Cliente (R$)</label>
                  <input
                    id="sim-monthly"
                    className="input mono"
                    value={simForm.monthlyPriceStr}
                    onChange={(e) => setSimForm({ ...simForm, monthlyPriceStr: e.target.value })}
                    placeholder="197,00"
                  />
                </div>

                <div className="field">
                  <label htmlFor="sim-clients">Nº Clientes Estimados</label>
                  <input
                    id="sim-clients"
                    type="number"
                    min="0"
                    max="100000"
                    className="input mono"
                    value={simForm.estimatedClients}
                    onChange={(e) => setSimForm({ ...simForm, estimatedClients: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="sim-var">Custo Variável / Cliente (R$/mês)</label>
                  <input
                    id="sim-var"
                    className="input mono"
                    value={simForm.variableCostStr}
                    onChange={(e) => setSimForm({ ...simForm, variableCostStr: e.target.value })}
                    placeholder="15,00"
                  />
                </div>

                <div className="field">
                  <label
                    htmlFor="sim-infra"
                    style={{ display: "flex", justifyContent: "space-between", gap: 6 }}
                  >
                    <span>Infra Fixa Mensal (R$)</span>
                    <button
                      type="button"
                      className="link-inline-btn mono"
                      onClick={() =>
                        setSimForm((prev) => ({
                          ...prev,
                          fixedInfraStr: centsToInputStr(cockpitMonthlyInfraCents),
                        }))
                      }
                    >
                      Usar Cockpit ({formatBRLFromCents(cockpitMonthlyInfraCents)})
                    </button>
                  </label>
                  <input
                    id="sim-infra"
                    className="input mono"
                    value={simForm.fixedInfraStr}
                    onChange={(e) => setSimForm({ ...simForm, fixedInfraStr: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="sim-churn">Churn Mensal (%)</label>
                  <input
                    id="sim-churn"
                    className="input mono"
                    value={simForm.churnRateStr}
                    onChange={(e) => setSimForm({ ...simForm, churnRateStr: e.target.value })}
                    placeholder="3,5"
                  />
                </div>

                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="sim-notes">Premissas / Notas</label>
                  <textarea
                    id="sim-notes"
                    className="textarea"
                    rows={2}
                    value={simForm.notes}
                    onChange={(e) => setSimForm({ ...simForm, notes: e.target.value })}
                    placeholder="Ex.: Inclui suporte via WhatsApp, tokens Gemini e margem de expansão..."
                  />
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 16 }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!dbReady || savingScenario}
                >
                  {savingScenario
                    ? "Salvando..."
                    : simForm.id
                    ? "Atualizar Cenário no D1"
                    : "Salvar Cenário no D1"}
                </button>
              </div>
            </form>

            {/* Painel de KPIs ao vivo */}
            <div className="pricing-results-panel">
              <div className="pricing-kpi-grid">
                <article className="kpi-card" style={{ "--kpi-accent": "#7C3AED" }}>
                  <div className="kpi-label">
                    <span>MRR Projetado</span>
                    <span className="pill mono">{liveSimulation.inputs.estimatedClients} cli.</span>
                  </div>
                  <div className="kpi-value mono">{liveSimulation.formatted.mrr}</div>
                  <div className="kpi-meta">ARR: {liveSimulation.formatted.arr}</div>
                </article>

                <article
                  className="kpi-card"
                  style={{
                    "--kpi-accent":
                      liveSimulation.netProfitMonthlyCents >= 0 ? "#10B981" : "#EF4444",
                  }}
                >
                  <div className="kpi-label">
                    <span>Lucro Líquido / mês</span>
                    <span
                      className={`pill mono ${
                        liveSimulation.netProfitMonthlyCents >= 0 ? "pill-success" : "pill-danger"
                      }`}
                    >
                      {liveSimulation.marginPct}% margem
                    </span>
                  </div>
                  <div
                    className={`kpi-value mono ${
                      liveSimulation.netProfitMonthlyCents >= 0 ? "is-positive" : "is-negative"
                    }`}
                  >
                    {liveSimulation.formatted.netProfitMonthly}
                  </div>
                  <div className="kpi-meta">
                    Custos totais: {liveSimulation.formatted.totalMonthlyCost}
                  </div>
                </article>

                <article className="kpi-card" style={{ "--kpi-accent": "#06B6D4" }}>
                  <div className="kpi-label">
                    <span>Receita de Setup</span>
                    <span className="pill pill-cyan mono">Caixa D0</span>
                  </div>
                  <div className="kpi-value mono">{liveSimulation.formatted.setupRevenue}</div>
                  <div className="kpi-meta">
                    {formatBRLFromCents(liveSimulation.inputs.setupFeeCents)} ×{" "}
                    {liveSimulation.inputs.estimatedClients} clientes
                  </div>
                </article>

                <article className="kpi-card" style={{ "--kpi-accent": "#F59E0B" }}>
                  <div className="kpi-label">
                    <span>Break-even</span>
                    <span className="pill pill-warning mono">Ponto de equilíbrio</span>
                  </div>
                  <div className="kpi-value mono">
                    {liveSimulation.breakEvenClients === null
                      ? "Inviável"
                      : `${liveSimulation.breakEvenClients} ${
                          liveSimulation.breakEvenClients === 1 ? "cliente" : "clientes"
                        }`}
                  </div>
                  <div className="kpi-meta">
                    Margem/cliente:{" "}
                    {formatBRLFromCents(liveSimulation.contributionMarginPerClientCents)}
                  </div>
                </article>
              </div>

              <div className="card" style={{ marginTop: 14 }}>
                <div className="section-header" style={{ marginBottom: 10 }}>
                  <div>
                    <h3 className="section-title">LTV Estimado por Cliente</h3>
                    <p className="section-desc">{liveSimulation.ltvBasisLabel}</p>
                  </div>
                  <span className="pill pill-accent mono" style={{ fontSize: 13 }}>
                    {liveSimulation.formatted.ltv}
                  </span>
                </div>
                <div className="product-metrics-row">
                  <div>
                    <div className="metric-mini-label">Infra Fixa</div>
                    <div className="metric-mini-value mono">
                      {formatBRLFromCents(liveSimulation.fixedInfraCents)}
                    </div>
                  </div>
                  <div>
                    <div className="metric-mini-label">Custo Variável Total</div>
                    <div className="metric-mini-value mono">
                      {formatBRLFromCents(liveSimulation.variableTotalCents)}
                    </div>
                  </div>
                  <div>
                    <div className="metric-mini-label">LTV Líquido</div>
                    <div className="metric-mini-value mono">
                      {formatBRLFromCents(liveSimulation.ltvNetCents)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Cenários Salvos no D1 */}
          <section className="card" style={{ marginTop: 20 }}>
            <div className="section-header">
              <div>
                <h2 className="section-title">Cenários Salvos no D1 ({scenarios.length})</h2>
                <p className="section-desc">
                  Compare hipóteses de preço e recarregue qualquer cenário no simulador em 1 clique.
                </p>
              </div>
            </div>

            {scenarios.length === 0 ? (
              <div className="license-empty" style={{ padding: "22px 12px" }}>
                Nenhum cenário salvo ainda. Ajuste os parâmetros acima e clique em{" "}
                <strong>Salvar Cenário no D1</strong>.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Cenário</th>
                      <th>Produto</th>
                      <th>Preço / Clientes</th>
                      <th>MRR</th>
                      <th>Lucro / Margem</th>
                      <th>Break-even &amp; LTV</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scenarios.map((sc) => {
                      const sim = sc.simulation || calculatePricingSimulation(sc);
                      const product = CORTEX_PRODUCT_MAP[sc.product_slug];
                      return (
                        <tr key={sc.id}>
                          <td>
                            <div style={{ fontWeight: 700 }}>{sc.name}</div>
                            {sc.notes && (
                              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                                {sc.notes.slice(0, 80)}
                              </div>
                            )}
                          </td>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <span
                                className="product-accent-dot"
                                style={{ backgroundColor: product?.accent || "#7C3AED" }}
                              />
                              <span>{product?.name || sc.product_slug}</span>
                            </div>
                          </td>
                          <td className="mono">
                            <div>{formatBRLFromCents(sc.monthly_price_cents)}/mês</div>
                            <div style={{ fontSize: 11.5, color: "var(--text-tertiary)" }}>
                              {sc.estimated_clients} cli. · Setup{" "}
                              {formatBRLFromCents(sc.setup_fee_cents)}
                            </div>
                          </td>
                          <td className="mono" style={{ fontWeight: 700 }}>
                            {sim.formatted.mrr}
                          </td>
                          <td className="mono">
                            <div
                              style={{
                                color:
                                  sim.netProfitMonthlyCents >= 0
                                    ? "var(--success)"
                                    : "var(--danger)",
                                fontWeight: 700,
                              }}
                            >
                              {sim.formatted.netProfitMonthly}
                            </div>
                            <div style={{ fontSize: 11.5, color: "var(--text-tertiary)" }}>
                              {sim.marginPct}% margem
                            </div>
                          </td>
                          <td className="mono">
                            <div>
                              BE:{" "}
                              {sim.breakEvenClients === null
                                ? "Inviável"
                                : `${sim.breakEvenClients} cli.`}
                            </div>
                            <div style={{ fontSize: 11.5, color: "var(--text-tertiary)" }}>
                              LTV: {sim.formatted.ltv}
                            </div>
                          </td>
                          <td>
                            <div className="license-actions-wrap">
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => loadScenarioIntoCalculator(sc)}
                              >
                                Carregar
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-danger"
                                disabled={!dbReady || busyId === sc.id}
                                onClick={() => removeScenario(sc)}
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
        </div>
      )}

      {/* ====================================================================
          MODAL — NOVA / EDITAR IDEIA
         ==================================================================== */}
      {ideaModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={ideaForm.id ? "Editar ideia" : "Nova ideia"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setIdeaModalOpen(false);
          }}
        >
          <form className="license-modal" onSubmit={saveIdea}>
            <div
              className="section-header"
              style={{ padding: "18px 20px", marginBottom: 0, borderBottom: "1px solid var(--border)" }}
            >
              <div>
                <h2 className="section-title">
                  {ideaForm.id ? "Editar Ideia" : "Nova Ideia no Córtex"}
                </h2>
                <p className="section-desc">
                  Score calculado automaticamente:{" "}
                  <strong className="mono">{previewIdeaScore}/100</strong> (Impacto{" "}
                  {ideaForm.impact} × Esforço {ideaForm.effort})
                </p>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setIdeaModalOpen(false)}>
                Fechar
              </button>
            </div>

            <div className="license-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="idea-title">Título da Ideia *</label>
                  <input
                    id="idea-title"
                    className="input"
                    required
                    value={ideaForm.title}
                    onChange={(e) => setIdeaForm({ ...ideaForm, title: e.target.value })}
                    placeholder="Ex.: Integração automática de WhatsApp no pós-proposta do Gumô Flow"
                  />
                </div>
                <div className="field">
                  <label htmlFor="idea-product">Produto</label>
                  <select
                    id="idea-product"
                    className="select"
                    value={ideaForm.product_slug}
                    onChange={(e) => setIdeaForm({ ...ideaForm, product_slug: e.target.value })}
                  >
                    {CORTEX_PRODUCTS.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="idea-cat">Categoria</label>
                  <select
                    id="idea-cat"
                    className="select"
                    value={ideaForm.category}
                    onChange={(e) => setIdeaForm({ ...ideaForm, category: e.target.value })}
                  >
                    {IDEA_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="idea-impact">Impacto (1 a 5): {ideaForm.impact}</label>
                  <select
                    id="idea-impact"
                    className="select mono"
                    value={ideaForm.impact}
                    onChange={(e) => setIdeaForm({ ...ideaForm, impact: Number(e.target.value) })}
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n} — {n === 5 ? "Transformador" : n === 4 ? "Alto" : n === 3 ? "Médio" : n === 2 ? "Baixo" : "Mínimo"}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="idea-effort">Esforço (1 a 5): {ideaForm.effort}</label>
                  <select
                    id="idea-effort"
                    className="select mono"
                    value={ideaForm.effort}
                    onChange={(e) => setIdeaForm({ ...ideaForm, effort: Number(e.target.value) })}
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n} — {n === 1 ? "Rápido (horas)" : n === 2 ? "Leve (1-2 dias)" : n === 3 ? "Médio" : n === 4 ? "Alto" : "Épico"}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="idea-status">Status</label>
                  <select
                    id="idea-status"
                    className="select"
                    value={ideaForm.status}
                    onChange={(e) => setIdeaForm({ ...ideaForm, status: e.target.value })}
                  >
                    {IDEA_STATUSES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="idea-notes">Notas / Hipótese</label>
                  <textarea
                    id="idea-notes"
                    className="textarea"
                    rows={4}
                    value={ideaForm.notes}
                    onChange={(e) => setIdeaForm({ ...ideaForm, notes: e.target.value })}
                    placeholder="Contexto, hipótese de valor, dependências técnicas..."
                  />
                </div>
              </div>
            </div>

            <div className="license-modal-footer">
              <button type="button" className="btn" onClick={() => setIdeaModalOpen(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingIdea}>
                {savingIdea ? "Salvando..." : ideaForm.id ? "Salvar Ideia" : "Criar Ideia"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ====================================================================
          MODAL — NOVO / EDITAR FEEDBACK DE PILOTO
         ==================================================================== */}
      {fbModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={fbForm.id ? "Editar feedback" : "Registrar feedback"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setFbModalOpen(false);
          }}
        >
          <form className="license-modal" onSubmit={saveFeedback}>
            <div
              className="section-header"
              style={{ padding: "18px 20px", marginBottom: 0, borderBottom: "1px solid var(--border)" }}
            >
              <div>
                <h2 className="section-title">
                  {fbForm.id ? "Editar Feedback de Piloto" : "Registrar Feedback de Piloto"}
                </h2>
                <p className="section-desc">
                  Capture dores reais de campo e transforme em prompt Antigravity em 1 clique.
                </p>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setFbModalOpen(false)}>
                Fechar
              </button>
            </div>

            <div className="license-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <div className="field">
                  <label htmlFor="fb-client">Cliente Piloto *</label>
                  <input
                    id="fb-client"
                    className="input"
                    required
                    value={fbForm.client_name}
                    onChange={(e) => setFbForm({ ...fbForm, client_name: e.target.value })}
                    placeholder="Ex.: Oficina Modelo / Clínica Aurora"
                  />
                </div>
                <div className="field">
                  <label htmlFor="fb-product">Produto</label>
                  <select
                    id="fb-product"
                    className="select"
                    value={fbForm.product_slug}
                    onChange={(e) => setFbForm({ ...fbForm, product_slug: e.target.value })}
                  >
                    {CORTEX_PRODUCTS.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="fb-channel">Canal</label>
                  <select
                    id="fb-channel"
                    className="select"
                    value={fbForm.channel}
                    onChange={(e) => setFbForm({ ...fbForm, channel: e.target.value })}
                  >
                    {FEEDBACK_CHANNELS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="fb-type">Tipo</label>
                  <select
                    id="fb-type"
                    className="select"
                    value={fbForm.type}
                    onChange={(e) => setFbForm({ ...fbForm, type: e.target.value })}
                  >
                    {FEEDBACK_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="fb-sev">Severidade</label>
                  <select
                    id="fb-sev"
                    className="select"
                    value={fbForm.severity}
                    onChange={(e) => setFbForm({ ...fbForm, severity: e.target.value })}
                  >
                    {FEEDBACK_SEVERITIES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="fb-status">Status</label>
                  <select
                    id="fb-status"
                    className="select"
                    value={fbForm.status}
                    onChange={(e) => setFbForm({ ...fbForm, status: e.target.value })}
                  >
                    {FEEDBACK_STATUSES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="fb-summary">Resumo *</label>
                  <input
                    id="fb-summary"
                    className="input"
                    required
                    value={fbForm.summary}
                    onChange={(e) => setFbForm({ ...fbForm, summary: e.target.value })}
                    placeholder="Ex.: Cliente pediu duplicar orçamento anterior sem redigitar itens"
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="fb-details">Detalhes completos</label>
                  <textarea
                    id="fb-details"
                    className="textarea"
                    rows={4}
                    value={fbForm.details}
                    onChange={(e) => setFbForm({ ...fbForm, details: e.target.value })}
                    placeholder="Transcrição do áudio/mensagem, contexto de tela, passos para reproduzir..."
                  />
                </div>
              </div>
            </div>

            <div className="license-modal-footer">
              <button type="button" className="btn" onClick={() => setFbModalOpen(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingFb}>
                {savingFb ? "Salvando..." : fbForm.id ? "Salvar Feedback" : "Registrar Feedback"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ====================================================================
          MODAL — PROMPT ANTIGRAVITY GERADO DO FEEDBACK
         ==================================================================== */}
      {generatedPromptModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Prompt Antigravity Gerado"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGeneratedPromptModal(null);
          }}
        >
          <div className="license-modal" style={{ maxWidth: 740 }}>
            <div
              className="section-header"
              style={{ padding: "18px 20px", marginBottom: 0, borderBottom: "1px solid var(--border)" }}
            >
              <div>
                <h2 className="section-title">Prompt Pronto para Antigravity Remote</h2>
                <p className="section-desc">
                  {generatedPromptModal.copied
                    ? "Copiado automaticamente para a área de transferência."
                    : "Revise e copie o prompt estruturado abaixo."}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setGeneratedPromptModal(null)}
              >
                Fechar
              </button>
            </div>

            <div className="license-modal-body">
              <pre className="license-code-box" style={{ maxHeight: 380, whiteSpace: "pre-wrap" }}>
                {generatedPromptModal.prompt}
              </pre>
            </div>

            <div
              className="license-modal-footer"
              style={{ justifyContent: "space-between", flexWrap: "wrap" }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className="pill mono">
                  Status atual:{" "}
                  {FEEDBACK_STATUS_MAP[generatedPromptModal.feedback.status]?.label ||
                    generatedPromptModal.feedback.status}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(generatedPromptModal.prompt);
                      setGeneratedPromptModal((prev) => (prev ? { ...prev, copied: true } : null));
                    } catch {
                      // ignora
                    }
                  }}
                >
                  {generatedPromptModal.copied ? <><CheckIcon /> Copiado</> : "Copiar Prompt"}
                </button>
                {generatedPromptModal.feedback.status !== "virou_prompt" &&
                  generatedPromptModal.feedback.status !== "resolvido" && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!dbReady || busyId === generatedPromptModal.feedback.id}
                      onClick={async () => {
                        await quickUpdateFeedbackStatus(
                          generatedPromptModal.feedback,
                          "virou_prompt"
                        );
                        setNotice({
                          type: "info",
                          text: `Feedback de ${generatedPromptModal.feedback.client_name} marcado como "Virou Prompt".`,
                        });
                      }}
                    >
                      Marcar como virou_prompt
                    </button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL — NOVO / EDITAR CONCORRENTE
         ==================================================================== */}
      {compModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={compForm.id ? "Editar concorrente" : "Novo concorrente"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setCompModalOpen(false);
          }}
        >
          <form className="license-modal" onSubmit={saveCompetitor}>
            <div
              className="section-header"
              style={{ padding: "18px 20px", marginBottom: 0, borderBottom: "1px solid var(--border)" }}
            >
              <div>
                <h2 className="section-title">
                  {compForm.id ? "Editar Concorrente" : "Novo Concorrente no Radar"}
                </h2>
                <p className="section-desc">
                  Mapeie preço, forças, fraquezas e nosso diferencial direto Gumô.
                </p>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setCompModalOpen(false)}>
                Fechar
              </button>
            </div>

            <div className="license-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <div className="field">
                  <label htmlFor="cmp-name">Nome do Concorrente *</label>
                  <input
                    id="cmp-name"
                    className="input"
                    required
                    value={compForm.name}
                    onChange={(e) => setCompForm({ ...compForm, name: e.target.value })}
                    placeholder="Ex.: Bling / Conta Azul / Effecti"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cmp-product">Nosso Produto Comparado</label>
                  <select
                    id="cmp-product"
                    className="select"
                    value={compForm.product_slug}
                    onChange={(e) => setCompForm({ ...compForm, product_slug: e.target.value })}
                  >
                    {CORTEX_PRODUCTS.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cmp-website">Website</label>
                  <input
                    id="cmp-website"
                    className="input"
                    value={compForm.website}
                    onChange={(e) => setCompForm({ ...compForm, website: e.target.value })}
                    placeholder="https://concorrente.com.br"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cmp-threat">Nível de Ameaça</label>
                  <select
                    id="cmp-threat"
                    className="select"
                    value={compForm.threat_level}
                    onChange={(e) => setCompForm({ ...compForm, threat_level: e.target.value })}
                  >
                    {THREAT_LEVELS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="cmp-pricing">Resumo de Preços</label>
                  <input
                    id="cmp-pricing"
                    className="input"
                    value={compForm.pricing_summary}
                    onChange={(e) => setCompForm({ ...compForm, pricing_summary: e.target.value })}
                    placeholder="Ex.: Planos de R$ 99 a R$ 399/mês + cobrança extra por usuário"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cmp-strengths">Pontos Fortes</label>
                  <textarea
                    id="cmp-strengths"
                    className="textarea"
                    rows={3}
                    value={compForm.strengths}
                    onChange={(e) => setCompForm({ ...compForm, strengths: e.target.value })}
                    placeholder="Base instalada grande, integrações fiscais prontas..."
                  />
                </div>
                <div className="field">
                  <label htmlFor="cmp-weaknesses">Fraquezas</label>
                  <textarea
                    id="cmp-weaknesses"
                    className="textarea"
                    rows={3}
                    value={compForm.weaknesses}
                    onChange={(e) => setCompForm({ ...compForm, weaknesses: e.target.value })}
                    placeholder="UX datada, setup lento, suporte demorado..."
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="cmp-edge">Nosso Diferencial Gumô</label>
                  <textarea
                    id="cmp-edge"
                    className="textarea"
                    rows={3}
                    value={compForm.our_edge}
                    onChange={(e) => setCompForm({ ...compForm, our_edge: e.target.value })}
                    placeholder="Onboarding em minutos, fluxo mobile-first, Pix automático e IA nativa..."
                  />
                </div>
              </div>
            </div>

            <div className="license-modal-footer">
              <button type="button" className="btn" onClick={() => setCompModalOpen(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingComp}>
                {savingComp
                  ? "Salvando..."
                  : compForm.id
                  ? "Salvar Concorrente"
                  : "Adicionar ao Radar"}
              </button>
            </div>
          </form>
        </div>
      )}
      {confirmDialog}
    </div>
  );
}
