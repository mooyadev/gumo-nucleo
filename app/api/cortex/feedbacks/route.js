import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { createFeedback, listFeedbacks } from "@/lib/cortex-engine";
import { getOnda5Context } from "@/lib/onda5-server";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, dbError } = await getOnda5Context();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const filters = {
    product: searchParams.get("product") || "",
    severity: searchParams.get("severity") || "",
    status: searchParams.get("status") || "",
    type: searchParams.get("type") || "",
    q: searchParams.get("q") || "",
  };

  const { feedbacks, stats } = await listFeedbacks(db, filters);
  return NextResponse.json({ feedbacks, stats });
}

export async function POST(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, dbError } = await getOnda5Context();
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
    const feedback = await createFeedback(db, body);
    const { stats } = await listFeedbacks(db);
    return NextResponse.json({ feedback, stats }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao registrar feedback de piloto." },
      { status: 400 }
    );
  }
}
