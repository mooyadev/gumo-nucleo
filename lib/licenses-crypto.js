const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Alfabeto legível sem caracteres ambíguos (sem 0, O, 1, I) — 32 chars exatos (sem viés de módulo)
const KEY_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export const LICENSE_PRODUCTS = [
  {
    slug: "gumo-flow",
    name: "Gumô Flow",
    code: "FLOW",
    accent: "#2563EB",
    defaultType: "web",
  },
  {
    slug: "gumo-bid",
    name: "Gumô Bid",
    code: "BIDX",
    accent: "#10B981",
    // Gumô Bid é 100% nuvem desde a v4.0.0 (Cloudflare Workers): licença Web.
    defaultType: "web",
  },
  {
    // Slug legado do Gumô Bid: mantido só para verificar chaves LANC já emitidas
    slug: "gumo-lances",
    name: "Gumô Bid (legado)",
    code: "LANC",
    accent: "#10B981",
    defaultType: "desktop",
    legacy: true,
  },
  {
    slug: "gumo-cortex",
    name: "Gumô IA",
    code: "CORT",
    accent: "#06B6D4",
    defaultType: "web",
  },
  {
    slug: "gumo-radar",
    name: "Gumô Radar",
    code: "RADA",
    accent: "#D97706",
    defaultType: "web",
  },
  {
    slug: "gumo-hive",
    name: "Gumô Hive",
    code: "HIVE",
    accent: "#DB2777",
    defaultType: "web",
  },
];

/** Produtos disponíveis para emitir novas licenças (sem slugs legados). */
export const ISSUABLE_LICENSE_PRODUCTS = LICENSE_PRODUCTS.filter((item) => !item.legacy);

export const LICENSE_PRODUCT_MAP = Object.fromEntries(
  LICENSE_PRODUCTS.map((item) => [item.slug, item])
);

export const LICENSE_TYPES = ["web", "desktop"];
export const LICENSE_PLANS = ["trial", "starter", "pro", "enterprise"];
export const LICENSE_STATUSES = ["active", "revoked", "expired", "suspended"];

export function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlToBytes(base64Url) {
  if (typeof base64Url !== "string" || !base64Url) {
    throw new Error("Base64URL inválido");
  }
  const normalized = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function getProductCode(productSlug) {
  const known = LICENSE_PRODUCT_MAP[String(productSlug || "").trim().toLowerCase()];
  if (known) return known.code;

  const cleaned = String(productSlug || "PROD")
    .replace(/^gumo-/i, "")
    .replace(/[^a-z0-9]/gi, "")
    .toUpperCase()
    .slice(0, 4);

  return (cleaned || "PROD").padEnd(4, "X");
}

/**
 * Gera chave legível no padrão GUMO-<PROD>-XXXX-XXXX-XXXX usando crypto.getRandomValues
 * sem caracteres ambíguos (0/O/1/I).
 */
export function generateLicenseKey(productSlug) {
  const code = getProductCode(productSlug);
  const randomBytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(randomBytes);

  let chars = "";
  for (let i = 0; i < randomBytes.length; i += 1) {
    chars += KEY_ALPHABET[randomBytes[i] & 31];
  }

  return `GUMO-${code}-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

/**
 * Gera novo par de chaves Ed25519 via Web Crypto API.
 */
export async function generateEd25519KeyPair() {
  return globalThis.crypto.subtle.generateKey(
    { name: "Ed25519" },
    true,
    ["sign", "verify"]
  );
}

/**
 * Exporta par de chaves Ed25519 em formato JWK (privada e pública).
 */
export async function exportKeyPairJwk(keyPair) {
  const [privateJwk, publicJwk] = await Promise.all([
    globalThis.crypto.subtle.exportKey("jwk", keyPair.privateKey),
    globalThis.crypto.subtle.exportKey("jwk", keyPair.publicKey),
  ]);

  const cleanPublicJwk = {
    kty: publicJwk.kty || "OKP",
    crv: publicJwk.crv || "Ed25519",
    x: publicJwk.x,
    ext: true,
    key_ops: ["verify"],
  };

  const cleanPrivateJwk = {
    kty: privateJwk.kty || "OKP",
    crv: privateJwk.crv || "Ed25519",
    x: privateJwk.x,
    d: privateJwk.d,
    ext: true,
    key_ops: ["sign"],
  };

  return {
    privateJwk: cleanPrivateJwk,
    publicJwk: cleanPublicJwk,
  };
}

function parseJwkInput(jwkInput) {
  if (!jwkInput) {
    throw new Error("JWK Ed25519 ausente.");
  }
  const obj = typeof jwkInput === "string" ? JSON.parse(jwkInput) : jwkInput;
  if (!obj || typeof obj !== "object") {
    throw new Error("JWK Ed25519 inválido.");
  }
  if (obj.kty !== "OKP" || obj.crv !== "Ed25519" || typeof obj.x !== "string") {
    throw new Error("JWK incompatível: esperado kty=OKP, crv=Ed25519.");
  }
  return obj;
}

/**
 * Importa chave privada Ed25519 a partir de JWK (objeto ou string JSON).
 */
export async function importPrivateKeyJwk(jwkInput) {
  const jwk = parseJwkInput(jwkInput);
  if (typeof jwk.d !== "string" || !jwk.d) {
    throw new Error("JWK privado Ed25519 não contém componente secreto 'd'.");
  }

  return globalThis.crypto.subtle.importKey(
    "jwk",
    {
      kty: "OKP",
      crv: "Ed25519",
      x: jwk.x,
      d: jwk.d,
      ext: true,
    },
    { name: "Ed25519" },
    true,
    ["sign"]
  );
}

/**
 * Importa chave pública Ed25519 a partir de JWK público ou privado (remove 'd').
 */
export async function importPublicKeyJwk(jwkInput) {
  const jwk = parseJwkInput(jwkInput);
  return globalThis.crypto.subtle.importKey(
    "jwk",
    {
      kty: "OKP",
      crv: "Ed25519",
      x: jwk.x,
      ext: true,
    },
    { name: "Ed25519" },
    true,
    ["verify"]
  );
}

export function extractPublicJwk(jwkInput) {
  const jwk = parseJwkInput(jwkInput);
  return {
    kty: "OKP",
    crv: "Ed25519",
    x: jwk.x,
    ext: true,
    key_ops: ["verify"],
  };
}

/**
 * Exporta chave pública Ed25519 em formato SPKI PEM padrão.
 */
export async function exportPublicKeyPem(publicKey) {
  const spkiBuffer = await globalThis.crypto.subtle.exportKey("spki", publicKey);
  const b64 = bytesToBase64(new Uint8Array(spkiBuffer));
  const wrapped = b64.match(/.{1,64}/g)?.join("\n") || b64;
  return `-----BEGIN PUBLIC KEY-----\n${wrapped}\n-----END PUBLIC KEY-----`;
}

/**
 * Monta payload canônico embutido no signed_token para validação 100% offline no Desktop.
 */
export function buildLicenseTokenPayload(license) {
  return {
    v: 1,
    iss: "gumo-nucleo",
    license_key: String(license.license_key || ""),
    product_slug: String(license.product_slug || ""),
    license_type: String(license.license_type || "web"),
    plan: String(license.plan || "pro"),
    status: String(license.status || "active"),
    max_seats: Math.max(1, Math.round(Number(license.max_seats) || 1)),
    customer_name: String(license.customer_name || ""),
    machine_id: license.machine_id ? String(license.machine_id) : null,
    expires_at: license.expires_at ? String(license.expires_at) : null,
    issued_at: String(license.updated_at || license.created_at || new Date().toISOString()),
  };
}

/**
 * Assina payload JSON em Ed25519 retornando token compacto:
 * <payload_base64url>.<assinatura_ed25519_base64url>
 */
export async function signLicensePayload(payload, privateKey) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Payload de licença inválido.");
  }
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signatureBuffer = await globalThis.crypto.subtle.sign(
    { name: "Ed25519" },
    privateKey,
    encoder.encode(payloadB64)
  );
  const signatureB64 = bytesToBase64Url(new Uint8Array(signatureBuffer));
  return `${payloadB64}.${signatureB64}`;
}

/**
 * Verifica integridade criptográfica Ed25519 de um signed_token.
 * Retorna { valid, payload, reason }.
 */
export async function verifyLicenseToken(signedToken, publicKey) {
  if (typeof signedToken !== "string" || !signedToken.includes(".")) {
    return { valid: false, payload: null, reason: "INVALID_TOKEN_FORMAT" };
  }

  const parts = signedToken.trim().split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, payload: null, reason: "INVALID_TOKEN_FORMAT" };
  }

  const [payloadB64, signatureB64] = parts;

  try {
    const signatureBytes = base64UrlToBytes(signatureB64);
    const isValid = await globalThis.crypto.subtle.verify(
      { name: "Ed25519" },
      publicKey,
      signatureBytes,
      encoder.encode(payloadB64)
    );

    if (!isValid) {
      return { valid: false, payload: null, reason: "INVALID_SIGNATURE" };
    }

    const payloadJson = decoder.decode(base64UrlToBytes(payloadB64));
    const payload = JSON.parse(payloadJson);

    if (!payload || typeof payload !== "object") {
      return { valid: false, payload: null, reason: "INVALID_PAYLOAD" };
    }

    return { valid: true, payload, reason: "OK" };
  } catch {
    return { valid: false, payload: null, reason: "INVALID_SIGNATURE" };
  }
}

/**
 * Calcula KPIs agregados das licenças para o painel /licencas.
 */
export function computeLicenseKpis(licenses = [], nowMs = Date.now()) {
  const list = Array.isArray(licenses) ? licenses : [];
  const in15DaysMs = nowMs + 15 * 24 * 60 * 60 * 1000;

  let activeCount = 0;
  let expiringSoonCount = 0;
  let revokedOrSuspendedCount = 0;
  let totalVerifications = 0;

  for (const lic of list) {
    const status = String(lic?.status || "").toLowerCase();
    const expMs = lic?.expires_at ? Date.parse(lic.expires_at) : NaN;
    const isEffectivelyExpired =
      status === "expired" || (status === "active" && Number.isFinite(expMs) && expMs <= nowMs);

    if (status === "active" && !isEffectivelyExpired) {
      activeCount += 1;
      if (Number.isFinite(expMs) && expMs > nowMs && expMs <= in15DaysMs) {
        expiringSoonCount += 1;
      }
    } else if (status === "revoked" || status === "suspended") {
      revokedOrSuspendedCount += 1;
    }

    const count = Number(lic?.verify_count || 0);
    if (Number.isFinite(count) && count > 0) {
      totalVerifications += count;
    }
  }

  return {
    totalCount: list.length,
    activeCount,
    expiringSoonCount,
    revokedOrSuspendedCount,
    totalVerifications,
  };
}
