import { NextResponse } from "next/server";
import { getReadyDb } from "@/lib/db";
import { handleWidgetStatusRequest } from "@/lib/monitor";
import { NO_STORE_HEADERS, getMonitorEnv } from "@/lib/monitor-server";

export const dynamic = "force-dynamic";

/**
 * Rota pública protegida por WIDGET_TOKEN (Bearer ou ?token=), sem sessão.
 * Somente leitura do D1: nunca dispara checagens externas.
 */
export async function GET(request) {
  const env = await getMonitorEnv();
  let db = null;
  if (env.WIDGET_TOKEN) {
    try {
      db = await getReadyDb();
    } catch {
      db = null;
    }
  }

  const { status, body } = await handleWidgetStatusRequest(request, {
    db,
    widgetToken: env.WIDGET_TOKEN,
  });

  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}
