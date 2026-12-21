/**
 * Migrações aditivas de integridade (v1.3.0) — sem alterar SCHEMA_VERSION (= 7).
 *
 * Controladas por `app_meta.integrity_revision`, 100% idempotentes e sem introspecção proibida pelo D1
 * (colunas detectadas pelo SQL da tabela em sqlite_master). Mantido sem aliases "@/"
 * para ser testável com node --test + SQLite em memória.
 *
 * Revisão 1:
 * - UNIQUE em proposals.slug e licenses.license_key (os links públicos e as chaves
 *   Ed25519 nunca podem colidir, mesmo em bancos criados por versões antigas).
 * - Telemetria Gumô IA por ID estável: ai_telemetry_snapshots ganha `tenant_ref`
 *   (company_id do Flow / tenant_id do Bid), `limit_scope`, `limit_source` e
 *   `limit_locked` (cota definida no provisionamento, preservada na sincronização).
 *   O índice único por NOME é trocado por um único por (product_id, tenant_ref,
 *   month_key): renomear a empresa não cria outra linha, e duas empresas com o
 *   mesmo nome não se sobrescrevem.
 *
 * Revisão 2:
 * - Tabela `pilot_activity` (Health Score dos pilotos): uma linha por (produto, tenant),
 *   chave primária composta, com a última foto de atividade enviada pelo Flow/Bid.
 *
 * Revisão 3:
 * - Rastreamento de abertura das propostas: `proposals` ganha `first_viewed_at`,
 *   `last_viewed_at`, `view_count` (INTEGER DEFAULT 0) e `accepted_at` (se faltar), e a
 *   tabela `proposal_view_hits` guarda o debounce de 60 s por (proposta, hash do IP).
 */

import { PILOT_ACTIVITY_SCHEMA } from "./pilot-health.js";
import {
  PROPOSAL_VIEW_COLUMNS,
  PROPOSAL_VIEW_HITS_INDEX,
  PROPOSAL_VIEW_HITS_SCHEMA,
} from "./proposal-views.js";

export const INTEGRITY_REVISION = 3;

const TELEMETRY_COLUMNS = [
  ["tenant_ref", "TEXT"],
  ["limit_scope", "TEXT"],
  ["limit_source", "TEXT"],
  ["limit_locked", "INTEGER NOT NULL DEFAULT 0"],
];

async function tableSql(db, table) {
  const row = await db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
    .bind(table)
    .first();
  return String(row?.sql || "");
}

export async function hasColumn(db, table, column) {
  const sql = await tableSql(db, table);
  if (!sql) return false;
  return new RegExp(`(?:^|[,(\\s"\`])${column}(?=[\\s,)"\`]|$)`, "i").test(sql);
}

async function addColumnIfMissing(db, table, column, definition) {
  if (!(await tableSql(db, table))) return false;
  if (await hasColumn(db, table, column)) return false;
  try {
    await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
    return true;
  } catch (error) {
    // Outra instância pode ter criado a coluna ao mesmo tempo.
    if (/duplicate column name/i.test(String(error?.message || error))) return false;
    throw error;
  }
}

/**
 * Cria um índice UNIQUE sem derrubar o boot: se houver duplicatas legadas o erro é
 * registrado e a revisão segue (as tabelas originais já declaram UNIQUE na coluna).
 */
async function createUniqueIndexSafely(db, sql, warnings) {
  try {
    await db.prepare(sql).run();
    return true;
  } catch (error) {
    warnings.push(`${sql} → ${String(error?.message || error)}`);
    return false;
  }
}

export async function applyIntegrityMigrations(db) {
  if (!db || typeof db.prepare !== "function") {
    return { applied: false, warnings: [] };
  }

  await db
    .prepare("CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    .run();
  const row = await db
    .prepare("SELECT value FROM app_meta WHERE key = 'integrity_revision'")
    .first();
  if (Number(row?.value ?? 0) >= INTEGRITY_REVISION) {
    return { applied: false, warnings: [] };
  }

  const warnings = [];

  if (await tableSql(db, "proposals")) {
    await createUniqueIndexSafely(
      db,
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_proposals_slug_unique ON proposals(slug)",
      warnings
    );
  }
  if (await tableSql(db, "licenses")) {
    await createUniqueIndexSafely(
      db,
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_licenses_license_key_unique ON licenses(license_key)",
      warnings
    );
  }

  if (await tableSql(db, "ai_telemetry_snapshots")) {
    for (const [column, definition] of TELEMETRY_COLUMNS) {
      await addColumnIfMissing(db, "ai_telemetry_snapshots", column, definition);
    }
    await db
      .prepare(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_telemetry_unique_ref ON ai_telemetry_snapshots(product_id, tenant_ref, month_key)"
      )
      .run();
    await db.prepare("DROP INDEX IF EXISTS idx_ai_telemetry_unique_tenant").run();
    await db
      .prepare(
        "CREATE INDEX IF NOT EXISTS idx_ai_telemetry_tenant_name ON ai_telemetry_snapshots(product_id, tenant_name, month_key)"
      )
      .run();
  }

  // Revisão 2 — Health Score dos pilotos.
  await db.prepare(PILOT_ACTIVITY_SCHEMA).run();

  // Revisão 3 — rastreamento de abertura das propostas.
  if (await tableSql(db, "proposals")) {
    for (const [column, definition] of PROPOSAL_VIEW_COLUMNS) {
      await addColumnIfMissing(db, "proposals", column, definition);
    }
  }
  await db.prepare(PROPOSAL_VIEW_HITS_SCHEMA).run();
  await db.prepare(PROPOSAL_VIEW_HITS_INDEX).run();

  await db
    .prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('integrity_revision', ?)")
    .bind(String(INTEGRITY_REVISION))
    .run();

  if (warnings.length > 0) {
    console.warn("[gumo-nucleo] migração de integridade com avisos:", warnings);
  }
  return { applied: true, warnings };
}
