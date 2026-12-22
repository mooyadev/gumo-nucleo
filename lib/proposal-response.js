/**
 * Resposta do cliente em /proposta/[slug]: limite por IP, gravação, aviso ao fundador e
 * canal de contato exibido na página. Sem aliases "@/" para ser testável em node --test.
 */
import { buildWhatsAppLink, respondToPublicProposal, toPublicResponderName } from "./clients-engine.js";
import { notifyMobile } from "./notify-mobile.js";
import { claimPublicRequest } from "./public-rate-limit.js";

const SUPPORT_EMAIL = "suporte@gumovibetech.com.br";

/** Botão de contato: WhatsApp comercial (COMMERCIAL_WHATSAPP) ou, sem número válido, e-mail. */
export function buildProposalContact(proposal, commercialWhatsapp) {
  const text = `Olá equipe Gumô Vibe Tech! Estou analisando a proposta "${proposal.title}" (${proposal.client_name}).`;
  if (String(commercialWhatsapp || "").replace(/\D/g, "").length >= 10) {
    return { channel: "whatsapp", label: "Falar no WhatsApp", href: buildWhatsAppLink(commercialWhatsapp, text) };
  }
  const query = `subject=${encodeURIComponent(`Proposta: ${proposal.title}`)}&body=${encodeURIComponent(text)}`;
  return { channel: "email", label: "Falar por e-mail", href: `mailto:${SUPPORT_EMAIL}?${query}` };
}

/** Push do aceite/recusa. Leva o nome de quem respondeu, nunca o e-mail. */
export function buildProposalResponseNotification(proposal) {
  const accepted = proposal.status === "accepted";
  const responder = toPublicResponderName(proposal.accepted_by);
  return {
    title: accepted ? "Proposta aceita" : "Proposta recusada",
    message:
      `${proposal.client_name} ${accepted ? "aceitou" : "recusou"} sua proposta comercial` +
      (responder ? ` (por ${responder})` : "") +
      `\n${proposal.title}`,
    priority: "high",
    tags: [accepted ? "white_check_mark" : "x"],
  };
}

/** → { statusCode, body, headers? }. `background` recebe a promessa do push (ctx.waitUntil). */
export async function handlePublicProposalResponse({
  db,
  env,
  slug,
  request,
  background,
  nowMs = Date.now(),
  fetchImpl = globalThis.fetch,
}) {
  const limit = await claimPublicRequest(db, "proposal_respond", {
    headers: request.headers,
    salt: env?.SESSION_SECRET || "",
    nowMs,
  });
  if (!limit.allowed) {
    return {
      statusCode: 429,
      body: { error: "Muitas tentativas. Aguarde alguns minutos e tente de novo.", code: "RATE_LIMITED" },
      headers: { "Retry-After": String(limit.retryAfterSeconds) },
    };
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return { statusCode: 400, body: { error: "Payload JSON inválido." } };
  }

  const result = await respondToPublicProposal(db, slug, body, { nowIso: new Date(nowMs).toISOString() });
  if (result.statusCode === 200) {
    // notifyMobile nunca lança: falha do push não afeta a resposta do cliente.
    background(notifyMobile(env, buildProposalResponseNotification(result.body.proposal), { fetchImpl }));
  }
  return result;
}
