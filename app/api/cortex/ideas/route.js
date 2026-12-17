import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { createIdea, listIdeas } from "@/lib/cortex-engine";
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
    status: searchParams.get("status") || "",
    category: searchParams.get("category") || "",
    q: searchParams.get("q") || "",
  };

  const { ideas, stats } = await listIdeas(db, filters);
  return NextResponse.json({ ideas, stats });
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
    const idea = await createIdea(db, body);
    const { stats } = await listIdeas(db);
    return NextResponse.json({ idea, stats }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao criar ideia." },
      { status: 400 }
    );
  }
}
