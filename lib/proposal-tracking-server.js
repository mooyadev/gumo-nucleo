import { headers } from "next/headers";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getUser } from "@/lib/auth";
import { getSafeCloudflareEnv } from "@/lib/cloudflare-env";
import { notifyMobile } from "@/lib/notify-mobile";
import {
  buildProposalViewNotification,
  hashClientIp,
  isBotUserAgent,
  isPrefetchRequest,
  readClientIp,
  recordProposalView,
} from "@/lib/proposal-views";

/** Executa em segundo plano no Worker (ctx.waitUntil); fora dele, dispara sem aguardar. */
async function runInBackground(promise) {
  const safe = Promise.resolve(promise).catch((error) => {
    console.warn("[gumo-nucleo] push de visualização de proposta falhou:", error?.message || error);
  });
  try {
    const ctx = await getCloudflareContext({ async: true });
    if (typeof ctx?.ctx?.waitUntil === "function") {
      ctx.ctx.waitUntil(safe);
      return;
    }
  } catch {
    // dev local sem contexto Cloudflare
  }
  void safe;
}

/**
 * Registra a abertura do link público de uma proposta e avisa o fundador via ntfy.
 *
 * Nunca lança: falha de rastreamento não pode derrubar a página do prospect.
 * Ignora rascunhos, bots/previews, prefetch e o fundador autenticado (sessão válida).
 */
export async function trackPublicProposalView(db, proposal) {
  try {
    if (!db || !proposal?.id || proposal.status === "draft") return { counted: false };

    const requestHeaders = await headers();
    if (isPrefetchRequest(requestHeaders)) return { counted: false, reason: "prefetch" };
    if (isBotUserAgent(requestHeaders.get("user-agent"))) return { counted: false, reason: "bot" };

    const user = await getUser().catch(() => null);
    if (user) return { counted: false, reason: "admin" };

    const env = await getSafeCloudflareEnv();
    const salt = env?.SESSION_SECRET || process.env?.SESSION_SECRET || "";
    const ipHash = await hashClientIp(readClientIp(requestHeaders), salt);

    const result = await recordProposalView(db, proposal.id, { ipHash });
    if (result.counted) {
      await runInBackground(
        notifyMobile(env, buildProposalViewNotification(proposal, result.viewCount))
      );
    }
    return result;
  } catch (error) {
    console.warn("[gumo-nucleo] rastreamento de proposta falhou:", error?.message || error);
    return { counted: false, reason: "error" };
  }
}
