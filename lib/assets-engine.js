import { slugify } from "./metrics.js";

export const MAX_ASSET_BYTES = 25 * 1024 * 1024; // 25 MB

export const BRAND_PRODUCTS = [
  { slug: "gumo-vibe-tech", name: "Gumô Vibe Tech", accent: "#7C3AED", role: "Marca-mãe" },
  { slug: "gumo-flow", name: "Gumô Flow", accent: "#2563EB", role: "Vendas & Estoque" },
  { slug: "gumo-lances", name: "Gumô Bid", accent: "#10B981", role: "Licitações" },
  { slug: "gumo-cortex", name: "Gumô Córtex (legado)", accent: "#06B6D4", role: "Arquivado" },
  { slug: "gumo-radar", name: "Gumô Radar", accent: "#D97706", role: "Monitoramento" },
  { slug: "gumo-hive", name: "Gumô Hive", accent: "#DB2777", role: "Orquestração" },
  { slug: "gumo-ia", name: "Gumô IA", accent: "#06B6D4", role: "Assistente IA" },
];

export const BRAND_PRODUCT_MAP = Object.fromEntries(
  BRAND_PRODUCTS.map((product) => [product.slug, product])
);

export const BRAND_PALETTE_SWATCHES = [
  { id: "marca-mae", name: "Marca-mãe", hex: "#7C3AED", group: "Produtos", note: "Violeta Royal · Gumô Vibe Tech" },
  { id: "flow", name: "Gumô Flow", hex: "#2563EB", group: "Produtos", note: "Azul Flow · Pedidos & Estoque" },
  { id: "lances", name: "Gumô Bid", hex: "#10B981", group: "Produtos", note: "Verde Esmeralda · Licitações" },
  { id: "cortex", name: "Gumô IA", hex: "#06B6D4", group: "Produtos", note: "Ciano Elétrico · Assistente & Agentes IA" },
  { id: "radar", name: "Gumô Radar", hex: "#D97706", group: "Produtos", note: "Âmbar Cobre · Monitoramento" },
  { id: "hive", name: "Gumô Hive", hex: "#DB2777", group: "Produtos", note: "Magenta Pulso · Orquestração" },
  { id: "h2-dark-bg", name: "H2 Dark Canvas", hex: "#09090F", group: "Tokens H2", note: "Fundo principal Dark v2.7" },
  { id: "h2-dark-card", name: "H2 Dark Surface", hex: "#12131F", group: "Tokens H2", note: "Superfície de cards Dark" },
  { id: "h2-light-bg", name: "H2 Light Canvas", hex: "#F7F8FC", group: "Tokens H2", note: "Fundo principal Light H2" },
];

export const ASSET_CATEGORIES = [
  { id: "logo", label: "Logo" },
  { id: "icon", label: "Ícone" },
  { id: "social", label: "Social Media" },
  { id: "deck", label: "Deck / Apresentação" },
  { id: "document", label: "Documento / PDF" },
  { id: "media", label: "Mídia / Foto / Vídeo" },
  { id: "other", label: "Outro" },
];

export const ASSET_CATEGORY_MAP = Object.fromEntries(
  ASSET_CATEGORIES.map((category) => [category.id, category])
);

export class AssetEngineError extends Error {
  constructor(message, { statusCode = 400, code = "ASSET_ERROR" } = {}) {
    super(message);
    this.name = "AssetEngineError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function isR2Configured(bucket) {
  return Boolean(
    bucket &&
      typeof bucket.put === "function" &&
      typeof bucket.get === "function" &&
      typeof bucket.delete === "function"
  );
}

export function normalizeAssetProductSlug(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return BRAND_PRODUCT_MAP[normalized] ? normalized : "gumo-vibe-tech";
}

export function normalizeAssetCategory(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return ASSET_CATEGORY_MAP[normalized] ? normalized : "other";
}

export function formatBytes(bytes = 0) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

export function isPreviewableImageMime(mimeType = "") {
  const mime = String(mimeType || "").trim().toLowerCase();
  return (
    mime === "image/png" ||
    mime === "image/jpeg" ||
    mime === "image/webp" ||
    mime === "image/gif" ||
    mime === "image/svg+xml" ||
    mime === "image/avif"
  );
}

/**
 * Gera o SVG oficial 04A (Modular Engine) com os 4 paths exatos e cor de destaque do produto.
 */
export function buildOfficial04ASvg(
  accent = "#7C3AED",
  { background = "#09090F", foreground = "#FFFFFF", includeTile = true } = {}
) {
  const safeAccent = /^#[0-9A-Fa-f]{6}$/.test(String(accent || "").trim())
    ? String(accent).trim().toUpperCase()
    : "#7C3AED";

  if (!includeTile) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512" fill="none">
  <path d="M 0 45.50 A 45.50 45.50 0 0 1 45.50 0 L 45.50 18.50 A 27.00 27.00 0 0 0 18.50 45.50 Z" fill="${foreground}"/>
  <path d="M 100 0 A 45.50 45.50 0 0 1 54.50 45.50 L 54.50 27.00 A 27.00 27.00 0 0 0 81.50 0 Z" fill="${foreground}"/>
  <path d="M 0 54.50 A 45.50 45.50 0 0 1 45.50 100 L 27.00 100 A 27.00 27.00 0 0 0 0 73.00 Z" fill="${foreground}"/>
  <path d="M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z" fill="${safeAccent}"/>
</svg>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" fill="none">
  <rect x="0" y="0" width="512" height="512" rx="112" fill="${background}"/>
  <g transform="translate(96,96) scale(3.2)">
    <path d="M 0 45.50 A 45.50 45.50 0 0 1 45.50 0 L 45.50 18.50 A 27.00 27.00 0 0 0 18.50 45.50 Z" fill="${foreground}"/>
    <path d="M 100 0 A 45.50 45.50 0 0 1 54.50 45.50 L 54.50 27.00 A 27.00 27.00 0 0 0 81.50 0 Z" fill="${foreground}"/>
    <path d="M 0 54.50 A 45.50 45.50 0 0 1 45.50 100 L 27.00 100 A 27.00 27.00 0 0 0 0 73.00 Z" fill="${foreground}"/>
    <path d="M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z" fill="${safeAccent}"/>
  </g>
</svg>`;
}

/**
 * Gera r2_key limpa e determinística: <product_slug>/<category>/<timestamp>-<slug-arquivo>
 */
export function buildR2Key(productSlug, category, fileName, timestamp = Date.now()) {
  const safeProduct = normalizeAssetProductSlug(productSlug);
  const safeCategory = normalizeAssetCategory(category);
  const rawName = String(fileName || "arquivo").trim();
  const lastDot = rawName.lastIndexOf(".");
  const hasExt = lastDot > 0 && lastDot < rawName.length - 1;
  const stem = hasExt ? rawName.slice(0, lastDot) : rawName;
  const ext = hasExt
    ? rawName
        .slice(lastDot + 1)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 10)
    : "";

  const slugStem = slugify(stem) || "arquivo";
  const safeFile = ext ? `${slugStem}.${ext}` : slugStem;
  const ts = Math.max(0, Math.round(Number(timestamp) || Date.now()));
  return `${safeProduct}/${safeCategory}/${ts}-${safeFile}`;
}

export async function listAssets(db, filters = {}) {
  const { results } = await db
    .prepare(
      `SELECT id, product_slug, category, title, file_name, r2_key, mime_type,
              size_bytes, tags, notes, created_at, updated_at
       FROM brand_assets
       ORDER BY created_at DESC, id DESC`
    )
    .all();

  const allAssets = results || [];
  const productFilter = String(filters?.product || "").trim().toLowerCase();
  const categoryFilter = String(filters?.category || "").trim().toLowerCase();
  const q = String(filters?.q || "").trim().toLowerCase();

  const filtered = allAssets.filter((asset) => {
    if (productFilter && productFilter !== "all" && asset.product_slug !== productFilter) {
      return false;
    }
    if (categoryFilter && categoryFilter !== "all" && asset.category !== categoryFilter) {
      return false;
    }
    if (q) {
      const hay = [
        asset.title,
        asset.file_name,
        asset.tags,
        asset.notes,
        asset.product_slug,
        asset.category,
        asset.mime_type,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const totalBytes = allAssets.reduce(
    (sum, item) => sum + Math.max(0, Number(item.size_bytes) || 0),
    0
  );
  const filteredBytes = filtered.reduce(
    (sum, item) => sum + Math.max(0, Number(item.size_bytes) || 0),
    0
  );

  return {
    assets: filtered,
    allAssets,
    stats: {
      totalCount: allAssets.length,
      totalBytes,
      filteredCount: filtered.length,
      filteredBytes,
    },
  };
}

export async function getAssetById(db, id) {
  return db
    .prepare(
      `SELECT id, product_slug, category, title, file_name, r2_key, mime_type,
              size_bytes, tags, notes, created_at, updated_at
       FROM brand_assets
       WHERE id = ?`
    )
    .bind(id)
    .first();
}

export async function uploadAsset(
  db,
  bucket,
  input,
  { nowIso = new Date().toISOString(), nowMs = Date.now() } = {}
) {
  if (!isR2Configured(bucket)) {
    throw new AssetEngineError(
      "Cloudflare R2 (ASSETS_BUCKET) ainda não está configurado neste ambiente. Vincule o bucket R2 em Associações da Cloudflare.",
      { statusCode: 503, code: "R2_NOT_CONFIGURED" }
    );
  }

  const fileName = String(input?.file_name || input?.fileName || "").trim();
  if (!fileName) {
    throw new AssetEngineError("Arquivo é obrigatório para upload.", {
      statusCode: 400,
      code: "FILE_REQUIRED",
    });
  }

  const body = input?.body;
  let byteLength = Number(input?.size_bytes ?? input?.sizeBytes ?? 0);
  if (body instanceof ArrayBuffer) {
    byteLength = body.byteLength;
  } else if (ArrayBuffer.isView(body)) {
    byteLength = body.byteLength;
  } else if (typeof Blob !== "undefined" && body instanceof Blob) {
    byteLength = body.size;
  }

  if (!body || !Number.isFinite(byteLength) || byteLength <= 0) {
    throw new AssetEngineError("O arquivo enviado está vazio.", {
      statusCode: 400,
      code: "EMPTY_FILE",
    });
  }

  if (byteLength > MAX_ASSET_BYTES) {
    throw new AssetEngineError("O arquivo ultrapassa o limite máximo de 25 MB.", {
      statusCode: 413,
      code: "FILE_TOO_LARGE",
    });
  }

  const productSlug = normalizeAssetProductSlug(input?.product_slug);
  const category = normalizeAssetCategory(input?.category);
  const title =
    String(input?.title || "").trim().slice(0, 140) ||
    fileName.replace(/\.[^.]+$/, "").slice(0, 140) ||
    "Ativo sem título";
  const mimeType =
    String(input?.mime_type || input?.mimeType || "application/octet-stream")
      .trim()
      .slice(0, 120) || "application/octet-stream";
  const tags = String(input?.tags || "").trim().slice(0, 240) || null;
  const notes = String(input?.notes || "").trim().slice(0, 1000) || null;

  const id = `ast-${globalThis.crypto.randomUUID()}`;
  const r2Key = buildR2Key(productSlug, category, fileName, nowMs);

  await bucket.put(r2Key, body, {
    httpMetadata: {
      contentType: mimeType,
    },
  });

  try {
    await db
      .prepare(
        `INSERT INTO brand_assets (
          id, product_slug, category, title, file_name, r2_key, mime_type,
          size_bytes, tags, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        productSlug,
        category,
        title,
        fileName.slice(0, 180),
        r2Key,
        mimeType,
        Math.round(byteLength),
        tags,
        notes,
        nowIso,
        nowIso
      )
      .run();
  } catch (error) {
    // Limpa objeto órfão no R2 se falhar a gravação no D1
    try {
      await bucket.delete(r2Key);
    } catch {
      // ignora erro secundário de limpeza
    }
    throw error;
  }

  return getAssetById(db, id);
}

export async function getAssetStream(db, bucket, id) {
  const asset = await getAssetById(db, id);
  if (!asset) {
    return { statusCode: 404, code: "NOT_FOUND", error: "Ativo não encontrado." };
  }

  if (!isR2Configured(bucket)) {
    return {
      statusCode: 503,
      code: "R2_NOT_CONFIGURED",
      error: "Cloudflare R2 (ASSETS_BUCKET) não configurado neste ambiente.",
    };
  }

  const object = await bucket.get(asset.r2_key);
  if (!object) {
    return {
      statusCode: 404,
      code: "OBJECT_NOT_FOUND",
      error: "Arquivo não encontrado no bucket R2.",
    };
  }

  const contentType = object.httpMetadata?.contentType || asset.mime_type || "application/octet-stream";
  const etag = object.httpEtag || object.etag || `W/"${asset.id}-${asset.updated_at}"`;

  return {
    statusCode: 200,
    asset,
    object,
    body: object.body,
    contentType,
    etag,
  };
}

export async function updateAssetMeta(db, id, patch, { nowIso = new Date().toISOString() } = {}) {
  const current = await getAssetById(db, id);
  if (!current) return null;

  const title =
    patch?.title !== undefined ? String(patch.title).trim().slice(0, 140) : current.title;
  if (!title) {
    throw new AssetEngineError("Título do ativo não pode ficar vazio.", {
      statusCode: 400,
      code: "TITLE_REQUIRED",
    });
  }

  const productSlug =
    patch?.product_slug !== undefined
      ? normalizeAssetProductSlug(patch.product_slug)
      : current.product_slug;
  const category =
    patch?.category !== undefined
      ? normalizeAssetCategory(patch.category)
      : current.category;
  const tags =
    patch?.tags !== undefined
      ? String(patch.tags || "").trim().slice(0, 240) || null
      : current.tags;
  const notes =
    patch?.notes !== undefined
      ? String(patch.notes || "").trim().slice(0, 1000) || null
      : current.notes;

  await db
    .prepare(
      `UPDATE brand_assets
       SET product_slug = ?, category = ?, title = ?, tags = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(productSlug, category, title, tags, notes, nowIso, id)
    .run();

  return getAssetById(db, id);
}

export async function deleteAsset(db, bucket, id) {
  const current = await getAssetById(db, id);
  if (!current) {
    return { deleted: false, statusCode: 404 };
  }

  if (isR2Configured(bucket)) {
    await bucket.delete(current.r2_key);
  }

  const result = await db.prepare("DELETE FROM brand_assets WHERE id = ?").bind(id).run();
  return {
    deleted: Number(result?.meta?.changes ?? 0) > 0,
    statusCode: 200,
    id,
    r2_key: current.r2_key,
  };
}
