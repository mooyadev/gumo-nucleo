import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { listLicenses, updateLicense } from "@/lib/licenses-engine";
import { getLicensesContext } from "@/lib/licenses-server";

export const dynamic = "force-dynamic";

export async function PATCH(request, { params }) {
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

  const { id } = await params;
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  try {
    const license = await updateLicense(db, id, body, keyMaterial);
    if (!license) {
      return NextResponse.json({ error: "Licença não encontrada." }, { status: 404 });
    }
    const { kpis } = await listLicenses(db);
    return NextResponse.json({ license, kpis });
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || "Erro ao atualizar licença." },
      { status: 400 }
    );
  }
}
