import { WavePlaceholder } from "@/components/wave-placeholder";

export const metadata = {
  title: "Conteúdo",
};

export default function ConteudoPage() {
  return (
    <WavePlaceholder
      wave="Onda 4"
      section="Ativos & Marca"
      title="Conteúdo"
      description="Pipeline editorial interno da Gumô Vibe Tech — pautas, roteiros de lançamento, changelogs e distribuição."
      deliverables={[
        {
          title: "Pipeline Editorial",
          detail: "Fluxo de ideias, rascunhos, revisão e publicações por canal (LinkedIn, X, YouTube, site).",
        },
        {
          title: "Changelogs de Produto",
          detail: "Notas de versão vinculadas diretamente aos produtos cadastrados no catálogo D1.",
        },
        {
          title: "Assistência Gumô IA",
          detail: "Rascunhos contextuais com tom de voz da Gumô Vibe Tech via drawer lateral.",
        },
        {
          title: "Calendário de Lançamentos",
          detail: "Sincronização entre releases de produtos e campanhas de comunicação.",
        },
      ]}
      architectureNote="Compartilhará ativos de mídia armazenados no R2 com o módulo Brand Kit & R2 na Onda 4."
    />
  );
}
