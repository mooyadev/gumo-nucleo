import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getLicenseById, getLicenseEvents } from "@/lib/licenses-engine";
import { getLicensesContext } from "@/lib/licenses-server";

export const dynamic = "force-dynamic";

export async function GET(_request, { params }) {
  const user = await getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const { db, dbError } = await getLicensesContext();
  if (!db) {
    return NextResponse.json(
      { error: dbError || "Binding D1 (DB) não configurado." },
      { status: 503 }
    );
  }

  const { id } = await params;
  const [license, events] = await Promise.all([
    getLicenseById(db, id),
    getLicenseEvents(db, id, 80),
  ]);

  if (!license) {
    return NextResponse.json({ error: "Licença não encontrada." }, { status: 404 });
  }

  return NextResponse.json({ license, events });
}
