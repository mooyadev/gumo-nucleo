import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { createContent, listContent } from "@/lib/content-engine";
import { getOnda4Context } from "@/lib/onda4-server";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, dbError } = await getOnda4Context();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const filters = {
    product: searchParams.get("product") || "",
    channel: searchParams.get("channel") || "",
    status: searchParams.get("status") || "",
    q: searchParams.get("q") || "",
  };

  const { items, counts } = await listContent(db, filters);
  return NextResponse.json({ items, counts });
}

export async function POST(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, dbError } = await getOnda4Context();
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
    const item = await createContent(db, body);
    const { counts } = await listContent(db);
    return NextResponse.json({ item, counts }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao criar pauta de conteúdo." },
      { status: 400 }
    );
  }
}
