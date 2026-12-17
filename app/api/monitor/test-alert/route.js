import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { sendTestNotification } from "@/lib/monitor";
import { NO_STORE_HEADERS, getMonitorEnv } from "@/lib/monitor-server";

export const dynamic = "force-dynamic";

export async function POST() {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const env = await getMonitorEnv();
  const result = await sendTestNotification(env);

  if (!result.ntfy.configured) {
    return NextResponse.json(
      { ok: false, configured: false, error: result.ntfy.error },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  if (!result.ntfy.ok) {
    return NextResponse.json(
      { ok: false, configured: true, error: result.ntfy.error },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      configured: true,
      message: "Notificação de teste enviada para o celular via ntfy.",
    },
    { headers: NO_STORE_HEADERS }
  );
}
