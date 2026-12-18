import { getClientById, parseBidProvisionInfo, updateClient } from "./clients-engine.js";
import {
  DEFAULT_AI_MONTHLY_LIMIT,
  getCurrentMonthKey,
  upsertAiTelemetrySnapshot,
} from "./governance-engine.js";
import { LICENSE_PRODUCT_MAP } from "./licenses-crypto.js";
import { issueLicense } from "./licenses-engine.js";

export { parseBidProvisionInfo };

export const DEFAULT_BID_URL = "https://bid.gumovibetech.com.br";
export const BID_PROVISION_TIMEOUT_MS = 15000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function upsertBidProvisionNote(existingNotes, tenantId, ownerEmail) {
  const cleanNotes = String(existingNotes || "").trim();
  const marker = `[Tenant Bid provisionado: ${tenantId} · ${ownerEmail}]`;
  const bidMarkerRe = /\[Tenant Bid provisionado:[^\]]+\]/gi;
  if (bidMarkerRe.test(cleanNotes)) {
    return cleanNotes.replace(bidMarkerRe, marker);
  }
  return appendProvisionNote(cleanNotes, marker);
}

function normalizeBidBaseUrl(rawUrl) {
  const candidate = String(rawUrl || DEFAULT_BID_URL).trim().replace(/\/+$/, "");
  if (!candidate) return DEFAULT_BID_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * Provisiona um cliente no Gumô Bid em 1 clique via POST /api/internal/provision-tenant.
 * Autenticado com `Authorization: Bearer <NUCLEO_SYNC_TOKEN>` e `AbortSignal.timeout(15000)`.
 */
export async function provisionClientOnBid(
  db,
  clientId,
  input = {},
  {
    bidUrl = DEFAULT_BID_URL,
    syncToken = "",
    fetchImpl = globalThis.fetch,
    nowIso = new Date().toISOString(),
  } = {}
) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Binding D1 (DB) não configurado.");
  }

  const client = await getClientById(db, clientId);
  if (!client) {
    return null;
  }

  const tenantName = String(
    input?.tenantName ?? input?.tenant_name ?? client.name ?? ""
  )
    .trim()
    .slice(0, 120);
  const ownerEmail = String(
    input?.ownerEmail ?? input?.owner_email ?? client.email ?? ""
  )
    .trim()
    .toLowerCase()
    .slice(0, 160);
  const ownerName =
    String(
      input?.ownerName ?? input?.owner_name ?? client.contact_name ?? tenantName
    )
      .trim()
      .slice(0, 120) || tenantName;
  const cnpj = String(input?.cnpj ?? client.document ?? "")
    .trim()
    .slice(0, 32);
  const sendInviteEmail = input?.sendInviteEmail !== false;

  if (!tenantName) {
    return {
      ok: false,
      statusCode: 400,
      error: "Informe o nome da empresa (tenantName) para provisionar no Gumô Bid.",
    };
  }

  if (!ownerEmail || !EMAIL_REGEX.test(ownerEmail)) {
    return {
      ok: false,
      statusCode: 400,
      error:
        "Informe um e-mail válido para o responsável antes de provisionar no Gumô Bid.",
    };
  }

  const cleanToken = String(syncToken || "").trim();
  if (!cleanToken) {
    return {
      ok: false,
      statusCode: 503,
      configured: false,
      error:
        "Secret NUCLEO_SYNC_TOKEN não configurado neste Worker. Configure o mesmo token no Gumô Bid e no Gumô Núcleo.",
    };
  }

  const safeBaseUrl = normalizeBidBaseUrl(bidUrl);
  if (!safeBaseUrl) {
    return {
      ok: false,
      statusCode: 400,
      error:
        "BID_URL inválida. Utilize uma URL HTTPS oficial (ex.: https://bid.gumovibetech.com.br).",
    };
  }

  const targetUrl = `${safeBaseUrl}/api/internal/provision-tenant`;
  const payload = {
    tenantName,
    ...(cnpj ? { cnpj } : {}),
    ownerName,
    ownerEmail,
    sendInviteEmail,
  };

  let response;
  try {
    response = await fetchImpl(targetUrl, {
      method: "POST",
      cache: "no-store",
      signal:
        typeof AbortSignal?.timeout === "function"
          ? AbortSignal.timeout(BID_PROVISION_TIMEOUT_MS)
          : undefined,
      headers: {
        Authorization: `Bearer ${cleanToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "GumoNucleo-Provisioning/1.0",
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const isTimeout = err?.name === "TimeoutError" || err?.name === "AbortError";
    return {
      ok: false,
      statusCode: isTimeout ? 504 : 502,
      error: isTimeout
        ? "Tempo esgotado (15s) ao aguardar resposta do Gumô Bid. Tente novamente em instantes."
        : "Não foi possível conectar ao Gumô Bid para provisionar o cliente.",
    };
  }

  if (!response.ok) {
    let detail = "";
    try {
      const errData = await response.json();
      detail = String(errData?.error || "").trim();
    } catch {
      // ignora corpo não-JSON
    }

    if (response.status === 401) {
      return {
        ok: false,
        statusCode: 502,
        error:
          "Gumô Bid recusou o token NUCLEO_SYNC_TOKEN (HTTP 401). Verifique se ambos os Workers usam o mesmo secret.",
      };
    }

    if (response.status === 503) {
      return {
        ok: false,
        statusCode: 503,
        error:
          detail ||
          "Endpoint de provisionamento do Gumô Bid indisponível (HTTP 503). Verifique NUCLEO_SYNC_TOKEN no Gumô Bid.",
      };
    }

    return {
      ok: false,
      statusCode:
        response.status >= 400 && response.status < 500 ? response.status : 502,
      error:
        detail ||
        `Gumô Bid retornou HTTP ${response.status} ao provisionar o tenant.`,
    };
  }

  let data;
  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      statusCode: 502,
      error: "Resposta inválida (não-JSON) recebida da API do Gumô Bid.",
    };
  }

  if (!data?.ok || !data?.tenantId) {
    return {
      ok: false,
      statusCode: 502,
      error:
        data?.error ||
        "Resposta inesperada do Gumô Bid: tenantId ausente no retorno.",
    };
  }

  const resolvedTenantId = String(data.tenantId).trim();
  const resolvedTenantName = String(data.tenantName || tenantName).trim();
  const resolvedOwnerEmail = String(data.ownerEmail || ownerEmail)
    .trim()
    .toLowerCase();
  const updatedNotes = upsertBidProvisionNote(
    client.notes,
    resolvedTenantId,
    resolvedOwnerEmail
  );

  const updatedClient = await updateClient(
    db,
    client.id,
    {
      status: "active",
      email: client.email || resolvedOwnerEmail,
      notes: updatedNotes,
    },
    { nowIso }
  );

  return {
    ok: true,
    statusCode: data.alreadyExisted ? 200 : 201,
    mode: "bid_tenant",
    client: updatedClient,
    license: null,
    telemetrySnapshot: null,
    bidProvision: {
      tenantId: resolvedTenantId,
      tenantName: resolvedTenantName,
      ownerEmail: resolvedOwnerEmail,
      alreadyExisted: Boolean(data.alreadyExisted),
      inviteEmailSent: Boolean(data.inviteEmailSent),
      bidUrl: safeBaseUrl,
    },
  };
}

/**
 * Executa o fluxo comercial "1 Clique para Vender" para um cliente:
 * - mode === "license": emite licença Ed25519 (Desktop para Gumô Bid/Lances, Web para demais) e vincula ao cliente.
 * - mode === "flow_tenant": registra provisionamento do tenant + cota mensal Gumô IA em ai_telemetry_snapshots
 *   (e opcionalmente emite licença Web Ed25519), vinculando ao cliente.
 * - mode === "bid_tenant": provisiona o tenant + owner diretamente no Gumô Bid via API interna.
 */
export async function provisionClientOneClick(
  db,
  clientId,
  input = {},
  keyMaterial = null,
  {
    nowIso = new Date().toISOString(),
    bidUrl = DEFAULT_BID_URL,
    syncToken = "",
    fetchImpl = globalThis.fetch,
  } = {}
) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Binding D1 (DB) não configurado.");
  }

  const client = await getClientById(db, clientId);
  if (!client) {
    return null;
  }

  const mode =
    input?.mode === "flow_tenant" ||
    input?.mode === "license" ||
    input?.mode === "bid_tenant"
      ? input.mode
      : resolveDefaultProvisionMode(client.product_slug);

  if (mode === "bid_tenant") {
    return provisionClientOnBid(db, clientId, input, {
      bidUrl,
      syncToken,
      fetchImpl,
      nowIso,
    });
  }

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

