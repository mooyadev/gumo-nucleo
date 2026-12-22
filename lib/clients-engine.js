import {
  calculateActiveMrrCents,
  parseBRLToCents,
  slugify,
  toClientMonthlyMrrCents,
} from "./metrics.js";
import {
  DEFAULT_PIX_CONFIG,
  generatePixBrCode,
  normalizePixConfig,
  normalizePixTxid,
} from "./pix.js";

export const CLIENT_PRODUCTS = [
  { slug: "gumo-flow", name: "Gumô Flow", accent: "#2563EB" },
  { slug: "gumo-bid", name: "Gumô Bid", accent: "#10B981" },
  { slug: "gumo-lances", name: "Gumô Bid (legado)", accent: "#10B981" },
  { slug: "gumo-cortex", name: "Gumô IA", accent: "#06B6D4" },
  { slug: "gumo-radar", name: "Gumô Radar", accent: "#D97706" },
  { slug: "gumo-hive", name: "Gumô Hive", accent: "#DB2777" },
  { slug: "sob-medida", name: "Sob Medida", accent: "#7C3AED" },
];

export const CLIENT_PRODUCT_MAP = Object.fromEntries(
  CLIENT_PRODUCTS.map((p) => [p.slug, p])
);

export const CLIENT_STATUSES = ["lead", "proposal", "active", "paused", "churned"];
export const BILLING_CYCLES = ["monthly", "yearly", "one_time"];
export const CONTRACT_STATUSES = ["pending", "sent", "signed"];
export const INVOICE_STATUSES = ["pending", "paid", "overdue", "canceled"];
export const PROPOSAL_STATUSES = ["draft", "sent", "accepted", "declined"];

export function normalizeProductSlug(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return CLIENT_PRODUCT_MAP[normalized] ? normalized : "gumo-flow";
}

export function normalizeClientStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return CLIENT_STATUSES.includes(normalized) ? normalized : "active";
}

export function normalizeBillingCycle(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return BILLING_CYCLES.includes(normalized) ? normalized : "monthly";
}

export function normalizeContractStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return CONTRACT_STATUSES.includes(normalized) ? normalized : "pending";
}

export function normalizeInvoiceStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return INVOICE_STATUSES.includes(normalized) ? normalized : "pending";
}

export function normalizeProposalStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return PROPOSAL_STATUSES.includes(normalized) ? normalized : "sent";
}

export function normalizeBillingDay(value) {
  const num = Math.round(Number(value));
  if (!Number.isFinite(num) || num < 1) return 10;
  return Math.min(28, Math.max(1, num));
}

export function resolveCentsInput(centsValue, brlValue, fallback = 0) {
  if (centsValue !== undefined && centsValue !== null && centsValue !== "") {
    const parsed = Math.round(Number(centsValue));
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  if (brlValue !== undefined && brlValue !== null && brlValue !== "") {
    return parseBRLToCents(brlValue);
  }
  return fallback;
}

export function getCurrentReferenceMonth(nowIso = new Date().toISOString()) {
  const d = new Date(nowIso);
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    return `${fallback.getUTCFullYear()}-${String(fallback.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function normalizeReferenceMonth(value, nowIso = new Date().toISOString()) {
  const trimmed = String(value || "").trim();
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(trimmed)) {
    return trimmed;
  }
  return getCurrentReferenceMonth(nowIso);
}

export function computeDueDateForMonth(referenceMonth, billingDay = 10) {
  const [yearStr, monthStr] = referenceMonth.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clampedDay = Math.min(lastDay, Math.max(1, Math.round(Number(billingDay) || 10)));
  return `${yearStr}-${monthStr}-${String(clampedDay).padStart(2, "0")}`;
}

export function normalizeDeliverables(input) {
  if (Array.isArray(input)) {
    return input
      .map((item) => String(item || "").trim())
      .filter(Boolean)
      .slice(0, 30);
  }
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((item) => String(item || "").trim()).filter(Boolean).slice(0, 30);
        }
      } catch {
        // fallback para split por linha
      }
    }
    return trimmed
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-•*]\s*/, "").trim())
      .filter(Boolean)
      .slice(0, 30);
  }
  return [];
}

export function parseDeliverablesJson(jsonStr) {
  try {
    const parsed = JSON.parse(String(jsonStr || "[]"));
    return Array.isArray(parsed) ? parsed.map((s) => String(s)) : [];
  } catch {
    return [];
  }
}

export function buildWhatsAppLink(phone, text = "") {
  const digits = String(phone || "").replace(/\D/g, "");
  const query = text ? `?text=${encodeURIComponent(text)}` : "";
  if (digits.length < 10) {
    return `https://wa.me/${query}`;
  }
  const full = digits.startsWith("55") && digits.length >= 12 ? digits : `55${digits}`;
  return `https://wa.me/${full}${query}`;
}

export const BID_PROVISION_NOTE_REGEX =
  /\[Tenant Bid provisionado:\s*([^·\]]+?)(?:\s*·\s*([^\]]+))?\]/i;

export function parseBidProvisionInfo(clientOrNotes) {
  const rawNotes =
    typeof clientOrNotes === "string"
      ? clientOrNotes
      : String(clientOrNotes?.notes || "");
  const match = rawNotes.match(BID_PROVISION_NOTE_REGEX);
  if (!match) {
    return { provisioned: false, tenantId: null, ownerEmail: null };
  }
  return {
    provisioned: true,
    tenantId: String(match[1] || "").trim() || null,
    ownerEmail: String(match[2] || "").trim().toLowerCase() || null,
  };
}

const FLOW_PROVISION_INFO_RE = /\[Tenant Flow provisionado:\s*#(\d+)(?:\s*·\s*([^·\]]+?))?(?:\s*·\s*Cota Gumô IA:\s*(\d+)\s*msgs\/mês)?\]/i;

/** Lê o tenant do Flow gravado nas notas do cliente (`[Tenant Flow provisionado: #id · email · Cota ...]`). */
export function parseFlowProvisionInfo(clientOrNotes) {
  const rawNotes =
    typeof clientOrNotes === "string" ? clientOrNotes : String(clientOrNotes?.notes || "");
  const match = rawNotes.match(FLOW_PROVISION_INFO_RE);
  if (!match) return { provisioned: false, companyId: null, ownerEmail: null, aiMonthlyLimit: null };
  return {
    provisioned: true,
    companyId: Number(match[1]),
    ownerEmail: String(match[2] || "").trim().toLowerCase() || null,
    aiMonthlyLimit: match[3] ? Number(match[3]) : null,
  };
}

function buildInvoiceTxid(referenceMonth, invoiceId) {
  const ym = String(referenceMonth || "").replace(/\D/g, "").slice(0, 6);
  const tail = String(invoiceId || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(-12);
  return normalizePixTxid(`GUMO${ym}${tail}`);
}

/* ============================================================================
   Configuração Pix em app_meta (key = 'pix_config')
   ============================================================================ */

export async function getPixConfig(db) {
  const row = await db
    .prepare("SELECT value FROM app_meta WHERE key = 'pix_config'")
    .first();

  if (!row?.value) {
    return { ...DEFAULT_PIX_CONFIG };
  }

  try {
    const parsed = JSON.parse(row.value);
    return normalizePixConfig(parsed);
  } catch {
    return { ...DEFAULT_PIX_CONFIG };
  }
}

export async function savePixConfig(db, input) {
  if (!String(input?.key || "").trim()) {
    throw new Error("Informe uma chave Pix válida.");
  }

  const normalized = normalizePixConfig(input);
  await db
    .prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('pix_config', ?)")
    .bind(JSON.stringify(normalized))
    .run();

  return normalized;
}

/* ============================================================================
   KPIs Financeiros Reais
   ============================================================================ */

export function computeClientsFinanceKpis(
  clients = [],
  invoices = [],
  proposals = [],
  { nowIso = new Date().toISOString() } = {}
) {
  const currentMonth = getCurrentReferenceMonth(nowIso);
  const todayStr = String(nowIso).slice(0, 10);

  const mrrCents = calculateActiveMrrCents(clients);
  const activeClientsCount = clients.filter((c) => c.status === "active").length;
  const totalClientsCount = clients.length;

  let receivedMonthCents = 0;
  let pendingCents = 0;
  let overdueCents = 0;
  let pendingCount = 0;
  let overdueCount = 0;

  for (const inv of invoices) {
    const amount = Math.max(0, Math.round(Number(inv.amount_cents) || 0));
    if (inv.status === "paid") {
      const paidMonth = inv.paid_at ? String(inv.paid_at).slice(0, 7) : inv.reference_month;
      if (inv.reference_month === currentMonth || paidMonth === currentMonth) {
        receivedMonthCents += amount;
      }
    } else if (inv.status === "overdue") {
      overdueCents += amount;
      overdueCount += 1;
    } else if (inv.status === "pending") {
      if (inv.due_date && String(inv.due_date) < todayStr) {
        overdueCents += amount;
        overdueCount += 1;
      } else {
        pendingCents += amount;
        pendingCount += 1;
      }
    }
  }

  const openProposalsCount = proposals.filter(
    (p) => p.status === "sent" || p.status === "draft"
  ).length;
  const acceptedProposalsCount = proposals.filter((p) => p.status === "accepted").length;

  return {
    referenceMonth: currentMonth,
    mrrCents,
    receivedMonthCents,
    pendingCents,
    overdueCents,
    receivableTotalCents: pendingCents + overdueCents,
    pendingCount,
    overdueCount,
    activeClientsCount,
    totalClientsCount,
    openProposalsCount,
    acceptedProposalsCount,
  };
}

/* ============================================================================
   Clientes & Contratos CRUD
   ============================================================================ */

export async function listLicenseSummaries(db) {
  try {
    const { results } = await db
      .prepare(
        `SELECT id, license_key, product_slug, customer_name, plan, status
         FROM licenses
         ORDER BY created_at DESC`
      )
      .all();
    return results || [];
  } catch {
    return [];
  }
}

export async function listClients(db, filters = {}) {
  const { results } = await db
    .prepare(
      `SELECT id, name, contact_name, email, phone, document, product_slug, plan_name,
              mrr_cents, billing_cycle, billing_day, status, contract_status,
              license_id, notes, created_at, updated_at
       FROM clients
       ORDER BY
         CASE status
           WHEN 'active' THEN 1
           WHEN 'proposal' THEN 2
           WHEN 'lead' THEN 3
           WHEN 'paused' THEN 4
           WHEN 'churned' THEN 5
           ELSE 6
         END ASC,
         updated_at DESC`
    )
    .all();

  const allClients = results || [];
  const productFilter = String(filters?.product || "").trim().toLowerCase();
  const statusFilter = String(filters?.status || "").trim().toLowerCase();
  const q = String(filters?.q || "").trim().toLowerCase();

  const filtered = allClients.filter((c) => {
    if (productFilter && productFilter !== "all" && c.product_slug !== productFilter) {
      return false;
    }
    if (statusFilter && statusFilter !== "all" && c.status !== statusFilter) {
      return false;
    }
    if (q) {
      const hay = [
        c.name,
        c.contact_name,
        c.email,
        c.phone,
        c.document,
        c.plan_name,
        c.product_slug,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return { clients: filtered, allClients };
}

export async function getClientById(db, id) {
  return db
    .prepare(
      `SELECT id, name, contact_name, email, phone, document, product_slug, plan_name,
              mrr_cents, billing_cycle, billing_day, status, contract_status,
              license_id, notes, created_at, updated_at
       FROM clients
       WHERE id = ?`
    )
    .bind(id)
    .first();
}

export async function createClient(db, input, { nowIso = new Date().toISOString() } = {}) {
  const name = String(input?.name || "").trim().slice(0, 120);
  if (!name) {
    throw new Error("Nome do cliente é obrigatório.");
  }

  const id = `cli-${globalThis.crypto.randomUUID()}`;
  const contactName = String(input?.contact_name || "").trim().slice(0, 120) || null;
  const email = String(input?.email || "").trim().toLowerCase().slice(0, 160) || null;
  const phone = String(input?.phone || "").trim().slice(0, 40) || null;
  const document = String(input?.document || "").trim().slice(0, 40) || null;
  const productSlug = normalizeProductSlug(input?.product_slug);
  const planName = String(input?.plan_name || "Pro").trim().slice(0, 60) || "Pro";
  const mrrCents = resolveCentsInput(input?.mrr_cents, input?.mrr_brl, 0);
  const billingCycle = normalizeBillingCycle(input?.billing_cycle);
  const billingDay = normalizeBillingDay(input?.billing_day);
  const status = normalizeClientStatus(input?.status);
  const contractStatus = normalizeContractStatus(input?.contract_status);
  const licenseId = String(input?.license_id || "").trim() || null;
  const notes = String(input?.notes || "").trim().slice(0, 1000) || null;

  await db
    .prepare(
      `INSERT INTO clients (
        id, name, contact_name, email, phone, document, product_slug, plan_name,
        mrr_cents, billing_cycle, billing_day, status, contract_status,
        license_id, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      name,
      contactName,
      email,
      phone,
      document,
      productSlug,
      planName,
      mrrCents,
      billingCycle,
      billingDay,
      status,
      contractStatus,
      licenseId,
      notes,
      nowIso,
      nowIso
    )
    .run();

  return getClientById(db, id);
}

export async function updateClient(db, id, patch, { nowIso = new Date().toISOString() } = {}) {
  const current = await getClientById(db, id);
  if (!current) return null;

  const name =
    patch?.name !== undefined ? String(patch.name).trim().slice(0, 120) : current.name;
  if (!name) {
    throw new Error("Nome do cliente não pode ficar vazio.");
  }

  const contactName =
    patch?.contact_name !== undefined
      ? String(patch.contact_name || "").trim().slice(0, 120) || null
      : current.contact_name;
  const email =
    patch?.email !== undefined
      ? String(patch.email || "").trim().toLowerCase().slice(0, 160) || null
      : current.email;
  const phone =
    patch?.phone !== undefined
      ? String(patch.phone || "").trim().slice(0, 40) || null
      : current.phone;
  const document =
    patch?.document !== undefined
      ? String(patch.document || "").trim().slice(0, 40) || null
      : current.document;
  const productSlug =
    patch?.product_slug !== undefined
      ? normalizeProductSlug(patch.product_slug)
      : current.product_slug;
  const planName =
    patch?.plan_name !== undefined
      ? String(patch.plan_name || "Pro").trim().slice(0, 60) || "Pro"
      : current.plan_name;
  const mrrCents =
    patch?.mrr_cents !== undefined || patch?.mrr_brl !== undefined
      ? resolveCentsInput(patch.mrr_cents, patch.mrr_brl, current.mrr_cents)
      : current.mrr_cents;
  const billingCycle =
    patch?.billing_cycle !== undefined
      ? normalizeBillingCycle(patch.billing_cycle)
      : current.billing_cycle;
  const billingDay =
    patch?.billing_day !== undefined
      ? normalizeBillingDay(patch.billing_day)
      : current.billing_day;
  const status =
    patch?.status !== undefined ? normalizeClientStatus(patch.status) : current.status;
  const contractStatus =
    patch?.contract_status !== undefined
      ? normalizeContractStatus(patch.contract_status)
      : current.contract_status;
  const licenseId =
    patch?.license_id !== undefined
      ? String(patch.license_id || "").trim() || null
      : current.license_id;
  const notes =
    patch?.notes !== undefined
      ? String(patch.notes || "").trim().slice(0, 1000) || null
      : current.notes;

  await db
    .prepare(
      `UPDATE clients
       SET name = ?, contact_name = ?, email = ?, phone = ?, document = ?,
           product_slug = ?, plan_name = ?, mrr_cents = ?, billing_cycle = ?,
           billing_day = ?, status = ?, contract_status = ?, license_id = ?,
           notes = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      name,
      contactName,
      email,
      phone,
      document,
      productSlug,
      planName,
      mrrCents,
      billingCycle,
      billingDay,
      status,
      contractStatus,
      licenseId,
      notes,
      nowIso,
      id
    )
    .run();

  return getClientById(db, id);
}

/**
 * O que a exclusão de um cliente afeta (mostrado no modal de confirmação):
 * cobranças pendentes que somem junto, cobranças pagas (histórico financeiro),
 * propostas desvinculadas e licença/tenants que continuam ativos fora do Núcleo.
 */
export async function getClientDeletionImpact(db, id) {
  const client = await getClientById(db, id);
  if (!client) return null;

  const invoiceRow = await db
    .prepare(
      `SELECT
         SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid,
         SUM(CASE WHEN status <> 'paid' THEN 1 ELSE 0 END) AS unpaid
       FROM invoices WHERE client_id = ?`
    )
    .bind(id)
    .first()
    .catch(() => null);
  const proposalRow = await db
    .prepare("SELECT COUNT(*) AS total FROM proposals WHERE client_id = ?")
    .bind(id)
    .first()
    .catch(() => null);

  let license = null;
  if (client.license_id) {
    const row = await db
      .prepare("SELECT id, license_key, product_slug, status FROM licenses WHERE id = ?")
      .bind(client.license_id)
      .first()
      .catch(() => null);
    license = row
      ? { id: row.id, license_key: row.license_key, product_slug: row.product_slug, status: row.status }
      : { id: client.license_id, license_key: null, product_slug: null, status: null };
  }

  const bid = parseBidProvisionInfo(client.notes);
  const flow = parseFlowProvisionInfo(client.notes);
  return {
    client: { id: client.id, name: client.name },
    paidInvoices: Number(invoiceRow?.paid || 0),
    unpaidInvoices: Number(invoiceRow?.unpaid || 0),
    proposals: Number(proposalRow?.total || 0),
    license,
    bidTenant: bid.provisioned ? { tenantId: bid.tenantId, ownerEmail: bid.ownerEmail } : null,
    flowTenant: flow.provisioned ? { companyId: flow.companyId, ownerEmail: flow.ownerEmail } : null,
  };
}

/**
 * Exclui o cliente sem deixar cobranças órfãs:
 * - cobranças pendentes/vencidas/canceladas são excluídas junto;
 * - cobranças PAGAS são histórico financeiro: a exclusão é recusada (HTTP 409) —
 *   marque o cliente como "churned" para preservar a receita recebida;
 * - propostas são mantidas (com o nome do cliente) e apenas desvinculadas;
 * - licença Ed25519 e tenants no Flow/Bid NÃO são revogados aqui: a resposta avisa.
 * Retorna `{ ok, statusCode, body }`.
 */
export async function deleteClient(db, id) {
  const impact = await getClientDeletionImpact(db, id);
  if (!impact) {
    return { ok: false, statusCode: 404, body: { error: "Cliente não encontrado." } };
  }
  if (impact.paidInvoices > 0) {
    return {
      ok: false,
      statusCode: 409,
      body: {
        error: `"${impact.client.name}" tem ${impact.paidInvoices} cobrança(s) paga(s) no histórico financeiro. Para não apagar receita recebida, marque o cliente como "Cancelado (churn)" em vez de excluir.`,
        code: "CLIENT_HAS_PAID_INVOICES",
        impact,
      },
    };
  }

  // Cobranças em aberto primeiro (a guarda NOT EXISTS impede apagar se uma foi paga nesse meio tempo).
  const removedInvoices = await db
    .prepare(
      `DELETE FROM invoices WHERE client_id = ? AND status <> 'paid'
         AND NOT EXISTS (SELECT 1 FROM invoices p WHERE p.client_id = ? AND p.status = 'paid')`
    )
    .bind(id, id)
    .run();
  await db.prepare("UPDATE proposals SET client_id = NULL WHERE client_id = ?").bind(id).run();
  const result = await db
    .prepare(
      `DELETE FROM clients WHERE id = ?
         AND NOT EXISTS (SELECT 1 FROM invoices WHERE client_id = ?)`
    )
    .bind(id, id)
    .run();

  if (Number(result?.meta?.changes ?? 0) !== 1) {
    return {
      ok: false,
      statusCode: 409,
      body: {
        error: "O cliente recebeu uma cobrança paga durante a exclusão e foi mantido. Atualize a página.",
        code: "CLIENT_DELETE_CONFLICT",
      },
    };
  }

  const warnings = [];
  if (impact.license?.status === "active") {
    warnings.push(
      `A licença ${impact.license.license_key || impact.license.id} continua ativa — revogue em Licenças se o cliente não deve mais usá-la.`
    );
  }
  if (impact.bidTenant) {
    warnings.push(`O tenant ${impact.bidTenant.tenantId} continua ativo no Gumô Bid.`);
  }
  if (impact.flowTenant) {
    warnings.push(`A empresa #${impact.flowTenant.companyId} continua ativa no Gumô Flow.`);
  }

  return {
    ok: true,
    statusCode: 200,
    body: {
      ok: true,
      removedInvoices: Number(removedInvoices?.meta?.changes ?? 0),
      unlinkedProposals: impact.proposals,
      warnings,
    },
  };
}

/* ============================================================================
   Cobranças Pix (Invoices)
   ============================================================================ */

export async function listInvoices(db, filters = {}) {
  const { results } = await db
    .prepare(
      `SELECT i.id, i.client_id, i.reference_month, i.description, i.amount_cents,
              i.due_date, i.status, i.paid_at, i.pix_payload, i.created_at, i.updated_at,
              c.name AS client_name, c.phone AS client_phone, c.product_slug AS client_product_slug
       FROM invoices i
       LEFT JOIN clients c ON c.id = i.client_id
       ORDER BY i.reference_month DESC, i.due_date DESC, i.created_at DESC`
    )
    .all();

  const allInvoices = results || [];
  const monthFilter = String(filters?.reference_month || "").trim();
  const statusFilter = String(filters?.status || "").trim().toLowerCase();
  const clientFilter = String(filters?.client_id || "").trim();

  const filtered = allInvoices.filter((inv) => {
    if (monthFilter && inv.reference_month !== monthFilter) return false;
    if (statusFilter && statusFilter !== "all" && inv.status !== statusFilter) return false;
    if (clientFilter && inv.client_id !== clientFilter) return false;
    return true;
  });

  return { invoices: filtered, allInvoices };
}

export async function getInvoiceById(db, id) {
  return db
    .prepare(
      `SELECT i.id, i.client_id, i.reference_month, i.description, i.amount_cents,
              i.due_date, i.status, i.paid_at, i.pix_payload, i.created_at, i.updated_at,
              c.name AS client_name, c.phone AS client_phone, c.product_slug AS client_product_slug
       FROM invoices i
       LEFT JOIN clients c ON c.id = i.client_id
       WHERE i.id = ?`
    )
    .bind(id)
    .first();
}

export async function createInvoice(db, input, { nowIso = new Date().toISOString() } = {}) {
  const clientId = String(input?.client_id || "").trim();
  if (!clientId) {
    throw new Error("Selecione um cliente para gerar a cobrança.");
  }

  const client = await getClientById(db, clientId);
  if (!client) {
    throw new Error("Cliente não encontrado.");
  }

  const referenceMonth = normalizeReferenceMonth(input?.reference_month, nowIso);
  const defaultAmount =
    toClientMonthlyMrrCents(client) || Math.max(0, Number(client.mrr_cents) || 0);
  const amountCents = resolveCentsInput(input?.amount_cents, input?.amount_brl, defaultAmount);
  if (amountCents <= 0) {
    throw new Error("Valor da cobrança deve ser maior que zero.");
  }

  const productLabel = CLIENT_PRODUCT_MAP[client.product_slug]?.name || client.product_slug;
  const description =
    String(input?.description || "").trim().slice(0, 180) ||
    `${productLabel} · ${client.plan_name} (${referenceMonth})`;
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(input?.due_date || "").trim())
    ? String(input.due_date).trim()
    : computeDueDateForMonth(referenceMonth, client.billing_day);
  const status = normalizeInvoiceStatus(input?.status || "pending");
  const paidAt = status === "paid" ? input?.paid_at || nowIso : null;

  const id = `inv-${globalThis.crypto.randomUUID()}`;
  const pixConfig = await getPixConfig(db);
  const pixPayload = generatePixBrCode({
    ...pixConfig,
    amountCents,
    txid: buildInvoiceTxid(referenceMonth, id),
    description: `${client.name} ${referenceMonth}`,
  });

  await db
    .prepare(
      `INSERT INTO invoices (
        id, client_id, reference_month, description, amount_cents,
        due_date, status, paid_at, pix_payload, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      clientId,
      referenceMonth,
      description,
      amountCents,
      dueDate,
      status,
      paidAt,
      pixPayload,
      nowIso,
      nowIso
    )
    .run();

  return getInvoiceById(db, id);
}

/**
 * Gera faturas em lote para todos os clientes ativos com recorrência no mês de referência,
 * sem duplicar o mesmo (client_id, reference_month).
 */
export async function generateMonthlyInvoicesBatch(
  db,
  referenceMonthInput,
  { nowIso = new Date().toISOString() } = {}
) {
  const referenceMonth = normalizeReferenceMonth(referenceMonthInput, nowIso);

  const [activeClientsRes, existingInvoicesRes, pixConfig] = await Promise.all([
    db
      .prepare(
        `SELECT id, name, product_slug, plan_name, mrr_cents, billing_cycle, billing_day, status
         FROM clients
         WHERE status = 'active' AND mrr_cents > 0 AND billing_cycle IN ('monthly', 'yearly')
         ORDER BY name ASC`
      )
      .all(),
    db
      .prepare(
        `SELECT client_id
         FROM invoices
         WHERE reference_month = ? AND status != 'canceled'`
      )
      .bind(referenceMonth)
      .all(),
    getPixConfig(db),
  ]);

  const activeClients = activeClientsRes?.results || [];
  const existingClientIds = new Set(
    (existingInvoicesRes?.results || []).map((row) => row.client_id)
  );

  const created = [];
  let skippedCount = 0;

  for (const client of activeClients) {
    if (existingClientIds.has(client.id)) {
      skippedCount += 1;
      continue;
    }

    const amountCents = toClientMonthlyMrrCents(client);
    if (amountCents <= 0) {
      skippedCount += 1;
      continue;
    }

    const id = `inv-${globalThis.crypto.randomUUID()}`;
    const productLabel = CLIENT_PRODUCT_MAP[client.product_slug]?.name || client.product_slug;
    const cycleSuffix = client.billing_cycle === "yearly" ? " · Anual/12" : "";
    const description = `${productLabel} · ${client.plan_name}${cycleSuffix} (${referenceMonth})`;
    const dueDate = computeDueDateForMonth(referenceMonth, client.billing_day);
    const pixPayload = generatePixBrCode({
      ...pixConfig,
      amountCents,
      txid: buildInvoiceTxid(referenceMonth, id),
      description: `${client.name} ${referenceMonth}`,
    });

    await db
      .prepare(
        `INSERT INTO invoices (
          id, client_id, reference_month, description, amount_cents,
          due_date, status, paid_at, pix_payload, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, ?, ?, ?)`
      )
      .bind(
        id,
        client.id,
        referenceMonth,
        description,
        amountCents,
        dueDate,
        pixPayload,
        nowIso,
        nowIso
      )
      .run();

    const inserted = await getInvoiceById(db, id);
    if (inserted) created.push(inserted);
    existingClientIds.add(client.id);
  }

  return {
    reference_month: referenceMonth,
    created,
    createdCount: created.length,
    skippedCount,
  };
}

export async function updateInvoice(db, id, patch, { nowIso = new Date().toISOString() } = {}) {
  const current = await getInvoiceById(db, id);
  if (!current) return null;

  const status =
    patch?.status !== undefined ? normalizeInvoiceStatus(patch.status) : current.status;
  const amountCents =
    patch?.amount_cents !== undefined || patch?.amount_brl !== undefined
      ? resolveCentsInput(patch.amount_cents, patch.amount_brl, current.amount_cents)
      : current.amount_cents;
  const description =
    patch?.description !== undefined
      ? String(patch.description).trim().slice(0, 180) || current.description
      : current.description;
  const dueDate =
    patch?.due_date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(String(patch.due_date).trim())
      ? String(patch.due_date).trim()
      : current.due_date;

  let paidAt = current.paid_at;
  if (status === "paid") {
    paidAt = patch?.paid_at || current.paid_at || nowIso;
  } else if (patch?.status !== undefined) {
    paidAt = null;
  }

  const shouldRegeneratePix =
    patch?.action === "regenerate_pix" ||
    patch?.regenerate_pix === true ||
    amountCents !== current.amount_cents ||
    !current.pix_payload;

  let pixPayload = current.pix_payload;
  if (shouldRegeneratePix) {
    const pixConfig = await getPixConfig(db);
    pixPayload = generatePixBrCode({
      ...pixConfig,
      amountCents,
      txid: buildInvoiceTxid(current.reference_month, id),
      description: `${current.client_name || "Cliente"} ${current.reference_month}`,
    });
  }

  await db
    .prepare(
      `UPDATE invoices
       SET description = ?, amount_cents = ?, due_date = ?, status = ?,
           paid_at = ?, pix_payload = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(description, amountCents, dueDate, status, paidAt, pixPayload, nowIso, id)
    .run();

  return getInvoiceById(db, id);
}

/* ============================================================================
   Propostas Comerciais & Portal Público
   ============================================================================ */

function hydrateProposal(row) {
  if (!row) return null;
  return {
    ...row,
    view_count: Number(row.view_count || 0),
    first_viewed_at: row.first_viewed_at || null,
    last_viewed_at: row.last_viewed_at || null,
    deliverables: parseDeliverablesJson(row.deliverables_json),
  };
}

/**
 * Exclui uma cobrança Pix (ex.: registros de teste ou órfãos de cliente removido).
 * Retorna true quando a linha existia e foi removida.
 */
export async function deleteInvoice(db, id) {
  const cleanId = String(id || "").trim();
  if (!cleanId) return false;
  const result = await db.prepare("DELETE FROM invoices WHERE id = ?").bind(cleanId).run();
  return Number(result?.meta?.changes ?? 0) > 0;
}

export async function listProposals(db, filters = {}) {
  const { results } = await db
    .prepare(
      `SELECT id, slug, client_id, client_name, product_slug, title, summary,
              deliverables_json, setup_cents, mrr_cents, valid_until, status,
              accepted_at, accepted_by, created_at, updated_at,
              first_viewed_at, last_viewed_at, view_count
       FROM proposals
       ORDER BY updated_at DESC, created_at DESC`
    )
    .all();

  const allProposals = (results || []).map(hydrateProposal);
  const statusFilter = String(filters?.status || "").trim().toLowerCase();
  const productFilter = String(filters?.product || "").trim().toLowerCase();

  const filtered = allProposals.filter((p) => {
    if (statusFilter && statusFilter !== "all" && p.status !== statusFilter) return false;
    if (productFilter && productFilter !== "all" && p.product_slug !== productFilter) {
      return false;
    }
    return true;
  });

  return { proposals: filtered, allProposals };
}

export async function getProposalById(db, id) {
  const row = await db
    .prepare(
      `SELECT id, slug, client_id, client_name, product_slug, title, summary,
              deliverables_json, setup_cents, mrr_cents, valid_until, status,
              accepted_at, accepted_by, created_at, updated_at,
              first_viewed_at, last_viewed_at, view_count
       FROM proposals
       WHERE id = ?`
    )
    .bind(id)
    .first();
  return hydrateProposal(row);
}

export async function getProposalBySlug(db, slug) {
  const safeSlug = String(slug || "").trim().toLowerCase();
  if (!safeSlug) return null;

  const row = await db
    .prepare(
      `SELECT id, slug, client_id, client_name, product_slug, title, summary,
              deliverables_json, setup_cents, mrr_cents, valid_until, status,
              accepted_at, accepted_by, created_at, updated_at,
              first_viewed_at, last_viewed_at, view_count
       FROM proposals
       WHERE slug = ?`
    )
    .bind(safeSlug)
    .first();
  return hydrateProposal(row);
}

const SLUG_SUFFIX_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const PROPOSAL_SLUG_SUFFIX_LENGTH = 10;

/**
 * Sufixo criptográfico (crypto.getRandomValues, ~49 bits) para o link público da
 * proposta: o slug nunca é só "cliente-produto", que seria adivinhável.
 */
export function randomSlugSuffix(length = PROPOSAL_SLUG_SUFFIX_LENGTH) {
  const alphabetSize = SLUG_SUFFIX_ALPHABET.length;
  const limit = 256 - (256 % alphabetSize); // amostragem por rejeição: sem viés de módulo
  let out = "";
  while (out.length < length) {
    const bytes = new Uint8Array(length * 2);
    globalThis.crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < limit && out.length < length) out += SLUG_SUFFIX_ALPHABET[byte % alphabetSize];
    }
  }
  return out;
}

export function buildProposalSlug(base) {
  const cleanBase = slugify(base).slice(0, 48).replace(/-+$/g, "") || "proposta";
  return `${cleanBase}-${randomSlugSuffix()}`;
}

/** Data de hoje (YYYY-MM-DD) no fuso de Brasília, para comparar com `valid_until`. */
export function proposalTodayKey(nowIso = new Date().toISOString()) {
  const date = new Date(nowIso);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** Proposta vencida: `valid_until` (inclusivo) anterior a hoje. */
export function isProposalExpired(proposal, nowIso = new Date().toISOString()) {
  const validUntil = String(proposal?.valid_until || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) return false;
  return validUntil < proposalTodayKey(nowIso);
}

/** Só o nome de quem respondeu: o link público pode ser repassado, o e-mail fica no painel. */
export function toPublicResponderName(acceptedBy) {
  return String(acceptedBy || "").replace(/<[^>]*>|\S+@\S+/g, "").trim() || null;
}

export function toPublicProposalView(proposal, { nowIso = new Date().toISOString() } = {}) {
  if (!proposal) return null;
  const pending = proposal.status !== "accepted" && proposal.status !== "declined";
  return {
    is_expired: pending && isProposalExpired(proposal, nowIso),
    slug: proposal.slug,
    client_name: proposal.client_name,
    product_slug: proposal.product_slug,
    product_name: CLIENT_PRODUCT_MAP[proposal.product_slug]?.name || proposal.product_slug,
    product_accent: CLIENT_PRODUCT_MAP[proposal.product_slug]?.accent || "#7C3AED",
    title: proposal.title,
    summary: proposal.summary,
    deliverables: Array.isArray(proposal.deliverables)
      ? proposal.deliverables
      : parseDeliverablesJson(proposal.deliverables_json),
    setup_cents: Number(proposal.setup_cents || 0),
    mrr_cents: Number(proposal.mrr_cents || 0),
    valid_until: proposal.valid_until || null,
    status: proposal.status,
    accepted_at: proposal.accepted_at || null,
    accepted_by: toPublicResponderName(proposal.accepted_by),
    created_at: proposal.created_at,
  };
}

export async function createProposal(db, input, { nowIso = new Date().toISOString() } = {}) {
  const clientName = String(input?.client_name || "").trim().slice(0, 120);
  const title = String(input?.title || "").trim().slice(0, 160);
  const summary = String(input?.summary || "").trim().slice(0, 2000);

  if (!clientName) throw new Error("Nome do cliente na proposta é obrigatório.");
  if (!title) throw new Error("Título da proposta é obrigatório.");
  if (!summary) throw new Error("Resumo executivo da proposta é obrigatório.");

  const productSlug = normalizeProductSlug(input?.product_slug);
  const deliverables = normalizeDeliverables(input?.deliverables ?? input?.deliverables_json);
  const setupCents = resolveCentsInput(input?.setup_cents, input?.setup_brl, 0);
  const mrrCents = resolveCentsInput(input?.mrr_cents, input?.mrr_brl, 0);
  const validUntil = /^\d{4}-\d{2}-\d{2}$/.test(String(input?.valid_until || "").trim())
    ? String(input.valid_until).trim()
    : null;
  const status = normalizeProposalStatus(input?.status || "sent");
  const clientId = String(input?.client_id || "").trim() || null;

  // Slug sempre com sufixo criptográfico (não adivinhável), mesmo quando o nome é único.
  const slugBase = input?.slug || `${clientName}-${productSlug}`;
  const id = `prop-${globalThis.crypto.randomUUID()}`;

  let inserted = false;
  for (let attempt = 0; attempt < 3 && !inserted; attempt += 1) {
    const slug = buildProposalSlug(slugBase);
    try {
      await db
        .prepare(
          `INSERT INTO proposals (
            id, slug, client_id, client_name, product_slug, title, summary,
            deliverables_json, setup_cents, mrr_cents, valid_until, status,
            accepted_at, accepted_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`
        )
        .bind(
          id,
          slug,
          clientId,
          clientName,
          productSlug,
          title,
          summary,
          JSON.stringify(deliverables),
          setupCents,
          mrrCents,
          validUntil,
          status,
          nowIso,
          nowIso
        )
        .run();
      inserted = true;
    } catch (error) {
      // Colisão de slug (UNIQUE) é praticamente impossível; tenta outro sufixo.
      if (!/UNIQUE/i.test(String(error?.message || error)) || attempt === 2) throw error;
    }
  }

  return getProposalById(db, id);
}

export async function updateProposal(db, id, patch, { nowIso = new Date().toISOString() } = {}) {
  const current = await getProposalById(db, id);
  if (!current) return null;

  const clientName =
    patch?.client_name !== undefined
      ? String(patch.client_name).trim().slice(0, 120)
      : current.client_name;
  const title =
    patch?.title !== undefined ? String(patch.title).trim().slice(0, 160) : current.title;
  const summary =
    patch?.summary !== undefined ? String(patch.summary).trim().slice(0, 2000) : current.summary;
  if (!clientName || !title || !summary) {
    throw new Error("Cliente, título e resumo da proposta são obrigatórios.");
  }

  const productSlug =
    patch?.product_slug !== undefined
      ? normalizeProductSlug(patch.product_slug)
      : current.product_slug;
  const deliverables =
    patch?.deliverables !== undefined || patch?.deliverables_json !== undefined
      ? normalizeDeliverables(patch.deliverables ?? patch.deliverables_json)
      : current.deliverables;
  const setupCents =
    patch?.setup_cents !== undefined || patch?.setup_brl !== undefined
      ? resolveCentsInput(patch.setup_cents, patch.setup_brl, current.setup_cents)
      : current.setup_cents;
  const mrrCents =
    patch?.mrr_cents !== undefined || patch?.mrr_brl !== undefined
      ? resolveCentsInput(patch.mrr_cents, patch.mrr_brl, current.mrr_cents)
      : current.mrr_cents;
  const validUntil =
    patch?.valid_until !== undefined
      ? /^\d{4}-\d{2}-\d{2}$/.test(String(patch.valid_until || "").trim())
        ? String(patch.valid_until).trim()
        : null
      : current.valid_until;
  const status =
    patch?.status !== undefined ? normalizeProposalStatus(patch.status) : current.status;
  const clientId =
    patch?.client_id !== undefined
      ? String(patch.client_id || "").trim() || null
      : current.client_id;

  await db
    .prepare(
      `UPDATE proposals
       SET client_id = ?, client_name = ?, product_slug = ?, title = ?, summary = ?,
           deliverables_json = ?, setup_cents = ?, mrr_cents = ?, valid_until = ?,
           status = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      clientId,
      clientName,
      productSlug,
      title,
      summary,
      JSON.stringify(deliverables),
      setupCents,
      mrrCents,
      validUntil,
      status,
      nowIso,
      id
    )
    .run();

  return getProposalById(db, id);
}

export async function deleteProposal(db, id) {
  const result = await db.prepare("DELETE FROM proposals WHERE id = ?").bind(id).run();
  return Number(result?.meta?.changes ?? 0) > 0;
}

/**
 * Resposta pública do cliente em /proposta/[slug] (sem sessão Google).
 */
export async function respondToPublicProposal(
  db,
  slug,
  input,
  { nowIso = new Date().toISOString() } = {}
) {
  const proposal = await getProposalBySlug(db, slug);
  if (!proposal) {
    return { statusCode: 404, body: { error: "Proposta não encontrada." } };
  }

  const action = String(input?.action || "").trim().toLowerCase();
  if (action !== "accept" && action !== "decline") {
    return { statusCode: 400, body: { error: "Ação inválida. Use 'accept' ou 'decline'." } };
  }

  if (proposal.status === "draft") {
    return {
      statusCode: 403,
      body: { error: "Esta proposta ainda está em rascunho e não foi liberada." },
    };
  }

  if (proposal.status === "accepted" || proposal.status === "declined") {
    return {
      statusCode: 409,
      body: {
        error:
          proposal.status === "accepted"
            ? "Esta proposta já foi aprovada anteriormente."
            : "Esta proposta já foi recusada anteriormente.",
        proposal: toPublicProposalView(proposal),
      },
    };
  }

  if (isProposalExpired(proposal, nowIso)) {
    return {
      statusCode: 410,
      body: {
        error: "Esta proposta venceu e não pode mais ser respondida. Fale com a Gumô Vibe Tech para receber uma proposta atualizada.",
        code: "PROPOSAL_EXPIRED",
        proposal: toPublicProposalView(proposal, { nowIso }),
      },
    };
  }

  const responderName = String(input?.responder_name || "").trim().slice(0, 120);
  const responderEmail = String(input?.responder_email || "").trim().toLowerCase().slice(0, 160);
  if (!responderName) {
    return {
      statusCode: 400,
      body: { error: "Informe seu nome completo para registrar a resposta." },
    };
  }

  const nextStatus = action === "accept" ? "accepted" : "declined";
  const acceptedAt = action === "accept" ? nowIso : null;
  const acceptedBy = responderEmail ? `${responderName} <${responderEmail}>` : responderName;
  const todayKey = proposalTodayKey(nowIso);

  // Guarda atômica: só grava se a proposta ainda estiver no status lido e não vencida.
  // Duas respostas simultâneas → apenas uma muda a linha (meta.changes = 1).
  const result = await db
    .prepare(
      `UPDATE proposals
       SET status = ?, accepted_at = ?, accepted_by = ?, updated_at = ?
       WHERE id = ? AND status = ?
         AND (valid_until IS NULL OR valid_until = '' OR valid_until >= ?)`
    )
    .bind(nextStatus, acceptedAt, acceptedBy, nowIso, proposal.id, proposal.status, todayKey)
    .run();

  if (Number(result?.meta?.changes ?? result?.changes ?? 0) !== 1) {
    const current = await getProposalById(db, proposal.id);
    if (current && isProposalExpired(current, nowIso) && current.status === proposal.status) {
      return {
        statusCode: 410,
        body: {
          error: "Esta proposta venceu e não pode mais ser respondida. Fale com a Gumô Vibe Tech para receber uma proposta atualizada.",
          code: "PROPOSAL_EXPIRED",
          proposal: toPublicProposalView(current, { nowIso }),
        },
      };
    }
    return {
      statusCode: 409,
      body: {
        error:
          current?.status === "accepted"
            ? "Esta proposta já foi aprovada anteriormente."
            : current?.status === "declined"
            ? "Esta proposta já foi recusada anteriormente."
            : "Esta proposta acabou de ser alterada. Recarregue a página.",
        code: "PROPOSAL_CONFLICT",
        proposal: toPublicProposalView(current, { nowIso }),
      },
    };
  }

  const updated = await getProposalById(db, proposal.id);
  return {
    statusCode: 200,
    body: {
      ok: true,
      proposal: toPublicProposalView(updated, { nowIso }),
    },
  };
}

/**
 * Converte uma proposta aprovada (ou enviada) em cliente ativo vinculado no D1.
 */
export async function convertProposalToClient(
  db,
  proposalId,
  { nowIso = new Date().toISOString() } = {}
) {
  const proposal = await getProposalById(db, proposalId);
  if (!proposal) return null;

  const billingCycle = Number(proposal.mrr_cents || 0) > 0 ? "monthly" : "one_time";
  const notes = `Originado da proposta "${proposal.title}" (/proposta/${proposal.slug}).`;

  let client = null;
  if (proposal.client_id) {
    client = await updateClient(
      db,
      proposal.client_id,
      {
        product_slug: proposal.product_slug,
        mrr_cents: proposal.mrr_cents,
        billing_cycle: billingCycle,
        status: "active",
        contract_status: "signed",
      },
      { nowIso }
    );
  }

  if (!client) {
    client = await createClient(
      db,
      {
        name: proposal.client_name,
        contact_name: proposal.accepted_by
          ? String(proposal.accepted_by).replace(/\s*<[^>]+>$/, "").trim()
          : null,
        email: proposal.accepted_by?.match(/<([^>]+)>/)?.[1] || null,
        product_slug: proposal.product_slug,
        plan_name: "Pro",
        mrr_cents: proposal.mrr_cents,
        billing_cycle: billingCycle,
        billing_day: 10,
        status: "active",
        contract_status: "signed",
        notes,
      },
      { nowIso }
    );
  }

  const nextStatus = proposal.status === "accepted" ? "accepted" : "accepted";
  const acceptedAt = proposal.accepted_at || nowIso;

  await db
    .prepare(
      `UPDATE proposals
       SET client_id = ?, status = ?, accepted_at = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(client.id, nextStatus, acceptedAt, nowIso, proposal.id)
    .run();

  const updatedProposal = await getProposalById(db, proposal.id);
  return { client, proposal: updatedProposal };
}
