import { getClientById, updateClient } from "./clients-engine.js";
import {
  DEFAULT_AI_MONTHLY_LIMIT,
  getCurrentMonthKey,
  upsertAiTelemetrySnapshot,
} from "./governance-engine.js";
import { LICENSE_PRODUCT_MAP } from "./licenses-crypto.js";
import { issueLicense } from "./licenses-engine.js";

/**
 * Infere o modo padrão de provisionamento 1-clique a partir do produto do cliente:
 * - Gumô Flow -> provisionamento de Tenant SaaS + Cota mensal Gumô IA
 * - Gumô Bid / Gumô Lances / outros -> emissão de licença Ed25519 vinculada
 */
export function resolveDefaultProvisionMode(productSlug) {
  const slug = String(productSlug || "").trim().toLowerCase();
  return slug === "gumo-flow" ? "flow_tenant" : "license";
}

function normalizeLicensePlan(rawPlan) {
  const normalized = String(rawPlan || "pro").trim().toLowerCase();
  if (["trial", "starter", "pro", "enterprise"].includes(normalized)) {
    return normalized;
  }
  if (normalized.includes("enterp")) return "enterprise";
  if (normalized.includes("start") || normalized.includes("basic")) return "starter";
  if (normalized.includes("trial") || normalized.includes("teste")) return "trial";
  return "pro";
}

function appendProvisionNote(existingNotes, marker) {
  const cleanNotes = String(existingNotes || "").trim();
  if (!marker) return cleanNotes;
  if (cleanNotes.includes(marker)) return cleanNotes;
  return cleanNotes ? `${cleanNotes}\n${marker}` : marker;
}

/**
 * Executa o fluxo comercial "1 Clique para Vender" para um cliente:
 * - mode === "license": emite licença Ed25519 (Desktop para Gumô Bid/Lances, Web para demais) e vincula ao cliente.
 * - mode === "flow_tenant": registra provisionamento do tenant + cota mensal Gumô IA em ai_telemetry_snapshots
 *   (e opcionalmente emite licença Web Ed25519), vinculando ao cliente.
 */
export async function provisionClientOneClick(
  db,
  clientId,
  input = {},
  keyMaterial = null,
  { nowIso = new Date().toISOString() } = {}
) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Binding D1 (DB) não configurado.");
  }

  const client = await getClientById(db, clientId);
  if (!client) {
    return null;
  }

  const mode =
    input?.mode === "flow_tenant" || input?.mode === "license"
      ? input.mode
      : resolveDefaultProvisionMode(client.product_slug);

  if (mode === "flow_tenant") {
    const tenantName = String(input?.tenant_name || client.name || "").trim().slice(0, 120);
    const messagesLimit = Math.max(
      1,
      Math.round(Number(input?.messages_limit) || DEFAULT_AI_MONTHLY_LIMIT)
    );
    const monthKey = getCurrentMonthKey(new Date(nowIso));

    const telemetrySnapshot = await upsertAiTelemetrySnapshot(db, {
      productId: "prod-gumo-flow",
      tenantName,
      monthKey,
      messagesUsed: 0,
      messagesLimit,
      capturedAt: nowIso,
      preserveExistingUsage: true,
    });

    let issuedLicense = null;
    let nextLicenseId = client.license_id || null;

    if (input?.issue_web_license === true && keyMaterial) {
      issuedLicense = await issueLicense(
        db,
        {
          product_slug: "gumo-flow",
          license_type: "web",
          customer_name: client.name,
          customer_email: client.email || "",
          customer_doc: client.document || "",
          plan: normalizeLicensePlan(input?.plan || client.plan_name),
          max_seats: Math.max(1, Math.round(Number(input?.max_seats) || 3)),
          expires_at: input?.expires_at ?? null,
          notes: `Provisionado via 1-Clique (${client.id}) · Cota IA: ${messagesLimit} msgs/mês`,
        },
        keyMaterial,
        { nowIso }
      );
      nextLicenseId = issuedLicense.id;
    }

    const provisionMarker = `[Tenant Flow provisionado: ${tenantName} · Cota Gumô IA: ${messagesLimit} msgs/mês]`;
    const updatedNotes = appendProvisionNote(client.notes, provisionMarker);

    const updatedClient = await updateClient(
      db,
      client.id,
      {
        status: "active",
        license_id: nextLicenseId,
        notes: updatedNotes,
      },
      { nowIso }
    );

    return {
      mode: "flow_tenant",
      client: updatedClient,
      license: issuedLicense,
      telemetrySnapshot,
    };
  }

  // Modo Ed25519 ("license") — Gumô Bid, Gumô Lances e demais produtos licenciáveis
  if (!keyMaterial) {
    throw new Error("Material criptográfico Ed25519 indisponível para emitir licença.");
  }

  const candidateSlug = String(input?.product_slug || client.product_slug || "gumo-bid")
    .trim()
    .toLowerCase();
  const productSlug = LICENSE_PRODUCT_MAP[candidateSlug] ? candidateSlug : "gumo-bid";
  const defaultType = LICENSE_PRODUCT_MAP[productSlug]?.defaultType || "desktop";
  const licenseType =
    input?.license_type === "web" || input?.license_type === "desktop"
      ? input.license_type
      : defaultType;

  const expiresAt =
    input?.expires_at !== undefined
      ? input.expires_at
      : new Date(Date.parse(nowIso) + 365 * 24 * 60 * 60 * 1000).toISOString();

  const license = await issueLicense(
    db,
    {
      product_slug: productSlug,
      license_type: licenseType,
      customer_name: String(input?.customer_name || client.name).trim(),
      customer_email: String(input?.customer_email ?? client.email ?? "").trim(),
      customer_doc: String(input?.customer_doc ?? client.document ?? "").trim(),
      plan: normalizeLicensePlan(input?.plan || client.plan_name),
      max_seats: Math.max(1, Math.round(Number(input?.max_seats) || 1)),
      machine_id: licenseType === "desktop" ? String(input?.machine_id || "").trim() : "",
      expires_at: expiresAt,
      notes:
        String(input?.notes || "").trim() ||
        `Emitida via fluxo comercial 1-Clique (Cliente ${client.name})`,
    },
    keyMaterial,
    { nowIso }
  );

  const updatedClient = await updateClient(
    db,
    client.id,
    {
      status: "active",
      license_id: license.id,
    },
    { nowIso }
  );

  return {
    mode: "license",
    client: updatedClient,
    license,
    telemetrySnapshot: null,
  };
}
