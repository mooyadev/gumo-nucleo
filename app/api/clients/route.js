import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import {
  computeClientsFinanceKpis,
  createClient,
  listClients,
  listInvoices,
  listLicenseSummaries,
  listProposals,
} from "@/lib/clients-engine";
import { getClientsDbContext } from "@/lib/clients-server";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, dbError } = await getClientsDbContext();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const filters = {
    product: searchParams.get("product") || "",
    status: searchParams.get("status") || "",
    q: searchParams.get("q") || "",
  };

  const [clientsRes, invoicesRes, proposalsRes, licenses] = await Promise.all([
    listClients(db, filters),
    listInvoices(db),
    listProposals(db),
    listLicenseSummaries(db),
  ]);

  const kpis = computeClientsFinanceKpis(
    clientsRes.allClients,
    invoicesRes.allInvoices,
    proposalsRes.allProposals
  );

  return NextResponse.json({
    clients: clientsRes.clients,
    kpis,
    licenses,
  });
}

export async function POST(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, dbError } = await getClientsDbContext();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado." },
      { status: 503 }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  try {
    const client = await createClient(db, body);
    const [clientsRes, invoicesRes, proposalsRes] = await Promise.all([
      listClients(db),
      listInvoices(db),
      listProposals(db),
    ]);
    const kpis = computeClientsFinanceKpis(
      clientsRes.allClients,
      invoicesRes.allInvoices,
      proposalsRes.allProposals
    );
    return NextResponse.json({ client, kpis }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao cadastrar cliente." },
      { status: 400 }
    );
  }
}
