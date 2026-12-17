import { NextResponse } from "next/server";
import { respondToPublicProposal } from "@/lib/clients-engine";
import { getClientsDbContext } from "@/lib/clients-server";

export const dynamic = "force-dynamic";

// Rota pública para aceite ou recusa de proposta em /proposta/[slug] — sem sessão Google.
export async function POST(request, { params }) {
  const { db, dbError } = await getClientsDbContext();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Serviço indisponível no momento." },
      { status: 503 }
    );
  }

  const { slug } = await params;
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  const result = await respondToPublicProposal(db, slug, body);
  return NextResponse.json(result.body, {
    status: result.statusCode,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
