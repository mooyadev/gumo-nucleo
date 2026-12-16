import { loadClientsPageData } from "@/lib/clients-server";
import { ClientsClient } from "@/components/clients-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Clientes & MRR",
};

export default async function ClientesPage() {
  const { clients, invoices, proposals, licenses, pixConfig, kpis, dbReady, dbError } =
    await loadClientsPageData();

  return (
    <ClientsClient
      initialClients={clients}
      initialInvoices={invoices}
      initialProposals={proposals}
      initialLicenses={licenses}
      initialPixConfig={pixConfig}
      initialKpis={kpis}
      dbReady={dbReady}
      dbError={dbError}
    />
  );
}
