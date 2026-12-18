import {
  calculateActiveMrrCents,
  calculateMonthlyInfraCents,
  calculateNetProfitCents,
  calculateProductHealthSummary,
  formatBRLFromCents,
} from "./metrics.js";
import {
  buildGovernanceMatrix,
  getCurrentMonthKey,
  summarizeAiTelemetry,
} from "./governance-engine.js";

/**
 * Modelo padrão seguindo o guia /gemini-api-dev (Interactions API v1).
 * Nota: substitui modelos legados/depreciados (gemini-2.5-*) por gemini-4-hydrogen,
 * permitindo override explícito via env.GEMINI_MODEL.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
export const DEFAULT_RETRY_DELAY_MS = 1200;
export const GEMINI_INTERACTIONS_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1/interactions";
export const GEMINI_API_REVISION = "2026-05-20";

export const GEMINI_NOT_CONFIGURED_MESSAGE =
  "A chave GEMINI_API_KEY ainda não está configurada neste Worker. Configure o secret via `npx wrangler secret put GEMINI_API_KEY` (ou em `.dev.vars` no ambiente local) para ativar a Gumô IA ao vivo.";

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Obtém o env do Cloudflare Workers de forma resiliente (funciona em Workers, Next.js e Node tests).
 */
export async function getCloudflareEnv() {
  try {
    const mod = await import("./cloudflare-env.js");
    if (typeof mod?.getSafeCloudflareEnv === "function") {
      return (await mod.getSafeCloudflareEnv()) || {};
    }
    return {};
  } catch {
    return {};
  }
}

function readEnvValue(envObj, key) {
  const fromObj = envObj?.[key];
  if (typeof fromObj === "string" && fromObj.trim().length > 0) {
    return fromObj.trim();
  }
  return "";
}

/**
 * Resolve configuração da Gumô IA (GEMINI_API_KEY e GEMINI_MODEL) sem quebrar quando ausente.
 * Se envOverride for passado explicitamente (ex.: em testes), usa apenas envOverride.
 */
export async function resolveGeminiConfig(envOverride = null) {
  const cfEnv = envOverride !== null ? envOverride : await getCloudflareEnv();
  const fallbackEnv = envOverride !== null ? {} : process.env || {};

  const apiKey =
    readEnvValue(cfEnv, "GEMINI_API_KEY") || readEnvValue(fallbackEnv, "GEMINI_API_KEY");
  const model =
    readEnvValue(cfEnv, "GEMINI_MODEL") ||
    readEnvValue(fallbackEnv, "GEMINI_MODEL") ||
    DEFAULT_GEMINI_MODEL;

  return {
    configured: Boolean(apiKey),
    apiKey,
    model,
  };
}

async function safeQueryAll(db, sql, params = []) {
  if (!db || typeof db.prepare !== "function") return [];
  try {
    const stmt = params.length > 0 ? db.prepare(sql).bind(...params) : db.prepare(sql);
    const res = await stmt.all();
    return Array.isArray(res?.results) ? res.results : [];
  } catch {
    return [];
  }
}

/**
 * Monta snapshot enxuto e read-only do estado operacional real no D1 para o system_instruction.
 */
export async function buildExecutiveSnapshot(db) {
  const currentMonthKey = getCurrentMonthKey();

  if (!db) {
    return {
      dbReady: false,
      mrrCents: 0,
      monthlyInfraCents: 0,
      netProfitCents: 0,
      activeClientsCount: 0,
      activeLicensesCount: 0,
      productsHealth: { totalCount: 0, monitoredCount: 0, onlineCount: 0, degradedCount: 0 },
      products: [],
      contentCounts: { total: 0, idea: 0, draft: 0, review: 0, scheduled: 0, published: 0 },
      upcomingContent: [],
      topIdeas: [],
      openFeedbacks: [],
      competitorsCount: 0,
      highThreatCompetitors: [],
      governance: {
        rows: [],
        summary: { total: 0, syncedCount: 0, driftCount: 0, noSyncCount: 0, failingGuardrailsCount: 0 },
      },
      aiTelemetry: {
        monthKey: currentMonthKey,
        items: [],
        totalMessagesUsed: 0,
        totalTenants: 0,
        alertCount: 0,
        alertTenants: [],
      },
    };
  }

  const [
    products,
    infraCosts,
    activeClients,
    activeLicenses,
    contentRows,
    topIdeas,
    openFeedbacks,
    competitors,
    registrySyncs,
    aiTelemetryRows,
  ] = await Promise.all([
    safeQueryAll(
      db,
      "SELECT id, slug, name, accent, status, version, repo, health_url, last_http_status, last_checked_at FROM products ORDER BY created_at ASC"
    ),
    safeQueryAll(
      db,
      "SELECT name, cost_cents, cycle, status FROM infra_costs WHERE status = 'ativo'"
    ),
    safeQueryAll(
      db,
      "SELECT id, name, product_slug, mrr_cents, billing_cycle, status FROM clients WHERE status = 'active'"
    ),
    safeQueryAll(
      db,
      "SELECT id, product_slug, license_type, status FROM licenses WHERE status = 'active'"
    ),
    safeQueryAll(
      db,
      "SELECT id, title, product_slug, channel, status, scheduled_for FROM content_items ORDER BY updated_at DESC LIMIT 30"
    ),
    safeQueryAll(
      db,
      `SELECT title, product_slug, category, impact, effort, priority_score, status
       FROM ideas
       WHERE status != 'descartada'
       ORDER BY priority_score DESC, updated_at DESC
       LIMIT 6`
    ),
    safeQueryAll(
      db,
      `SELECT id, product_slug, client_name, type, severity, status, summary
       FROM pilot_feedbacks
       WHERE status IN ('aberto', 'triado')
       ORDER BY
         CASE severity WHEN 'critica' THEN 1 WHEN 'alta' THEN 2 WHEN 'media' THEN 3 ELSE 4 END ASC,
         updated_at DESC
       LIMIT 6`
    ),
    safeQueryAll(
      db,
      "SELECT name, product_slug, threat_level, pricing_summary FROM competitors ORDER BY updated_at DESC LIMIT 12"
    ),
    safeQueryAll(
      db,
      `SELECT id, product_id, repo, manifest_version, live_version, commit_sha,
              changelog_excerpt, guardrails_ok, synced_at
       FROM repo_registry_sync
       ORDER BY synced_at DESC`
    ),
    safeQueryAll(
      db,
      `SELECT id, product_id, tenant_name, month_key, messages_used, messages_limit, captured_at
       FROM ai_telemetry_snapshots
       WHERE month_key = ?
       ORDER BY messages_used DESC, tenant_name ASC
       LIMIT 30`,
      [currentMonthKey]
    ),
  ]);

  const mrrCents = calculateActiveMrrCents(activeClients);
  const monthlyInfraCents = calculateMonthlyInfraCents(infraCosts);
  const netProfitCents = calculateNetProfitCents(mrrCents, monthlyInfraCents);
  const productsHealth = calculateProductHealthSummary(products);
  const governance = buildGovernanceMatrix(products, registrySyncs);
  const aiTelemetry = summarizeAiTelemetry(aiTelemetryRows, currentMonthKey);

  const contentCounts = {
    total: contentRows.length,
    idea: 0,
    draft: 0,
    review: 0,
    scheduled: 0,
    published: 0,
  };
  for (const row of contentRows) {
    if (Object.prototype.hasOwnProperty.call(contentCounts, row.status)) {
      contentCounts[row.status] += 1;
    }
  }

  const upcomingContent = contentRows
    .filter((c) => c.status !== "published")
    .slice(0, 5)
    .map((c) => `${c.title} (${c.product_slug} · ${c.channel} · ${c.status})`);

  return {
    dbReady: true,
    mrrCents,
    monthlyInfraCents,
    netProfitCents,
    activeClientsCount: activeClients.length,
    activeLicensesCount: activeLicenses.length,
    productsHealth,
    products: products.map((p) => `${p.name} [${p.status}${p.version ? ` ${p.version}` : ""}]`),
    contentCounts,
    upcomingContent,
    topIdeas,
    openFeedbacks,
    competitorsCount: competitors.length,
    highThreatCompetitors: competitors
      .filter((c) => c.threat_level === "alto")
      .slice(0, 4)
      .map((c) => `${c.name} (${c.product_slug})`),
    governance,
    aiTelemetry,
  };
}

/**
 * Monta system_instruction enxuto e acionável da Gumô IA com os dados reais do D1.
 */
export function buildGumoIASystemInstruction(
  snapshot,
  { contextRoute = "/", contextTitle = "Cockpit" } = {}
) {
  const s = snapshot || {};
  const lines = [
    "Você é a **Gumô IA**, co-piloto executivo interno exclusivo de Gustavo Moya (fundador da Gumô Vibe Tech) dentro do **Gumô Núcleo**.",
    "Regras de atuação:",
    "- Responda sempre em português do Brasil, de forma direta, executiva, pragmática e baseada nos números reais abaixo (nunca invente métricas).",
    "- O Gumô Núcleo é estritamente HQ interno (nunca o liste como produto comercial). Os produtos comerciais são Gumô Flow, Gumô Bid, Gumô Docs, Gumô IA, Gumô Radar e Gumô Hive (+ marca-mãe Gumô Vibe Tech).",
    "- Quando Gustavo pedir um prompt para o **Antigravity Remote**, entregue um prompt técnico estruturado com guardrails v2.7 (04A 4 paths, H2 Dark/Light, D1 idempotente via app_meta, Cloudflare Workers, PR sem auto-merge).",
    "- Quando pedir pauta/briefing para o **Muse**, entregue no formato editorial v2.7 (Produto, Cor oficial, Canal, Formato, Gancho, Roteiro/Legenda e CTA).",
    "",
    `Contexto de navegação atual: ${contextTitle} (${contextRoute}).`,
    "",
    "### Snapshot Operacional Real (Cloudflare D1 — read-only)",
    `- MRR Ativo: ${formatBRLFromCents(s.mrrCents || 0)}`,
    `- Custo Mensal de Infra Ativo: ${formatBRLFromCents(s.monthlyInfraCents || 0)}`,
    `- Lucro Líquido Mensal: ${formatBRLFromCents(s.netProfitCents || 0)}`,
    `- Clientes Ativos: ${s.activeClientsCount ?? 0} | Licenças Ativas: ${s.activeLicensesCount ?? 0}`,
    `- Saúde dos Produtos: ${s.productsHealth?.onlineCount ?? 0}/${s.productsHealth?.monitoredCount ?? 0} online entre os monitoráveis (${s.productsHealth?.totalCount ?? 0} no catálogo, ${s.productsHealth?.plannedCount ?? 0} planejados)`,
    s.products?.length ? `- Catálogo: ${s.products.join(", ")}` : "- Catálogo: sem registros carregados",
    `- Estúdio /conteudo: ${s.contentCounts?.total ?? 0} pautas (${s.contentCounts?.idea ?? 0} ideias, ${s.contentCounts?.draft ?? 0} rascunhos, ${s.contentCounts?.review ?? 0} revisão, ${s.contentCounts?.scheduled ?? 0} agendadas, ${s.contentCounts?.published ?? 0} publicadas)`,
  ];

  if (s.upcomingContent?.length) {
    lines.push(`- Pautas em andamento: ${s.upcomingContent.join(" | ")}`);
  }

  if (s.topIdeas?.length) {
    lines.push(
      "- Top Ideias no Córtex:",
      ...s.topIdeas.map(
        (i) =>
          `  • [${i.priority_score}/100 | I${i.impact}×E${i.effort} | ${i.status}] ${i.title} (${i.product_slug}, ${i.category})`
      )
    );
  } else {
    lines.push("- Top Ideias no Córtex: nenhuma ideia cadastrada ainda.");
  }

  if (s.openFeedbacks?.length) {
    lines.push(
      "- Feedbacks de Pilotos Abertos/Triados:",
      ...s.openFeedbacks.map(
        (f) =>
          `  • [${String(f.severity || "").toUpperCase()} | ${f.type} | ${f.status}] ${f.client_name} (${f.product_slug}): ${f.summary}`
      )
    );
  } else {
    lines.push("- Feedbacks de Pilotos Abertos: nenhum aberto no momento.");
  }

  if (s.competitorsCount > 0) {
    lines.push(
      `- Radar de Concorrentes: ${s.competitorsCount} mapeados` +
        (s.highThreatCompetitors?.length
          ? ` (ameaça alta: ${s.highThreatCompetitors.join(", ")})`
          : "")
    );
  }

  // Governança & Drift (repo_registry_sync)
  const govRows = s.governance?.rows || [];
  const govSummary = s.governance?.summary || {
    syncedCount: 0,
    driftCount: 0,
    noSyncCount: 0,
    failingGuardrailsCount: 0,
  };
  lines.push(
    "",
    "### Governança, Versões & Drift (repo_registry_sync)",
    `- Resumo: ${govSummary.syncedCount} sincronizado(s) · ${govSummary.driftCount} com drift · ${govSummary.noSyncCount} sem sync · ${govSummary.failingGuardrailsCount} guardrail(s) CI com falha.`
  );
  if (govRows.length > 0) {
    for (const row of govRows) {
      const ciLabel =
        row.guardrails_ok === true
          ? "CI OK"
          : row.guardrails_ok === false
          ? "CI FALHOU"
          : "CI n/d";
      const shaLabel = row.commit_sha ? ` · sha ${String(row.commit_sha).slice(0, 7)}` : "";
      lines.push(
        `  • ${row.name} (${row.repo || row.slug}): [${row.drift_label}] manifest=${row.manifest_version || "—"} vs live=${row.live_version || "—"} · ${ciLabel}${shaLabel}`
      );
    }
  } else {
    lines.push("  • Nenhum repositório sincronizado ainda via /api/registry/sync.");
  }

  // Consumo Gumô IA no Mês (ai_telemetry_snapshots)
  const aiTel = s.aiTelemetry || {
    monthKey: getCurrentMonthKey(),
    items: [],
    totalMessagesUsed: 0,
    totalTenants: 0,
    alertCount: 0,
  };
  lines.push(
    "",
    `### Consumo Gumô IA no Mês (${aiTel.monthKey} — ai_telemetry_snapshots)`,
    `- Total no mês: ${aiTel.totalMessagesUsed} mensagens em ${aiTel.totalTenants} empresa(s) cliente(s) · Alertas (>= 80% da cota): ${aiTel.alertCount}.`
  );
  if (aiTel.items?.length > 0) {
    for (const item of aiTel.items.slice(0, 15)) {
      const alertTag = item.isAlert ? " [ALERTA >=80%]" : "";
      lines.push(
        `  • ${item.tenant_name} (${item.product_id}): ${item.messages_used}/${item.messages_limit} msgs (${item.usagePct}%)${alertTag}`
      );
    }
  } else {
    lines.push("  • Nenhum snapshot de consumo IA sincronizado neste mês ainda.");
  }

  return lines.join("\n");
}

/**
 * Converte histórico da sessão + mensagem atual no formato oficial `InteractionsInput` (Array<Step>).
 */
export function buildInteractionInput(message, history = []) {
  const cleanMessage = String(message || "").trim().slice(0, 4000);
  const safeHistory = Array.isArray(history) ? history.slice(-14) : [];

  const steps = [];
  for (const entry of safeHistory) {
    const text = String(entry?.text ?? entry?.content ?? "").trim().slice(0, 3000);
    if (!text) continue;
    const role = String(entry?.role || "").toLowerCase();
    const stepType = role === "assistant" || role === "model" ? "model_output" : "user_input";
    steps.push({
      type: stepType,
      content: [{ type: "text", text }],
    });
  }

  if (steps.length === 0) {
    return cleanMessage;
  }

  steps.push({
    type: "user_input",
    content: [{ type: "text", text: cleanMessage }],
  });
  return steps;
}

/**
 * Extrai texto final de uma resposta da Gemini Interactions API (`output_text` ou trailing `model_output` steps).
 */
export function extractInteractionText(interaction) {
  if (!interaction || typeof interaction !== "object") return "";

  if (typeof interaction.output_text === "string" && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }

  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  const trailingTextChunks = [];

  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step?.type === "model_output") {
      const parts = Array.isArray(step.content) ? step.content : [];
      const text = parts
        .filter((item) => item?.type === "text" && typeof item.text === "string")
        .map((item) => item.text)
        .join("");
      if (text) trailingTextChunks.unshift(text);
    } else if (trailingTextChunks.length > 0) {
      break;
    }
  }

  return trailingTextChunks.join("\n").trim();
}

/**
 * Executa chamada à Gemini Interactions API v1 com 1 retry automático após ~1.2s
 * em caso de HTTP 503 ou 429 transitório antes de retornar erro amigável.
 */
export async function callGeminiInteractionsWithRetry({
  apiKey,
  model,
  systemInstruction,
  input,
  fetchImpl = globalThis.fetch,
  sleepImpl = defaultSleep,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
}) {
  const maxAttempts = 2;
  let retried = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(GEMINI_INTERACTIONS_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
          "Api-Revision": GEMINI_API_REVISION,
        },
        signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(25000) : undefined,
        body: JSON.stringify({
          model,
          system_instruction: systemInstruction,
          input,
          store: false,
        }),
      });
    } catch (err) {
      if (attempt < maxAttempts) {
        retried = true;
        await sleepImpl(retryDelayMs);
        continue;
      }
      return {
        ok: false,
        status: 504,
        retried,
        error:
          err?.name === "TimeoutError"
            ? "Tempo limite excedido ao consultar a API do Gemini. Tente novamente em instantes."
            : "Falha de conexão ao consultar a API do Gemini. Tente novamente em instantes.",
      };
    }

    if (response.ok) {
      const data = await response.json();
      return { ok: true, status: response.status, data, retried };
    }

    const isTransient = response.status === 503 || response.status === 429;
    if (isTransient && attempt < maxAttempts) {
      retried = true;
      await sleepImpl(retryDelayMs);
      continue;
    }

    let detail = "";
    try {
      const errJson = await response.json();
      detail = errJson?.error?.message || errJson?.message || "";
    } catch {
      // ignora body não-JSON
    }

    if (isTransient) {
      return {
        ok: false,
        status: response.status,
        retried,
        error:
          "A Gemini API está temporariamente sobrecarregada (já tentei novamente automaticamente). Aguarde alguns segundos e reenvie sua pergunta.",
      };
    }

    return {
      ok: false,
      status: 502,
      retried,
      error: detail
        ? `Gemini API retornou HTTP ${response.status}: ${detail}`
        : `Gemini API retornou HTTP ${response.status}. Verifique sua GEMINI_API_KEY e o modelo (${model}).`,
    };
  }

  return {
    ok: false,
    status: 502,
    retried,
    error: "Não foi possível obter resposta da Gumô IA agora.",
  };
}

/**
 * Executa uma rodada de conversa com a Gumô IA usando a Gemini Interactions API v1
 * (100% compatível com Cloudflare Workers edge runtime via fetch padrão).
 */
export async function runGumoIAChat({
  message,
  history = [],
  db = null,
  env = null,
  contextRoute = "/",
  contextTitle = "Cockpit",
  fetchImpl = globalThis.fetch,
  sleepImpl = defaultSleep,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
} = {}) {
  const config = await resolveGeminiConfig(env);
  if (!config.configured) {
    return {
      configured: false,
      model: config.model,
      reply: GEMINI_NOT_CONFIGURED_MESSAGE,
      error: null,
    };
  }

  const cleanMessage = String(message || "").trim().slice(0, 4000);
  if (!cleanMessage) {
    return {
      configured: true,
      model: config.model,
      reply: "",
      error: "Envie uma mensagem para a Gumô IA.",
      statusCode: 400,
    };
  }

  const snapshot = await buildExecutiveSnapshot(db);
  const systemInstruction = buildGumoIASystemInstruction(snapshot, {
    contextRoute,
    contextTitle,
  });
  const input = buildInteractionInput(cleanMessage, history);

  const apiRes = await callGeminiInteractionsWithRetry({
    apiKey: config.apiKey,
    model: config.model,
    systemInstruction,
    input,
    fetchImpl,
    sleepImpl,
    retryDelayMs,
  });

  if (!apiRes.ok) {
    return {
      configured: true,
      model: config.model,
      reply: "",
      error: apiRes.error,
      statusCode: apiRes.status || 502,
      retried: apiRes.retried,
    };
  }

  const reply =
    extractInteractionText(apiRes.data) ||
    "A Gumô IA não retornou conteúdo textual nesta interação. Tente reformular a solicitação.";

  return {
    configured: true,
    model: config.model,
    reply,
    error: null,
    statusCode: 200,
    retried: apiRes.retried,
  };
}
