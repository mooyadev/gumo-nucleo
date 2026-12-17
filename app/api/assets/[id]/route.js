import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import {
  AssetEngineError,
  deleteAsset,
  listAssets,
  updateAssetMeta,
} from "@/lib/assets-engine";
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
    const asset = await updateAssetMeta(db, id, body);
    if (!asset) {
      return NextResponse.json({ error: "Ativo não encontrado." }, { status: 404 });
    }
    const { stats } = await listAssets(db);
    return NextResponse.json({ asset, stats });
  } catch (error) {
    const status = error instanceof AssetEngineError ? error.statusCode : 400;
    return NextResponse.json(
      { error: error?.message || "Erro ao atualizar metadados do ativo." },
      { status }
    );
  }
}

export async function DELETE(_request, { params }) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, bucket, dbError } = await getOnda4Context();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado." },
      { status: 503 }
    );
  }

  const { id } = await params;
  const result = await deleteAsset(db, bucket, id);
  if (!result.deleted) {
    return NextResponse.json({ error: "Ativo não encontrado." }, { status: 404 });
  }

  const { stats } = await listAssets(db);
  return NextResponse.json({ ok: true, id, stats });
}
