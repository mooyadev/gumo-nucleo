import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getSafeCloudflareEnv } from "@/lib/cloudflare-env";
import { getReadyDb, listProducts } from "@/lib/db";
import {
  DEFAULT_FLOW_AI_USAGE_URL,
  buildGovernanceMatrix,
  getCurrentMonthKey,
  listAiTelemetrySnapshots,
  listRegistrySyncs,
  normalizeMonthKey,
  summarizeAiTelemetry,
  syncFlowAiUsage,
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
  const syncToken =
    (typeof cfEnv?.NUCLEO_SYNC_TOKEN === "string" && cfEnv.NUCLEO_SYNC_TOKEN.trim()) ||
    (typeof process.env?.NUCLEO_SYNC_TOKEN === "string" && process.env.NUCLEO_SYNC_TOKEN.trim()) ||
    "";
  const flowUsageUrl =
    (typeof cfEnv?.FLOW_AI_USAGE_URL === "string" && cfEnv.FLOW_AI_USAGE_URL.trim()) ||
    (typeof process.env?.FLOW_AI_USAGE_URL === "string" && process.env.FLOW_AI_USAGE_URL.trim()) ||
    DEFAULT_FLOW_AI_USAGE_URL;

  const monthKey = normalizeMonthKey(body?.monthKey || body?.month || "", new Date()) || getCurrentMonthKey();

  const result = await syncFlowAiUsage({
    db,
    flowUsageUrl,
    syncToken,
    monthKey,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        configured: result.configured,
      },
      { status: result.statusCode || 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    monthKey: result.monthKey,
    syncedCount: result.syncedCount,
    telemetry: result.summary,
  });
}
