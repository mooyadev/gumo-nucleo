/**
 * Catálogo oficial de produtos do ecossistema Gumô (fonte das correções de catálogo).
 * Mantido sem aliases "@/" para ser testável com node --test + SQLite em memória.
 */

export const CATALOG_PRODUCT_FLOW = Object.freeze({
  id: "prod-gumo-flow",
  slug: "gumo-flow",
  name: "Gumô Flow",
  accent: "#2563EB",
  type: "SaaS",
  version: "v1.9.0",
  status: "producao",
  prod_url: "https://flow.gumovibetech.com.br",
  repo: "mooyadev/gumoflow",
  health_url: "https://flow.gumovibetech.com.br/api/health",
});

export const CATALOG_PRODUCT_BID = Object.freeze({
  id: "prod-gumo-bid",
  slug: "gumo-bid",
  name: "Gumô Bid",
  accent: "#10B981",
  type: "SaaS",
  version: "v4.3.0",
  status: "producao",
  prod_url: "https://bid.gumovibetech.com.br",
  repo: "mooyadev/gumo-lances-web",
  health_url: "https://bid.gumovibetech.com.br/api/health",
});

export const CATALOG_PRODUCT_DOCS = Object.freeze({
  id: "prod-gumo-docs",
  slug: "gumo-docs",
  name: "Gumô Docs",
  accent: "#64748B",
  type: "Documentação",
  version: "v1.0.0",
  status: "producao",
  prod_url: "https://docs.gumovibetech.com.br",
  repo: "mooyadev/gumo-docs",
  health_url: "https://docs.gumovibetech.com.br",
});

export const CATALOG_PRODUCT_IA = Object.freeze({
  id: "prod-gumo-ia",
  slug: "gumo-ia",
  name: "Gumô IA",
  accent: "#06B6D4",
  type: "Agentes IA",
  version: "v0.2.0",
  status: "piloto",
  prod_url: "",
  repo: "",
  health_url: "",
});

/* ============================================================================
   Revisão de catálogo (app_meta.catalog_revision) — somente dados, sem alterar o schema
   ============================================================================ */

/**
 * Histórico de revisões:
 * 1 — Gumô Bid/Docs/IA corrigidos (URLs, repos, versões) e repo arquivado removido.
 * 2 — Cores oficiais v2.7 de cada produto (paridade com o Brand Kit).
 * 3 — Versões atuais: Gumô Flow v1.9.0 e Gumô Bid v4.3.0 (só sobe; nunca rebaixa uma
 *     versão maior já detectada pelo cron/health).
 */
export const CATALOG_REVISION = 3;

/** Versões mínimas do catálogo na revisão 3. */
export const CATALOG_MIN_VERSIONS = [
  {
    version: CATALOG_PRODUCT_FLOW.version,
    match: {
      ids: ["prod-gumo-flow"],
      slugs: ["gumo-flow"],
      repos: ["mooyadev/gumoflow"],
      urlHosts: ["flow.gumovibetech.com.br"],
    },
  },
  {
    version: CATALOG_PRODUCT_BID.version,
    match: {
      ids: ["prod-gumo-bid", "prod-gumo-lances"],
      slugs: ["gumo-bid", "gumo-lances"],
      repos: ["mooyadev/gumo-lances-web", "mooyadev/gumo-lances"],
      urlHosts: ["bid.gumovibetech.com.br"],
    },
  },
];

function versionParts(value) {
  const match = String(value || "").trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/i);
  return match ? [Number(match[1]), Number(match[2] || 0), Number(match[3] || 0)] : null;
}

/** -1, 0 ou 1 (versão inválida conta como a menor). */
export function compareVersions(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

/**
 * Correções de catálogo aplicadas uma única vez em bancos novos e existentes.
 * Cada entrada localiza o produto por id/slug/repo/URL (evita duplicar linhas criadas
 * manualmente em /infra), atualiza os campos oficiais e insere se não existir.
 */
export const CATALOG_FIXES = [
  {
    match: {
      ids: ["prod-gumo-bid", "prod-gumo-lances"],
      slugs: ["gumo-bid", "gumo-lances"],
      repos: ["mooyadev/gumo-lances-web", "mooyadev/gumo-lances"],
      urlHosts: ["bid.gumovibetech.com.br"],
    },
    product: CATALOG_PRODUCT_BID,
  },
  {
    match: {
      ids: ["prod-gumo-docs"],
      slugs: ["gumo-docs"],
      repos: ["mooyadev/gumo-docs"],
      urlHosts: ["docs.gumovibetech.com.br"],
    },
    product: CATALOG_PRODUCT_DOCS,
  },
  {
    match: {
      ids: ["prod-gumo-ia", "prod-gumo-cortex"],
      slugs: ["gumo-ia", "gumo-cortex"],
      repos: [],
      urlHosts: [],
    },
    product: CATALOG_PRODUCT_IA,
  },
];

/** Repositórios arquivados que não podem mais aparecer no catálogo. */
export const ARCHIVED_REPOS = ["mooyadev/gumo-cortex"];

function getUrlHost(value) {
  try {
    return new URL(String(value || "")).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function findCatalogMatch(products, match) {
  const list = Array.isArray(products) ? products : [];
  const byId = list.find((p) => match.ids.includes(p.id));
  if (byId) return byId;
  return (
    list.find(
      (p) =>
        match.slugs.includes(p.slug) ||
        (p.repo && match.repos.includes(p.repo)) ||
        match.urlHosts.includes(getUrlHost(p.prod_url)) ||
        match.urlHosts.includes(getUrlHost(p.health_url))
    ) || null
  );
}

/** Cores oficiais v2.7 por produto (Brand Kit). Aplicadas na revisão 2. */
export const OFFICIAL_PRODUCT_ACCENTS = [
  {
    accent: "#7C3AED", // Violeta Royal
    match: {
      ids: ["prod-site-gumo-vibe-tech"],
      slugs: ["site-gumo-vibe-tech"],
      repos: ["mooyadev/site-gumo-vibe-tech"],
      urlHosts: ["gumovibetech.com.br", "www.gumovibetech.com.br"],
    },
  },
  {
    accent: "#2563EB", // Azul Flow
    match: {
      ids: ["prod-gumo-flow"],
      slugs: ["gumo-flow"],
      repos: ["mooyadev/gumoflow"],
      urlHosts: ["flow.gumovibetech.com.br"],
    },
  },
  { accent: "#10B981", match: CATALOG_FIXES[0].match }, // Verde Esmeralda — Bid
  { accent: "#64748B", match: CATALOG_FIXES[1].match }, // Slate neutro — Docs
  { accent: "#06B6D4", match: CATALOG_FIXES[2].match }, // Ciano Elétrico — IA
  {
    accent: "#D97706", // Âmbar Cobre
    match: { ids: ["prod-gumo-radar"], slugs: ["gumo-radar"], repos: ["mooyadev/gumo-radar"], urlHosts: [] },
  },
  {
    accent: "#DB2777", // Magenta Pulso
    match: { ids: ["prod-gumo-hive"], slugs: ["gumo-hive"], repos: ["mooyadev/gumo-hive"], urlHosts: [] },
  },
];

async function listCatalogRows(db) {
  const { results } = await db
    .prepare("SELECT id, slug, name, version, prod_url, repo, health_url FROM products")
    .all();
  return results || [];
}

export async function syncProductCatalog(db) {
  const revisionRow = await db
    .prepare("SELECT value FROM app_meta WHERE key = 'catalog_revision'")
    .first();
  const currentRevision = Number(revisionRow?.value ?? 0);
  if (currentRevision >= CATALOG_REVISION) {
    return { applied: false };
  }

  if (currentRevision < 1) {
    await applyCatalogRevision1(db);
  }
  if (currentRevision < 2) {
    await applyOfficialAccents(db);
  }
  if (currentRevision < 3) {
    await applyMinimumVersions(db);
  }

  await db
    .prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('catalog_revision', ?)")
    .bind(String(CATALOG_REVISION))
    .run();

  return { applied: true };
}

async function applyMinimumVersions(db) {
  const rows = await listCatalogRows(db);
  for (const { version, match } of CATALOG_MIN_VERSIONS) {
    const existing = findCatalogMatch(rows, match);
    if (!existing) continue;
    if (compareVersions(existing.version, version) >= 0) continue;
    await db.prepare("UPDATE products SET version = ? WHERE id = ?").bind(version, existing.id).run();
  }
}

async function applyOfficialAccents(db) {
  const rows = await listCatalogRows(db);
  for (const { accent, match } of OFFICIAL_PRODUCT_ACCENTS) {
    const existing = findCatalogMatch(rows, match);
    if (!existing) continue;
    await db.prepare("UPDATE products SET accent = ? WHERE id = ?").bind(accent, existing.id).run();
  }
}

async function applyCatalogRevision1(db) {
  const { results } = await db
    .prepare("SELECT id, slug, name, version, prod_url, repo, health_url FROM products")
    .all();
  const current = results || [];

  for (const fix of CATALOG_FIXES) {
    const p = fix.product;
    const existing = findCatalogMatch(current, fix.match);

    if (existing) {
      // Slug só muda se não colidir com outra linha (UNIQUE)
      const slugTaken = current.some((row) => row.slug === p.slug && row.id !== existing.id);
      await db
        .prepare(
          `UPDATE products
           SET slug = ?, name = ?, accent = ?, type = ?, version = ?, status = ?,
               prod_url = ?, repo = ?, health_url = ?
           WHERE id = ?`
        )
        .bind(
          slugTaken ? existing.slug : p.slug,
          p.name,
          p.accent,
          p.type,
          p.version,
          p.status,
          p.prod_url,
          p.repo,
          p.health_url,
          existing.id
        )
        .run();
      continue;
    }

    const slugTaken = current.some((row) => row.slug === p.slug);
    await db
      .prepare(
        `INSERT OR IGNORE INTO products
          (id, slug, name, accent, type, version, status, prod_url, repo, health_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        p.id,
        slugTaken ? `${p.slug}-oficial` : p.slug,
        p.name,
        p.accent,
        p.type,
        p.version,
        p.status,
        p.prod_url,
        p.repo,
        p.health_url
      )
      .run();
  }

  for (const repo of ARCHIVED_REPOS) {
    await db.prepare("UPDATE products SET repo = '' WHERE repo = ?").bind(repo).run();
  }
}
