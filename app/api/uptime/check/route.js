import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getReadyDb, listProducts, recordProductUptime } from "@/lib/db";
import { probeProductHealth } from "@/lib/health";
import { calculateProductHealthSummary, isSafeHttpsUrl } from "@/lib/metrics";

export const dynamic = "force-dynamic";

export async function POST(request) {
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

  let targetProductId = "";
  try {
    const body = await request.json();
    if (body && typeof body.productId === "string") {
      targetProductId = body.productId.trim();
    }
  } catch {
    // Corpo vazio é aceito (verifica todos os produtos monitoráveis)
  }

  const products = await listProducts(db);
  const targets = products.filter((p) => {
    if (targetProductId && p.id !== targetProductId) return false;
    return isSafeHttpsUrl(p.health_url);
  });

  if (targets.length === 0) {
    return NextResponse.json({
      checkedCount: 0,
      syncedVersionsCount: 0,
      products,
      summary: calculateProductHealthSummary(products),
    });
  }

  const results = await Promise.all(targets.map((product) => probeProductHealth(product)));

  let syncedVersionsCount = 0;
  await Promise.all(
    results.map((result) => {
      if (result.version) syncedVersionsCount += 1;
      return recordProductUptime(db, result.id, {
        httpStatus: result.httpStatus,
        latencyMs: result.latencyMs,
        checkedAt: result.checkedAt,
        version: result.version,
      });
    })
  );

  const updatedProducts = await listProducts(db);

  return NextResponse.json({
    checkedCount: results.length,
    syncedVersionsCount,
    results,
    products: updatedProducts,
    summary: calculateProductHealthSummary(updatedProducts),
  });
}
