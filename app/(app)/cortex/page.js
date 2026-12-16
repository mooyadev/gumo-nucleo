import { WavePlaceholder } from "@/components/wave-placeholder";

export const metadata = {
  title: "Córtex & Pilotos",
};

export default function CortexPage() {
  return (
    <WavePlaceholder
      wave="Onda 5"
      section="Inteligência & Fábrica"
      title="Córtex & Pilotos"
      description="Orquestração de agentes internos, experimentos piloto, telemetria de prompts e automações da fábrica de software."
      deliverables={[
        {
          title: "Registro de Agentes & Pilotos",
          detail: "Status, objetivos, prompts versionados e critérios de promoção de cada piloto da Gumô.",
        },
        {
          title: "Memória Operacional (Córtex)",
          detail: "Base estruturada de decisões técnicas, padrões de arquitetura e aprendizados reutilizáveis.",
        },
        {
          title: "Telemetria de Custos IA",
          detail: "Acompanhamento de consumo por modelo/fornecedor cruzado com o KPI de infra.",
        },
        {
          title: "Rotinas Autônomas",
          detail: "Gatilhos periódicos de auditoria de uptime, custos e relatórios executivos.",
        },
      ]}
      architectureNote="Expande a fundação do drawer Gumô IA e conecta telemetria de agentes diretamente ao Cockpit."
    />
  );
}
