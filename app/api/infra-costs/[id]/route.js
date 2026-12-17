import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { deleteInfraCost, getReadyDb, updateInfraCost } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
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

  const { id } = await params;
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  try {
    const updated = await updateInfraCost(db, id, body);
    if (!updated) {
      return NextResponse.json({ error: "Custo de infra não encontrado." }, { status: 404 });
    }
    return NextResponse.json({ infraCost: updated });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao atualizar custo de infra." },
      { status: 400 }
    );
  }
}

export async function DELETE(_request, { params }) {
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

  const { id } = await params;
  const deleted = await deleteInfraCost(db, id);
  if (!deleted) {
    return NextResponse.json({ error: "Custo de infra não encontrado." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, id });
}
