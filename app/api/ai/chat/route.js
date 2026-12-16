import { NextResponse } from "next/server";
import { getAuthConfig, getUser } from "@/lib/auth";
import { loadOperationalData } from "@/lib/db";
import {
  calculateMonthlyInfraCents,
  calculateProductHealthSummary,
  formatBRLFromCents,
} from "@/lib/metrics";

export async function POST(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const config = await getAuthConfig();
  if (!config.geminiApiKey) {
    return NextResponse.json(
      {
        error:
          "GEMINI_API_KEY não configurada. Adicione o secret com `npx wrangler secret put GEMINI_API_KEY` para habilitar a Gumô IA.",
      },
      { status: 503 }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  const prompt = String(body?.prompt || "").trim().slice(0, 2000);
  if (!prompt) {
    return NextResponse.json({ error: "Envie uma pergunta para a Gumô IA." }, { status: 400 });
  }

  const contextRoute = String(body?.contextRoute || "/");
  const contextTitle = String(body?.contextTitle || "Cockpit");
  const operational = await loadOperationalData();
  const monthlyInfra = calculateMonthlyInfraCents(operational.infraCosts);
  const health = calculateProductHealthSummary(operational.products);

  const systemContext = [
    "Você é a Gumô IA, assistente interna exclusiva do fundador da Gumô Vibe Tech no Gumô Núcleo.",
    "Responda em português do Brasil, de forma objetiva, executiva e técnica.",
    `Tela atual: ${contextTitle} (${contextRoute}).`,
    `Produtos cadastrados: ${health.totalCount} (online: ${health.onlineCount}, monitorados: ${health.monitoredCount}).`,
    `Custo mensal de infra ativo: ${formatBRLFromCents(monthlyInfra)}.`,
  ].join("\n");

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      config.geminiApiKey
    )}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: `${systemContext}\n\nSolicitação do fundador:\n${prompt}` }],
          },
        ],
      }),
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `Gemini API retornou HTTP ${res.status}. Verifique sua GEMINI_API_KEY.` },
        { status: 502 }
      );
    }

    const data = await res.json();
    const reply =
      data?.candidates?.[0]?.content?.parts
        ?.map((part) => part?.text || "")
        .join("")
        .trim() || "Não houve conteúdo textual retornado pelo modelo.";

    return NextResponse.json({ reply });
  } catch {
    return NextResponse.json(
      { error: "Tempo limite ou falha ao conectar à API do Gemini." },
      { status: 504 }
    );
  }
}
