import { loadAtivosPageData } from "@/lib/onda4-server";
import { AssetsClient } from "@/components/assets-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Brand Kit & R2",
};

export default async function AtivosPage() {
  const { assets, stats, r2Configured, dbReady, dbError } = await loadAtivosPageData();

  return (
    <AssetsClient
      initialAssets={assets}
      initialStats={stats}
      r2Configured={r2Configured}
      dbReady={dbReady}
      dbError={dbError}
    />
  );
}
