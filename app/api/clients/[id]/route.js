import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import {
  computeClientsFinanceKpis,
  deleteClient,
  listClients,
  listInvoices,
  listProposals,
  updateClient,
} from "@/lib/clients-engine";
import { getClientsDbContext } from "@/lib/clients-server";

export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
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

  const { id } = await params;
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  try {
    const client = await updateClient(db, id, body);
    if (!client) {
      return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
    }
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
    return NextResponse.json({ client, kpis });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao atualizar cliente." },
      { status: 400 }
    );
  }
}

export async function DELETE(_request, { params }) {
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

  const { id } = await params;
  const deleted = await deleteClient(db, id);
  if (!deleted) {
    return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
  }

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

  return NextResponse.json({ ok: true, id, kpis });
}
