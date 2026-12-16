import { WavePlaceholder } from "@/components/wave-placeholder";

export const metadata = {
  title: "Clientes & MRR",
};

export default function ClientesPage() {
  return (
    <WavePlaceholder
      wave="Onda 3"
      section="Comando"
      title="Clientes & MRR"
      description="Gestão de assinantes, planos recorrentes, histórico de pagamentos e alimentação automática do KPI de MRR Ativo no Cockpit."
      deliverables={[
        {
          title: "Carteira de Clientes",
          detail: "Cadastro unificado de clientes, planos por produto, status de assinatura e histórico de renovação.",
        },
        {
          title: "Cálculo Real de MRR & ARR",
          detail: "Alimentação direta dos KPIs MRR Ativo e Lucro Líquido Real (MRR − Infra) na tela inicial.",
        },
        {
          title: "Integração de Pagamentos",
          detail: "Recebimento de webhooks de cobrança com atualização idempotente no D1.",
        },
        {
          title: "Radar de Churn & Inadimplência",
          detail: "Alertas proativos de assinaturas vencendo ou com falha de renovação.",
        },
      ]}
      architectureNote="As funções puras de lucro líquido em lib/metrics.js já estão prontas para receber o mrrCents real da Onda 3."
    />
  );
}
