import { BRAND_PRODUCT_MAP, normalizeAssetProductSlug } from "./assets-engine.js";

export const CONTENT_CHANNELS = [
  { id: "instagram", label: "Instagram" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "youtube", label: "YouTube" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "site", label: "Site" },
];

export const CONTENT_CHANNEL_MAP = Object.fromEntries(
  CONTENT_CHANNELS.map((c) => [c.id, c])
);

export const CONTENT_FORMATS = [
  { id: "carousel", label: "Carrossel" },
  { id: "reel", label: "Reel / Vídeo Curto" },
  { id: "static", label: "Post Estático" },
  { id: "story", label: "Story" },
  { id: "article", label: "Artigo / Changelog" },
];

export const CONTENT_FORMAT_MAP = Object.fromEntries(
  CONTENT_FORMATS.map((f) => [f.id, f])
);

export const CONTENT_STATUSES = [
  { id: "idea", label: "Ideia", pillClass: "pill-accent" },
  { id: "draft", label: "Rascunho", pillClass: "" },
  { id: "review", label: "Revisão", pillClass: "pill-warning" },
  { id: "scheduled", label: "Agendado", pillClass: "pill-cyan" },
  { id: "published", label: "Publicado", pillClass: "pill-success" },
];

export const CONTENT_STATUS_MAP = Object.fromEntries(
  CONTENT_STATUSES.map((s) => [s.id, s])
);

export function normalizeChannel(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return CONTENT_CHANNEL_MAP[normalized] ? normalized : "instagram";
}

export function normalizeFormat(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return CONTENT_FORMAT_MAP[normalized] ? normalized : "carousel";
}

export function normalizeContentStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return CONTENT_STATUS_MAP[normalized] ? normalized : "idea";
}

export function normalizeAssetIds(input) {
  if (Array.isArray(input)) {
    return input.map((id) => String(id || "").trim()).filter(Boolean).slice(0, 20);
  }
  if (typeof input === "string") {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) {
        return parsed.map((id) => String(id || "").trim()).filter(Boolean).slice(0, 20);
      }
    } catch {
      return [];
    }
  }
  return [];
}

function hydrateContentItem(row) {
  if (!row) return null;
  return {
    ...row,
    asset_ids: normalizeAssetIds(row.asset_ids_json),
  };
}

export function computeContentCounts(items = []) {
  const counts = {
    idea: 0,
    draft: 0,
    review: 0,
    scheduled: 0,
    published: 0,
    ideasAndDrafts: 0,
    total: 0,
  };

  for (const item of items) {
    const st = normalizeContentStatus(item?.status);
    counts[st] += 1;
    counts.total += 1;
  }
  counts.ideasAndDrafts = counts.idea + counts.draft;
  return counts;
}

export async function listContent(db, filters = {}) {
  const { results } = await db
    .prepare(
      `SELECT id, title, product_slug, channel, format, status, hook, caption, cta,
              scheduled_for, published_url, asset_ids_json, created_at, updated_at
       FROM content_items
       ORDER BY
         CASE WHEN scheduled_for IS NULL OR scheduled_for = '' THEN 1 ELSE 0 END ASC,
         scheduled_for ASC,
         updated_at DESC`
    )
    .all();

  const allItems = (results || []).map(hydrateContentItem);
  const productFilter = String(filters?.product || "").trim().toLowerCase();
  const channelFilter = String(filters?.channel || "").trim().toLowerCase();
  const statusFilter = String(filters?.status || "").trim().toLowerCase();
  const q = String(filters?.q || "").trim().toLowerCase();

  const filtered = allItems.filter((item) => {
    if (productFilter && productFilter !== "all" && item.product_slug !== productFilter) {
      return false;
    }
    if (channelFilter && channelFilter !== "all" && item.channel !== channelFilter) {
      return false;
    }
    if (statusFilter && statusFilter !== "all" && item.status !== statusFilter) {
      return false;
    }
    if (q) {
      const hay = [item.title, item.hook, item.caption, item.cta, item.product_slug, item.channel]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return {
    items: filtered,
    allItems,
    counts: computeContentCounts(allItems),
  };
}

export async function getContentById(db, id) {
  const row = await db
    .prepare(
      `SELECT id, title, product_slug, channel, format, status, hook, caption, cta,
              scheduled_for, published_url, asset_ids_json, created_at, updated_at
       FROM content_items
       WHERE id = ?`
    )
    .bind(id)
    .first();
  return hydrateContentItem(row);
}

export async function createContent(db, input, { nowIso = new Date().toISOString() } = {}) {
  const title = String(input?.title || "").trim().slice(0, 160);
  if (!title) {
    throw new Error("Título da pauta é obrigatório.");
  }

  const id = `cnt-${globalThis.crypto.randomUUID()}`;
  const productSlug = normalizeAssetProductSlug(input?.product_slug);
  const channel = normalizeChannel(input?.channel);
  const format = normalizeFormat(input?.format);
  const status = normalizeContentStatus(input?.status);
  const hook = String(input?.hook || "").trim().slice(0, 400) || null;
  const caption = String(input?.caption || "").trim().slice(0, 4000) || null;
  const cta = String(input?.cta || "").trim().slice(0, 300) || null;
  const scheduledFor = /^\d{4}-\d{2}-\d{2}$/.test(String(input?.scheduled_for || "").trim())
    ? String(input.scheduled_for).trim()
    : null;
  const publishedUrl = String(input?.published_url || "").trim().slice(0, 400) || null;
  const assetIds = normalizeAssetIds(input?.asset_ids ?? input?.asset_ids_json);

  await db
    .prepare(
      `INSERT INTO content_items (
        id, title, product_slug, channel, format, status, hook, caption, cta,
        scheduled_for, published_url, asset_ids_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      title,
      productSlug,
      channel,
      format,
      status,
      hook,
      caption,
      cta,
      scheduledFor,
      publishedUrl,
      JSON.stringify(assetIds),
      nowIso,
      nowIso
    )
    .run();

  return getContentById(db, id);
}

export async function updateContent(db, id, patch, { nowIso = new Date().toISOString() } = {}) {
  const current = await getContentById(db, id);
  if (!current) return null;

  const title =
    patch?.title !== undefined ? String(patch.title).trim().slice(0, 160) : current.title;
  if (!title) {
    throw new Error("Título da pauta não pode ficar vazio.");
  }

  const productSlug =
    patch?.product_slug !== undefined
      ? normalizeAssetProductSlug(patch.product_slug)
      : current.product_slug;
  const channel =
    patch?.channel !== undefined ? normalizeChannel(patch.channel) : current.channel;
  const format = patch?.format !== undefined ? normalizeFormat(patch.format) : current.format;
  const status =
    patch?.status !== undefined ? normalizeContentStatus(patch.status) : current.status;
  const hook =
    patch?.hook !== undefined
      ? String(patch.hook || "").trim().slice(0, 400) || null
      : current.hook;
  const caption =
    patch?.caption !== undefined
      ? String(patch.caption || "").trim().slice(0, 4000) || null
      : current.caption;
  const cta =
    patch?.cta !== undefined
      ? String(patch.cta || "").trim().slice(0, 300) || null
      : current.cta;
  const scheduledFor =
    patch?.scheduled_for !== undefined
      ? /^\d{4}-\d{2}-\d{2}$/.test(String(patch.scheduled_for || "").trim())
        ? String(patch.scheduled_for).trim()
        : null
      : current.scheduled_for;
  const publishedUrl =
    patch?.published_url !== undefined
      ? String(patch.published_url || "").trim().slice(0, 400) || null
      : current.published_url;
  const assetIds =
    patch?.asset_ids !== undefined || patch?.asset_ids_json !== undefined
      ? normalizeAssetIds(patch.asset_ids ?? patch.asset_ids_json)
      : current.asset_ids;

  await db
    .prepare(
      `UPDATE content_items
       SET title = ?, product_slug = ?, channel = ?, format = ?, status = ?,
           hook = ?, caption = ?, cta = ?, scheduled_for = ?, published_url = ?,
           asset_ids_json = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      title,
      productSlug,
      channel,
      format,
      status,
      hook,
      caption,
      cta,
      scheduledFor,
      publishedUrl,
      JSON.stringify(assetIds),
      nowIso,
      id
    )
    .run();

  return getContentById(db, id);
}

export async function deleteContent(db, id) {
  const result = await db.prepare("DELETE FROM content_items WHERE id = ?").bind(id).run();
  return Number(result?.meta?.changes ?? 0) > 0;
}

/**
 * Gera um briefing estruturado no padrão visual Gumô Vibe Tech v2.7 pronto para colar no Muse.
 */
export function formatMuseBrief(item = {}) {
  const product =
    BRAND_PRODUCT_MAP[normalizeAssetProductSlug(item.product_slug)] ||
    BRAND_PRODUCT_MAP["gumo-vibe-tech"];
  const channelLabel = CONTENT_CHANNEL_MAP[normalizeChannel(item.channel)]?.label || "Instagram";
  const formatLabel = CONTENT_FORMAT_MAP[normalizeFormat(item.format)]?.label || "Carrossel";
  const statusLabel = CONTENT_STATUS_MAP[normalizeContentStatus(item.status)]?.label || "Ideia";

  const lines = [
    `# BRIEFING MUSE · GUMÔ VIBE TECH (v2.7)`,
    ``,
    `- **Pauta:** ${item.title || "Sem título"}`,
    `- **Produto:** ${product.name} (\`${product.slug}\`)`,
    `- **Cor Oficial (Accent):** ${product.accent}`,
    `- **Base Visual:** Paleta H2 Dark (\`#09090F\` / \`#12131F\`) ou Light (\`#F7F8FC\`), tipografia Plus Jakarta Sans + JetBrains Mono, símbolo oficial 04A (Modular Engine).`,
    `- **Canal:** ${channelLabel}`,
    `- **Formato:** ${formatLabel}`,
    `- **Status:** ${statusLabel}${item.scheduled_for ? ` · Agendado para ${item.scheduled_for}` : ""}`,
    ``,
    `## Gancho (Hook)`,
    item.hook ? String(item.hook).trim() : "_Definir gancho de abertura de alto impacto._",
    ``,
    `## Legenda / Roteiro`,
    item.caption ? String(item.caption).trim() : "_Desenvolver narrativa técnica direta, sem clichês._",
    ``,
    `## CTA (Chamada para Ação)`,
    item.cta ? String(item.cta).trim() : "_Ex.: Comente FLOW ou clique no link da bio para testar._",
  ];

  if (item.published_url) {
    lines.push("", `## Referência / Link Publicado`, String(item.published_url).trim());
  }

  return lines.join("\n");
}
