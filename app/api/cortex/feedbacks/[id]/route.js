import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { deleteFeedback, listFeedbacks, updateFeedback } from "@/lib/cortex-engine";
import { getOnda5Context } from "@/lib/onda5-server";

export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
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

  const { id } = await params;
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  try {
    const feedback = await updateFeedback(db, id, body);
    if (!feedback) {
      return NextResponse.json({ error: "Feedback não encontrado." }, { status: 404 });
    }
    const { stats } = await listFeedbacks(db);
    return NextResponse.json({ feedback, stats });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao atualizar feedback." },
      { status: 400 }
    );
  }
}

export async function DELETE(_request, { params }) {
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

  const { id } = await params;
  const deleted = await deleteFeedback(db, id);
  if (!deleted) {
    return NextResponse.json({ error: "Feedback não encontrado." }, { status: 404 });
  }

  const { stats } = await listFeedbacks(db);
  return NextResponse.json({ ok: true, id, stats });
}
