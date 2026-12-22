import { NextResponse } from "next/server";
import { verifyLicense } from "@/lib/licenses-engine";
import {
  PUBLIC_LICENSE_CORS_HEADERS,
  getLicensesContext,
} from "@/lib/licenses-server";
import { getEnvVar } from "@/lib/cloudflare-env";
import { claimPublicRequest } from "@/lib/public-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: PUBLIC_LICENSE_CORS_HEADERS,
  });
}

export async function POST(request) {
  const { db, keyMaterial, dbError } = await getLicensesContext();
  if (!db || !keyMaterial) {
    return NextResponse.json(
      {
        valid: false,
        code: "SERVICE_UNAVAILABLE",
        error: dbError || "Motor de licenças temporariamente indisponível.",
      },
      { status: 503, headers: PUBLIC_LICENSE_CORS_HEADERS }
    );
  }

  const limit = await claimPublicRequest(db, "license_verify", {
    headers: request.headers,
    salt: await getEnvVar("SESSION_SECRET"),
  });
  if (!limit.allowed) {
    // 503, não 4xx: versões do Gumô Bid já publicadas marcam a licença como inativa em qualquer 4xx.
    return NextResponse.json(
      {
        valid: false,
        code: "RATE_LIMITED",
        error: "Muitas verificações em sequência. Tente novamente em instantes.",
      },
      {
        status: 503,
        headers: { ...PUBLIC_LICENSE_CORS_HEADERS, "Retry-After": String(limit.retryAfterSeconds) },
      }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        valid: false,
        code: "INVALID_JSON",
        error: "Corpo da requisição JSON inválido.",
      },
      { status: 400, headers: PUBLIC_LICENSE_CORS_HEADERS }
    );
  }

  try {
    const result = await verifyLicense(db, body, keyMaterial);
    return NextResponse.json(result.body, {
      status: result.statusCode,
      headers: {
        ...PUBLIC_LICENSE_CORS_HEADERS,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      {
        valid: false,
        code: "VERIFICATION_ERROR",
        error: "Erro interno ao verificar licença.",
      },
      { status: 500, headers: PUBLIC_LICENSE_CORS_HEADERS }
    );
  }
}
