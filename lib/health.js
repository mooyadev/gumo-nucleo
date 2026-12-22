import { readFileSync } from "node:fs";

let cachedVersion = "1.5.0";
try {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  if (typeof pkg?.version === "string" && pkg.version.trim()) {
    cachedVersion = pkg.version.trim();
  }
} catch {
  // Em runtime Workers (bundle sem fs), usa a versão sincronizada acima.
}

export const HEALTH_PRODUCT = "gumo-nucleo";
export const HEALTH_DOMAIN = "nucleo.gumovibetech.com.br";
export const HEALTH_VERSION = cachedVersion;

const MAX_HEALTH_BODY_BYTES = 8192;
const DEFAULT_UPTIME_TIMEOUT_MS = 5000;

/**
 * Monta o payload público padrão de GET /api/health (zero dados privados).
 */
export function buildHealthPayload(now = new Date()) {
  const timestamp = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
  return {
    status: "ok",
    product: HEALTH_PRODUCT,
    version: HEALTH_VERSION,
    domain: HEALTH_DOMAIN,
    timestamp,
  };
}

/**
 * Normaliza a versão reportada por um endpoint /api/health para o padrão do catálogo
 * do Núcleo (ex.: "1.5.0" -> "v1.5.0", "v2.8.0" -> "v2.8.0").
 * Retorna null se o valor não for uma versão válida.
 */
export function normalizeReportedVersion(rawVersion) {
  if (typeof rawVersion !== "string") return null;
  const trimmed = rawVersion.trim();
  if (!trimmed || trimmed.length > 24) return null;

  // Aceita semver/tag segura com ou sem prefixo v (ex.: 1.5.0, v1.5.0, 2.8.0-rc.1)
  if (!/^[vV]?\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?$/.test(trimmed)) {
    return null;
  }

  return trimmed.startsWith("v") || trimmed.startsWith("V")
    ? `v${trimmed.slice(1)}`
    : `v${trimmed}`;
}

/**
 * Extrai a versão de um corpo HTTP retornado por health_url.
 * - Quando o corpo é JSON válido com campo string `version`, retorna a versão normalizada.
 * - Quando o corpo é HTML, texto simples ou JSON inválido/sem `version`, retorna null (fallback gracioso).
 */
export function extractVersionFromHealthPayload(rawBody, contentType = "") {
  if (typeof rawBody !== "string") return null;
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  const isJsonHeader = String(contentType || "").toLowerCase().includes("json");
  const looksLikeJsonObject = trimmed.startsWith("{") && trimmed.endsWith("}");
  if (!isJsonHeader && !looksLikeJsonObject) {
    return null;
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return normalizeReportedVersion(parsed.version);
  } catch {
    return null;
  }
}

/**
 * Lê no máximo MAX_HEALTH_BODY_BYTES do stream HTTP e cancela o restante para
 * não bufferizar páginas HTML grandes em memória no Cloudflare Workers.
 */
export async function readBoundedText(response, maxBytes = MAX_HEALTH_BODY_BYTES) {
  if (!response?.body || typeof response.body.getReader !== "function") {
    if (typeof response?.text === "function") {
      const text = await response.text().catch(() => "");
      return text.slice(0, maxBytes);
    }
    return "";
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytesRead = 0;
  let output = "";

  try {
    while (bytesRead < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = maxBytes - bytesRead;
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        output += decoder.decode(slice, { stream: true });
        bytesRead += slice.byteLength;
        if (bytesRead >= maxBytes) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    }
    output += decoder.decode();
  } catch {
    await reader.cancel().catch(() => {});
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignora se o lock já foi liberado
    }
  }

  return output;
}

/**
 * Executa o check de uptime em um produto, medindo HTTP status, latência e
 * extraindo automaticamente `version` quando o endpoint retornar JSON padronizado.
 */
export async function probeProductHealth(
  product,
  { fetchImpl = fetch, timeoutMs = DEFAULT_UPTIME_TIMEOUT_MS, now = () => new Date() } = {}
) {
  const startedAt = Date.now();
  const checkedAt = now().toISOString();

  try {
    const response = await fetchImpl(product.health_url, {
      method: "GET",
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: "application/json, text/plain;q=0.5, */*;q=0.1",
        "User-Agent": "GumoNucleo-UptimeMonitor/1.1",
      },
    });

    const contentType = response.headers?.get?.("content-type") || "";
    let detectedVersion = null;

    if (response.status >= 200 && response.status < 400) {
      const snippet = await readBoundedText(response, MAX_HEALTH_BODY_BYTES);
      detectedVersion = extractVersionFromHealthPayload(snippet, contentType);
    } else if (response.body && typeof response.body.cancel === "function") {
      await response.body.cancel().catch(() => {});
    }

    return {
      id: product.id,
      httpStatus: response.status,
      latencyMs: Math.max(1, Date.now() - startedAt),
      checkedAt,
      version: detectedVersion,
    };
  } catch {
    return {
      id: product.id,
      httpStatus: 0,
      latencyMs: Math.max(1, Date.now() - startedAt),
      checkedAt,
      version: null,
    };
  }
}
