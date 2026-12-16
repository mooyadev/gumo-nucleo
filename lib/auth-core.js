export const DEFAULT_ALLOWED_EMAIL = "gumovibetech@gmail.com";
export const SESSION_COOKIE_NAME = "gumo_session";
export const OAUTH_STATE_COOKIE_NAME = "gumo_oauth_state";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 dias

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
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

export function parseAllowedEmails(rawValue) {
  if (typeof rawValue !== "string" || !rawValue.trim()) {
    return [DEFAULT_ALLOWED_EMAIL];
  }

  const parsed = rawValue
    .split(/[,;\n]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.includes("@") && entry.length >= 5);

  if (parsed.length === 0) {
    return [DEFAULT_ALLOWED_EMAIL];
  }

  return Array.from(new Set(parsed));
}

export function isEmailAllowed(email, allowedEmailsRaw) {
  if (typeof email !== "string") return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return false;

  const allowlist = Array.isArray(allowedEmailsRaw)
    ? allowedEmailsRaw.map((e) => String(e || "").trim().toLowerCase()).filter(Boolean)
    : parseAllowedEmails(allowedEmailsRaw);

  return allowlist.includes(normalized);
}

async function importHmacKey(secret, usages) {
  if (typeof secret !== "string" || secret.length < 16) {
    throw new Error("SESSION_SECRET ausente ou muito curto (mínimo 16 caracteres).");
  }

  return globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages
  );
}

/**
 * Assina um payload de sessão usando HMAC-SHA256 via Web Crypto API.
 */
export async function signSessionToken(user, secret, options = {}) {
  const nowSeconds =
    typeof options.nowSeconds === "number"
      ? Math.floor(options.nowSeconds)
      : Math.floor(Date.now() / 1000);
  const ttlSeconds =
    typeof options.ttlSeconds === "number" && options.ttlSeconds > 0
      ? Math.floor(options.ttlSeconds)
      : SESSION_TTL_SECONDS;

  const email = String(user?.email || "").trim().toLowerCase();
  if (!email) {
    throw new Error("E-mail obrigatório para assinar sessão.");
  }

  const payload = {
    email,
    name: String(user?.name || email.split("@")[0] || "Fundador").trim(),
    picture: typeof user?.picture === "string" ? user.picture.trim() : "",
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };

  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret, ["sign"]);
  const signatureBuffer = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payloadB64)
  );
  const signatureB64 = bytesToBase64Url(new Uint8Array(signatureBuffer));

  return `${payloadB64}.${signatureB64}`;
}

/**
 * Verifica assinatura HMAC-SHA256, expiração e allowlist de e-mails.
 * Retorna o payload da sessão se válido, ou null se inválido/expirado/não autorizado.
 */
export async function verifySessionToken(token, secret, options = {}) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  if (typeof secret !== "string" || secret.length < 16) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, signatureB64] = parts;
  if (!payloadB64 || !signatureB64) return null;

  try {
    const signatureBytes = base64UrlToBytes(signatureB64);
    const key = await importHmacKey(secret, ["verify"]);
    const isValid = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      signatureBytes,
      encoder.encode(payloadB64)
    );

    if (!isValid) return null;

    const payloadJson = decoder.decode(base64UrlToBytes(payloadB64));
    const payload = JSON.parse(payloadJson);

    if (!payload || typeof payload !== "object") return null;
    if (typeof payload.email !== "string" || typeof payload.exp !== "number") return null;

    const nowSeconds =
      typeof options.nowSeconds === "number"
        ? Math.floor(options.nowSeconds)
        : Math.floor(Date.now() / 1000);

    if (payload.exp <= nowSeconds) return null;

    if (options.allowedEmails !== undefined) {
      if (!isEmailAllowed(payload.email, options.allowedEmails)) {
        return null;
      }
    }

    return {
      email: payload.email.trim().toLowerCase(),
      name: String(payload.name || payload.email.split("@")[0] || "Fundador"),
      picture: typeof payload.picture === "string" ? payload.picture : "",
      iat: payload.iat,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export function generateOAuthState() {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

/**
 * Comparação em tempo constante usando digest SHA-256 via Web Crypto API.
 */
export async function timingSafeEqualStrings(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const [hashA, hashB] = await Promise.all([
    globalThis.crypto.subtle.digest("SHA-256", encoder.encode(a)),
    globalThis.crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export function buildGoogleAuthUrl({ clientId, redirectUri, state }) {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

export function getSessionCookieOptions({
  isProduction = false,
  maxAge = SESSION_TTL_SECONDS,
} = {}) {
  return {
    httpOnly: true,
    secure: Boolean(isProduction),
    sameSite: "lax",
    path: "/",
    maxAge,
  };
}

export function isSecureRequest(request) {
  try {
    const forwardedProto = request.headers.get("x-forwarded-proto");
    if (forwardedProto) {
      return forwardedProto.split(",")[0].trim() === "https";
    }
    return new URL(request.url).protocol === "https:";
  } catch {
    return process.env.NODE_ENV === "production";
  }
}

export function getRequestOrigin(request) {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedHost) {
    const proto = (forwardedProto || "https").split(",")[0].trim();
    const host = forwardedHost.split(",")[0].trim();
    return `${proto}://${host}`;
  }
  return new URL(request.url).origin;
}
