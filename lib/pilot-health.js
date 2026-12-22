/**
 * Health Score de uso dos clientes piloto (Gumô Flow + Gumô Bid) — Cockpit do Núcleo.
 *
 * Fonte: `activity[]` aditivo do GET /api/internal/ai-usage de cada produto (mesmo
 * NUCLEO_SYNC_TOKEN e mesmo cron de 15 min da telemetria de IA). O Núcleo guarda só a
 * última foto por (produto, tenant) em `pilot_activity` — uma linha por empresa, chave
 * primária composta, nunca histórico — e cruza com os clientes provisionados
 * (`[Tenant Flow provisionado: #id …]` / `[Tenant Bid provisionado: id …]` nas notas).
 *
 * Regras (tempo desde a última atividade relevante: pedido/produto no Flow,
 * licitação/proposta no Bid):
 * - Ativo: até 3 dias.
 * - Atenção: mais de 3 e até 7 dias — ou onboarding há menos de 48 h sem nenhuma ação.
 * - Em risco: mais de 7 dias — ou 0 ações desde um onboarding há 48 h ou mais.
 * - Sem dados: o produto ainda não enviou atividade dessa empresa (nunca inventamos score).
 *
 * Sem aliases "@/" para ser testável com node --test + SQLite em memória.
 */

import { parseBidProvisionInfo, parseFlowProvisionInfo, buildWhatsAppLink } from "./clients-engine.js";

export const PILOT_ACTIVITY_TABLE = "pilot_activity";

export const PILOT_ACTIVITY_SCHEMA = `CREATE TABLE IF NOT EXISTS ${PILOT_ACTIVITY_TABLE} (
  product_id TEXT NOT NULL,
  tenant_ref TEXT NOT NULL,
  tenant_name TEXT NOT NULL DEFAULT '',
  onboarded_at TEXT,
  last_activity_at TEXT,
  last_activity_kind TEXT,
  actions_7d INTEGER NOT NULL DEFAULT 0,
  captured_at TEXT NOT NULL,
  PRIMARY KEY (product_id, tenant_ref)
)`;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const PILOT_HEALTH_RULES = Object.freeze({
  activeMaxDays: 3,
  attentionMaxDays: 7,
  onboardingGraceHours: 48,
});

export const PILOT_HEALTH_STATUS = Object.freeze({
  risk: { key: "risk", label: "Em risco", icon: "▲", rank: 0 },
  attention: { key: "attention", label: "Atenção", icon: "●", rank: 1 },
  unknown: { key: "unknown", label: "Sem dados", icon: "?", rank: 2 },
  active: { key: "active", label: "Ativo", icon: "✓", rank: 3 },
});

export const PILOT_PRODUCTS = Object.freeze({
  "prod-gumo-flow": { key: "flow", label: "Gumô Flow" },
  "prod-gumo-bid": { key: "bid", label: "Gumô Bid" },
});

const ACTIVITY_KIND_LABELS = {
  pedido: "Pedido",
  produto: "Produto",
  licitacao: "Licitação",
  proposta: "Proposta",
};

/** Empresas por ida ao D1 no sync. */
const BATCH_SIZE = 100;

const text = (value, max = 120) => String(value ?? "").trim().slice(0, max);

function toIso(value) {
  const raw = text(value, 40);
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/* ============================================================================
   Gravação (sync de 15 min) e leitura — tabela pequena, uma linha por empresa
   ============================================================================ */

/**
 * Grava a foto de atividade de um produto: um UPSERT por empresa na chave primária
 * (product_id, tenant_ref). Linhas inválidas são ignoradas; nada de nomes de clientes,
 * itens ou valores — só datas e contagem.
 */
export async function upsertPilotActivity(db, { productId, activity, capturedAt = new Date().toISOString() } = {}) {
  if (!db || typeof db.prepare !== "function" || !PILOT_PRODUCTS[productId]) return 0;
  if (!Array.isArray(activity) || activity.length === 0) return 0;
  await db.prepare(PILOT_ACTIVITY_SCHEMA).run();
  const captured = toIso(capturedAt) || new Date().toISOString();
  const upsert = db.prepare(
    `INSERT INTO ${PILOT_ACTIVITY_TABLE}
       (product_id, tenant_ref, tenant_name, onboarded_at, last_activity_at, last_activity_kind, actions_7d, captured_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(product_id, tenant_ref) DO UPDATE SET
       tenant_name = excluded.tenant_name,
       onboarded_at = excluded.onboarded_at,
       last_activity_at = excluded.last_activity_at,
       last_activity_kind = excluded.last_activity_kind,
       actions_7d = excluded.actions_7d,
       captured_at = excluded.captured_at`
  );
  const statements = [];
  for (const item of activity.slice(0, 500)) {
    const ref = text(item?.company_id ?? item?.tenant_id, 80);
    if (!ref) continue;
    const kind = text(item?.last_activity_kind, 20).toLowerCase();
    statements.push(
      upsert.bind(
        productId,
        ref,
        text(item?.company_name),
        toIso(item?.onboarded_at),
        toIso(item?.last_activity_at),
        ACTIVITY_KIND_LABELS[kind] ? kind : null,
        Math.max(0, Math.floor(Number(item?.actions_7d) || 0)),
        captured
      )
    );
  }
  for (let i = 0; i < statements.length; i += BATCH_SIZE) {
    await db.batch(statements.slice(i, i + BATCH_SIZE));
  }
  return statements.length;
}

/** Lê a tabela inteira (uma linha por empresa dos pilotos; leitura pela chave primária). */
export async function listPilotActivity(db) {
  if (!db || typeof db.prepare !== "function") return [];
  await db.prepare(PILOT_ACTIVITY_SCHEMA).run();
  const res = await db
    .prepare(
      `SELECT product_id, tenant_ref, tenant_name, onboarded_at, last_activity_at,
              last_activity_kind, actions_7d, captured_at
         FROM ${PILOT_ACTIVITY_TABLE}
        LIMIT 1000`
    )
    .all();
  return Array.isArray(res?.results) ? res.results : [];
}

/** Clientes provisionados no Flow/Bid (índice em product_slug; notas lidas em JS). */
export async function listPilotClients(db) {
  if (!db || typeof db.prepare !== "function") return [];
  const res = await db
    .prepare(
      `SELECT id, name, contact_name, phone, product_slug, status, notes
         FROM clients
        WHERE product_slug IN ('gumo-flow', 'gumo-bid')
          AND status != 'churned'
        LIMIT 500`
    )
    .all();
  return Array.isArray(res?.results) ? res.results : [];
}

/* ============================================================================
   Cálculo
   ============================================================================ */

/**
 * Status de saúde a partir de uma linha de atividade. `activity` null → "Sem dados".
 * Retorna `{ status, daysSince, reason }`.
 */
export function computePilotHealth(activity, { now = new Date() } = {}) {
  const nowMs = (now instanceof Date ? now : new Date(now)).getTime();
  if (!activity) {
    return {
      status: PILOT_HEALTH_STATUS.unknown,
      daysSince: null,
      reason: "O produto ainda não enviou atividade desta empresa.",
    };
  }
  const lastMs = Date.parse(activity.last_activity_at || "");
  if (!Number.isFinite(lastMs)) {
    const onboardedMs = Date.parse(activity.onboarded_at || "");
    const hoursSinceOnboarding = Number.isFinite(onboardedMs) ? (nowMs - onboardedMs) / HOUR_MS : Infinity;
    if (hoursSinceOnboarding >= PILOT_HEALTH_RULES.onboardingGraceHours) {
      return { status: PILOT_HEALTH_STATUS.risk, daysSince: null, reason: "Nenhuma ação desde o onboarding (48 h ou mais)." };
    }
    return { status: PILOT_HEALTH_STATUS.attention, daysSince: null, reason: "Onboarding há menos de 48 h, ainda sem ações." };
  }
  const elapsedDays = Math.max(0, (nowMs - lastMs) / DAY_MS);
  const daysSince = Math.floor(elapsedDays);
  if (elapsedDays <= PILOT_HEALTH_RULES.activeMaxDays) {
    return { status: PILOT_HEALTH_STATUS.active, daysSince, reason: "Atividade nos últimos 3 dias." };
  }
  if (elapsedDays <= PILOT_HEALTH_RULES.attentionMaxDays) {
    return { status: PILOT_HEALTH_STATUS.attention, daysSince, reason: "De 4 a 7 dias sem atividade relevante." };
  }
  return { status: PILOT_HEALTH_STATUS.risk, daysSince, reason: "Mais de 7 dias sem atividade relevante." };
}

/** Pares (cliente, produto, tenant) a partir das notas de provisionamento. */
function pilotTenantsOf(client) {
  const out = [];
  const flow = parseFlowProvisionInfo(client?.notes);
  if (flow.provisioned && Number.isFinite(flow.companyId)) {
    out.push({ productId: "prod-gumo-flow", tenantRef: String(flow.companyId) });
  }
  const bid = parseBidProvisionInfo(client?.notes);
  if (bid.provisioned && bid.tenantId) {
    out.push({ productId: "prod-gumo-bid", tenantRef: bid.tenantId });
  }
  return out;
}

/**
 * Linhas do card "Saúde dos Pilotos", ordenadas: Em risco → Atenção → Sem dados → Ativo;
 * dentro do mesmo status, quem está parado há mais tempo primeiro.
 */
export function buildPilotHealthRows(clients = [], activityRows = [], { now = new Date() } = {}) {
  const byKey = new Map(activityRows.map((row) => [`${row.product_id}::${String(row.tenant_ref)}`, row]));
  const rows = [];
  for (const client of clients) {
    for (const { productId, tenantRef } of pilotTenantsOf(client)) {
      const activity = byKey.get(`${productId}::${tenantRef}`) || null;
      const health = computePilotHealth(activity, { now });
      const phoneDigits = String(client.phone || "").replace(/\D/g, "");
      const contactName = text(client.contact_name) || text(client.name);
      rows.push({
        key: `${client.id}:${productId}`,
        clientId: client.id,
        companyName: text(client.name) || text(activity?.tenant_name) || "Empresa sem nome",
        contactName,
        product: PILOT_PRODUCTS[productId],
        status: health.status,
        reason: health.reason,
        daysSince: health.daysSince,
        lastActivityAt: activity?.last_activity_at || null,
        lastActivityKind: ACTIVITY_KIND_LABELS[activity?.last_activity_kind] || null,
        actions7d: activity ? Number(activity.actions_7d || 0) : null,
        capturedAt: activity?.captured_at || null,
        whatsappUrl:
          phoneDigits.length >= 10
            ? buildWhatsAppLink(
                client.phone,
                `Olá${contactName ? `, ${contactName.split(" ")[0]}` : ""}! Aqui é da Gumô Vibe Tech. Como está o uso do ${PILOT_PRODUCTS[productId].label}? Posso ajudar em algo?`
              )
            : null,
      });
    }
  }
  return rows.sort((a, b) => {
    if (a.status.rank !== b.status.rank) return a.status.rank - b.status.rank;
    const ta = a.lastActivityAt ? Date.parse(a.lastActivityAt) : -Infinity;
    const tb = b.lastActivityAt ? Date.parse(b.lastActivityAt) : -Infinity;
    if (ta !== tb) return ta - tb;
    return a.companyName.localeCompare(b.companyName, "pt-BR");
  });
}

export function summarizePilotHealth(rows = []) {
  const counts = { risk: 0, attention: 0, unknown: 0, active: 0 };
  for (const row of rows) counts[row.status.key] += 1;
  return { total: rows.length, ...counts };
}
