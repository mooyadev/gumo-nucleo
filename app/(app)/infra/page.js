import { loadOperationalData } from "@/lib/db";
import { InfraManager } from "@/components/infra-manager";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Playbooks & Infra",
};

export default async function InfraPage() {
  const { products, infraCosts, dbReady, dbError } = await loadOperationalData();

  return (
    <InfraManager
      initialProducts={products}
      initialInfraCosts={infraCosts}
      dbReady={dbReady}
      dbError={dbError}
    />
  );
}
