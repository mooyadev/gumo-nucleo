/**
 * Gumô Núcleo — Worker entry (v1.2.0).
 *
 * Envolve o Worker gerado pelo OpenNext (`.open-next/worker.js`) para adicionar o
 * handler `scheduled` do Cron Trigger (a cada 15 min, ver `triggers.crons` em wrangler.jsonc).
 * O fetch continua 100% delegado ao OpenNext; o cron reutiliza a rota interna
 * POST /api/internal/monitor/cron (protegida por NUCLEO_SYNC_TOKEN) in-process,
 * garantindo o mesmo contexto Cloudflare/D1 e as migrations via app_meta.
 */
// @ts-expect-error: gerado por `opennextjs-cloudflare build`
import { default as openNextHandler } from "./.open-next/worker.js";

// Durable Objects exportados pelo OpenNext (mantidos para compatibilidade de cache/queue).
// Atenção: o runtime do Workers só aceita named exports que sejam handlers/classes.
// @ts-expect-error: gerado por `opennextjs-cloudflare build`
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";

const MONITOR_CRON_PATH = "/api/internal/monitor/cron";
const MONITOR_CRON_ORIGIN = "https://nucleo.gumovibetech.com.br";

async function runScheduledMonitor(handler, env, ctx) {
  const token = typeof env?.NUCLEO_SYNC_TOKEN === "string" ? env.NUCLEO_SYNC_TOKEN.trim() : "";
  if (!token) {
    console.warn(
      "[gumo-monitor] NUCLEO_SYNC_TOKEN não configurado: cron de monitoramento ignorado. Configure com `npx wrangler secret put NUCLEO_SYNC_TOKEN`."
    );
    return null;
  }

  const request = new Request(`${MONITOR_CRON_ORIGIN}${MONITOR_CRON_PATH}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "GumoNucleo-Cron/1.2",
    },
    body: "{}",
  });

  const response = await handler.fetch(request, env, ctx);
  if (!response.ok) {
    console.error(`[gumo-monitor] cron respondeu HTTP ${response.status}`);
  }
  return response;
}

export default {
  fetch(request, env, ctx) {
    return openNextHandler.fetch(request, env, ctx);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      runScheduledMonitor(openNextHandler, env, ctx).catch((error) => {
        console.error("[gumo-monitor] falha no cron:", error?.message || error);
      })
    );
  },
};
