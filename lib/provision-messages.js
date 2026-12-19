/**
 * Mensagens de sucesso do provisionamento 1-clique no Gumô Flow, a partir do
 * `flowProvision` devolvido por provisionClientOnFlow. Puro (sem I/O) para ser
 * usado pela tela de /clientes e coberto por testes.
 *
 * Flags lidas da resposta de `POST /api/internal/provision-tenant` do Flow:
 * - alreadyExisted: a empresa já existia e foi só vinculada.
 * - ownerExisted: o e-mail do responsável já tinha conta no Flow.
 * - companyAccessEmailSent: a nova empresa entrou na conta existente e o aviso foi por e-mail.
 * - inviteEmailSent: convite de primeiro acesso enviado (conta nova).
 */
export function describeFlowProvision(flow = {}) {
  const tenant = `Empresa "${flow.tenantName || ""}" (#${flow.companyId})`;
  const owner = flow.ownerEmail || "o responsável";

  let base;
  if (flow.alreadyExisted) {
    base = `${tenant} já existia no Gumô Flow e foi vinculada sem duplicação.`;
  } else if (flow.companyAccessEmailSent || flow.ownerExisted) {
    base = `${tenant} criada no Gumô Flow e adicionada à conta existente de ${owner}.`;
  } else {
    base = `${tenant} criada no Gumô Flow.`;
  }

  let email;
  if (flow.companyAccessEmailSent) {
    email = ` Aviso de acesso à nova empresa enviado por e-mail para ${owner}.`;
  } else if (flow.inviteEmailSent) {
    email = ` Convite enviado para ${owner}.`;
  } else if (flow.ownerExisted) {
    email = ` ${owner} já tem conta no Flow: a empresa aparece no próximo login (aviso por e-mail não enviado).`;
  } else {
    email = " Convite não enviado (já tinha senha, convite pendente ou Resend não configurado).";
  }

  const quota = flow.aiMonthlyLimit ? ` Cota Gumô IA: ${flow.aiMonthlyLimit} msgs/mês.` : "";
  return `${base}${quota}${email}`;
}

/** Título curto do bloco de resultado no modal de provisionamento. */
export function flowProvisionHeading(flow = {}) {
  if (flow.alreadyExisted) return "Empresa já existente no Gumô Flow:";
  if (flow.companyAccessEmailSent || flow.ownerExisted) {
    return "Nova empresa adicionada à conta existente no Gumô Flow:";
  }
  return "Empresa criada no Gumô Flow:";
}
