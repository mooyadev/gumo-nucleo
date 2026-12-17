import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { runGumoIAChat } from "@/lib/gumo-ia";
import { getGeminiRuntimeStatus, getOnda5Context } from "@/lib/onda5-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const status = await getGeminiRuntimeStatus();
  return NextResponse.json(status);
}

export async function POST(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  const message = String(body?.message ?? body?.prompt ?? "").trim();
  const history = Array.isArray(body?.history) ? body.history : [];
  const contextRoute = String(body?.contextRoute || "/");
  const contextTitle = String(body?.contextTitle || "Cockpit");

  const { db, cfEnv } = await getOnda5Context();
  const result = await runGumoIAChat({
    message,
    history,
    db,
    env: {
      GEMINI_API_KEY: cfEnv?.GEMINI_API_KEY ?? process.env?.GEMINI_API_KEY ?? "",
      GEMINI_MODEL: cfEnv?.GEMINI_MODEL ?? process.env?.GEMINI_MODEL ?? "",
    },
    contextRoute,
    contextTitle,
  });

  if (!result.configured) {
    return NextResponse.json({
      reply: result.reply,
      model: result.model,
      configured: false,
    });
  }

  if (result.error) {
    return NextResponse.json(
      {
        error: result.error,
        model: result.model,
        configured: result.configured,
      },
      { status: result.statusCode || 502 }
    );
  }

  return NextResponse.json({
    reply: result.reply,
    model: result.model,
    configured: true,
  });
}
