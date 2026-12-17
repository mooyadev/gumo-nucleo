import { NextResponse } from "next/server";
import { getSafeCloudflareEnv } from "@/lib/cloudflare-env";
import { getReadyDb } from "@/lib/db";
import { handleRegistrySyncRequest } from "@/lib/governance-engine";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const cfEnv = await getSafeCloudflareEnv();
  const expectedToken =
    (typeof cfEnv?.REGISTRY_SYNC_TOKEN === "string" && cfEnv.REGISTRY_SYNC_TOKEN.trim()) ||
    (typeof process.env?.REGISTRY_SYNC_TOKEN === "string" && process.env.REGISTRY_SYNC_TOKEN.trim()) ||
    "";

  let db = null;
  try {
    db = await getReadyDb();
  } catch {
    db = null;
  }

  const result = await handleRegistrySyncRequest(request, {
    db,
    expectedToken,
  });

  return NextResponse.json(result.body, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
