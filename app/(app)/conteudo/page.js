import { loadConteudoPageData } from "@/lib/onda4-server";
import { ContentClient } from "@/components/content-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Estúdio de Conteúdo",
};

export default async function ConteudoPage() {
  const { items, counts, dbReady, dbError } = await loadConteudoPageData();

  return (
    <ContentClient
      initialItems={items}
      initialCounts={counts}
      dbReady={dbReady}
      dbError={dbError}
    />
  );
}
