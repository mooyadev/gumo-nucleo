import { getSafeCloudflareEnv } from "@/lib/cloudflare-env";
import { getReadyDb } from "@/lib/db";
import { isR2Configured, listAssets } from "@/lib/assets-engine";
import { computeContentCounts, listContent } from "@/lib/content-engine";

export async function getOnda4Context() {
  const cfEnv = await getSafeCloudflareEnv();
  const bucket = cfEnv?.ASSETS_BUCKET || null;
  const r2Configured = isR2Configured(bucket);

  try {
    const db = await getReadyDb();
    if (!db) {
      return {
        db: null,
        bucket,
        r2Configured,
        dbError:
          "Binding D1 (DB) não encontrado neste ambiente. Verifique database_id em wrangler.jsonc.",
      };
    }
    return { db, bucket, r2Configured, dbError: null };
  } catch (error) {
    return {
      db: null,
      bucket,
      r2Configured,
      dbError: error?.message || "Erro ao inicializar banco D1.",
    };
  }
}

export async function loadAtivosPageData() {
  const { db, r2Configured, dbError } = await getOnda4Context();
  if (!db) {
    return {
      dbReady: false,
      dbError,
      r2Configured,
      assets: [],
      stats: { totalCount: 0, totalBytes: 0, filteredCount: 0, filteredBytes: 0 },
    };
  }

  const { allAssets, stats } = await listAssets(db);
  return {
    dbReady: true,
    dbError: null,
    r2Configured,
    assets: allAssets,
    stats,
  };
}

export async function loadConteudoPageData() {
  const { db, dbError } = await getOnda4Context();
  if (!db) {
    return {
      dbReady: false,
      dbError,
      items: [],
      counts: computeContentCounts([]),
    };
  }

  const { allItems, counts } = await listContent(db);
  return {
    dbReady: true,
    dbError: null,
    items: allItems,
    counts,
  };
}
