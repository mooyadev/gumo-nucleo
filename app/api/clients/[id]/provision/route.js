import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getEnvVar } from "@/lib/cloudflare-env";
import {
  computeClientsFinanceKpis,
  listClients,
  listInvoices,
  listLicenseSummaries,
  listProposals,
} from "@/lib/clients-engine";
import { getLicensesContext } from "@/lib/licenses-server";
import {
  DEFAULT_BID_URL,
  DEFAULT_FLOW_URL,
  provisionClientOneClick,
  resolveProvisionToken,
} from "@/lib/provisioning-engine";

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
    // Tokens dedicados (BID_PROVISION_TOKEN / FLOW_PROVISION_TOKEN) são só overrides
    // opcionais: sem eles, vale sempre NUCLEO_SYNC_TOKEN.
    const [nucleoSyncToken, bidProvisionToken, flowProvisionToken, bidUrl, flowUrl] =
      await Promise.all([
        getEnvVar("NUCLEO_SYNC_TOKEN", ""),
        getEnvVar("BID_PROVISION_TOKEN", ""),
        getEnvVar("FLOW_PROVISION_TOKEN", ""),
        getEnvVar("BID_URL", DEFAULT_BID_URL),
        getEnvVar("FLOW_URL", DEFAULT_FLOW_URL),
      ]);
    const tokenEnv = {
      NUCLEO_SYNC_TOKEN: nucleoSyncToken,
      BID_PROVISION_TOKEN: bidProvisionToken,
      FLOW_PROVISION_TOKEN: flowProvisionToken,
    };

    const result = await provisionClientOneClick(db, id, body, keyMaterial, {
      syncToken: resolveProvisionToken(tokenEnv, "bid"),
      flowSyncToken: resolveProvisionToken(tokenEnv, "flow"),
      bidUrl,
      flowUrl,
    });
    if (!result) {
      return NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 });
    }

    if (result.ok === false) {
      return NextResponse.json(
        { error: result.error || "Erro ao provisionar o cliente." },
        { status: result.statusCode || 400 }
      );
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
        bidProvision: result.bidProvision || null,
        flowProvision: result.flowProvision || null,
        licenses,
        kpis,
      },
      { status: result.statusCode || 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao provisionar cliente." },
      { status: 400 }
    );
  }
}
