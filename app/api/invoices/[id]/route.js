import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import {
  computeClientsFinanceKpis,
  deleteInvoice,
  listClients,
  listInvoices,
  listProposals,
  updateInvoice,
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
    const invoice = await updateInvoice(db, id, body);
    if (!invoice) {
      return NextResponse.json({ error: "Cobrança não encontrada." }, { status: 404 });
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
    return NextResponse.json({ invoice, kpis });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao atualizar cobrança." },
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
  try {
    const deleted = await deleteInvoice(db, id);
    if (!deleted) {
      return NextResponse.json({ error: "Cobrança não encontrada." }, { status: 404 });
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
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao excluir cobrança." },
      { status: 400 }
    );
  }
}
