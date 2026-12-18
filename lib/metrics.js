export const ACTIVE_COST_STATUS = "ativo";

/**
 * Converte o custo de um item de infraestrutura para centavos mensais.
 * Itens inativos/pausados/cancelados contribuem com 0.
 * Itens anuais são divididos por 12 com arredondamento para centavo inteiro.
 */
export function toMonthlyCostCents(item) {
  if (!item || typeof item !== "object") return 0;

  const status = String(item.status || "").trim().toLowerCase();
  if (status !== ACTIVE_COST_STATUS) return 0;

  const rawCents = Number(item.cost_cents);
  if (!Number.isFinite(rawCents) || rawCents <= 0) return 0;

  const cycle = String(item.cycle || "mensal").trim().toLowerCase();
  if (cycle === "anual" || cycle === "annual" || cycle === "yearly") {
    return Math.round(rawCents / 12);
  }

  return Math.round(rawCents);
}

/**
 * Soma todos os custos ativos de infraestrutura em centavos por mês.
 */
export function calculateMonthlyInfraCents(infraCosts = []) {
  if (!Array.isArray(infraCosts)) return 0;
  return infraCosts.reduce((total, item) => total + toMonthlyCostCents(item), 0);
}

/**
 * Converte a mensalidade de um cliente para centavos de MRR ativo.
 * Apenas clientes com status === 'active' entram no MRR.
 * - monthly: soma mrr_cents
 * - yearly: soma Math.round(mrr_cents / 12)
 * - one_time: não entra no MRR (0)
 */
export function toClientMonthlyMrrCents(client) {
  if (!client || typeof client !== "object") return 0;

  const status = String(client.status || "").trim().toLowerCase();
  if (status !== "active") return 0;

  const rawCents = Number(client.mrr_cents);
  if (!Number.isFinite(rawCents) || rawCents <= 0) return 0;

  const cycle = String(client.billing_cycle || "monthly").trim().toLowerCase();
  if (cycle === "one_time") return 0;
  if (cycle === "yearly" || cycle === "annual" || cycle === "anual") {
    return Math.round(rawCents / 12);
  }
  if (cycle === "monthly" || cycle === "mensal") {
    return Math.round(rawCents);
  }

  return 0;
}

/**
 * Calcula o MRR Ativo real em centavos a partir da carteira de clientes.
 */
export function calculateActiveMrrCents(clients = []) {
  if (!Array.isArray(clients)) return 0;
  return clients.reduce((total, client) => total + toClientMonthlyMrrCents(client), 0);
}

/**
 * Lucro Líquido Real = MRR Ativo - Custo Mensal de Infra (em centavos).
 */
export function calculateNetProfitCents(mrrCents = 0, infraMonthlyCents = 0) {
  const safeMrr = Number.isFinite(Number(mrrCents)) ? Math.round(Number(mrrCents)) : 0;
  const safeInfra = Number.isFinite(Number(infraMonthlyCents))
    ? Math.round(Number(infraMonthlyCents))
    : 0;
  return safeMrr - safeInfra;
}

/**
 * Calcula resumo de saúde dos produtos a partir dos últimos checks HTTP.
 */
export function calculateProductHealthSummary(products = []) {
  const list = Array.isArray(products) ? products : [];
  let monitoredCount = 0;
  let onlineCount = 0;
  let degradedCount = 0;
  let offlineCount = 0;
  let uncheckedCount = 0;
  let plannedCount = 0;

  for (const product of list) {
    if (String(product?.status || "").toLowerCase() === "planejado") plannedCount += 1;

    // Só produtos monitoráveis (health_url HTTPS) entram na fração de saúde:
    // produtos planejados/sem URL não penalizam o KPI.
    if (!isSafeHttpsUrl(product?.health_url)) continue;
    monitoredCount += 1;

    const status = product?.last_http_status;
    if (status === null || status === undefined || status === "") {
      uncheckedCount += 1;
    } else {
      const code = Number(status);
      if (code >= 200 && code < 400) {
        onlineCount += 1;
      } else if (code >= 400 && code < 600) {
        degradedCount += 1;
      } else {
        offlineCount += 1;
      }
    }
  }

  return {
    totalCount: list.length,
    monitoredCount,
    unmonitoredCount: list.length - monitoredCount,
    plannedCount,
    onlineCount,
    degradedCount,
    offlineCount,
    uncheckedCount,
  };
}

// Contagem dinâmica, por status, dos produtos sem monitor (ex.: "2 planejados · 1 piloto")
const UNMONITORED_STATUS_LABELS = [
  ["planejado", "planejado", "planejados"],
  ["piloto", "piloto", "pilotos"],
  ["desenvolvimento", "em desenvolvimento", "em desenvolvimento"],
  ["pausado", "pausado", "pausados"],
  ["producao", "em produção sem URL", "em produção sem URL"],
];

export function buildUnmonitoredLegend(products = []) {
  const counts = {};
  for (const product of products) {
    if (isSafeHttpsUrl(product?.health_url)) continue;
    const status = String(product?.status || "planejado").toLowerCase();
    counts[status] = (counts[status] || 0) + 1;
  }
  return UNMONITORED_STATUS_LABELS.filter(([status]) => counts[status] > 0).map(
    ([status, singular, plural]) => `${counts[status]} ${counts[status] === 1 ? singular : plural}`
  );
}

/**
 * Formata valor inteiro em centavos para moeda brasileira (BRL).
 */
export function formatBRLFromCents(cents = 0) {
  const numeric = Number.isFinite(Number(cents)) ? Number(cents) : 0;
  const amount = numeric / 100;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Converte entrada textual de reais (ex: "96,99", "96.99", "1200") para centavos inteiros.
 */
export function parseBRLToCents(rawValue) {
  if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
    return Math.max(0, Math.round(rawValue * 100));
  }
  const normalized = String(rawValue || "")
    .trim()
    .replace(/R\$/gi, "")
    .replace(/\s+/g, "");

  if (!normalized) return 0;

  // Se houver vírgula, assume formato pt-BR (pontos de milhar + vírgula decimal)
  const numericStr = normalized.includes(",")
    ? normalized.replace(/\./g, "").replace(",", ".")
    : normalized;

  const parsed = Number(numericStr);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

/**
 * Gera slug limpo a partir do nome do produto.
 */
export function slugify(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/**
 * Valida se uma URL é HTTPS pública e segura para monitoramento de uptime (proteção SSRF).
 */
export function isSafeHttpsUrl(rawUrl) {
  if (typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") return false;

  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes(".")) return false;
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return false;
  }

  return true;
}
