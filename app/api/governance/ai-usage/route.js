import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getSafeCloudflareEnv } from "@/lib/cloudflare-env";
import { getReadyDb, listProducts } from "@/lib/db";
import {
  buildGovernanceMatrix,
  getCurrentMonthKey,
  listAiTelemetrySnapshots,
  listRegistrySyncs,
  normalizeMonthKey,
  summarizeAiTelemetry,
  syncAllAiUsage,
} from "@/lib/governance-engine";

export const dynamic = "force-dynamic";

export async function GET(request) {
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

  const { searchParams } = new URL(request.url);
  const monthKey = normalizeMonthKey(searchParams.get("month") || "", new Date());

  const [products, registrySyncs, snapshots] = await Promise.all([
    listProducts(db),
    listRegistrySyncs(db),
    listAiTelemetrySnapshots(db, { monthKey }),
  ]);

  const governance = buildGovernanceMatrix(products, registrySyncs);
  const telemetry = summarizeAiTelemetry(snapshots, monthKey);

  return NextResponse.json({
    monthKey,
    governance,
    telemetry,
  });
}

export async function POST(request) {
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

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const cfEnv = await getSafeCloudflareEnv();
  const readEnv = (key) =>
    (typeof cfEnv?.[key] === "string" && cfEnv[key].trim()) ||
    (typeof process.env?.[key] === "string" && process.env[key].trim()) ||
    "";
  const syncToken = readEnv("NUCLEO_SYNC_TOKEN");

  const monthKey = normalizeMonthKey(body?.monthKey || body?.month || "", new Date()) || getCurrentMonthKey();

  // Flow + Bid: falha num produto não impede o outro (os erros voltam em `errors`).
  const result = await syncAllAiUsage({
    db,
    syncToken,
    monthKey,
    env: {
      FLOW_AI_USAGE_URL: readEnv("FLOW_AI_USAGE_URL"),
      BID_AI_USAGE_URL: readEnv("BID_AI_USAGE_URL"),
    },
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        configured: result.configured,
        errors: result.errors,
      },
      { status: result.statusCode || 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    monthKey: result.monthKey,
    syncedCount: result.syncedCount,
    syncedByProduct: Object.fromEntries(
      Object.entries(result.results).map(([key, r]) => [key, r.ok ? r.syncedCount : null])
    ),
    errors: result.errors,
    telemetry: result.summary,
  });
}
