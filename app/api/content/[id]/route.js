import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { deleteContent, listContent, updateContent } from "@/lib/content-engine";
import { getOnda4Context } from "@/lib/onda4-server";

export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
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

  const { id } = await params;
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  try {
    const item = await updateContent(db, id, body);
    if (!item) {
      return NextResponse.json({ error: "Pauta não encontrada." }, { status: 404 });
    }
    const { counts } = await listContent(db);
    return NextResponse.json({ item, counts });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao atualizar pauta." },
      { status: 400 }
    );
  }
}

export async function DELETE(_request, { params }) {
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

  const { id } = await params;
  const deleted = await deleteContent(db, id);
  if (!deleted) {
    return NextResponse.json({ error: "Pauta não encontrada." }, { status: 404 });
  }

  const { counts } = await listContent(db);
  return NextResponse.json({ ok: true, id, counts });
}
