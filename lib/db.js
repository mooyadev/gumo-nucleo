import { getSafeCloudflareEnv } from "@/lib/cloudflare-env";
import { calculateActiveMrrCents, slugify } from "@/lib/metrics";
import { MONITOR_SCHEMA_STATEMENTS } from "@/lib/monitor";

export const SCHEMA_VERSION = 7;

// Cache por isolate para evitar consulta repetida à app_meta após bootstrap
const initializedDbs = new WeakSet();
const inFlightMigrations = new WeakMap();

export const INITIAL_PRODUCTS_SEED = [
  {
    id: "prod-gumo-flow",
    slug: "gumo-flow",
    name: "Gumô Flow",
    accent: "#7C3AED",
    type: "SaaS",
    version: "v1.4.0",
    status: "producao",
    prod_url: "https://flow.gumovibetech.com.br",
    repo: "mooyadev/gumoflow",
    health_url: "https://flow.gumovibetech.com.br/api/health",
  },
  {
    id: "prod-site-gumo-vibe-tech",
    slug: "site-gumo-vibe-tech",
    name: "Site Gumô Vibe Tech",
    accent: "#06B6D4",
    type: "Institucional",
    version: "v2.7.0",
    status: "producao",
    prod_url: "https://gumovibetech.com.br",
    repo: "mooyadev/site-gumo-vibe-tech",
    health_url: "https://gumovibetech.com.br/api/health",
  },
  {
    id: "prod-gumo-lances",
    slug: "gumo-lances",
    name: "Gumô Lances",
    accent: "#8B5CF6",
    type: "SaaS",
    version: "v0.4.0",
    status: "desenvolvimento",
    prod_url: "",
    repo: "mooyadev/gumo-lances",
    health_url: "",
  },
  {
    id: "prod-gumo-cortex",
    slug: "gumo-cortex",
    name: "Gumô Córtex",
    accent: "#06B6D4",
    type: "Agentes IA",
    version: "v0.2.0",
    status: "piloto",
    prod_url: "",
    repo: "mooyadev/gumo-cortex",
    health_url: "",
  },
  {
    id: "prod-gumo-radar",
    slug: "gumo-radar",
    name: "Gumô Radar",
    accent: "#10B981",
    type: "Monitoramento",
    version: "v0.1.0",
    status: "planejado",
    prod_url: "",
    repo: "mooyadev/gumo-radar",
    health_url: "",
  },
  {
    id: "prod-gumo-hive",
    slug: "gumo-hive",
    name: "Gumô Hive",
    accent: "#F59E0B",
    type: "Orquestração",
    version: "v0.1.0",
    status: "planejado",
    prod_url: "",
    repo: "mooyadev/gumo-hive",
    health_url: "",
  },
];

export const INITIAL_INFRA_COSTS_SEED = [
  {
    id: "infra-google-ai-pro",
    name: "Google AI Pro",
    cost_cents: 9699,
    cycle: "mensal",
    renew_info: "Renovação mensal · Plano de IA do fundador",
    status: "ativo",
  },
  {
    id: "infra-cloudflare-free-tier",
    name: "Cloudflare Workers / D1 / R2 (Free Tier)",
    cost_cents: 0,
    cycle: "mensal",
    renew_info: "Free Tier ativo · Edge global, D1 e R2",
    status: "ativo",
  },
];

export async function getD1Binding() {
  const cfEnv = await getSafeCloudflareEnv();
  const db = cfEnv?.DB;
  if (!db || typeof db.prepare !== "function") {
    return null;
  }
  return db;
}

async function runMigrationsAndSeed(db) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )`
    )
    .run();

  const versionRow = await db
    .prepare("SELECT value FROM app_meta WHERE key = 'schema_version'")
    .first();
  const currentVersion = Number(versionRow?.value ?? 0);

  if (currentVersion >= SCHEMA_VERSION) {
    return;
  }

  // Migração v1 — tabelas + índices idempotentes (sem PRAGMA, 100% compatível com Cloudflare D1)
  if (currentVersion < 1) {
    const v1Statements = [
      `CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        accent TEXT NOT NULL DEFAULT '#7C3AED',
        type TEXT NOT NULL DEFAULT 'SaaS',
        version TEXT NOT NULL DEFAULT 'v0.1.0',
        status TEXT NOT NULL DEFAULT 'planejado',
        prod_url TEXT NOT NULL DEFAULT '',
        repo TEXT NOT NULL DEFAULT '',
        health_url TEXT NOT NULL DEFAULT '',
        last_http_status INTEGER,
        last_latency_ms INTEGER,
        last_checked_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      `CREATE INDEX IF NOT EXISTS idx_products_status ON products(status)`,
      `CREATE INDEX IF NOT EXISTS idx_products_slug ON products(slug)`,
      `CREATE TABLE IF NOT EXISTS infra_costs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        cost_cents INTEGER NOT NULL DEFAULT 0,
        cycle TEXT NOT NULL DEFAULT 'mensal',
        renew_info TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'ativo',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      `CREATE INDEX IF NOT EXISTS idx_infra_costs_status ON infra_costs(status)`,
      `CREATE INDEX IF NOT EXISTS idx_infra_costs_cycle ON infra_costs(cycle)`,
    ];

    for (const sql of v1Statements) {
      await db.prepare(sql).run();
    }

    // Seed idempotente inicial (executado somente na transição de versão 0 -> 1)
    if (currentVersion === 0) {
      const productStmt = db.prepare(
        `INSERT OR IGNORE INTO products
          (id, slug, name, accent, type, version, status, prod_url, repo, health_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      const infraStmt = db.prepare(
        `INSERT OR IGNORE INTO infra_costs
          (id, name, cost_cents, cycle, renew_info, status)
         VALUES (?, ?, ?, ?, ?, ?)`
      );

      const seedBatch = [
        ...INITIAL_PRODUCTS_SEED.map((p) =>
          productStmt.bind(
            p.id,
            p.slug,
            p.name,
            p.accent,
            p.type,
            p.version,
            p.status,
            p.prod_url,
            p.repo,
            p.health_url
          )
        ),
        ...INITIAL_INFRA_COSTS_SEED.map((c) =>
          infraStmt.bind(c.id, c.name, c.cost_cents, c.cycle, c.renew_info, c.status)
        ),
      ];

      if (typeof db.batch === "function") {
        await db.batch(seedBatch);
      } else {
        for (const bound of seedBatch) {
          await bound.run();
        }
      }
    }
  }

  // Migração v2 — Motor de Licenças Ed25519 (Web + Desktop) + Auditoria
  if (currentVersion < 2) {
    const v2Statements = [
      `CREATE TABLE IF NOT EXISTS licenses (
        id TEXT PRIMARY KEY,
        license_key TEXT UNIQUE NOT NULL,
        product_slug TEXT NOT NULL,
        license_type TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        customer_email TEXT,
        customer_doc TEXT,
        plan TEXT NOT NULL DEFAULT 'pro',
        status TEXT NOT NULL DEFAULT 'active',
        max_seats INTEGER NOT NULL DEFAULT 1,
        machine_id TEXT,
        expires_at TEXT,
        signed_token TEXT NOT NULL,
        notes TEXT,
        last_verified_at TEXT,
        verify_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_licenses_product_slug ON licenses(product_slug)`,
      `CREATE INDEX IF NOT EXISTS idx_licenses_status ON licenses(status)`,
      `CREATE INDEX IF NOT EXISTS idx_licenses_license_key ON licenses(license_key)`,
      `CREATE TABLE IF NOT EXISTS license_events (
        id TEXT PRIMARY KEY,
        license_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        machine_id TEXT,
        detail TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_license_events_license_created ON license_events(license_id, created_at)`,
    ];

    for (const sql of v2Statements) {
      await db.prepare(sql).run();
    }
  }

  // Migração v3 — Clientes & MRR Real + Cobranças Pix + Portal Público de Propostas (zero seed financeiro fictício)
  if (currentVersion < 3) {
    const v3Statements = [
      `CREATE TABLE IF NOT EXISTS clients (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        contact_name TEXT,
        email TEXT,
        phone TEXT,
        document TEXT,
        product_slug TEXT NOT NULL,
        plan_name TEXT NOT NULL DEFAULT 'Pro',
        mrr_cents INTEGER NOT NULL DEFAULT 0,
        billing_cycle TEXT NOT NULL DEFAULT 'monthly',
        billing_day INTEGER NOT NULL DEFAULT 10,
        status TEXT NOT NULL DEFAULT 'active',
        contract_status TEXT NOT NULL DEFAULT 'pending',
        license_id TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_clients_status ON clients(status)`,
      `CREATE INDEX IF NOT EXISTS idx_clients_product_slug ON clients(product_slug)`,
      `CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY,
        client_id TEXT NOT NULL,
        reference_month TEXT NOT NULL,
        description TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        due_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        paid_at TEXT,
        pix_payload TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_invoices_client_month ON invoices(client_id, reference_month)`,
      `CREATE INDEX IF NOT EXISTS idx_invoices_status_due ON invoices(status, due_date)`,
      `CREATE TABLE IF NOT EXISTS proposals (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        client_id TEXT,
        client_name TEXT NOT NULL,
        product_slug TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        deliverables_json TEXT NOT NULL,
        setup_cents INTEGER NOT NULL DEFAULT 0,
        mrr_cents INTEGER NOT NULL DEFAULT 0,
        valid_until TEXT,
        status TEXT NOT NULL DEFAULT 'sent',
        accepted_at TEXT,
        accepted_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_proposals_slug ON proposals(slug)`,
    ];

    for (const sql of v3Statements) {
      await db.prepare(sql).run();
    }
  }

  // Migração v4 — Brand Kit & Cloudflare R2 (brand_assets) + Estúdio de Conteúdo (content_items)
  if (currentVersion < 4) {
    const v4Statements = [
      `CREATE TABLE IF NOT EXISTS brand_assets (
        id TEXT PRIMARY KEY,
        product_slug TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        file_name TEXT NOT NULL,
        r2_key TEXT UNIQUE NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        tags TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_brand_assets_product_category ON brand_assets(product_slug, category)`,
      `CREATE TABLE IF NOT EXISTS content_items (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        product_slug TEXT NOT NULL,
        channel TEXT NOT NULL DEFAULT 'instagram',
        format TEXT NOT NULL DEFAULT 'carousel',
        status TEXT NOT NULL DEFAULT 'idea',
        hook TEXT,
        caption TEXT,
        cta TEXT,
        scheduled_for TEXT,
        published_url TEXT,
        asset_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_content_items_status_product ON content_items(status, product_slug)`,
      `CREATE INDEX IF NOT EXISTS idx_content_items_scheduled_for ON content_items(scheduled_for)`,
    ];

    for (const sql of v4Statements) {
      await db.prepare(sql).run();
    }
  }

  // Migração v5 — Córtex de Ideias, Feedbacks de Pilotos, Radar de Concorrentes e Simulador de Precificação
  if (currentVersion < 5) {
    const v5Statements = [
      `CREATE TABLE IF NOT EXISTS ideas (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        product_slug TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'feature',
        impact INTEGER NOT NULL DEFAULT 3,
        effort INTEGER NOT NULL DEFAULT 3,
        priority_score INTEGER NOT NULL DEFAULT 50,
        status TEXT NOT NULL DEFAULT 'inbox',
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_ideas_status_score ON ideas(status, priority_score DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_ideas_product_slug ON ideas(product_slug)`,
      `CREATE TABLE IF NOT EXISTS pilot_feedbacks (
        id TEXT PRIMARY KEY,
        product_slug TEXT NOT NULL,
        client_name TEXT NOT NULL,
        channel TEXT NOT NULL DEFAULT 'whatsapp',
        type TEXT NOT NULL DEFAULT 'melhoria',
        severity TEXT NOT NULL DEFAULT 'media',
        status TEXT NOT NULL DEFAULT 'aberto',
        summary TEXT NOT NULL,
        details TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_pilot_feedbacks_status_severity ON pilot_feedbacks(status, severity)`,
      `CREATE INDEX IF NOT EXISTS idx_pilot_feedbacks_product_slug ON pilot_feedbacks(product_slug)`,
      `CREATE TABLE IF NOT EXISTS competitors (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        product_slug TEXT NOT NULL,
        website TEXT,
        pricing_summary TEXT,
        strengths TEXT,
        weaknesses TEXT,
        our_edge TEXT,
        threat_level TEXT NOT NULL DEFAULT 'medio',
        last_checked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_competitors_product_threat ON competitors(product_slug, threat_level)`,
      `CREATE TABLE IF NOT EXISTS pricing_scenarios (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        product_slug TEXT NOT NULL,
        setup_fee_cents INTEGER NOT NULL DEFAULT 0,
        monthly_price_cents INTEGER NOT NULL DEFAULT 0,
        estimated_clients INTEGER NOT NULL DEFAULT 1,
        variable_cost_cents INTEGER NOT NULL DEFAULT 0,
        fixed_infra_cents INTEGER NOT NULL DEFAULT 0,
        churn_rate_pct REAL NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_pricing_scenarios_product_slug ON pricing_scenarios(product_slug)`,
    ];

    for (const sql of v5Statements) {
      await db.prepare(sql).run();
    }
  }

  // Migração v6 — Portal Interno de Governança (repo_registry_sync) + Telemetria Gumô IA (ai_telemetry_snapshots)
  if (currentVersion < 6) {
    const v6Statements = [
      `CREATE TABLE IF NOT EXISTS repo_registry_sync (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        repo TEXT NOT NULL,
        manifest_version TEXT NOT NULL DEFAULT '',
        live_version TEXT NOT NULL DEFAULT '',
        commit_sha TEXT NOT NULL DEFAULT '',
        changelog_excerpt TEXT NOT NULL DEFAULT '',
        guardrails_ok INTEGER NOT NULL DEFAULT 1,
        synced_at TEXT NOT NULL
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_repo_registry_sync_product ON repo_registry_sync(product_id)`,
      `CREATE INDEX IF NOT EXISTS idx_repo_registry_sync_repo ON repo_registry_sync(repo)`,
      `CREATE INDEX IF NOT EXISTS idx_repo_registry_sync_synced_at ON repo_registry_sync(synced_at DESC)`,
      `CREATE TABLE IF NOT EXISTS ai_telemetry_snapshots (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        tenant_name TEXT NOT NULL,
        month_key TEXT NOT NULL,
        messages_used INTEGER NOT NULL DEFAULT 0,
        messages_limit INTEGER NOT NULL DEFAULT 200,
        captured_at TEXT NOT NULL
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_telemetry_unique_tenant ON ai_telemetry_snapshots(product_id, tenant_name, month_key)`,
      `CREATE INDEX IF NOT EXISTS idx_ai_telemetry_month_product ON ai_telemetry_snapshots(month_key, product_id)`,
    ];

    for (const sql of v6Statements) {
      await db.prepare(sql).run();
    }
  }

  // Migração v7 — Monitoramento Automático 24h (monitor_checks) + estado anti-spam de alertas (monitor_alerts)
  if (currentVersion < 7) {
    for (const sql of MONITOR_SCHEMA_STATEMENTS) {
      await db.prepare(sql).run();
    }
  }

  await db
    .prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('schema_version', ?)")
    .bind(String(SCHEMA_VERSION))
    .run();
}

/**
 * Garante schema e seed inicial no D1 com tabela app_meta + cache por isolate.
 * Deduplica concorrência em cold start.
 */
export async function ensureSchema(db) {
  if (!db) {
    throw new Error("Binding D1 (DB) não configurado neste ambiente.");
  }

  if (initializedDbs.has(db)) {
    return;
  }

  let pending = inFlightMigrations.get(db);
  if (!pending) {
    pending = runMigrationsAndSeed(db)
      .then(() => {
        initializedDbs.add(db);
      })
      .finally(() => {
        inFlightMigrations.delete(db);
      });
    inFlightMigrations.set(db, pending);
  }

  await pending;
}

export async function getReadyDb() {
  const db = await getD1Binding();
  if (!db) return null;
  await ensureSchema(db);
  return db;
}

/* ============================================================================
   Queries & Mutations — Products
   ============================================================================ */

export async function listProducts(db) {
  const { results } = await db
    .prepare(
      `SELECT id, slug, name, accent, type, version, status, prod_url, repo,
              health_url, last_http_status, last_latency_ms, last_checked_at, created_at
       FROM products
       ORDER BY
         CASE status
           WHEN 'producao' THEN 1
           WHEN 'piloto' THEN 2
           WHEN 'desenvolvimento' THEN 3
           WHEN 'planejado' THEN 4
           ELSE 5
         END ASC,
         created_at ASC`
    )
    .all();

  return results || [];
}

export async function getProductById(db, id) {
  return db
    .prepare(
      `SELECT id, slug, name, accent, type, version, status, prod_url, repo,
              health_url, last_http_status, last_latency_ms, last_checked_at, created_at
       FROM products
       WHERE id = ?`
    )
    .bind(id)
    .first();
}

export async function createProduct(db, input) {
  const name = String(input?.name || "").trim();
  if (!name) {
    throw new Error("Nome do produto é obrigatório.");
  }

  const baseSlug = slugify(input?.slug || name) || `produto-${Date.now()}`;
  const existingSlug = await db
    .prepare("SELECT id FROM products WHERE slug = ?")
    .bind(baseSlug)
    .first();
  const slug = existingSlug ? `${baseSlug}-${Math.random().toString(36).slice(2, 6)}` : baseSlug;

  const id = `prod-${globalThis.crypto.randomUUID()}`;
  const accent = /^#[0-9A-Fa-f]{6}$/.test(String(input?.accent || "").trim())
    ? String(input.accent).trim()
    : "#7C3AED";
  const type = String(input?.type || "SaaS").trim().slice(0, 40) || "SaaS";
  const version = String(input?.version || "v0.1.0").trim().slice(0, 24) || "v0.1.0";
  const status = normalizeProductStatus(input?.status);
  const prodUrl = String(input?.prod_url || "").trim().slice(0, 300);
  const repo = String(input?.repo || "").trim().slice(0, 120);
  const healthUrl = String(input?.health_url || prodUrl).trim().slice(0, 300);

  await db
    .prepare(
      `INSERT INTO products (id, slug, name, accent, type, version, status, prod_url, repo, health_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, slug, name.slice(0, 80), accent, type, version, status, prodUrl, repo, healthUrl)
    .run();

  return getProductById(db, id);
}

export async function updateProduct(db, id, patch) {
  const current = await getProductById(db, id);
  if (!current) return null;

  const name =
    patch?.name !== undefined ? String(patch.name).trim().slice(0, 80) : current.name;
  if (!name) {
    throw new Error("Nome do produto não pode ficar vazio.");
  }

  const accent =
    patch?.accent !== undefined && /^#[0-9A-Fa-f]{6}$/.test(String(patch.accent).trim())
      ? String(patch.accent).trim()
      : current.accent;
  const type =
    patch?.type !== undefined
      ? String(patch.type).trim().slice(0, 40) || "SaaS"
      : current.type;
  const version =
    patch?.version !== undefined
      ? String(patch.version).trim().slice(0, 24) || "v0.1.0"
      : current.version;
  const status =
    patch?.status !== undefined ? normalizeProductStatus(patch.status) : current.status;
  const prodUrl =
    patch?.prod_url !== undefined
      ? String(patch.prod_url).trim().slice(0, 300)
      : current.prod_url;
  const repo =
    patch?.repo !== undefined ? String(patch.repo).trim().slice(0, 120) : current.repo;
  const healthUrl =
    patch?.health_url !== undefined
      ? String(patch.health_url).trim().slice(0, 300)
      : current.health_url;

  await db
    .prepare(
      `UPDATE products
       SET name = ?, accent = ?, type = ?, version = ?, status = ?,
           prod_url = ?, repo = ?, health_url = ?
       WHERE id = ?`
    )
    .bind(name, accent, type, version, status, prodUrl, repo, healthUrl, id)
    .run();

  return getProductById(db, id);
}

export async function deleteProduct(db, id) {
  const result = await db.prepare("DELETE FROM products WHERE id = ?").bind(id).run();
  return Number(result?.meta?.changes ?? 0) > 0;
}

export async function recordProductUptime(
  db,
  id,
  { httpStatus, latencyMs, checkedAt, version = null }
) {
  const normalizedVersion =
    typeof version === "string" && version.trim().length > 0
      ? version.trim().slice(0, 24)
      : null;

  if (normalizedVersion) {
    await db
      .prepare(
        `UPDATE products
         SET last_http_status = ?, last_latency_ms = ?, last_checked_at = ?, version = ?
         WHERE id = ?`
      )
      .bind(httpStatus, latencyMs, checkedAt, normalizedVersion, id)
      .run();

    // Sincroniza live_version na tabela de governança (ignora silenciosamente se não houver registro)
    try {
      await db
        .prepare(`UPDATE repo_registry_sync SET live_version = ? WHERE product_id = ?`)
        .bind(normalizedVersion, id)
        .run();
    } catch {
      // ignora em bancos sem tabela v6
    }
    return;
  }

  await db
    .prepare(
      `UPDATE products
       SET last_http_status = ?, last_latency_ms = ?, last_checked_at = ?
       WHERE id = ?`
    )
    .bind(httpStatus, latencyMs, checkedAt, id)
    .run();
}

/* ============================================================================
   Queries & Mutations — Infra Costs
   ============================================================================ */

export async function listInfraCosts(db) {
  const { results } = await db
    .prepare(
      `SELECT id, name, cost_cents, cycle, renew_info, status, created_at
       FROM infra_costs
       ORDER BY
         CASE status WHEN 'ativo' THEN 1 WHEN 'pausado' THEN 2 ELSE 3 END ASC,
         cost_cents DESC,
         created_at ASC`
    )
    .all();

  return results || [];
}

export async function getInfraCostById(db, id) {
  return db
    .prepare(
      `SELECT id, name, cost_cents, cycle, renew_info, status, created_at
       FROM infra_costs
       WHERE id = ?`
    )
    .bind(id)
    .first();
}

export async function createInfraCost(db, input) {
  const name = String(input?.name || "").trim();
  if (!name) {
    throw new Error("Nome do custo de infra é obrigatório.");
  }

  const id = `infra-${globalThis.crypto.randomUUID()}`;
  const costCents = Math.max(0, Math.round(Number(input?.cost_cents) || 0));
  const cycle = normalizeCostCycle(input?.cycle);
  const renewInfo = String(input?.renew_info || "").trim().slice(0, 160);
  const status = normalizeCostStatus(input?.status);

  await db
    .prepare(
      `INSERT INTO infra_costs (id, name, cost_cents, cycle, renew_info, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(id, name.slice(0, 100), costCents, cycle, renewInfo, status)
    .run();

  return getInfraCostById(db, id);
}

export async function updateInfraCost(db, id, patch) {
  const current = await getInfraCostById(db, id);
  if (!current) return null;

  const name =
    patch?.name !== undefined ? String(patch.name).trim().slice(0, 100) : current.name;
  if (!name) {
    throw new Error("Nome do custo não pode ficar vazio.");
  }

  const costCents =
    patch?.cost_cents !== undefined
      ? Math.max(0, Math.round(Number(patch.cost_cents) || 0))
      : current.cost_cents;
  const cycle =
    patch?.cycle !== undefined ? normalizeCostCycle(patch.cycle) : current.cycle;
  const renewInfo =
    patch?.renew_info !== undefined
      ? String(patch.renew_info).trim().slice(0, 160)
      : current.renew_info;
  const status =
    patch?.status !== undefined ? normalizeCostStatus(patch.status) : current.status;

  await db
    .prepare(
      `UPDATE infra_costs
       SET name = ?, cost_cents = ?, cycle = ?, renew_info = ?, status = ?
       WHERE id = ?`
    )
    .bind(name, costCents, cycle, renewInfo, status, id)
    .run();

  return getInfraCostById(db, id);
}

export async function deleteInfraCost(db, id) {
  const result = await db.prepare("DELETE FROM infra_costs WHERE id = ?").bind(id).run();
  return Number(result?.meta?.changes ?? 0) > 0;
}

/* ============================================================================
   Carregamento paralelo para Cockpit / Layout / Infra
   ============================================================================ */

export async function loadOperationalData() {
  try {
    const db = await getReadyDb();
    if (!db) {
      return {
        dbReady: false,
        dbError:
          "Binding D1 (DB) não encontrado neste ambiente. Crie o banco na Cloudflare e atualize database_id em wrangler.jsonc.",
        products: INITIAL_PRODUCTS_SEED.map((p) => ({
          ...p,
          last_http_status: null,
          last_latency_ms: null,
          last_checked_at: null,
        })),
        infraCosts: INITIAL_INFRA_COSTS_SEED,
        mrrCents: 0,
        activeClientsCount: 0,
      };
    }

    const [products, infraCosts, activeClientsRes] = await Promise.all([
      listProducts(db),
      listInfraCosts(db),
      db
        .prepare("SELECT status, mrr_cents, billing_cycle FROM clients WHERE status = 'active'")
        .all(),
    ]);

    const activeClients = activeClientsRes?.results || [];
    const mrrCents = calculateActiveMrrCents(activeClients);

    return {
      dbReady: true,
      dbError: null,
      products,
      infraCosts,
      mrrCents,
      activeClientsCount: activeClients.length,
    };
  } catch (error) {
    return {
      dbReady: false,
      dbError:
        error?.message ||
        "Não foi possível conectar ao D1. Verifique o binding DB em wrangler.jsonc.",
      products: INITIAL_PRODUCTS_SEED.map((p) => ({
        ...p,
        last_http_status: null,
        last_latency_ms: null,
        last_checked_at: null,
      })),
      infraCosts: INITIAL_INFRA_COSTS_SEED,
      mrrCents: 0,
      activeClientsCount: 0,
    };
  }
}

function normalizeProductStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  const allowed = ["producao", "piloto", "desenvolvimento", "planejado", "pausado"];
  return allowed.includes(normalized) ? normalized : "planejado";
}

function normalizeCostCycle(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "anual" ? "anual" : "mensal";
}

function normalizeCostStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  const allowed = ["ativo", "pausado", "cancelado"];
  return allowed.includes(normalized) ? normalized : "ativo";
}
