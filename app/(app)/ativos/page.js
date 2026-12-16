import { WavePlaceholder } from "@/components/wave-placeholder";

export const metadata = {
  title: "Brand Kit & R2",
};

export default function AtivosPage() {
  return (
    <WavePlaceholder
      wave="Onda 4"
      section="Ativos & Marca"
      title="Brand Kit & R2"
      description="Biblioteca central de marcas SVG, tokens v2.7, press kits e armazenamento de ativos no Cloudflare R2."
      deliverables={[
        {
          title: "Tokens & Paleta v2.7",
          detail: "Cópia em 1 clique de cores oficiais (#09090F, #7C3AED, #06B6D4), tipografia e variações claro/escuro.",
        },
        {
          title: "Download de Logos Oficiais",
          detail: "Pacotes SVG do símbolo 04A Modular Engine, wordmarks de produtos e ícone Gumô IA.",
        },
        {
          title: "Vault Cloudflare R2",
          detail: "Upload, listagem e URLs assinadas de mídias, screenshots e mockups sem custo de egress.",
        },
        {
          title: "Governança de Marca",
          detail: "Checklist visual de consistência entre todos os produtos e landing pages da Gumô.",
        },
      ]}
      architectureNote="Adicionará o binding R2 em wrangler.jsonc mantendo 100% de compatibilidade com Cloudflare Workers Builds."
    />
  );
}
