import { loadOperationalData } from "@/lib/db";
import { CockpitClient } from "@/components/cockpit-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Cockpit",
};

export default async function CockpitPage() {
  const { products, infraCosts, mrrCents, activeClientsCount, dbReady, dbError, pilotHealth } =
    await loadOperationalData();

  return (
    <CockpitClient
      initialProducts={products}
      initialInfraCosts={infraCosts}
      initialMrrCents={mrrCents}
      activeClientsCount={activeClientsCount}
      dbReady={dbReady}
      dbError={dbError}
      pilotHealth={pilotHealth}
    />
  );
}
