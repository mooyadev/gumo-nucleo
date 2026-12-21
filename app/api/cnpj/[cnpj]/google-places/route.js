import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getEnvVar } from "@/lib/cloudflare-env";
import { getD1Binding } from "@/lib/db";
import { lookupCnpj } from "@/lib/cnpj-lookup";
import { placesResponseHeaders, searchPlacesPhone } from "@/lib/google-places";

export const dynamic = "force-dynamic";

/**
 * POST /api/cnpj/[cnpj]/google-places — telefone comercial no Google Maps (sessão obrigatória),
 * só sob demanda (botão "Buscar telefone comercial (Google Maps)").
 *
 * - A busca é montada no servidor a partir dos dados públicos da Receita (nome + cidade/UF):
 *   a rota não aceita texto livre, então não vira proxy genérico do Places.
 * - `GOOGLE_PLACES_API_KEY` é secret do Worker; trava de 30 consultas/dia em D1.
 * - O resultado do Places NUNCA é gravado (D1/KV/Cache API) e sai com `Cache-Control: no-store`.
 */
export async function POST(_request, { params }) {
  const headers = placesResponseHeaders();
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401, headers });
  }

  const { cnpj } = await params;
  const company = await lookupCnpj(decodeURIComponent(String(cnpj || "")));
  if (company.status !== 200) {
    return NextResponse.json(company.body, { status: company.status, headers });
  }

  const result = await searchPlacesPhone(company.body.data, {
    apiKey: await getEnvVar("GOOGLE_PLACES_API_KEY"),
    db: await getD1Binding(),
  });
  return NextResponse.json(result.body, { status: result.status, headers });
}
