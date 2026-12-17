import { normalizeReportedVersion } from "./health.js";
import { isSafeHttpsUrl } from "./metrics.js";

export const DEFAULT_FLOW_AI_USAGE_URL = "https://flow.gumovibetech.com.br/api/internal/ai-usage";
export const DEFAULT_AI_MONTHLY_LIMIT = 200;
export const AI_ALERT_THRESHOLD_PCT = 80;

const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Comparação em tempo constante (edge-safe).
 */
export function constantTimeEqual(a, b) {
  const strA = String(a || "");
  const strB = String(b || "");
  if (!strA || !strB) return false;
  const maxLen = Math.max(strA.length, strB.length);
  let diff = strA.length ^ strB.length;
  for (let i = 0; i < maxLen; i += 1) {
    const codeA = i < strA.length ? strA.charCodeAt(i) : 0;
    const codeB = i < strB.length ? strB.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

export function extractBearerToken(authHeader) {
  if (typeof authHeader !== "string") return "";
  const match = authHeader.trim().match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

/**
 * Valida token Bearer de forma fail-closed (recusa quando o secret não está configurado).
 */
export function isAuthorizedBearerToken(authHeader, expectedToken) {
  const cleanExpected = String(expectedToken || "").trim();
  if (!cleanExpected) return false;
  const provided = extractBearerToken(authHeader);
  if (!provided) return false;
  return constantTimeEqual(provided, cleanExpected);
}

/**
 * Retorna chave mensal YYYY-MM no fuso America/Sao_Paulo (com fallback UTC).
 */
export function getCurrentMonthKey(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(date);
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    if (year && month) return `${year}-${month}`;
  } catch {
    // fallback UTC
  }
  return date.toISOString().slice(0, 7);
}

export function normalizeMonthKey(raw, now = new Date()) {
  const trimmed = String(raw || "").trim();
  return MONTH_KEY_RE.test(trimmed) ? trimmed : getCurrentMonthKey(now);
}

/**
 * Normaliza versão para comparação canônica (sem prefixo 'v' e em lowercase).
 */
export function normalizeVersionComparable(raw) {
  if (typeof raw !== "string") return "";
  const normalized = normalizeReportedVersion(raw);
  if (normalized) {
    return normalized.replace(/^v/i, "").toLowerCase();
  }
  return raw.trim().replace(/^v/i, "").toLowerCase();
}

export function normalizeDisplayVersion(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return normalizeReportedVersion(trimmed) || trimmed.slice(0, 24);
}

/**
 * Calcula o semáforo de Drift comparando manifest_version (GitHub) vs. live_version (/api/health).
 * - Sincronizado (verde): manifest e live existem e coincidem
 * - Drift detectado (âmbar): manifest e live existem e divergem
 * - Sem sync (neutro): sem manifest_version ou sem live_version medida
 */
export function computeDriftStatus(manifestVersion, liveVersion) {
  const m = normalizeVersionComparable(manifestVersion);
  const l = normalizeVersionComparable(liveVersion);

  if (!m) {
    return {
      status: "no_sync",
      label: "Sem sync",
      tone: "neutral",
    };
  }

  if (!l) {
    return {
      status: "no_sync",
      label: "Sem sync",
      tone: "neutral",
    };
  }

  if (m === l) {
    return {
      status: "synced",
      label: "Sincronizado",
      tone: "success",
    };
  }

  return {
    status: "drift",
    label: "Drift detectado",
    tone: "warning",
  };
}

/**
 * Monta links seguros para os documentos oficiais do repositório no GitHub.
 */
export function buildGithubDocLinks(repo) {
  const clean = String(repo || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "");
  if (!REPO_SLUG_RE.test(clean)) {
    return { repoUrl: "", architectureUrl: "", changelogUrl: "", decisionsUrl: "" };
  }
  const base = `https://github.com/${clean}`;
  return {
    repoUrl: base,
    architectureUrl: `${base}/blob/main/docs/ARCHITECTURE.md`,
    changelogUrl: `${base}/blob/main/docs/CHANGELOG.md`,
    decisionsUrl: `${base}/blob/main/docs/DECISIONS.md`,
  };
}

function normalizeIdentifierKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^prod-/, "")
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Localiza o produto correspondente em `products` por id, slug, nome normalizado ou repo.
 */
export async function findMatchingProduct(db, { id = "", repo = "" } = {}) {
  if (!db || typeof db.prepare !== "function") return null;
  const res = await db
    .prepare(
      `SELECT id, slug, name, accent, type, version, status, prod_url, repo,
              health_url, last_http_status, last_latency_ms, last_checked_at
       FROM products`
    )
    .all();
  const products = Array.isArray(res?.results) ? res.results : [];

  const cleanId = String(id || "").trim().toLowerCase();
  const cleanRepo = String(repo || "").trim().toLowerCase();
  const normId = normalizeIdentifierKey(cleanId);

  for (const p of products) {
    if (cleanId && (String(p.id).toLowerCase() === cleanId || String(p.slug).toLowerCase() === cleanId)) {
      return p;
    }
    if (cleanRepo && p.repo && String(p.repo).trim().toLowerCase() === cleanRepo) {
      return p;
    }
  }

  if (normId) {
    for (const p of products) {
      if (
        normalizeIdentifierKey(p.id) === normId ||
        normalizeIdentifierKey(p.slug) === normId
      ) {
        return p;
      }
    }
  }

  return null;
}

/**
 * Processa e persiste o payload do webhook POST /api/registry/sync em repo_registry_sync,
 * atualizando a referência/versão do produto correspondente em `products`.
 */
export async function upsertRegistrySync(db, payload, { nowIso = new Date().toISOString() } = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Binding D1 (DB) não configurado.");
  }

  const rawId = String(payload?.id ?? payload?.product_id ?? "").trim();
  const rawRepo = String(payload?.repo ?? payload?.repository ?? "").trim().slice(0, 140);
  const rawVersion = String(payload?.version ?? payload?.manifest_version ?? "").trim();
  const rawLiveVersion = String(payload?.liveVersion ?? payload?.live_version ?? "").trim();
  const commitSha = String(payload?.commitSha ?? payload?.commit_sha ?? "")
    .trim()
    .slice(0, 64);
  const changelogExcerpt = String(payload?.changelogExcerpt ?? payload?.changelog_excerpt ?? "")
    .trim()
    .slice(0, 1200);
  const healthUrl = String(payload?.healthUrl ?? payload?.health_url ?? "")
    .trim()
    .slice(0, 300);
  const guardrailsRaw =
    payload?.guardrailsOk !== undefined ? payload.guardrailsOk : payload?.guardrails_ok;
  const guardrailsOk = guardrailsRaw === false || guardrailsRaw === 0 || guardrailsRaw === "false" ? 0 : 1;

  if (!rawId && !rawRepo) {
    throw new Error("Informe pelo menos 'id' ou 'repo' no payload de sincronização.");
  }
  if (!rawVersion) {
    throw new Error("Campo obrigatório 'version' ausente no payload.");
  }

  const manifestVersion = normalizeDisplayVersion(rawVersion);
  const matchedProduct = await findMatchingProduct(db, { id: rawId, repo: rawRepo });
  const productId = matchedProduct?.id || rawId || `repo-${rawRepo.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const repoValue = rawRepo || matchedProduct?.repo || "";

  const existingSync = await db
    .prepare(
      `SELECT id, product_id, repo, manifest_version, live_version, commit_sha, changelog_excerpt, guardrails_ok, synced_at
       FROM repo_registry_sync
       WHERE product_id = ?`
    )
    .bind(productId)
    .first();

  // Preserva a versão live real (/api/health) conhecida para detectar drift corretamente
  let liveVersion = "";
  if (rawLiveVersion) {
    liveVersion = normalizeDisplayVersion(rawLiveVersion);
  } else if (existingSync?.live_version) {
    liveVersion = existingSync.live_version;
  } else if (matchedProduct?.last_checked_at && matchedProduct?.version) {
    liveVersion = normalizeDisplayVersion(matchedProduct.version);
  }

  const syncId = existingSync?.id || `sync-${globalThis.crypto.randomUUID()}`;

  await db
    .prepare(
      `INSERT INTO repo_registry_sync
        (id, product_id, repo, manifest_version, live_version, commit_sha, changelog_excerpt, guardrails_ok, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(product_id) DO UPDATE SET
        repo = excluded.repo,
        manifest_version = excluded.manifest_version,
        live_version = excluded.live_version,
        commit_sha = excluded.commit_sha,
        changelog_excerpt = excluded.changelog_excerpt,
        guardrails_ok = excluded.guardrails_ok,
        synced_at = excluded.synced_at`
    )
    .bind(
      syncId,
      productId,
      repoValue,
      manifestVersion,
      liveVersion,
      commitSha,
      changelogExcerpt,
      guardrailsOk,
      nowIso
    )
    .run();

  // Atualiza referência/versão do produto correspondente em `products`
  let updatedProduct = matchedProduct;
  if (matchedProduct) {
    const nextRepo = repoValue || matchedProduct.repo || "";
    const nextHealthUrl =
      healthUrl && isSafeHttpsUrl(healthUrl) ? healthUrl : matchedProduct.health_url || "";
    // Só sobrescreve products.version se ainda não há health-check live registrado,
    // ou quando o próprio sync trouxe liveVersion; assim o Cockpit e o semáforo de drift ficam consistentes.
    const nextVersion = matchedProduct.last_checked_at
      ? liveVersion || matchedProduct.version
      : manifestVersion;

    await db
      .prepare(
        `UPDATE products
         SET repo = ?, health_url = ?, version = ?
         WHERE id = ?`
      )
      .bind(nextRepo, nextHealthUrl, nextVersion, matchedProduct.id)
      .run();

    updatedProduct = {
      ...matchedProduct,
      repo: nextRepo,
      health_url: nextHealthUrl,
      version: nextVersion,
    };
  }

  const record = await db
    .prepare(
      `SELECT id, product_id, repo, manifest_version, live_version, commit_sha, changelog_excerpt, guardrails_ok, synced_at
       FROM repo_registry_sync
       WHERE product_id = ?`
    )
    .bind(productId)
    .first();

  const drift = computeDriftStatus(record?.manifest_version, record?.live_version);

  return {
    sync: record,
    product: updatedProduct,
    drift,
  };
}

/**
 * Handler core testável para POST /api/registry/sync.
 */
export async function handleRegistrySyncRequest(
  request,
  { db = null, expectedToken = "", nowIso = new Date().toISOString() } = {}
) {
  const authHeader = request?.headers?.get?.("authorization") || "";
  if (!isAuthorizedBearerToken(authHeader, expectedToken)) {
    return {
      status: 401,
      body: { error: "Token REGISTRY_SYNC_TOKEN ausente ou inválido." },
    };
  }

  if (!db) {
    return {
      status: 503,
      body: { error: "Binding D1 (DB) não configurado neste ambiente." },
    };
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return {
      status: 400,
      body: { error: "Payload JSON inválido." },
    };
  }

  try {
    const result = await upsertRegistrySync(db, payload, { nowIso });
    return {
      status: 200,
      body: {
        ok: true,
        sync: result.sync,
        product: result.product,
        drift: result.drift,
      },
    };
  } catch (err) {
    return {
      status: 400,
      body: { error: err?.message || "Erro ao processar sincronização de governança." },
    };
  }
}

export async function listRegistrySyncs(db) {
  if (!db || typeof db.prepare !== "function") return [];
  try {
    const res = await db
      .prepare(
        `SELECT id, product_id, repo, manifest_version, live_version, commit_sha,
                changelog_excerpt, guardrails_ok, synced_at
         FROM repo_registry_sync
         ORDER BY synced_at DESC`
      )
      .all();
    return Array.isArray(res?.results) ? res.results : [];
  } catch {
    return [];
  }
}

/**
 * Combina o catálogo `products` com `repo_registry_sync`, gerando os itens
 * prontos para o semáforo de Drift na aba "Docs & Governança" e para a Gumô IA.
 */
export function buildGovernanceMatrix(products = [], registrySyncs = []) {
  const syncByProductId = new Map();
  const syncByRepo = new Map();

  for (const sync of registrySyncs) {
    if (sync?.product_id) syncByProductId.set(sync.product_id, sync);
    if (sync?.repo) syncByRepo.set(String(sync.repo).trim().toLowerCase(), sync);
  }

  const consumedSyncIds = new Set();
  const rows = [];

  for (const product of products) {
    const matchedSync =
      syncByProductId.get(product.id) ||
      (product.repo ? syncByRepo.get(String(product.repo).trim().toLowerCase()) : null) ||
      null;

    if (matchedSync?.id) consumedSyncIds.add(matchedSync.id);

    const repo = matchedSync?.repo || product.repo || "";
    const manifestVersion = matchedSync?.manifest_version || "";
    const liveVersion =
      matchedSync?.live_version || (product.last_checked_at ? product.version || "" : "");
    const drift = computeDriftStatus(manifestVersion, liveVersion);
    const docs = buildGithubDocLinks(repo);

    rows.push({
      product_id: product.id,
      slug: product.slug,
      name: product.name,
      accent: product.accent || "#7C3AED",
      status: product.status || "planejado",
      repo,
      health_url: product.health_url || "",
      last_http_status: product.last_http_status ?? null,
      last_checked_at: product.last_checked_at ?? null,
      manifest_version: manifestVersion,
      live_version: liveVersion,
      commit_sha: matchedSync?.commit_sha || "",
      changelog_excerpt: matchedSync?.changelog_excerpt || "",
      guardrails_ok: matchedSync ? Boolean(matchedSync.guardrails_ok) : null,
      synced_at: matchedSync?.synced_at || null,
      drift_status: drift.status,
      drift_label: drift.label,
      drift_tone: drift.tone,
      docs,
    });
  }

  // Inclui repositórios sincronizados que ainda não estejam na tabela `products` (ex.: gumo-nucleo)
  for (const sync of registrySyncs) {
    if (consumedSyncIds.has(sync.id)) continue;
    const drift = computeDriftStatus(sync.manifest_version, sync.live_version);
    const docs = buildGithubDocLinks(sync.repo);
    rows.push({
      product_id: sync.product_id,
      slug: sync.product_id,
      name: sync.repo ? sync.repo.split("/")[1] || sync.product_id : sync.product_id,
      accent: "#7C3AED",
      status: "producao",
      repo: sync.repo || "",
      health_url: "",
      last_http_status: null,
      last_checked_at: null,
      manifest_version: sync.manifest_version || "",
      live_version: sync.live_version || "",
      commit_sha: sync.commit_sha || "",
      changelog_excerpt: sync.changelog_excerpt || "",
      guardrails_ok: Boolean(sync.guardrails_ok),
      synced_at: sync.synced_at || null,
      drift_status: drift.status,
      drift_label: drift.label,
      drift_tone: drift.tone,
      docs,
    });
  }

  const summary = {
    total: rows.length,
    syncedCount: rows.filter((r) => r.drift_status === "synced").length,
    driftCount: rows.filter((r) => r.drift_status === "drift").length,
    noSyncCount: rows.filter((r) => r.drift_status === "no_sync").length,
    failingGuardrailsCount: rows.filter((r) => r.guardrails_ok === false).length,
  };

  return { rows, summary };
}

/* ============================================================================
   Telemetria Gumô IA — ai_telemetry_snapshots
   ============================================================================ */

export async function upsertAiTelemetrySnapshot(
  db,
  {
    productId = "prod-gumo-flow",
    tenantName,
    monthKey = getCurrentMonthKey(),
    messagesUsed = 0,
    messagesLimit = DEFAULT_AI_MONTHLY_LIMIT,
    capturedAt = new Date().toISOString(),
    preserveExistingUsage = false,
  }
) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Binding D1 (DB) não configurado.");
  }
  const cleanTenant = String(tenantName || "").trim().slice(0, 120);
  if (!cleanTenant) {
    throw new Error("Nome do tenant é obrigatório para registrar telemetria de IA.");
  }

  const cleanProductId = String(productId || "prod-gumo-flow").trim().slice(0, 80);
  const cleanMonth = normalizeMonthKey(monthKey);
  const safeUsed = Math.max(0, Math.round(Number(messagesUsed) || 0));
  const safeLimit = Math.max(1, Math.round(Number(messagesLimit) || DEFAULT_AI_MONTHLY_LIMIT));
  const id = `aitel-${globalThis.crypto.randomUUID()}`;

  const updateClause = preserveExistingUsage
    ? `messages_used = CASE WHEN ai_telemetry_snapshots.messages_used > excluded.messages_used THEN ai_telemetry_snapshots.messages_used ELSE excluded.messages_used END,
       messages_limit = excluded.messages_limit,
       captured_at = excluded.captured_at`
    : `messages_used = excluded.messages_used,
       messages_limit = excluded.messages_limit,
       captured_at = excluded.captured_at`;

  await db
    .prepare(
      `INSERT INTO ai_telemetry_snapshots
        (id, product_id, tenant_name, month_key, messages_used, messages_limit, captured_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(product_id, tenant_name, month_key) DO UPDATE SET
        ${updateClause}`
    )
    .bind(id, cleanProductId, cleanTenant, cleanMonth, safeUsed, safeLimit, capturedAt)
    .run();

  return db
    .prepare(
      `SELECT id, product_id, tenant_name, month_key, messages_used, messages_limit, captured_at
       FROM ai_telemetry_snapshots
       WHERE product_id = ? AND tenant_name = ? AND month_key = ?`
    )
    .bind(cleanProductId, cleanTenant, cleanMonth)
    .first();
}

export async function listAiTelemetrySnapshots(db, { monthKey = "" } = {}) {
  if (!db || typeof db.prepare !== "function") return [];
  try {
    const cleanMonth = String(monthKey || "").trim();
    const stmt = cleanMonth
      ? db
          .prepare(
            `SELECT id, product_id, tenant_name, month_key, messages_used, messages_limit, captured_at
             FROM ai_telemetry_snapshots
             WHERE month_key = ?
             ORDER BY messages_used DESC, tenant_name ASC`
          )
          .bind(cleanMonth)
      : db.prepare(
          `SELECT id, product_id, tenant_name, month_key, messages_used, messages_limit, captured_at
           FROM ai_telemetry_snapshots
           ORDER BY month_key DESC, messages_used DESC, tenant_name ASC
           LIMIT 100`
        );
    const res = await stmt.all();
    return Array.isArray(res?.results) ? res.results : [];
  } catch {
    return [];
  }
}

/**
 * Enriquece snapshots com percentual de uso e flag de alerta (>= 80% da cota).
 */
export function summarizeAiTelemetry(snapshots = [], monthKey = getCurrentMonthKey()) {
  const enriched = snapshots.map((row) => {
    const used = Math.max(0, Number(row?.messages_used ?? 0));
    const limit = Math.max(1, Number(row?.messages_limit ?? DEFAULT_AI_MONTHLY_LIMIT));
    const usagePct = Math.round((used / limit) * 100);
    const isAlert = usagePct >= AI_ALERT_THRESHOLD_PCT;
    return {
      ...row,
      messages_used: used,
      messages_limit: limit,
      usagePct,
      isAlert,
    };
  });

  const currentMonthItems = enriched.filter((item) => item.month_key === monthKey);
  const itemsToSummarize = currentMonthItems.length > 0 ? currentMonthItems : enriched;
  const totalMessagesUsed = itemsToSummarize.reduce((sum, i) => sum + i.messages_used, 0);
  const alertItems = itemsToSummarize.filter((i) => i.isAlert);

  return {
    monthKey,
    items: enriched,
    totalMessagesUsed,
    totalTenants: itemsToSummarize.length,
    alertCount: alertItems.length,
    alertTenants: alertItems,
  };
}

/**
 * Consulta GET /api/internal/ai-usage do Gumô Flow e grava snapshots em ai_telemetry_snapshots.
 */
export async function syncFlowAiUsage({
  db,
  flowUsageUrl = DEFAULT_FLOW_AI_USAGE_URL,
  syncToken = "",
  monthKey = getCurrentMonthKey(),
  fetchImpl = globalThis.fetch,
  nowIso = new Date().toISOString(),
} = {}) {
  const cleanToken = String(syncToken || "").trim();
  if (!cleanToken) {
    return {
      ok: false,
      statusCode: 503,
      configured: false,
      error:
        "Secret NUCLEO_SYNC_TOKEN não configurado neste Worker. Configure o mesmo token no Gumô Flow e no Gumô Núcleo (`npx wrangler secret put NUCLEO_SYNC_TOKEN`).",
    };
  }

  const targetBase = String(flowUsageUrl || DEFAULT_FLOW_AI_USAGE_URL).trim();
  if (!isSafeHttpsUrl(targetBase)) {
    return {
      ok: false,
      statusCode: 400,
      configured: true,
      error: "FLOW_AI_USAGE_URL inválida. Utilize uma URL HTTPS oficial (*.gumovibetech.com.br).",
    };
  }

  const targetUrl = new URL(targetBase);
  if (MONTH_KEY_RE.test(String(monthKey || ""))) {
    targetUrl.searchParams.set("month", monthKey);
  }

  let response;
  try {
    response = await fetchImpl(targetUrl.toString(), {
      method: "GET",
      cache: "no-store",
      signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(8000) : undefined,
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        Accept: "application/json",
        "User-Agent": "GumoNucleo-GovernanceSync/1.1",
      },
    });
  } catch (err) {
    return {
      ok: false,
      statusCode: 504,
      configured: true,
      error:
        err?.name === "TimeoutError"
          ? "Timeout ao consultar o endpoint interno de telemetria IA do Gumô Flow."
          : "Não foi possível conectar ao Gumô Flow para sincronizar telemetria IA.",
    };
  }

  if (!response.ok) {
    let detail = "";
    try {
      const errJson = await response.json();
      detail = errJson?.error || "";
    } catch {
      // ignora
    }
    return {
      ok: false,
      statusCode: response.status === 401 ? 502 : response.status,
      configured: true,
      error:
        response.status === 401
          ? "Gumô Flow recusou o token NUCLEO_SYNC_TOKEN (HTTP 401). Verifique se ambos os Workers usam o mesmo secret."
          : detail || `Gumô Flow retornou HTTP ${response.status} ao consultar telemetria IA.`,
    };
  }

  let data;
  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      statusCode: 502,
      configured: true,
      error: "Resposta inválida (não-JSON) do endpoint de telemetria IA do Gumô Flow.",
    };
  }

  const companies = Array.isArray(data?.companies) ? data.companies : [];
  const effectiveMonth = normalizeMonthKey(data?.month_key || monthKey);
  const capturedAt = String(data?.captured_at || nowIso);
  const syncedRecords = [];

  for (const company of companies) {
    const tenantName = String(company?.company_name || "").trim();
    if (!tenantName) continue;
    const saved = await upsertAiTelemetrySnapshot(db, {
      productId: "prod-gumo-flow",
      tenantName,
      monthKey: normalizeMonthKey(company?.month_key || effectiveMonth),
      messagesUsed: Number(company?.messages_used ?? 0),
      messagesLimit: Number(company?.messages_limit ?? DEFAULT_AI_MONTHLY_LIMIT),
      capturedAt,
    });
    if (saved) syncedRecords.push(saved);
  }

  const allSnapshots = await listAiTelemetrySnapshots(db, { monthKey: effectiveMonth });
  const summary = summarizeAiTelemetry(allSnapshots, effectiveMonth);

  return {
    ok: true,
    statusCode: 200,
    configured: true,
    monthKey: effectiveMonth,
    syncedCount: syncedRecords.length,
    summary,
    snapshots: summary.items,
  };
}
