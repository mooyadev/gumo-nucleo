import { NextResponse } from "next/server";
import { getProposalBySlug, toPublicProposalView } from "@/lib/clients-engine";
import { getClientsDbContext } from "@/lib/clients-server";

export const dynamic = "force-dynamic";

// Rota pública para o portal /proposta/[slug] — não exige sessão Google.
export async function GET(_request, { params }) {
  const { db, dbError } = await getClientsDbContext();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Serviço indisponível no momento." },
      { status: 503 }
    );
  }

  const { slug } = await params;
  const proposal = await getProposalBySlug(db, slug);
  if (!proposal || proposal.status === "draft") {
    return NextResponse.json({ error: "Proposta não encontrada." }, { status: 404 });
  }

  return NextResponse.json(
    { proposal: toPublicProposalView(proposal) },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
