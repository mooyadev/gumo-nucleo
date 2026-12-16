import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { getReadyDb, listProducts, recordProductUptime } from "@/lib/db";
import { calculateProductHealthSummary, isSafeHttpsUrl } from "@/lib/metrics";

const UPTIME_TIMEOUT_MS = 5000;

async function probeProduct(product) {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();

  try {
    const response = await fetch(product.health_url, {
      method: "GET",
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(UPTIME_TIMEOUT_MS),
      headers: {
        "User-Agent": "GumoNucleo-UptimeMonitor/1.0",
      },
    });
    // Descarta corpo sem bufferizar em memória (boas práticas Cloudflare Workers)
    if (response.body && typeof response.body.cancel === "function") {
      await response.body.cancel().catch(() => {});
    }

    return {
      id: product.id,
      httpStatus: response.status,
      latencyMs: Math.max(1, Date.now() - startedAt),
      checkedAt,
    };
  } catch {
    return {
      id: product.id,
      httpStatus: 0,
      latencyMs: Math.max(1, Date.now() - startedAt),
      checkedAt,
    };
  }
}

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
      products,
      summary: calculateProductHealthSummary(products),
    });
  }

  const results = await Promise.all(targets.map((product) => probeProduct(product)));

  await Promise.all(
    results.map((result) =>
      recordProductUptime(db, result.id, {
        httpStatus: result.httpStatus,
        latencyMs: result.latencyMs,
        checkedAt: result.checkedAt,
      })
    )
  );

  const updatedProducts = await listProducts(db);

  return NextResponse.json({
    checkedCount: results.length,
    results,
    products: updatedProducts,
    summary: calculateProductHealthSummary(updatedProducts),
  });
}
