import { getSafeCloudflareEnv } from "@/lib/cloudflare-env";

const MONITOR_ENV_KEYS = [
  "NTFY_TOPIC_URL",
  "NTFY_TOKEN",
  "RESEND_API_KEY",
  "RESEND_FROM",
  "WIDGET_TOKEN",
  "NUCLEO_SYNC_TOKEN",
  // Telemetria Gumô IA sincronizada pelo cron (opcionais: padrão = domínios oficiais)
  "FLOW_AI_USAGE_URL",
  "BID_AI_USAGE_URL",
];

/**
 * Lê os secrets do monitor (binding do Worker primeiro, depois process.env).
 */
export async function getMonitorEnv() {
  const cfEnv = await getSafeCloudflareEnv();
  const env = {};
  for (const key of MONITOR_ENV_KEYS) {
    const value = cfEnv?.[key] ?? process.env?.[key];
    env[key] = typeof value === "string" ? value.trim() : "";
  }
  return env;
}

export const NO_STORE_HEADERS = { "Cache-Control": "no-store, max-age=0" };
