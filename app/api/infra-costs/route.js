import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { createInfraCost, getReadyDb, listInfraCosts } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const db = await getReadyDb();
  if (!db) {
    return NextResponse.json(
      { error: "Binding D1 (DB) não configurado neste ambiente." },
      { status: 503 }
    );
  }

  const infraCosts = await listInfraCosts(db);
  return NextResponse.json({ infraCosts });
}

export async function POST(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const db = await getReadyDb();
  if (!db) {
    return NextResponse.json(
      { error: "Binding D1 (DB) não configurado neste ambiente." },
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
    const infraCost = await createInfraCost(db, body);
    return NextResponse.json({ infraCost }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao criar custo de infra." },
      { status: 400 }
    );
  }
}
