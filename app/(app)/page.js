import { loadOperationalData } from "@/lib/db";
import { CockpitClient } from "@/components/cockpit-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Cockpit",
};

export default async function CockpitPage() {
  const { products, infraCosts, dbReady, dbError } = await loadOperationalData();

  return (
    <CockpitClient
      initialProducts={products}
      initialInfraCosts={infraCosts}
      dbReady={dbReady}
      dbError={dbError}
    />
  );
}
