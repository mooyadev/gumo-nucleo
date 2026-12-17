import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getAssetStream } from "@/lib/assets-engine";
import { getOnda4Context } from "@/lib/onda4-server";

export const dynamic = "force-dynamic";

function sanitizeDispositionFilename(name = "arquivo") {
  return String(name || "arquivo")
    .replace(/[\r\n"\\]/g, "_")
    .trim()
    .slice(0, 140) || "arquivo";
}

export async function GET(request, { params }) {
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
  const result = await getAssetStream(db, bucket, id);
  if (result.statusCode !== 200) {
    return NextResponse.json(
      { code: result.code, error: result.error },
      { status: result.statusCode }
    );
  }

  const { searchParams } = new URL(request.url);
  const inline = searchParams.get("inline") === "1";
  const forceDownload = searchParams.get("download") === "1";
  const dispositionType = forceDownload ? "attachment" : inline ? "inline" : "attachment";
  const safeName = sanitizeDispositionFilename(result.asset.file_name);

  const headers = {
    "Content-Type": result.contentType,
    "Cache-Control": "private, max-age=3600",
    ETag: result.etag,
    "Content-Disposition": `${dispositionType}; filename="${safeName}"`,
    "X-Content-Type-Options": "nosniff",
  };

  if (request.headers.get("if-none-match") === result.etag) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(result.body, {
    status: 200,
    headers,
  });
}
