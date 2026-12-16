import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Obtém o contexto Cloudflare Workers de forma segura em SSR, Route Handlers e dev local.
 */
export async function getSafeCloudflareEnv() {
  try {
    const ctx = await getCloudflareContext({ async: true });
    return ctx?.env || {};
  } catch {
    return {};
  }
}

/**
 * Lê uma variável/secret verificando primeiro o binding env do Worker e depois process.env.
 */
export async function getEnvVar(name, fallback = "") {
  const cfEnv = await getSafeCloudflareEnv();
  const value = cfEnv?.[name] ?? process.env?.[name];
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  return fallback;
}
