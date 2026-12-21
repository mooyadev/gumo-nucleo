/**
 * Rastreamento de abertura das propostas comerciais (`/proposta/[slug]` e o atalho `/p/[slug]`).
 *
 * - Conta visualizações em `proposals.view_count` / `first_viewed_at` / `last_viewed_at`.
 * - Debounce de 60 s por (proposta, hash do IP) na tabela `proposal_view_hits`:
 *   o IP nunca é gravado em claro, só SHA-256 com sal do servidor (LGPD).
 * - Ignora bots/pré-visualizadores de link (WhatsApp, Slack, Telegram…), prefetch do
 *   Next e o próprio fundador autenticado (decidido por quem chama).
 * - Mantido sem aliases "@/" para ser testável com node --test + SQLite em memória.
 *   Sem introspecção de schema proibida pelo Cloudflare D1.
 */

export const PROPOSAL_VIEW_DEBOUNCE_SECONDS = 60;
/** Linhas de debounce mais antigas que isso não servem mais e são removidas aos poucos. */
export const PROPOSAL_VIEW_HIT_RETENTION_HOURS = 24;

export const PROPOSAL_VIEW_HITS_TABLE = "proposal_view_hits";

export const PROPOSAL_VIEW_HITS_SCHEMA = `CREATE TABLE IF NOT EXISTS ${PROPOSAL_VIEW_HITS_TABLE} (
  proposal_id TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (proposal_id, ip_hash)
)`;

export const PROPOSAL_VIEW_HITS_INDEX = `CREATE INDEX IF NOT EXISTS idx_proposal_view_hits_seen ON ${PROPOSAL_VIEW_HITS_TABLE}(last_seen_at)`;

/** Colunas novas em `proposals` (accepted_at já existe desde a v3; mantido por segurança). */
export const PROPOSAL_VIEW_COLUMNS = [
  ["first_viewed_at", "TEXT"],
  ["last_viewed_at", "TEXT"],
  ["view_count", "INTEGER NOT NULL DEFAULT 0"],
  ["accepted_at", "TEXT"],
];

// Crawlers, verificadores de link e geradores de preview que abrem a URL sem um humano.
const BOT_UA_PATTERN =
  /bot\b|bot\/|crawler|spider|crawl|slurp|facebookexternalhit|facebookcatalog|meta-externalagent|whatsapp|telegram|slack|discord|skype|linkedin|twitter|embedly|pinterest|vkshare|quora link preview|redditbot|applebot|bingpreview|google-inspectiontool|googleother|headlesschrome|phantomjs|lighthouse|pagespeed|preview|curl\/|wget\/|python-requests|python-urllib|httpx|aiohttp|go-http-client|okhttp|java\/|libwww|node-fetch|undici|axios|postman|insomnia|scrapy|monitor|uptime|pingdom|statuscake|validator|outlook-safelinks|safelinks|proofpoint|mimecast|barracuda|microsoft office|ms-office|zoom/i;

/**
 * true quando o User-Agent é de bot/preview — ou está ausente (navegador real sempre envia).
 */
export function isBotUserAgent(userAgent) {
  const ua = String(userAgent || "").trim();
  if (!ua) return true;
  return BOT_UA_PATTERN.test(ua);
}

/**
 * Requisições que não são uma abertura real: prefetch do Next/Chrome e HEAD.
 * `headers` é qualquer objeto com `.get(name)` (Headers, ReadonlyHeaders).
 */
export function isPrefetchRequest(headers) {
  const get = (name) => String(headers?.get?.(name) || "").toLowerCase();
  if (get("next-router-prefetch")) return true;
  const purpose = get("purpose") || get("sec-purpose") || get("x-purpose") || get("x-moz");
  return purpose.includes("prefetch") || purpose.includes("preview");
}

/** IP do visitante atrás da Cloudflare (cf-connecting-ip), com fallbacks comuns. */
export function readClientIp(headers) {
  const get = (name) => String(headers?.get?.(name) || "").trim();
  const direct = get("cf-connecting-ip") || get("x-real-ip");
  if (direct) return direct;
  const forwarded = get("x-forwarded-for").split(",")[0]?.trim();
  return forwarded || "";
}

/** SHA-256 hex de `sal:ip`. Sem IP, todos os acessos anônimos dividem o mesmo balde. */
export async function hashClientIp(ip, salt = "") {
  const input = `${String(salt || "gumo-nucleo")}:${String(ip || "unknown").trim().toLowerCase()}`;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function changesOf(result) {
  return Number(result?.meta?.changes ?? result?.changes ?? 0);
}

/**
 * Registra uma visualização com debounce atômico.
 *
 * O upsert em `proposal_view_hits` só altera a linha se a última visualização contada
 * deste IP-hash for anterior a `now - debounce`: duas aberturas simultâneas ou um F5
 * dentro da janela → apenas uma conta.
 *
 * @returns {{ counted: boolean, viewCount: number, firstView: boolean }}
 */
export async function recordProposalView(
  db,
  proposalId,
  { ipHash, nowIso = new Date().toISOString(), debounceSeconds = PROPOSAL_VIEW_DEBOUNCE_SECONDS } = {}
) {
  const id = String(proposalId || "").trim();
  const hash = String(ipHash || "").trim();
  if (!db || !id || !hash) return { counted: false, viewCount: 0, firstView: false };

  const nowMs = Date.parse(nowIso);
  const threshold = new Date(nowMs - Math.max(0, Number(debounceSeconds) || 0) * 1000).toISOString();

  const hit = await db
    .prepare(
      `INSERT INTO ${PROPOSAL_VIEW_HITS_TABLE} (proposal_id, ip_hash, last_seen_at)
       VALUES (?, ?, ?)
       ON CONFLICT(proposal_id, ip_hash) DO UPDATE SET last_seen_at = excluded.last_seen_at
       WHERE ${PROPOSAL_VIEW_HITS_TABLE}.last_seen_at <= ?`
    )
    .bind(id, hash, nowIso, threshold)
    .run();

  if (changesOf(hit) !== 1) {
    return { counted: false, viewCount: 0, firstView: false };
  }

  const row = await db
    .prepare(
      `UPDATE proposals
       SET view_count = COALESCE(view_count, 0) + 1,
           first_viewed_at = COALESCE(first_viewed_at, ?),
           last_viewed_at = ?
       WHERE id = ?
       RETURNING view_count, first_viewed_at`
    )
    .bind(nowIso, nowIso, id)
    .first();

  // Limpeza oportunista (barata, indexada) das janelas de debounce vencidas.
  const cutoff = new Date(nowMs - PROPOSAL_VIEW_HIT_RETENTION_HOURS * 3600 * 1000).toISOString();
  await db
    .prepare(`DELETE FROM ${PROPOSAL_VIEW_HITS_TABLE} WHERE last_seen_at < ?`)
    .bind(cutoff)
    .run()
    .catch(() => {});

  if (!row) return { counted: false, viewCount: 0, firstView: false };
  const viewCount = Number(row.view_count || 0);
  return { counted: true, viewCount, firstView: row.first_viewed_at === nowIso };
}

/** Push ntfy: "Prospect X abriu sua proposta comercial (visualização #N)". */
export function buildProposalViewNotification(proposal, viewCount) {
  const prospect = String(proposal?.client_name || "").trim() || "Um prospect";
  const n = Math.max(1, Number(viewCount) || 1);
  const title = String(proposal?.title || "").trim();
  return {
    title: n === 1 ? "Proposta aberta pela 1ª vez" : "Proposta visualizada novamente",
    message:
      `Prospect ${prospect} abriu sua proposta comercial (visualização #${n})` +
      (title ? `\n${title}` : ""),
    priority: n === 1 ? "high" : "default",
    tags: ["eyes"],
  };
}

/** Rótulo "Vista (1 vez)" / "Vista (3 vezes)". */
export function formatViewCount(viewCount) {
  const n = Math.max(0, Number(viewCount) || 0);
  return `${n} ${n === 1 ? "vez" : "vezes"}`;
}

/**
 * Linha do tempo simples: Enviada → Vista (X vezes) → Aceita.
 * Cada etapa: { key, label, done, at }.
 */
export function buildProposalTimeline(proposal) {
  const status = String(proposal?.status || "sent");
  const views = Math.max(0, Number(proposal?.view_count) || 0);
  const isDraft = status === "draft";
  const accepted = status === "accepted";
  const declined = status === "declined";

  return [
    {
      key: "sent",
      label: isDraft ? "Rascunho" : "Enviada",
      done: !isDraft,
      at: isDraft ? null : proposal?.created_at || null,
    },
    {
      key: "viewed",
      label: views > 0 ? `Vista (${formatViewCount(views)})` : "Não vista",
      done: views > 0,
      at: proposal?.last_viewed_at || null,
    },
    {
      key: declined ? "declined" : "accepted",
      label: declined ? "Recusada" : "Aceita",
      done: accepted || declined,
      at: accepted ? proposal?.accepted_at || null : declined ? proposal?.updated_at || null : null,
    },
  ];
}

/**
 * Badge de status da listagem, priorizando o estágio mais avançado do funil.
 */
export function proposalEngagementBadge(proposal) {
  const status = String(proposal?.status || "sent");
  const views = Math.max(0, Number(proposal?.view_count) || 0);
  if (status === "accepted") return { label: "Aceita", className: "pill-success" };
  if (status === "declined") return { label: "Recusada", className: "pill-danger" };
  if (status === "draft") return { label: "Rascunho", className: "" };
  if (views > 0) return { label: `Vista · ${views}×`, className: "pill-accent" };
  return { label: "Enviada · não aberta", className: "pill-cyan" };
}
