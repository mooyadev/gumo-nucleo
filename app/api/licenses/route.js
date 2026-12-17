import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { issueLicense, listLicenses } from "@/lib/licenses-engine";
import { formatPublicKeyMeta, getLicensesContext } from "@/lib/licenses-server";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, keyMaterial, dbError } = await getLicensesContext();
  if (!db || !keyMaterial) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const filters = {
    product: searchParams.get("product") || "",
    status: searchParams.get("status") || "",
    type: searchParams.get("type") || "",
    q: searchParams.get("q") || "",
  };

  const { licenses, kpis } = await listLicenses(db, filters);
  const keyMeta = formatPublicKeyMeta(keyMaterial);

  return NextResponse.json({
    licenses,
    kpis,
    key: keyMeta,
    source: keyMeta.source,
    public_key_pem: keyMeta.public_key_pem,
    public_key_jwk: keyMeta.public_key_jwk,
  });
}

export async function POST(request) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, keyMaterial, dbError } = await getLicensesContext();
  if (!db || !keyMaterial) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado." },
      { status: 503 }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  try {
    const license = await issueLicense(db, body, keyMaterial);
    const { kpis } = await listLicenses(db);
    return NextResponse.json({ license, kpis }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao emitir licença." },
      { status: 400 }
    );
  }
}
