import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import {
  computeClientsFinanceKpis,
  listClients,
  listInvoices,
  listLicenseSummaries,
  listProposals,
} from "@/lib/clients-engine";
import { getLicensesContext } from "@/lib/licenses-server";
import { provisionClientOneClick } from "@/lib/provisioning-engine";

export const dynamic = "force-dynamic";

export async function POST(request, { params }) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, keyMaterial, dbError } = await getLicensesContext();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado." },
      { status: 503 }
    );
  }

  const { id } = await params;

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  try {
    const result = await provisionClientOneClick(db, id, body, keyMaterial);
    if (!result) {
      return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
    }

    const [clientsRes, invoicesRes, proposalsRes, licenses] = await Promise.all([
      listClients(db),
      listInvoices(db),
      listProposals(db),
      listLicenseSummaries(db),
    ]);

    const kpis = computeClientsFinanceKpis(
      clientsRes.allClients,
      invoicesRes.allInvoices,
      proposalsRes.allProposals
    );

    return NextResponse.json(
      {
        ok: true,
        mode: result.mode,
        client: result.client,
        license: result.license,
        telemetrySnapshot: result.telemetrySnapshot,
        licenses,
        kpis,
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao provisionar cliente." },
      { status: 400 }
    );
  }
}
