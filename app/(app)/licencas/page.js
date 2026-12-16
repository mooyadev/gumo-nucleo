import { loadLicensesPageData } from "@/lib/licenses-server";
import { LicensesClient } from "@/components/licenses-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Licenças & API",
};

export default async function LicencasPage() {
  const { licenses, kpis, keyMeta, dbReady, dbError } = await loadLicensesPageData();

  return (
    <LicensesClient
      initialLicenses={licenses}
      initialKpis={kpis}
      initialKeyMeta={keyMeta}
      dbReady={dbReady}
      dbError={dbError}
    />
  );
}
