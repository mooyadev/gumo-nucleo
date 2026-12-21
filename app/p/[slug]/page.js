// Atalho curto do link público da proposta: /p/<slug> renderiza o mesmo portal de
// /proposta/<slug> (mesmo rastreamento de abertura e push ntfy).
export const dynamic = "force-dynamic";

export { default, generateMetadata } from "../../proposta/[slug]/page";
