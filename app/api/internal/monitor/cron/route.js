import { NextResponse } from "next/server";
import { getReadyDb } from "@/lib/db";
import { handleMonitorCronRequest } from "@/lib/monitor";
import { NO_STORE_HEADERS, getMonitorEnv } from "@/lib/monitor-server";

export const dynamic = "force-dynamic";

/**
 * Executado pelo handler `scheduled` (worker-entry.mjs) a cada 15 min, ou por
 * qualquer agendador externo, com `Authorization: Bearer <NUCLEO_SYNC_TOKEN>`.
 */
export async function POST(request) {
  const env = await getMonitorEnv();
  let db = null;
  if (env.NUCLEO_SYNC_TOKEN) {
    try {
      db = await getReadyDb();
    } catch {
      db = null;
    }
  }

  const { status, body } = await handleMonitorCronRequest(request, {
    db,
    env,
    expectedToken: env.NUCLEO_SYNC_TOKEN,
  });

  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}
