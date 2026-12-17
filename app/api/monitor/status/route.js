import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getReadyDb } from "@/lib/db";
import { getMonitorSnapshot } from "@/lib/monitor";
import { NO_STORE_HEADERS, getMonitorEnv } from "@/lib/monitor-server";
import { isNtfyConfigured, isResendConfigured } from "@/lib/notify-mobile";

export const dynamic = "force-dynamic";

export async function GET() {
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

  const [snapshot, env] = await Promise.all([getMonitorSnapshot(db), getMonitorEnv()]);

  return NextResponse.json(
    {
      ...snapshot,
      channels: {
        ntfy: isNtfyConfigured(env),
        email: isResendConfigured(env),
        widget: Boolean(env.WIDGET_TOKEN),
      },
    },
    { headers: NO_STORE_HEADERS }
  );
}
