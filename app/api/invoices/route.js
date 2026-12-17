import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import {
  computeClientsFinanceKpis,
  createInvoice,
  generateMonthlyInvoicesBatch,
  listClients,
  listInvoices,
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
    reference_month: searchParams.get("reference_month") || "",
    status: searchParams.get("status") || "",
    client_id: searchParams.get("client_id") || "",
  };

  const [clientsRes, invoicesRes, proposalsRes] = await Promise.all([
    listClients(db),
    listInvoices(db, filters),
    listProposals(db),
  ]);

  const kpis = computeClientsFinanceKpis(
    clientsRes.allClients,
    invoicesRes.allInvoices,
    proposalsRes.allProposals
  );

  return NextResponse.json({
    invoices: invoicesRes.invoices,
    kpis,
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
    if (body?.action === "generate_monthly_batch") {
      const batch = await generateMonthlyInvoicesBatch(db, body?.reference_month);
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
      return NextResponse.json(
        {
          ...batch,
          invoices: invoicesRes.allInvoices,
          kpis,
        },
        { status: 201 }
      );
    }

    const invoice = await createInvoice(db, body);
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
    return NextResponse.json({ invoice, kpis }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao criar cobrança Pix." },
      { status: 400 }
    );
  }
}
