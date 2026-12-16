import { getReadyDb } from "@/lib/db";
import {
  computeClientsFinanceKpis,
  getPixConfig,
  listClients,
  listInvoices,
  listLicenseSummaries,
  listProposals,
} from "@/lib/clients-engine";
import { DEFAULT_PIX_CONFIG } from "@/lib/pix";

export async function getClientsDbContext() {
  try {
    const db = await getReadyDb();
    if (!db) {
      return {
        db: null,
        dbError:
          "Binding D1 (DB) não encontrado neste ambiente. Verifique database_id em wrangler.jsonc.",
      };
    }
    return { db, dbError: null };
  } catch (error) {
    return {
      db: null,
      dbError: error?.message || "Erro ao inicializar banco D1.",
    };
  }
}

export async function loadClientsPageData() {
  const { db, dbError } = await getClientsDbContext();
  if (!db) {
    return {
      dbReady: false,
      dbError,
      clients: [],
      invoices: [],
      proposals: [],
      licenses: [],
      pixConfig: { ...DEFAULT_PIX_CONFIG },
      kpis: computeClientsFinanceKpis([], [], []),
    };
  }

  const [clientsRes, invoicesRes, proposalsRes, licenses, pixConfig] = await Promise.all([
    listClients(db),
    listInvoices(db),
    listProposals(db),
    listLicenseSummaries(db),
    getPixConfig(db),
  ]);

  const kpis = computeClientsFinanceKpis(
    clientsRes.allClients,
    invoicesRes.allInvoices,
    proposalsRes.allProposals
  );

  return {
    dbReady: true,
    dbError: null,
    clients: clientsRes.allClients,
    invoices: invoicesRes.allInvoices,
    proposals: proposalsRes.allProposals,
    licenses,
    pixConfig,
    kpis,
  };
}
