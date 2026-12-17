import { isSafeHttpsUrl } from "./metrics.js";

/**
 * Disparo de notificações para o celular do fundador (ntfy) + e-mail crítico (Resend).
 * Todas as funções falham graciosamente: nunca lançam exceção e retornam { ok, configured, error }.
 */

export const NUCLEO_CLICK_URL = "https://nucleo.gumovibetech.com.br";
export const ALERT_EMAIL_TO = "gustavo@gumovibetech.com.br";
export const DEFAULT_RESEND_FROM = "Gumô Núcleo <alertas@gumovibetech.com.br>";
export const RESEND_API_URL = "https://api.resend.com/emails";

const NTFY_PRIORITIES = new Set(["1", "2", "3", "4", "5", "min", "low", "default", "high", "urgent", "max"]);
const NOTIFY_TIMEOUT_MS = 8000;

function readEnvString(env, key) {
  const value = env?.[key];
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Headers HTTP só aceitam ByteString (latin-1). Para títulos com emoji/acentos,
 * usa encoded-word RFC 2047 (`=?UTF-8?B?...?=`), decodificado nativamente pelo ntfy.
 */
export function encodeHeaderValue(value) {
  const text = String(value ?? "").replace(/[\r\n]+/g, " ").trim();
  if (/^[\x20-\x7E]*$/.test(text)) return text;
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export function isNtfyConfigured(env) {
  return isSafeHttpsUrl(readEnvString(env, "NTFY_TOPIC_URL"));
}

export function isResendConfigured(env) {
  return Boolean(readEnvString(env, "RESEND_API_KEY"));
}

/**
 * Monta a requisição ntfy (separada para facilitar testes do payload).
 */
export function buildNtfyRequest(env, { title, message, priority = "default", tags = [] } = {}) {
  const topicUrl = readEnvString(env, "NTFY_TOPIC_URL");
  const token = readEnvString(env, "NTFY_TOKEN");
  const normalizedPriority = NTFY_PRIORITIES.has(String(priority)) ? String(priority) : "default";
  const tagList = (Array.isArray(tags) ? tags : [tags])
    .map((t) => String(t || "").trim())
    .filter((t) => /^[A-Za-z0-9_+-]{1,40}$/.test(t));

  const headers = {
    Title: encodeHeaderValue(title || "Gumô Núcleo"),
    Priority: normalizedPriority,
    Click: NUCLEO_CLICK_URL,
    ...(tagList.length ? { Tags: tagList.join(",") } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  return {
    url: topicUrl,
    init: {
      method: "POST",
      headers,
      body: String(message || ""),
    },
  };
}

/**
 * Envia push via ntfy. Sem NTFY_TOPIC_URL retorna aviso claro (configured: false).
 */
export async function sendNtfy(env, notification, { fetchImpl = globalThis.fetch } = {}) {
  if (!isNtfyConfigured(env)) {
    return {
      ok: false,
      configured: false,
      channel: "ntfy",
      error:
        "NTFY_TOPIC_URL não configurado (ou não é HTTPS). Configure com `npx wrangler secret put NTFY_TOPIC_URL` (ex.: https://ntfy.sh/seu-topico-secreto).",
    };
  }

  const { url, init } = buildNtfyRequest(env, notification);
  try {
    const response = await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
    });
    if (response?.body && typeof response.body.cancel === "function") {
      await response.body.cancel().catch(() => {});
    }
    const ok = response.status >= 200 && response.status < 300;
    return {
      ok,
      configured: true,
      channel: "ntfy",
      status: response.status,
      ...(ok ? {} : { error: `ntfy respondeu HTTP ${response.status}.` }),
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      channel: "ntfy",
      error: `Falha de rede ao enviar ntfy: ${error?.message || "erro desconhecido"}`,
    };
  }
}

/**
 * Envia e-mail crítico via Resend (somente se RESEND_API_KEY estiver configurada).
 */
export async function sendCriticalEmail(env, { subject, text } = {}, { fetchImpl = globalThis.fetch } = {}) {
  const apiKey = readEnvString(env, "RESEND_API_KEY");
  if (!apiKey) {
    return { ok: false, configured: false, channel: "email", error: "RESEND_API_KEY não configurada." };
  }

  const from = readEnvString(env, "RESEND_FROM") || DEFAULT_RESEND_FROM;
  try {
    const response = await fetchImpl(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [ALERT_EMAIL_TO],
        subject: String(subject || "Alerta Gumô Núcleo").slice(0, 200),
        text: String(text || ""),
      }),
      signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
    });
    if (response?.body && typeof response.body.cancel === "function") {
      await response.body.cancel().catch(() => {});
    }
    const ok = response.status >= 200 && response.status < 300;
    return {
      ok,
      configured: true,
      channel: "email",
      status: response.status,
      ...(ok ? {} : { error: `Resend respondeu HTTP ${response.status}.` }),
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      channel: "email",
      error: `Falha de rede ao enviar e-mail: ${error?.message || "erro desconhecido"}`,
    };
  }
}

/**
 * Despacha uma notificação para o celular e, se `critical`, também por e-mail.
 */
export async function notifyMobile(env, notification, { fetchImpl = globalThis.fetch } = {}) {
  const tasks = [sendNtfy(env, notification, { fetchImpl })];
  if (notification?.critical) {
    tasks.push(
      sendCriticalEmail(
        env,
        { subject: notification.title, text: notification.message },
        { fetchImpl }
      )
    );
  }
  const [ntfy, email = null] = await Promise.all(tasks);
  return { ok: ntfy.ok || Boolean(email?.ok), ntfy, email };
}
