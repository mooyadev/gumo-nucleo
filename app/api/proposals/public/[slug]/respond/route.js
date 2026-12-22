import { NextResponse } from "next/server";
import { getClientsDbContext } from "@/lib/clients-server";
import { getEnvVar, getSafeCloudflareEnv } from "@/lib/cloudflare-env";
import { handlePublicProposalResponse } from "@/lib/proposal-response";
import { runInBackground } from "@/lib/proposal-tracking-server";

export const runtime = "nodejs";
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
  const env = { ...(await getSafeCloudflareEnv()), SESSION_SECRET: await getEnvVar("SESSION_SECRET") };
  const result = await handlePublicProposalResponse({ db, env, slug, request, background: runInBackground });
  return NextResponse.json(result.body, {
    status: result.statusCode,
    headers: { "Cache-Control": "no-store", ...result.headers },
  });
}
