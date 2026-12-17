import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getReadyDb } from "@/lib/db";
import { getMonitorSnapshot, runMonitorCycle } from "@/lib/monitor";
import { NO_STORE_HEADERS, getMonitorEnv } from "@/lib/monitor-server";

export const dynamic = "force-dynamic";

export async function POST() {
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

  const env = await getMonitorEnv();
  const result = await runMonitorCycle({ db, env });
  const snapshot = await getMonitorSnapshot(db);

  return NextResponse.json(
    {
      ok: true,
      checked_at: result.checked_at,
      online_count: result.online_count,
      total_count: result.total_count,
      notifications: result.notifications.map((n) => ({
        type: n.type,
        service_id: n.service_id,
        title: n.title,
        ok: n.result.ok,
      })),
      snapshot,
    },
    { headers: NO_STORE_HEADERS }
  );
}
