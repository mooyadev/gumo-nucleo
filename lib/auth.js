import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSafeCloudflareEnv } from "@/lib/cloudflare-env";
import {
  DEFAULT_ALLOWED_EMAIL,
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  buildGoogleAuthUrl,
  generateOAuthState,
  getRequestOrigin,
  getSessionCookieOptions,
  isEmailAllowed,
  isSecureRequest,
  parseAllowedEmails,
  signSessionToken,
  timingSafeEqualStrings,
  verifySessionToken,
} from "@/lib/auth-core";

export {
  DEFAULT_ALLOWED_EMAIL,
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  buildGoogleAuthUrl,
  generateOAuthState,
  getRequestOrigin,
  getSessionCookieOptions,
  isEmailAllowed,
  isSecureRequest,
  parseAllowedEmails,
  signSessionToken,
  timingSafeEqualStrings,
  verifySessionToken,
};

export async function getAuthConfig() {
  const cfEnv = await getSafeCloudflareEnv();
  const read = (key) => {
    const val = cfEnv?.[key] ?? process.env?.[key];
    return typeof val === "string" ? val.trim() : "";
  };

  const allowedEmailsRaw = read("ALLOWED_EMAILS") || DEFAULT_ALLOWED_EMAIL;

  return {
    googleClientId: read("GOOGLE_CLIENT_ID"),
    googleClientSecret: read("GOOGLE_CLIENT_SECRET"),
    sessionSecret: read("SESSION_SECRET"),
    allowedEmailsRaw,
    allowedEmails: parseAllowedEmails(allowedEmailsRaw),
    geminiApiKey: read("GEMINI_API_KEY"),
  };
}

/**
 * Lê e verifica o usuário autenticado a partir do cookie HttpOnly assinado.
 * Deduplicado por requisição com React.cache().
 */
export const getUser = cache(async () => {
  const [cookieStore, config] = await Promise.all([cookies(), getAuthConfig()]);
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!token || !config.sessionSecret) {
    return null;
  }

  return verifySessionToken(token, config.sessionSecret, {
    allowedEmails: config.allowedEmailsRaw,
  });
});

/**
 * Garante autenticação em páginas/layouts protegidos; redireciona para /login caso ausente.
 */
export async function requireUser() {
  const user = await getUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}
