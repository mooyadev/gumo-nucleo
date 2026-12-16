import { BRAND_PRODUCTS, BRAND_PRODUCT_MAP } from "./assets-engine.js";
import { formatBRLFromCents } from "./metrics.js";

/**
 * Produtos comerciais + Marca-mãe para Córtex, Pilotos, Radar e Simulador.
 * Gumô Núcleo é estritamente HQ interno e nunca entra como produto comercial.
 */
export const CORTEX_PRODUCTS = BRAND_PRODUCTS;
export const CORTEX_PRODUCT_MAP = BRAND_PRODUCT_MAP;

const PRODUCT_REPO_MAP = {
  "gumo-flow": "mooyadev/gumoflow",
  "gumo-vibe-tech": "mooyadev/site-gumo-vibe-tech",
  "gumo-lances": "mooyadev/gumo-lances",
  "gumo-cortex": "mooyadev/gumo-cortex",
  "gumo-radar": "mooyadev/gumo-radar",
  "gumo-hive": "mooyadev/gumo-hive",
  "gumo-ia": "mooyadev/gumo-nucleo",
};

/* ============================================================================
   Constantes e Mapas — Ideias, Feedbacks, Concorrentes
   ============================================================================ */

export const IDEA_CATEGORIES = [
  { id: "feature", label: "Feature" },
  { id: "produto", label: "Produto" },
  { id: "automacao", label: "Automação" },
  { id: "conteudo", label: "Conteúdo" },
  { id: "estrategia", label: "Estratégia" },
];
export const IDEA_CATEGORY_MAP = Object.fromEntries(IDEA_CATEGORIES.map((c) => [c.id, c]));

export const IDEA_STATUSES = [
  { id: "inbox", label: "Inbox", pillClass: "" },
  { id: "avaliando", label: "Avaliando", pillClass: "pill-warning" },
  { id: "aprovada", label: "Aprovada", pillClass: "pill-cyan" },
  { id: "em_construcao", label: "Em Construção", pillClass: "pill-accent" },
  { id: "descartada", label: "Descartada", pillClass: "pill-danger" },
];
export const IDEA_STATUS_MAP = Object.fromEntries(IDEA_STATUSES.map((s) => [s.id, s]));

export const FEEDBACK_CHANNELS = [
  { id: "whatsapp", label: "WhatsApp" },
  { id: "call", label: "Call / Reunião" },
  { id: "email", label: "E-mail" },
  { id: "presencial", label: "Presencial" },
];
export const FEEDBACK_CHANNEL_MAP = Object.fromEntries(FEEDBACK_CHANNELS.map((c) => [c.id, c]));

export const FEEDBACK_TYPES = [
  { id: "bug", label: "Bug", pillClass: "pill-danger" },
  { id: "melhoria", label: "Melhoria", pillClass: "pill-cyan" },
  { id: "ux", label: "UX / Fluxo", pillClass: "pill-accent" },
  { id: "elogio", label: "Elogio", pillClass: "pill-success" },
];
export const FEEDBACK_TYPE_MAP = Object.fromEntries(FEEDBACK_TYPES.map((t) => [t.id, t]));

export const FEEDBACK_SEVERITIES = [
  { id: "baixa", label: "Baixa", weight: 1, pillClass: "" },
  { id: "media", label: "Média", weight: 2, pillClass: "pill-cyan" },
  { id: "alta", label: "Alta", weight: 3, pillClass: "pill-warning" },
  { id: "critica", label: "Crítica", weight: 4, pillClass: "pill-danger" },
];
export const FEEDBACK_SEVERITY_MAP = Object.fromEntries(FEEDBACK_SEVERITIES.map((s) => [s.id, s]));

export const FEEDBACK_STATUSES = [
  { id: "aberto", label: "Aberto", pillClass: "pill-warning" },
  { id: "triado", label: "Triado", pillClass: "pill-cyan" },
  { id: "virou_prompt", label: "Virou Prompt", pillClass: "pill-accent" },
  { id: "resolvido", label: "Resolvido", pillClass: "pill-success" },
];
export const FEEDBACK_STATUS_MAP = Object.fromEntries(FEEDBACK_STATUSES.map((s) => [s.id, s]));

export const THREAT_LEVELS = [
  { id: "baixo", label: "Ameaça Baixa", pillClass: "pill-success" },
  { id: "medio", label: "Ameaça Média", pillClass: "pill-warning" },
  { id: "alto", label: "Ameaça Alta", pillClass: "pill-danger" },
];
export const THREAT_LEVEL_MAP = Object.fromEntries(THREAT_LEVELS.map((t) => [t.id, t]));

/* ============================================================================
   Normalizadores & Funções Puras de Domínio
   ============================================================================ */

export function normalizeCortexProductSlug(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return CORTEX_PRODUCT_MAP[normalized] ? normalized : "gumo-vibe-tech";
}

export function normalizeIdeaCategory(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return IDEA_CATEGORY_MAP[normalized] ? normalized : "feature";
}

export function normalizeIdeaStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return IDEA_STATUS_MAP[normalized] ? normalized : "inbox";
}

export function normalizeFeedbackChannel(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return FEEDBACK_CHANNEL_MAP[normalized] ? normalized : "whatsapp";
}

export function normalizeFeedbackType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return FEEDBACK_TYPE_MAP[normalized] ? normalized : "melhoria";
}

export function normalizeFeedbackSeverity(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return FEEDBACK_SEVERITY_MAP[normalized] ? normalized : "media";
}

export function normalizeFeedbackStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return FEEDBACK_STATUS_MAP[normalized] ? normalized : "aberto";
}

export function normalizeThreatLevel(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return THREAT_LEVEL_MAP[normalized] ? normalized : "medio";
}

function clampScale(value, fallback = 3) {
  if (value === null || value === undefined || value === "") return fallback;
  const num = Math.round(Number(value));
  if (!Number.isFinite(num)) return fallback;
  return Math.min(5, Math.max(1, num));
}

function sanitizeOptionalDate(value) {
  const str = String(value || "").trim();
  if (!str) return null;
  return str.slice(0, 32);
}

/**
 * Calcula score determinístico de prioridade (0 a 100) baseado em Impacto (1–5) e Esforço (1–5).
 * Fórmula base: raw = (impact * 2) - effort  [intervalo -3 .. +9, amplitude 12]
 * Normalização: Math.round(((raw + 3) / 12) * 100)
 * Exemplos: (5,1) -> 100 | (4,2) -> 75 | (3,3) -> 50 | (1,5) -> 0
 */
export function computePriorityScore(impact, effort) {
  const safeImpact = clampScale(impact, 3);
  const safeEffort = clampScale(effort, 3);
  const raw = safeImpact * 2 - safeEffort;
  return Math.round(((raw + 3) / 12) * 100);
}

/**
 * Gera um prompt estruturado pronto para colar no Antigravity Remote a partir de um feedback de piloto.
 */
export function buildAntigravityPromptFromFeedback(feedback = {}) {
  const product =
    CORTEX_PRODUCT_MAP[normalizeCortexProductSlug(feedback.product_slug)] || CORTEX_PRODUCTS[0];
  const repo = PRODUCT_REPO_MAP[product.slug] || `mooyadev/${product.slug}`;
  const typeInfo = FEEDBACK_TYPE_MAP[normalizeFeedbackType(feedback.type)] || FEEDBACK_TYPES[1];
  const severityInfo =
    FEEDBACK_SEVERITY_MAP[normalizeFeedbackSeverity(feedback.severity)] || FEEDBACK_SEVERITIES[1];
  const channelInfo =
    FEEDBACK_CHANNEL_MAP[normalizeFeedbackChannel(feedback.channel)] || FEEDBACK_CHANNELS[0];

  const clientName = String(feedback.client_name || "Cliente Piloto").trim();
  const summary = String(feedback.summary || "Demanda relatada em piloto").trim();
  const details = String(feedback.details || "").trim();

  const criteriaByType = {
    bug: [
      "Reproduzir e isolar a causa raiz do bug relatado sem introduzir regressões.",
      "Adicionar ou atualizar teste automatizado cobrindo o cenário que falhava.",
      "Validar fluxo completo em desktop e mobile após a correção.",
    ],
    melhoria: [
      "Implementar a melhoria mantendo consistência visual e de API com o restante do produto.",
      "Garantir retrocompatibilidade com dados existentes no D1 (migrations idempotentes via app_meta).",
      "Cobrir a nova regra de negócio com testes unitários.",
    ],
    ux: [
      "Simplificar a jornada e reduzir atrito no ponto sinalizado pelo cliente piloto.",
      "Validar legibilidade, contraste e responsividade em Dark/Light H2 v2.7.",
      "Confirmar estados vazios, loading e feedback visual claro para o usuário.",
    ],
    elogio: [
      "Documentar o ponto forte validado pelo cliente piloto para reforçar na narrativa comercial e no Muse.",
      "Garantir que o fluxo elogiado tenha teste de regressão para nunca degradar em futuras entregas.",
    ],
  };

  const criteria = criteriaByType[normalizeFeedbackType(feedback.type)] || criteriaByType.melhoria;

  return [
    `# Prompt Antigravity Remote — ${product.name}`,
    "",
    "## Contexto do Produto",
    `- **Produto:** ${product.name} (\`${product.slug}\`)`,
    `- **Repositório:** \`${repo}\``,
    `- **Cor oficial v2.7:** \`${product.accent}\``,
    `- **Origem do Feedback:** Cliente piloto **${clientName}** via ${channelInfo.label}`,
    `- **Classificação:** ${typeInfo.label} · Severidade **${severityInfo.label.toUpperCase()}**`,
    feedback.id ? `- **Referência no Córtex:** \`${feedback.id}\`` : null,
    "",
    "## Relato do Cliente Piloto",
    `**Resumo:** ${summary}`,
    "",
    details ? `**Detalhes completos:**\n${details}` : "**Detalhes:** (Sem detalhes adicionais registrados.)",
    "",
    "## Critérios de Aceite",
    ...criteria.map((c, idx) => `${idx + 1}. ${c}`),
    "",
    "## Guardrails Obrigatórios v2.7 (Gumô Vibe Tech)",
    "- **Identidade Visual v2.7:** preservar o símbolo oficial 04A (4 paths exatos), paleta H2 Dark/Light e cor do produto.",
    "- **Cloudflare Workers + D1:** evoluir schema exclusivamente via `app_meta` de forma idempotente (100% compatível com D1).",
    "- **Infraestrutura:** preservar `wrangler.jsonc` (`keep_vars: true`, bindings D1 e R2) intactos.",
    "- **Entrega:** trabalhar em branch dedicada, rodar toda a suíte de testes e abrir PR sem auto-merge.",
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/**
 * Calcula simulação completa de precificação SaaS em centavos e reais,
 * com proteção determinística para churn = 0% e margem de contribuição <= 0.
 */
export function calculatePricingSimulation(input = {}) {
  const setupFeeCents = Math.max(
    0,
    Math.round(Number(input.setup_fee_cents ?? input.setupFeeCents ?? 0) || 0)
  );
  const monthlyPriceCents = Math.max(
    0,
    Math.round(Number(input.monthly_price_cents ?? input.monthlyPriceCents ?? 0) || 0)
  );
  const estimatedClients = Math.max(
    0,
    Math.round(Number(input.estimated_clients ?? input.estimatedClients ?? 0) || 0)
  );
  const variableCostCents = Math.max(
    0,
    Math.round(Number(input.variable_cost_cents ?? input.variableCostCents ?? 0) || 0)
  );
  const fixedInfraCents = Math.max(
    0,
    Math.round(Number(input.fixed_infra_cents ?? input.fixedInfraCents ?? 0) || 0)
  );

  const rawChurn = Number(input.churn_rate_pct ?? input.churnRatePct ?? 0);
  const churnRatePct = Number.isFinite(rawChurn) ? Math.min(100, Math.max(0, rawChurn)) : 0;

  const mrrCents = monthlyPriceCents * estimatedClients;
  const arrCents = mrrCents * 12;
  const setupRevenueCents = setupFeeCents * estimatedClients;
  const variableTotalCents = variableCostCents * estimatedClients;
  const totalMonthlyCostCents = fixedInfraCents + variableTotalCents;
  const netProfitMonthlyCents = mrrCents - totalMonthlyCostCents;
  const contributionMarginPerClientCents = monthlyPriceCents - variableCostCents;

  const marginPct =
    mrrCents > 0 ? Number(((netProfitMonthlyCents / mrrCents) * 100).toFixed(1)) : 0;

  let breakEvenClients = null;
  if (fixedInfraCents === 0 && contributionMarginPerClientCents >= 0) {
    breakEvenClients = 0;
  } else if (contributionMarginPerClientCents > 0) {
    breakEvenClients = Math.ceil(fixedInfraCents / contributionMarginPerClientCents);
  }

  // Proteção contra divisão por zero quando churn = 0% (usa horizonte conservador de 24 meses)
  const churnProtected = churnRatePct <= 0;
  const lifetimeMonthsExact = churnProtected ? 24 : 100 / churnRatePct;
  const avgLifetimeMonths = Number(lifetimeMonthsExact.toFixed(1));
  const ltvCents = Math.round(setupFeeCents + monthlyPriceCents * lifetimeMonthsExact);
  const ltvNetCents = Math.round(
    setupFeeCents + Math.max(0, contributionMarginPerClientCents) * lifetimeMonthsExact
  );

  return {
    inputs: {
      setupFeeCents,
      monthlyPriceCents,
      estimatedClients,
      variableCostCents,
      fixedInfraCents,
      churnRatePct,
    },
    mrrCents,
    arrCents,
    setupRevenueCents,
    variableTotalCents,
    fixedInfraCents,
    totalMonthlyCostCents,
    netProfitMonthlyCents,
    contributionMarginPerClientCents,
    marginPct,
    breakEvenClients,
    churnProtected,
    avgLifetimeMonths,
    ltvCents,
    ltvNetCents,
    ltvBasisLabel: churnProtected
      ? "Horizonte 24m (churn 0%)"
      : `Vida média ${avgLifetimeMonths}m (${churnRatePct}% churn)`,
    // Conveniência em reais (número decimal)
    mrrReais: Number((mrrCents / 100).toFixed(2)),
    arrReais: Number((arrCents / 100).toFixed(2)),
    setupRevenueReais: Number((setupRevenueCents / 100).toFixed(2)),
    totalMonthlyCostReais: Number((totalMonthlyCostCents / 100).toFixed(2)),
    netProfitMonthlyReais: Number((netProfitMonthlyCents / 100).toFixed(2)),
    ltvReais: Number((ltvCents / 100).toFixed(2)),
    formatted: {
      mrr: formatBRLFromCents(mrrCents),
      arr: formatBRLFromCents(arrCents),
      setupRevenue: formatBRLFromCents(setupRevenueCents),
      totalMonthlyCost: formatBRLFromCents(totalMonthlyCostCents),
      netProfitMonthly: formatBRLFromCents(netProfitMonthlyCents),
      ltv: formatBRLFromCents(ltvCents),
    },
  };
}

/* ============================================================================
   1. CRUD — Córtex de Ideias (ideas)
   ============================================================================ */

export function computeIdeasStats(ideas = []) {
  const list = Array.isArray(ideas) ? ideas : [];
  const active = list.filter((i) => i.status !== "descartada");
  const avgScore =
    active.length > 0
      ? Math.round(active.reduce((sum, item) => sum + (Number(item.priority_score) || 0), 0) / active.length)
      : 0;

  return {
    total: list.length,
    inbox: list.filter((i) => i.status === "inbox").length,
    avaliando: list.filter((i) => i.status === "avaliando").length,
    aprovada: list.filter((i) => i.status === "aprovada").length,
    em_construcao: list.filter((i) => i.status === "em_construcao").length,
    descartada: list.filter((i) => i.status === "descartada").length,
    highPriorityCount: active.filter((i) => (Number(i.priority_score) || 0) >= 75).length,
    avgScore,
  };
}

export async function listIdeas(db, filters = {}) {
  const { results } = await db
    .prepare(
      `SELECT id, title, product_slug, category, impact, effort, priority_score, status, notes,
              created_at, updated_at
       FROM ideas
       ORDER BY
         CASE status
           WHEN 'em_construcao' THEN 1
           WHEN 'aprovada' THEN 2
           WHEN 'avaliando' THEN 3
           WHEN 'inbox' THEN 4
           WHEN 'descartada' THEN 5
           ELSE 6
         END ASC,
         priority_score DESC,
         updated_at DESC`
    )
    .all();

  const allIdeas = results || [];
  const productFilter = String(filters.product || "").trim().toLowerCase();
  const statusFilter = String(filters.status || "").trim().toLowerCase();
  const categoryFilter = String(filters.category || "").trim().toLowerCase();
  const q = String(filters.q || "").trim().toLowerCase();

  const ideas = allIdeas.filter((item) => {
    if (productFilter && productFilter !== "all" && item.product_slug !== productFilter) return false;
    if (statusFilter && statusFilter !== "all" && item.status !== statusFilter) return false;
    if (categoryFilter && categoryFilter !== "all" && item.category !== categoryFilter) return false;
    if (q) {
      const hay = [item.title, item.notes, item.product_slug, item.category]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return { ideas, allIdeas, stats: computeIdeasStats(allIdeas) };
}

export async function getIdeaById(db, id) {
  return db
    .prepare(
      `SELECT id, title, product_slug, category, impact, effort, priority_score, status, notes,
              created_at, updated_at
       FROM ideas
       WHERE id = ?`
    )
    .bind(id)
    .first();
}

export async function createIdea(db, input, { nowIso = new Date().toISOString() } = {}) {
  const title = String(input?.title || "").trim().slice(0, 160);
  if (!title) {
    throw new Error("Título da ideia é obrigatório.");
  }

  const id = `idea-${globalThis.crypto.randomUUID()}`;
  const productSlug = normalizeCortexProductSlug(input?.product_slug);
  const category = normalizeIdeaCategory(input?.category);
  const impact = clampScale(input?.impact, 3);
  const effort = clampScale(input?.effort, 3);
  const priorityScore = computePriorityScore(impact, effort);
  const status = normalizeIdeaStatus(input?.status);
  const notes = String(input?.notes || "").trim().slice(0, 3000) || null;

  await db
    .prepare(
      `INSERT INTO ideas
        (id, title, product_slug, category, impact, effort, priority_score, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, title, productSlug, category, impact, effort, priorityScore, status, notes, nowIso, nowIso)
    .run();

  return getIdeaById(db, id);
}

export async function updateIdea(db, id, patch, { nowIso = new Date().toISOString() } = {}) {
  const current = await getIdeaById(db, id);
  if (!current) return null;

  const title =
    patch?.title !== undefined ? String(patch.title).trim().slice(0, 160) : current.title;
  if (!title) {
    throw new Error("Título da ideia não pode ficar vazio.");
  }

  const productSlug =
    patch?.product_slug !== undefined
      ? normalizeCortexProductSlug(patch.product_slug)
      : current.product_slug;
  const category =
    patch?.category !== undefined ? normalizeIdeaCategory(patch.category) : current.category;
  const impact = patch?.impact !== undefined ? clampScale(patch.impact, current.impact) : current.impact;
  const effort = patch?.effort !== undefined ? clampScale(patch.effort, current.effort) : current.effort;
  const priorityScore = computePriorityScore(impact, effort);
  const status = patch?.status !== undefined ? normalizeIdeaStatus(patch.status) : current.status;
  const notes =
    patch?.notes !== undefined
      ? String(patch.notes || "").trim().slice(0, 3000) || null
      : current.notes;

  await db
    .prepare(
      `UPDATE ideas
       SET title = ?, product_slug = ?, category = ?, impact = ?, effort = ?,
           priority_score = ?, status = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(title, productSlug, category, impact, effort, priorityScore, status, notes, nowIso, id)
    .run();

  return getIdeaById(db, id);
}

export async function deleteIdea(db, id) {
  const res = await db.prepare("DELETE FROM ideas WHERE id = ?").bind(id).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}

/* ============================================================================
   2. CRUD — Feedbacks de Pilotos (pilot_feedbacks)
   ============================================================================ */

export function computeFeedbacksStats(feedbacks = []) {
  const list = Array.isArray(feedbacks) ? feedbacks : [];
  return {
    total: list.length,
    aberto: list.filter((f) => f.status === "aberto").length,
    triado: list.filter((f) => f.status === "triado").length,
    virou_prompt: list.filter((f) => f.status === "virou_prompt").length,
    resolvido: list.filter((f) => f.status === "resolvido").length,
    criticalOrHighOpen: list.filter(
      (f) =>
        (f.status === "aberto" || f.status === "triado") &&
        (f.severity === "critica" || f.severity === "alta")
    ).length,
  };
}

export async function listFeedbacks(db, filters = {}) {
  const { results } = await db
    .prepare(
      `SELECT id, product_slug, client_name, channel, type, severity, status, summary, details,
              created_at, updated_at
       FROM pilot_feedbacks
       ORDER BY
         CASE status
           WHEN 'aberto' THEN 1
           WHEN 'triado' THEN 2
           WHEN 'virou_prompt' THEN 3
           WHEN 'resolvido' THEN 4
           ELSE 5
         END ASC,
         CASE severity
           WHEN 'critica' THEN 1
           WHEN 'alta' THEN 2
           WHEN 'media' THEN 3
           WHEN 'baixa' THEN 4
           ELSE 5
         END ASC,
         updated_at DESC`
    )
    .all();

  const allFeedbacks = results || [];
  const productFilter = String(filters.product || "").trim().toLowerCase();
  const severityFilter = String(filters.severity || "").trim().toLowerCase();
  const statusFilter = String(filters.status || "").trim().toLowerCase();
  const typeFilter = String(filters.type || "").trim().toLowerCase();
  const q = String(filters.q || "").trim().toLowerCase();

  const feedbacks = allFeedbacks.filter((item) => {
    if (productFilter && productFilter !== "all" && item.product_slug !== productFilter) return false;
    if (severityFilter && severityFilter !== "all" && item.severity !== severityFilter) return false;
    if (statusFilter && statusFilter !== "all" && item.status !== statusFilter) return false;
    if (typeFilter && typeFilter !== "all" && item.type !== typeFilter) return false;
    if (q) {
      const hay = [item.client_name, item.summary, item.details, item.product_slug, item.channel]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return { feedbacks, allFeedbacks, stats: computeFeedbacksStats(allFeedbacks) };
}

export async function getFeedbackById(db, id) {
  return db
    .prepare(
      `SELECT id, product_slug, client_name, channel, type, severity, status, summary, details,
              created_at, updated_at
       FROM pilot_feedbacks
       WHERE id = ?`
    )
    .bind(id)
    .first();
}

export async function createFeedback(db, input, { nowIso = new Date().toISOString() } = {}) {
  const clientName = String(input?.client_name || "").trim().slice(0, 120);
  const summary = String(input?.summary || "").trim().slice(0, 240);
  if (!clientName) {
    throw new Error("Nome do cliente piloto é obrigatório.");
  }
  if (!summary) {
    throw new Error("Resumo do feedback é obrigatório.");
  }

  const id = `fbk-${globalThis.crypto.randomUUID()}`;
  const productSlug = normalizeCortexProductSlug(input?.product_slug);
  const channel = normalizeFeedbackChannel(input?.channel);
  const type = normalizeFeedbackType(input?.type);
  const severity = normalizeFeedbackSeverity(input?.severity);
  const status = normalizeFeedbackStatus(input?.status);
  const details = String(input?.details || "").trim().slice(0, 4000) || null;

  await db
    .prepare(
      `INSERT INTO pilot_feedbacks
        (id, product_slug, client_name, channel, type, severity, status, summary, details, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      productSlug,
      clientName,
      channel,
      type,
      severity,
      status,
      summary,
      details,
      nowIso,
      nowIso
    )
    .run();

  return getFeedbackById(db, id);
}

export async function updateFeedback(db, id, patch, { nowIso = new Date().toISOString() } = {}) {
  const current = await getFeedbackById(db, id);
  if (!current) return null;

  const clientName =
    patch?.client_name !== undefined
      ? String(patch.client_name).trim().slice(0, 120)
      : current.client_name;
  const summary =
    patch?.summary !== undefined ? String(patch.summary).trim().slice(0, 240) : current.summary;
  if (!clientName) throw new Error("Nome do cliente piloto não pode ficar vazio.");
  if (!summary) throw new Error("Resumo do feedback não pode ficar vazio.");

  const productSlug =
    patch?.product_slug !== undefined
      ? normalizeCortexProductSlug(patch.product_slug)
      : current.product_slug;
  const channel =
    patch?.channel !== undefined ? normalizeFeedbackChannel(patch.channel) : current.channel;
  const type = patch?.type !== undefined ? normalizeFeedbackType(patch.type) : current.type;
  const severity =
    patch?.severity !== undefined ? normalizeFeedbackSeverity(patch.severity) : current.severity;
  const status =
    patch?.status !== undefined ? normalizeFeedbackStatus(patch.status) : current.status;
  const details =
    patch?.details !== undefined
      ? String(patch.details || "").trim().slice(0, 4000) || null
      : current.details;

  await db
    .prepare(
      `UPDATE pilot_feedbacks
       SET product_slug = ?, client_name = ?, channel = ?, type = ?, severity = ?,
           status = ?, summary = ?, details = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(productSlug, clientName, channel, type, severity, status, summary, details, nowIso, id)
    .run();

  return getFeedbackById(db, id);
}

export async function deleteFeedback(db, id) {
  const res = await db.prepare("DELETE FROM pilot_feedbacks WHERE id = ?").bind(id).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}

/* ============================================================================
   3. CRUD — Radar de Concorrentes (competitors)
   ============================================================================ */

export async function listCompetitors(db, filters = {}) {
  const { results } = await db
    .prepare(
      `SELECT id, name, product_slug, website, pricing_summary, strengths, weaknesses, our_edge,
              threat_level, last_checked_at, created_at, updated_at
       FROM competitors
       ORDER BY
         CASE threat_level
           WHEN 'alto' THEN 1
           WHEN 'medio' THEN 2
           WHEN 'baixo' THEN 3
           ELSE 4
         END ASC,
         updated_at DESC`
    )
    .all();

  const allCompetitors = results || [];
  const productFilter = String(filters.product || "").trim().toLowerCase();
  const threatFilter = String(filters.threat || "").trim().toLowerCase();
  const q = String(filters.q || "").trim().toLowerCase();

  const competitors = allCompetitors.filter((item) => {
    if (productFilter && productFilter !== "all" && item.product_slug !== productFilter) return false;
    if (threatFilter && threatFilter !== "all" && item.threat_level !== threatFilter) return false;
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

  return { competitors, allCompetitors };
}

export async function getCompetitorById(db, id) {
  return db
    .prepare(
      `SELECT id, name, product_slug, website, pricing_summary, strengths, weaknesses, our_edge,
              threat_level, last_checked_at, created_at, updated_at
       FROM competitors
       WHERE id = ?`
    )
    .bind(id)
    .first();
}

export async function createCompetitor(db, input, { nowIso = new Date().toISOString() } = {}) {
  const name = String(input?.name || "").trim().slice(0, 120);
  if (!name) {
    throw new Error("Nome do concorrente é obrigatório.");
  }

  const id = `cmp-${globalThis.crypto.randomUUID()}`;
  const productSlug = normalizeCortexProductSlug(input?.product_slug);
  const website = String(input?.website || "").trim().slice(0, 300) || null;
  const pricingSummary = String(input?.pricing_summary || "").trim().slice(0, 400) || null;
  const strengths = String(input?.strengths || "").trim().slice(0, 1500) || null;
  const weaknesses = String(input?.weaknesses || "").trim().slice(0, 1500) || null;
  const ourEdge = String(input?.our_edge || "").trim().slice(0, 1500) || null;
  const threatLevel = normalizeThreatLevel(input?.threat_level);
  const lastCheckedAt = sanitizeOptionalDate(input?.last_checked_at) || nowIso.slice(0, 10);

  await db
    .prepare(
      `INSERT INTO competitors
        (id, name, product_slug, website, pricing_summary, strengths, weaknesses, our_edge,
         threat_level, last_checked_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      name,
      productSlug,
      website,
      pricingSummary,
      strengths,
      weaknesses,
      ourEdge,
      threatLevel,
      lastCheckedAt,
      nowIso,
      nowIso
    )
    .run();

  return getCompetitorById(db, id);
}

export async function updateCompetitor(db, id, patch, { nowIso = new Date().toISOString() } = {}) {
  const current = await getCompetitorById(db, id);
  if (!current) return null;

  const name = patch?.name !== undefined ? String(patch.name).trim().slice(0, 120) : current.name;
  if (!name) throw new Error("Nome do concorrente não pode ficar vazio.");

  const productSlug =
    patch?.product_slug !== undefined
      ? normalizeCortexProductSlug(patch.product_slug)
      : current.product_slug;
  const website =
    patch?.website !== undefined
      ? String(patch.website || "").trim().slice(0, 300) || null
      : current.website;
  const pricingSummary =
    patch?.pricing_summary !== undefined
      ? String(patch.pricing_summary || "").trim().slice(0, 400) || null
      : current.pricing_summary;
  const strengths =
    patch?.strengths !== undefined
      ? String(patch.strengths || "").trim().slice(0, 1500) || null
      : current.strengths;
  const weaknesses =
    patch?.weaknesses !== undefined
      ? String(patch.weaknesses || "").trim().slice(0, 1500) || null
      : current.weaknesses;
  const ourEdge =
    patch?.our_edge !== undefined
      ? String(patch.our_edge || "").trim().slice(0, 1500) || null
      : current.our_edge;
  const threatLevel =
    patch?.threat_level !== undefined
      ? normalizeThreatLevel(patch.threat_level)
      : current.threat_level;
  const lastCheckedAt =
    patch?.last_checked_at !== undefined
      ? sanitizeOptionalDate(patch.last_checked_at)
      : current.last_checked_at;

  await db
    .prepare(
      `UPDATE competitors
       SET name = ?, product_slug = ?, website = ?, pricing_summary = ?, strengths = ?,
           weaknesses = ?, our_edge = ?, threat_level = ?, last_checked_at = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      name,
      productSlug,
      website,
      pricingSummary,
      strengths,
      weaknesses,
      ourEdge,
      threatLevel,
      lastCheckedAt,
      nowIso,
      id
    )
    .run();

  return getCompetitorById(db, id);
}

export async function deleteCompetitor(db, id) {
  const res = await db.prepare("DELETE FROM competitors WHERE id = ?").bind(id).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}

/* ============================================================================
   4. CRUD — Simulador de Precificação (pricing_scenarios)
   ============================================================================ */

export async function listPricingScenarios(db, filters = {}) {
  const { results } = await db
    .prepare(
      `SELECT id, name, product_slug, setup_fee_cents, monthly_price_cents, estimated_clients,
              variable_cost_cents, fixed_infra_cents, churn_rate_pct, notes, created_at, updated_at
       FROM pricing_scenarios
       ORDER BY updated_at DESC`
    )
    .all();

  const allScenarios = (results || []).map((row) => ({
    ...row,
    simulation: calculatePricingSimulation(row),
  }));

  const productFilter = String(filters.product || "").trim().toLowerCase();
  const scenarios = allScenarios.filter((item) => {
    if (productFilter && productFilter !== "all" && item.product_slug !== productFilter) return false;
    return true;
  });

  return { scenarios, allScenarios };
}

export async function getPricingScenarioById(db, id) {
  const row = await db
    .prepare(
      `SELECT id, name, product_slug, setup_fee_cents, monthly_price_cents, estimated_clients,
              variable_cost_cents, fixed_infra_cents, churn_rate_pct, notes, created_at, updated_at
       FROM pricing_scenarios
       WHERE id = ?`
    )
    .bind(id)
    .first();

  if (!row) return null;
  return { ...row, simulation: calculatePricingSimulation(row) };
}

export async function createPricingScenario(db, input, { nowIso = new Date().toISOString() } = {}) {
  const name = String(input?.name || "").trim().slice(0, 120);
  if (!name) {
    throw new Error("Nome do cenário de precificação é obrigatório.");
  }

  const id = `prc-${globalThis.crypto.randomUUID()}`;
  const productSlug = normalizeCortexProductSlug(input?.product_slug);
  const setupFeeCents = Math.max(0, Math.round(Number(input?.setup_fee_cents) || 0));
  const monthlyPriceCents = Math.max(0, Math.round(Number(input?.monthly_price_cents) || 0));
  const estimatedClients = Math.max(0, Math.round(Number(input?.estimated_clients) || 0));
  const variableCostCents = Math.max(0, Math.round(Number(input?.variable_cost_cents) || 0));
  const fixedInfraCents = Math.max(0, Math.round(Number(input?.fixed_infra_cents) || 0));
  const rawChurn = Number(input?.churn_rate_pct ?? 0);
  const churnRatePct = Number.isFinite(rawChurn) ? Math.min(100, Math.max(0, rawChurn)) : 0;
  const notes = String(input?.notes || "").trim().slice(0, 2000) || null;

  await db
    .prepare(
      `INSERT INTO pricing_scenarios
        (id, name, product_slug, setup_fee_cents, monthly_price_cents, estimated_clients,
         variable_cost_cents, fixed_infra_cents, churn_rate_pct, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      name,
      productSlug,
      setupFeeCents,
      monthlyPriceCents,
      estimatedClients,
      variableCostCents,
      fixedInfraCents,
      churnRatePct,
      notes,
      nowIso,
      nowIso
    )
    .run();

  return getPricingScenarioById(db, id);
}

export async function updatePricingScenario(
  db,
  id,
  patch,
  { nowIso = new Date().toISOString() } = {}
) {
  const current = await getPricingScenarioById(db, id);
  if (!current) return null;

  const name = patch?.name !== undefined ? String(patch.name).trim().slice(0, 120) : current.name;
  if (!name) throw new Error("Nome do cenário não pode ficar vazio.");

  const productSlug =
    patch?.product_slug !== undefined
      ? normalizeCortexProductSlug(patch.product_slug)
      : current.product_slug;
  const setupFeeCents =
    patch?.setup_fee_cents !== undefined
      ? Math.max(0, Math.round(Number(patch.setup_fee_cents) || 0))
      : current.setup_fee_cents;
  const monthlyPriceCents =
    patch?.monthly_price_cents !== undefined
      ? Math.max(0, Math.round(Number(patch.monthly_price_cents) || 0))
      : current.monthly_price_cents;
  const estimatedClients =
    patch?.estimated_clients !== undefined
      ? Math.max(0, Math.round(Number(patch.estimated_clients) || 0))
      : current.estimated_clients;
  const variableCostCents =
    patch?.variable_cost_cents !== undefined
      ? Math.max(0, Math.round(Number(patch.variable_cost_cents) || 0))
      : current.variable_cost_cents;
  const fixedInfraCents =
    patch?.fixed_infra_cents !== undefined
      ? Math.max(0, Math.round(Number(patch.fixed_infra_cents) || 0))
      : current.fixed_infra_cents;
  const churnRatePct =
    patch?.churn_rate_pct !== undefined
      ? Number.isFinite(Number(patch.churn_rate_pct))
        ? Math.min(100, Math.max(0, Number(patch.churn_rate_pct)))
        : 0
      : current.churn_rate_pct;
  const notes =
    patch?.notes !== undefined
      ? String(patch.notes || "").trim().slice(0, 2000) || null
      : current.notes;

  await db
    .prepare(
      `UPDATE pricing_scenarios
       SET name = ?, product_slug = ?, setup_fee_cents = ?, monthly_price_cents = ?,
           estimated_clients = ?, variable_cost_cents = ?, fixed_infra_cents = ?,
           churn_rate_pct = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      name,
      productSlug,
      setupFeeCents,
      monthlyPriceCents,
      estimatedClients,
      variableCostCents,
      fixedInfraCents,
      churnRatePct,
      notes,
      nowIso,
      id
    )
    .run();

  return getPricingScenarioById(db, id);
}

export async function deletePricingScenario(db, id) {
  const res = await db.prepare("DELETE FROM pricing_scenarios WHERE id = ?").bind(id).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}
