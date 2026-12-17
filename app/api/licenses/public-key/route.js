import { NextResponse } from "next/server";
import {
  PUBLIC_LICENSE_CORS_HEADERS,
  getLicensesContext,
} from "@/lib/licenses-server";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: PUBLIC_LICENSE_CORS_HEADERS,
  });
}

export async function GET() {
  const { keyMaterial, dbError } = await getLicensesContext();
  if (!keyMaterial) {
    return NextResponse.json(
      {
        error: dbError || "Chave pública Ed25519 indisponível neste ambiente.",
      },
      { status: 503, headers: PUBLIC_LICENSE_CORS_HEADERS }
    );
  }

  return NextResponse.json(
    {
      algorithm: "Ed25519",
      public_key_pem: keyMaterial.publicKeyPem,
      public_key_jwk: keyMaterial.publicKeyJwk,
    },
    {
      status: 200,
      headers: {
        ...PUBLIC_LICENSE_CORS_HEADERS,
        "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
      },
    }
  );
}
