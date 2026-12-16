import {
  LICENSE_PLANS,
  LICENSE_PRODUCT_MAP,
  LICENSE_STATUSES,
  LICENSE_TYPES,
  buildLicenseTokenPayload,
  computeLicenseKpis,
  exportKeyPairJwk,
  exportPublicKeyPem,
  extractPublicJwk,
  generateEd25519KeyPair,
  generateLicenseKey,
  importPrivateKeyJwk,
  importPublicKeyJwk,
  signLicensePayload,
  verifyLicenseToken,
} from "./licenses-crypto.js";

export const LICENSE_KEYPAIR_META_KEY = "license_keypair_jwk";

// Cache em memória por isolate para evitar reimportar/exportar PEM a cada requisição
const keyMaterialCache = new Map();

async function hydrateKeyMaterial(privateJwkInput, source) {
  const rawString =
    typeof privateJwkInput === "string"
      ? privateJwkInput.trim()
      : JSON.stringify(privateJwkInput);

  const cacheKey = `${source}:${rawString}`;
  const cached = keyMaterialCache.get(cacheKey);
  if (cached) return cached;

  const privateKey = await importPrivateKeyJwk(rawString);
  const publicKeyJwk = extractPublicJwk(rawString);
  const publicKey = await importPublicKeyJwk(publicKeyJwk);
  const publicKeyPem = await exportPublicKeyPem(publicKey);

  const material = {
    source,
    algorithm: "Ed25519",
    privateKey,
    publicKey,
    publicKeyJwk,
    publicKeyPem,
  };

  keyMaterialCache.set(cacheKey, material);
  return material;
}

/**
 * Resolve o par de chaves Ed25519 ativo:
 * 1) LICENSE_PRIVATE_KEY_JWK (Env Secret do Worker) — prioridade máxima;
 * 2) Fallback funcional imediato em app_meta ('license_keypair_jwk'), gerado na 1ª execução.
 */
export async function getOrCreateLicenseKeyMaterial(db, envPrivateKeyJwk = "") {
  const trimmedEnv = typeof envPrivateKeyJwk === "string" ? envPrivateKeyJwk.trim() : "";
  if (trimmedEnv) {
    return hydrateKeyMaterial(trimmedEnv, "env");
  }

  if (!db) {
    throw new Error("Binding D1 (DB) ausente para inicializar par de chaves Ed25519.");
  }

  const existing = await db
    .prepare("SELECT value FROM app_meta WHERE key = ?")
    .bind(LICENSE_KEYPAIR_META_KEY)
    .first();

  if (existing?.value) {
    return hydrateKeyMaterial(existing.value, "db");
  }

  const generated = await generateEd25519KeyPair();
  const { privateJwk } = await exportKeyPairJwk(generated);
  const serialized = JSON.stringify(privateJwk);

  await db
    .prepare("INSERT OR IGNORE INTO app_meta (key, value) VALUES (?, ?)")
    .bind(LICENSE_KEYPAIR_META_KEY, serialized)
    .run();

  // Re-lê para garantir consistência em cold starts concorrentes
  const persisted = await db
    .prepare("SELECT value FROM app_meta WHERE key = ?")
    .bind(LICENSE_KEYPAIR_META_KEY)
    .first();

  return hydrateKeyMaterial(persisted?.value || serialized, "db");
}

function normalizeProductSlug(value) {
  const slug = String(value || "").trim().toLowerCase();
  if (!LICENSE_PRODUCT_MAP[slug]) {
    throw new Error(
      `Produto inválido: '${slug || "(vazio)"}'. Use um dos slugs oficiais: ${Object.keys(
        LICENSE_PRODUCT_MAP
      ).join(", ")}.`
    );
  }
  return slug;
}

function normalizeLicenseType(value, productSlug) {
  const raw = String(value || "").trim().toLowerCase();
  if (LICENSE_TYPES.includes(raw)) return raw;
  if (!raw && productSlug && LICENSE_PRODUCT_MAP[productSlug]) {
    return LICENSE_PRODUCT_MAP[productSlug].defaultType;
  }
  throw new Error("Tipo de licença inválido. Use 'web' ou 'desktop'.");
}

function normalizePlan(value) {
  const raw = String(value || "pro").trim().toLowerCase();
  return LICENSE_PLANS.includes(raw) ? raw : "pro";
}

function normalizeStatus(value) {
  const raw = String(value || "active").trim().toLowerCase();
  return LICENSE_STATUSES.includes(raw) ? raw : "active";
}

function normalizeExpiresAt(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const str = String(value).trim();
  if (!str) return null;
  const parsed = Date.parse(str);
  if (!Number.isFinite(parsed)) {
    throw new Error("Data de validade (expires_at) inválida. Use formato ISO 8601.");
  }
  return new Date(parsed).toISOString();
}

export async function recordLicenseEvent(
  db,
  { licenseId, eventType, machineId = null, detail = "", createdAt = new Date().toISOString() }
) {
  const id = `licevt-${globalThis.crypto.randomUUID()}`;
  await db
    .prepare(
      `INSERT INTO license_events (id, license_id, event_type, machine_id, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      licenseId,
      String(eventType),
      machineId ? String(machineId).slice(0, 160) : null,
      String(detail || "").slice(0, 400),
      createdAt
    )
    .run();

  return {
    id,
    license_id: licenseId,
    event_type: eventType,
    machine_id: machineId || null,
    detail: String(detail || ""),
    created_at: createdAt,
  };
}

export async function getLicenseById(db, id) {
  return db
    .prepare(
      `SELECT id, license_key, product_slug, license_type, customer_name, customer_email,
              customer_doc, plan, status, max_seats, machine_id, expires_at, signed_token,
              notes, last_verified_at, verify_count, created_at, updated_at
       FROM licenses
       WHERE id = ?`
    )
    .bind(id)
    .first();
}

export async function getLicenseByKey(db, licenseKey) {
  const normalizedKey = String(licenseKey || "").trim().toUpperCase();
  if (!normalizedKey) return null;
  return db
    .prepare(
      `SELECT id, license_key, product_slug, license_type, customer_name, customer_email,
              customer_doc, plan, status, max_seats, machine_id, expires_at, signed_token,
              notes, last_verified_at, verify_count, created_at, updated_at
       FROM licenses
       WHERE license_key = ?`
    )
    .bind(normalizedKey)
    .first();
}

export async function listLicenses(db, filters = {}, nowMs = Date.now()) {
  const { results } = await db
    .prepare(
      `SELECT id, license_key, product_slug, license_type, customer_name, customer_email,
              customer_doc, plan, status, max_seats, machine_id, expires_at, signed_token,
              notes, last_verified_at, verify_count, created_at, updated_at
       FROM licenses
       ORDER BY created_at DESC`
    )
    .all();

  const allLicenses = results || [];
  const kpis = computeLicenseKpis(allLicenses, nowMs);

  const productFilter = String(filters?.product || "").trim().toLowerCase();
  const statusFilter = String(filters?.status || "").trim().toLowerCase();
  const typeFilter = String(filters?.type || "").trim().toLowerCase();
  const qFilter = String(filters?.q || "").trim().toLowerCase();

  const filtered = allLicenses.filter((lic) => {
    if (productFilter && productFilter !== "all" && lic.product_slug !== productFilter) {
      return false;
    }
    if (statusFilter && statusFilter !== "all" && lic.status !== statusFilter) {
      return false;
    }
    if (typeFilter && typeFilter !== "all" && lic.license_type !== typeFilter) {
      return false;
    }
    if (qFilter) {
      const haystack = [
        lic.license_key,
        lic.customer_name,
        lic.customer_email,
        lic.customer_doc,
        lic.machine_id,
        lic.product_slug,
        lic.plan,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(qFilter)) {
        return false;
      }
    }
    return true;
  });

  return {
    licenses: filtered,
    kpis,
    totalUnfiltered: allLicenses.length,
  };
}

export async function getLicenseEvents(db, licenseId, limit = 60) {
  const safeLimit = Math.max(1, Math.min(200, Math.round(Number(limit) || 60)));
  const { results } = await db
    .prepare(
      `SELECT id, license_id, event_type, machine_id, detail, created_at
       FROM license_events
       WHERE license_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .bind(licenseId, safeLimit)
    .all();

  return results || [];
}

/**
 * Emite nova licença assinada com Ed25519, persiste em `licenses` e registra evento `created`.
 */
export async function issueLicense(db, input, keyMaterial, options = {}) {
  const productSlug = normalizeProductSlug(input?.product_slug);
  const licenseType = normalizeLicenseType(input?.license_type, productSlug);
  const customerName = String(input?.customer_name || "").trim().slice(0, 120);

  if (!customerName) {
    throw new Error("Nome do cliente é obrigatório para emitir licença.");
  }

  const customerEmail = String(input?.customer_email || "").trim().slice(0, 160) || null;
  const customerDoc = String(input?.customer_doc || "").trim().slice(0, 60) || null;
  const plan = normalizePlan(input?.plan);
  const maxSeats = Math.max(1, Math.min(1000, Math.round(Number(input?.max_seats) || 1)));
  const machineId = String(input?.machine_id || "").trim().slice(0, 160) || null;
  const notes = String(input?.notes || "").trim().slice(0, 500) || null;
  const nowIso = options.nowIso || new Date().toISOString();

  let expiresAt = null;
  if (input?.expires_at !== undefined && input?.expires_at !== null && input?.expires_at !== "") {
    expiresAt = normalizeExpiresAt(input.expires_at);
  } else if (Number.isFinite(Number(input?.valid_days)) && Number(input.valid_days) > 0) {
    const ms = Date.parse(nowIso) + Math.round(Number(input.valid_days)) * 24 * 60 * 60 * 1000;
    expiresAt = new Date(ms).toISOString();
  }

  // Garante unicidade da chave legível
  let licenseKey = generateLicenseKey(productSlug);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const collision = await getLicenseByKey(db, licenseKey);
    if (!collision) break;
    licenseKey = generateLicenseKey(productSlug);
  }

  const id = `lic-${globalThis.crypto.randomUUID()}`;
  const draftRecord = {
    id,
    license_key: licenseKey,
    product_slug: productSlug,
    license_type: licenseType,
    customer_name: customerName,
    customer_email: customerEmail,
    customer_doc: customerDoc,
    plan,
    status: "active",
    max_seats: maxSeats,
    machine_id: machineId,
    expires_at: expiresAt,
    notes,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const tokenPayload = buildLicenseTokenPayload(draftRecord);
  const signedToken = await signLicensePayload(tokenPayload, keyMaterial.privateKey);

  await db
    .prepare(
      `INSERT INTO licenses (
        id, license_key, product_slug, license_type, customer_name, customer_email,
        customer_doc, plan, status, max_seats, machine_id, expires_at, signed_token,
        notes, last_verified_at, verify_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`
    )
    .bind(
      id,
      licenseKey,
      productSlug,
      licenseType,
      customerName,
      customerEmail,
      customerDoc,
      plan,
      "active",
      maxSeats,
      machineId,
      expiresAt,
      signedToken,
      notes,
      nowIso,
      nowIso
    )
    .run();

  await recordLicenseEvent(db, {
    licenseId: id,
    eventType: "created",
    machineId,
    detail: `Licença ${licenseType.toUpperCase()} (${plan}) emitida para ${customerName}${
      expiresAt ? ` · válida até ${expiresAt.slice(0, 10)}` : " · vitalícia"
    }`,
    createdAt: nowIso,
  });

  return getLicenseById(db, id);
}

/**
 * Executa ações explícitas ou edição de metadados sobre uma licença,
 * re-assinando o signed_token em Ed25519 e registrando evento de auditoria.
 */
export async function updateLicense(db, id, body, keyMaterial, options = {}) {
  const current = await getLicenseById(db, id);
  if (!current) return null;

  const nowIso = options.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const action = String(body?.action || "").trim().toLowerCase();

  let nextStatus = current.status;
  let nextMachineId = current.machine_id;
  let nextExpiresAt = current.expires_at;
  let nextPlan = current.plan;
  let nextNotes = current.notes;
  let nextMaxSeats = current.max_seats;
  let eventType = "extended";
  let detail = "";

  if (action === "revoke") {
    nextStatus = "revoked";
    eventType = "revoked";
    detail = String(body?.reason || "Licença revogada manualmente no Gumô Núcleo.").slice(0, 300);
  } else if (action === "suspend") {
    nextStatus = "suspended";
    eventType = "revoked";
    detail = String(body?.reason || "Licença suspensa manualmente no Gumô Núcleo.").slice(0, 300);
  } else if (action === "reactivate") {
    nextStatus = "active";
    if (body?.expires_at !== undefined) {
      nextExpiresAt = normalizeExpiresAt(body.expires_at);
    }
    eventType = "reactivated";
    detail = "Licença reativada no Gumô Núcleo.";
  } else if (action === "reset_machine") {
    const previousMachine = current.machine_id || "nenhuma";
    nextMachineId = null;
    eventType = "machine_reset";
    detail = `Vínculo de máquina resetado (anterior: ${previousMachine}).`;
  } else if (action === "extend") {
    if (body?.expires_at !== undefined) {
      nextExpiresAt = normalizeExpiresAt(body.expires_at);
    } else {
      const addDays = Math.max(1, Math.round(Number(body?.add_days) || 30));
      const baseMs =
        current.expires_at && Date.parse(current.expires_at) > nowMs
          ? Date.parse(current.expires_at)
          : nowMs;
      nextExpiresAt = new Date(baseMs + addDays * 24 * 60 * 60 * 1000).toISOString();
    }

    if (
      current.status === "expired" &&
      (nextExpiresAt === null || Date.parse(nextExpiresAt) > nowMs)
    ) {
      nextStatus = "active";
    }

    eventType = "extended";
    detail = nextExpiresAt
      ? `Validade estendida até ${nextExpiresAt.slice(0, 10)}.`
      : "Licença convertida para vitalícia.";
  } else {
    // Edição de plan / notes / max_seats / expires_at / status
    if (body?.plan !== undefined) nextPlan = normalizePlan(body.plan);
    if (body?.notes !== undefined) {
      nextNotes = String(body.notes || "").trim().slice(0, 500) || null;
    }
    if (body?.max_seats !== undefined) {
      nextMaxSeats = Math.max(1, Math.min(1000, Math.round(Number(body.max_seats) || 1)));
    }
    if (body?.expires_at !== undefined) {
      nextExpiresAt = normalizeExpiresAt(body.expires_at);
    }
    if (body?.status !== undefined) {
      nextStatus = normalizeStatus(body.status);
    }

    const changes = [];
    if (nextPlan !== current.plan) changes.push(`plano=${nextPlan}`);
    if (nextMaxSeats !== current.max_seats) changes.push(`seats=${nextMaxSeats}`);
    if (nextExpiresAt !== current.expires_at) {
      changes.push(`validade=${nextExpiresAt ? nextExpiresAt.slice(0, 10) : "vitalícia"}`);
    }
    if (nextNotes !== current.notes) changes.push("notas atualizadas");
    if (nextStatus !== current.status) changes.push(`status=${nextStatus}`);

    eventType =
      nextStatus === "revoked"
        ? "revoked"
        : nextStatus === "active" && current.status !== "active"
        ? "reactivated"
        : "extended";
    detail = changes.length > 0 ? `Atualização: ${changes.join(", ")}.` : "Metadados re-assinados.";
  }

  const nextRecord = {
    ...current,
    plan: nextPlan,
    status: nextStatus,
    max_seats: nextMaxSeats,
    machine_id: nextMachineId,
    expires_at: nextExpiresAt,
    notes: nextNotes,
    updated_at: nowIso,
  };

  const payloadChanged =
    nextPlan !== current.plan ||
    nextStatus !== current.status ||
    nextMaxSeats !== current.max_seats ||
    nextMachineId !== current.machine_id ||
    nextExpiresAt !== current.expires_at;

  const signedToken = payloadChanged
    ? await signLicensePayload(buildLicenseTokenPayload(nextRecord), keyMaterial.privateKey)
    : current.signed_token;

  await db
    .prepare(
      `UPDATE licenses
       SET plan = ?, status = ?, max_seats = ?, machine_id = ?, expires_at = ?,
           signed_token = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      nextPlan,
      nextStatus,
      nextMaxSeats,
      nextMachineId,
      nextExpiresAt,
      signedToken,
      nextNotes,
      nowIso,
      id
    )
    .run();

  await recordLicenseEvent(db, {
    licenseId: id,
    eventType,
    machineId: nextMachineId,
    detail,
    createdAt: nowIso,
  });

  return getLicenseById(db, id);
}

/**
 * Verificação pública (Web + Desktop) com validação Ed25519, expiração automática,
 * auto-bind de machine_id para Desktop e auditoria em `license_events`.
 */
export async function verifyLicense(db, input, keyMaterial, options = {}) {
  const nowIso = options.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  const rawKey = String(input?.license_key || "").trim().toUpperCase();
  const rawToken = String(input?.signed_token || "").trim();
  const requestedProduct = String(input?.product_slug || "").trim().toLowerCase();
  const requestedMachineId = String(input?.machine_id || "").trim().slice(0, 160);

  if (!rawKey && !rawToken) {
    return {
      statusCode: 400,
      body: {
        valid: false,
        code: "MISSING_CREDENTIALS",
        error: "Informe license_key ou signed_token para verificação.",
        server_time: nowIso,
      },
    };
  }

  let lookupKey = rawKey;
  if (rawToken) {
    const tokenCheck = await verifyLicenseToken(rawToken, keyMaterial.publicKey);
    if (!tokenCheck.valid) {
      return {
        statusCode: 403,
        body: {
          valid: false,
          code: "INVALID_SIGNATURE",
          error: "Assinatura Ed25519 do signed_token inválida ou adulterada.",
          server_time: nowIso,
        },
      };
    }
    if (!lookupKey && tokenCheck.payload?.license_key) {
      lookupKey = String(tokenCheck.payload.license_key).trim().toUpperCase();
    }
  }

  const license = await getLicenseByKey(db, lookupKey);
  if (!license) {
    return {
      statusCode: 404,
      body: {
        valid: false,
        code: "LICENSE_NOT_FOUND",
        error: "Licença não encontrada.",
        server_time: nowIso,
      },
    };
  }

  // Valida integridade Ed25519 do token persistido no D1
  const storedTokenCheck = await verifyLicenseToken(license.signed_token, keyMaterial.publicKey);
  if (!storedTokenCheck.valid) {
    await recordLicenseEvent(db, {
      licenseId: license.id,
      eventType: "verified_denied",
      machineId: requestedMachineId || null,
      detail: "INVALID_SIGNATURE: assinatura armazenada não corresponde à chave pública ativa.",
      createdAt: nowIso,
    });
    return {
      statusCode: 403,
      body: {
        valid: false,
        code: "INVALID_SIGNATURE",
        error: "Assinatura Ed25519 da licença inválida para a chave pública ativa.",
        server_time: nowIso,
      },
    };
  }

  if (requestedProduct && requestedProduct !== license.product_slug) {
    await recordLicenseEvent(db, {
      licenseId: license.id,
      eventType: "verified_denied",
      machineId: requestedMachineId || null,
      detail: `PRODUCT_MISMATCH: esperado '${license.product_slug}', recebido '${requestedProduct}'.`,
      createdAt: nowIso,
    });
    return {
      statusCode: 403,
      body: {
        valid: false,
        code: "PRODUCT_MISMATCH",
        error: "Esta licença pertence a outro produto da Gumô Vibe Tech.",
        server_time: nowIso,
      },
    };
  }

  if (license.status !== "active") {
    const code =
      license.status === "revoked"
        ? "LICENSE_REVOKED"
        : license.status === "expired"
        ? "LICENSE_EXPIRED"
        : license.status === "suspended"
        ? "LICENSE_SUSPENDED"
        : "LICENSE_INACTIVE";

    await recordLicenseEvent(db, {
      licenseId: license.id,
      eventType: "verified_denied",
      machineId: requestedMachineId || null,
      detail: `${code}: status atual '${license.status}'.`,
      createdAt: nowIso,
    });

    return {
      statusCode: 403,
      body: {
        valid: false,
        code,
        status: license.status,
        error:
          code === "LICENSE_REVOKED"
            ? "Licença revogada."
            : code === "LICENSE_EXPIRED"
            ? "Licença expirada."
            : "Licença suspensa ou inativa.",
        server_time: nowIso,
      },
    };
  }

  // Checagem de expiração com auto-transição para status = 'expired'
  if (license.expires_at) {
    const expMs = Date.parse(license.expires_at);
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      const expiredToken = await signLicensePayload(
        buildLicenseTokenPayload({ ...license, status: "expired", updated_at: nowIso }),
        keyMaterial.privateKey
      );
      await db
        .prepare(
          `UPDATE licenses
           SET status = 'expired', signed_token = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(expiredToken, nowIso, license.id)
        .run();

      await recordLicenseEvent(db, {
        licenseId: license.id,
        eventType: "verified_denied",
        machineId: requestedMachineId || null,
        detail: `LICENSE_EXPIRED: expirou em ${license.expires_at}.`,
        createdAt: nowIso,
      });

      return {
        statusCode: 403,
        body: {
          valid: false,
          code: "LICENSE_EXPIRED",
          status: "expired",
          expires_at: license.expires_at,
          error: "Licença expirada.",
          server_time: nowIso,
        },
      };
    }
  }

  // Regra de máquina para licenças Desktop
  let boundMachineId = license.machine_id;
  let nextSignedToken = license.signed_token;
  let didAutoBind = false;

  if (license.license_type === "desktop") {
    if (!requestedMachineId) {
      await recordLicenseEvent(db, {
        licenseId: license.id,
        eventType: "verified_denied",
        machineId: null,
        detail: "MACHINE_ID_REQUIRED: licença desktop exige machine_id.",
        createdAt: nowIso,
      });
      return {
        statusCode: 400,
        body: {
          valid: false,
          code: "MACHINE_ID_REQUIRED",
          error: "Licenças Desktop exigem o parâmetro machine_id.",
          server_time: nowIso,
        },
      };
    }

    if (!boundMachineId) {
      boundMachineId = requestedMachineId;
      didAutoBind = true;
      nextSignedToken = await signLicensePayload(
        buildLicenseTokenPayload({
          ...license,
          machine_id: boundMachineId,
          updated_at: nowIso,
        }),
        keyMaterial.privateKey
      );
    } else if (boundMachineId !== requestedMachineId) {
      await recordLicenseEvent(db, {
        licenseId: license.id,
        eventType: "verified_denied",
        machineId: requestedMachineId,
        detail: `MACHINE_MISMATCH: vinculada a '${boundMachineId}', tentativa de '${requestedMachineId}'.`,
        createdAt: nowIso,
      });
      return {
        statusCode: 403,
        body: {
          valid: false,
          code: "MACHINE_MISMATCH",
          error: "Licença Desktop já ativada em outra máquina. Solicite reset de máquina no painel.",
          server_time: nowIso,
        },
      };
    }
  }

  const nextVerifyCount = Number(license.verify_count || 0) + 1;

  await db
    .prepare(
      `UPDATE licenses
       SET machine_id = ?, signed_token = ?, last_verified_at = ?, verify_count = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(boundMachineId, nextSignedToken, nowIso, nextVerifyCount, nowIso, license.id)
    .run();

  await recordLicenseEvent(db, {
    licenseId: license.id,
    eventType: "verified_ok",
    machineId: boundMachineId || requestedMachineId || null,
    detail: didAutoBind
      ? `Primeira ativação Desktop com auto-bind em '${boundMachineId}'.`
      : `Verificação aprovada (#${nextVerifyCount}).`,
    createdAt: nowIso,
  });

  return {
    statusCode: 200,
    body: {
      valid: true,
      license_key: license.license_key,
      product_slug: license.product_slug,
      license_type: license.license_type,
      plan: license.plan,
      customer_name: license.customer_name,
      expires_at: license.expires_at,
      machine_id: boundMachineId,
      signed_token: nextSignedToken,
      server_time: nowIso,
    },
  };
}
