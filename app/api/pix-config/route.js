import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getPixConfig, savePixConfig } from "@/lib/clients-engine";
import { getClientsDbContext } from "@/lib/clients-server";

export const dynamic = "force-dynamic";

export async function GET() {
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

  const pixConfig = await getPixConfig(db);
  return NextResponse.json({ pixConfig });
}

export async function PUT(request) {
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

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  try {
    const pixConfig = await savePixConfig(db, body);
    return NextResponse.json({ pixConfig });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao salvar configuração Pix." },
      { status: 400 }
    );
  }
}
