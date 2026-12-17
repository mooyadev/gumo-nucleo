import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { AssetEngineError, listAssets, uploadAsset } from "@/lib/assets-engine";
import { getOnda4Context } from "@/lib/onda4-server";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, r2Configured, dbError } = await getOnda4Context();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado.", r2Configured },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const filters = {
    product: searchParams.get("product") || "",
    category: searchParams.get("category") || "",
    q: searchParams.get("q") || "",
  };

  const { assets, stats } = await listAssets(db, filters);
  return NextResponse.json({
    assets,
    stats,
    r2Configured,
  });
}

export async function POST(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, bucket, r2Configured, dbError } = await getOnda4Context();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado.", r2Configured },
      { status: 503 }
    );
  }

  if (!r2Configured) {
    return NextResponse.json(
      {
        code: "R2_NOT_CONFIGURED",
        error:
          "Cloudflare R2 (ASSETS_BUCKET) ainda não está vinculado. Associe o bucket R2 em Workers & Pages → Configurações → Associações na Cloudflare.",
      },
      { status: 503 }
    );
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Envie os dados como multipart/form-data com o campo file." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!file || typeof file.arrayBuffer !== "function") {
    return NextResponse.json({ error: "Selecione um arquivo para enviar." }, { status: 400 });
  }

  try {
    const buffer = await file.arrayBuffer();
    const asset = await uploadAsset(db, bucket, {
      file_name: file.name || "arquivo",
      mime_type: file.type || "application/octet-stream",
      size_bytes: buffer.byteLength,
      body: buffer,
      product_slug: String(formData.get("product_slug") || "gumo-vibe-tech"),
      category: String(formData.get("category") || "other"),
      title: String(formData.get("title") || ""),
      tags: String(formData.get("tags") || ""),
      notes: String(formData.get("notes") || ""),
    });

    const { stats } = await listAssets(db);
    return NextResponse.json({ asset, stats, r2Configured }, { status: 201 });
  } catch (error) {
    const status = error instanceof AssetEngineError ? error.statusCode : 400;
    const code = error instanceof AssetEngineError ? error.code : "UPLOAD_ERROR";
    return NextResponse.json(
      { code, error: error?.message || "Erro ao enviar arquivo para o R2." },
      { status }
    );
  }
}
