import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { deletePricingScenario, updatePricingScenario } from "@/lib/cortex-engine";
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
    const scenario = await updatePricingScenario(db, id, body);
    if (!scenario) {
      return NextResponse.json({ error: "Cenário de precificação não encontrado." }, { status: 404 });
    }
    return NextResponse.json({ scenario });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao atualizar cenário de precificação." },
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
  const deleted = await deletePricingScenario(db, id);
  if (!deleted) {
    return NextResponse.json({ error: "Cenário de precificação não encontrado." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, id });
}
