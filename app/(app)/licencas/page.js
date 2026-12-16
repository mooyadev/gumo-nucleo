import { WavePlaceholder } from "@/components/wave-placeholder";

export const metadata = {
  title: "Licenças & API",
};

export default function LicencasPage() {
  return (
    <WavePlaceholder
      wave="Onda 2"
      section="Comando"
      title="Licenças & API"
      description="Emissão, revogação e auditoria de chaves de licença e tokens de integração dos produtos Gumô."
      deliverables={[
        {
          title: "Emissão e Revogação de Chaves",
          detail: "Geração de chaves assinadas por produto (Gumô Flow, Lances, Radar) com expiração e revogação instantânea no D1.",
        },
        {
          title: "Endpoint de Validação Edge",
          detail: "Verificação de licença de baixa latência para os Workers satélites validarem planos ativos.",
        },
        {
          title: "Quotas e Logs de Uso",
          detail: "Histórico de validações, IPs/origens e alertas de abuso por chave.",
        },
        {
          title: "Webhooks de Ativação",
          detail: "Disparo assinado para provisionar ou suspender acesso automaticamente nos produtos.",
        },
      ]}
      architectureNote="Reutilizará o mesmo binding D1 (DB) com migração automática user_version = 2 e helpers criptográficos Web Crypto da Onda 1."
    />
  );
}
