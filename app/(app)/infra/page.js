import { getReadyDb, loadOperationalData } from "@/lib/db";
import {
  buildGovernanceMatrix,
  getCurrentMonthKey,
  listAiTelemetrySnapshots,
  listRegistrySyncs,
  summarizeAiTelemetry,
} from "@/lib/governance-engine";
import { InfraManager } from "@/components/infra-manager";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Playbooks & Infra",
};

export default async function InfraPage() {
  const { products, infraCosts, dbReady, dbError } = await loadOperationalData();
  const monthKey = getCurrentMonthKey();

  let registrySyncs = [];
  let aiSnapshots = [];

  if (dbReady) {
    try {
      const db = await getReadyDb();
      if (db) {
        [registrySyncs, aiSnapshots] = await Promise.all([
          listRegistrySyncs(db),
          listAiTelemetrySnapshots(db, { monthKey }),
        ]);
      }
    } catch {
      // mantém fallback vazio seguro
    }
  }

  const initialGovernance = buildGovernanceMatrix(products, registrySyncs);
  const initialAiTelemetry = summarizeAiTelemetry(aiSnapshots, monthKey);

  return (
    <InfraManager
      initialProducts={products}
      initialInfraCosts={infraCosts}
      initialGovernance={initialGovernance}
      initialAiTelemetry={initialAiTelemetry}
      dbReady={dbReady}
      dbError={dbError}
    />
  );
}
