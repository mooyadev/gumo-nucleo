import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import {
  AssetEngineError,
  MAX_ASSET_BYTES,
  buildOfficial04ASvg,
  buildR2Key,
  deleteAsset,
  getAssetStream,
  listAssets,
  updateAssetMeta,
  uploadAsset,
} from "../lib/assets-engine.js";
import {
  createContent,
  deleteContent,
  formatMuseBrief,
  listContent,
  updateContent,
} from "../lib/content-engine.js";

/**
 * Adaptador D1 em memória sobre node:sqlite para exercitar SQL real da Onda 4 sem PRAGMA.
 */
function createInMemoryD1() {
  const sqlite = new DatabaseSync(":memory:");

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS brand_assets (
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
    );
    CREATE INDEX IF NOT EXISTS idx_brand_assets_product_category ON brand_assets(product_slug, category);
    CREATE TABLE IF NOT EXISTS content_items (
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
    );
    CREATE INDEX IF NOT EXISTS idx_content_items_status_product ON content_items(status, product_slug);
    CREATE INDEX IF NOT EXISTS idx_content_items_scheduled_for ON content_items(scheduled_for);
  `);

  function makeStatement(sql, params = []) {
    return {
      bind(...args) {
        return makeStatement(sql, args);
      },
      async first() {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...params);
        return row ?? null;
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const results = stmt.all(...params);
        return { results };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...params);
        return { success: true, meta: { changes: Number(info.changes || 0) } };
      },
    };
  }

  return {
    prepare(sql) {
      return makeStatement(sql);
    },
  };
}

/**
 * Mock em memória compatível com a interface R2Bucket da Cloudflare.
 */
function createInMemoryR2() {
  const store = new Map();

  return {
    store,
    async put(key, value, options = {}) {
      const bytes =
        value instanceof ArrayBuffer
          ? new Uint8Array(value)
          : ArrayBuffer.isView(value)
          ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
          : new TextEncoder().encode(String(value));
      const etag = `"mock-${key.length}-${bytes.byteLength}"`;
      store.set(key, {
        key,
        body: bytes,
        size: bytes.byteLength,
        httpMetadata: options.httpMetadata || {},
        httpEtag: etag,
      });
      return { key, size: bytes.byteLength, httpEtag: etag };
    },
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      return {
        ...entry,
        async arrayBuffer() {
          return entry.body.buffer.slice(
            entry.body.byteOffset,
            entry.body.byteOffset + entry.body.byteLength
          );
        },
      };
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

function walkJsFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === ".git") continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      walkJsFiles(full, out);
    } else if (/\.(js|mjs|cjs|ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

test("1. Brand Kit & R2: upload, filtros, download, exclusão sincronizada e R2_NOT_CONFIGURED", async () => {
  const db = createInMemoryD1();
  const r2 = createInMemoryR2();
  const nowIso = "2026-12-16T16:00:00.000Z";
  const nowMs = 1_797_436_800_000;

  // Sem bucket configurado -> listagem funciona, upload retorna 503 R2_NOT_CONFIGURED
  const emptyList = await listAssets(db);
  assert.equal(emptyList.assets.length, 0);

  await assert.rejects(
    () =>
      uploadAsset(db, null, {
        file_name: "logo.svg",
        mime_type: "image/svg+xml",
        body: new TextEncoder().encode("<svg/>"),
        product_slug: "gumo-flow",
        category: "logo",
        title: "Logo Flow",
      }),
    (err) =>
      err instanceof AssetEngineError &&
      err.statusCode === 503 &&
      err.code === "R2_NOT_CONFIGURED"
  );

  // Chave R2 limpa
  assert.equal(
    buildR2Key("gumo-flow", "logo", "Logo Oficial Flow (v2.7).svg", nowMs),
    `gumo-flow/logo/${nowMs}-logo-oficial-flow-v2-7.svg`
  );

  // Upload 1: SVG oficial 04A do Gumô Flow
  const svgContent = buildOfficial04ASvg("#2563EB");
  assert.ok(svgContent.includes("#2563EB"));
  assert.ok(svgContent.includes("M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z"));

  const svgBytes = new TextEncoder().encode(svgContent);
  const uploaded1 = await uploadAsset(
    db,
    r2,
    {
      file_name: "Logo Flow 04A.svg",
      mime_type: "image/svg+xml",
      body: svgBytes,
      product_slug: "gumo-flow",
      category: "logo",
      title: "Logo Oficial Gumô Flow",
      tags: "v2.7, svg, 04a",
      notes: "Versão oficial Azul Flow",
    },
    { nowIso, nowMs }
  );

  assert.ok(uploaded1.id.startsWith("ast-"));
  assert.equal(uploaded1.r2_key, `gumo-flow/logo/${nowMs}-logo-flow-04a.svg`);
  assert.equal(uploaded1.size_bytes, svgBytes.byteLength);
  assert.equal(r2.store.has(uploaded1.r2_key), true);

  // Upload 2: Deck PDF do Gumô Lances
  const pdfBytes = new TextEncoder().encode("%PDF-1.4 fake-deck-content");
  const uploaded2 = await uploadAsset(
    db,
    r2,
    {
      file_name: "Pitch Deck Lances.pdf",
      mime_type: "application/pdf",
      body: pdfBytes,
      product_slug: "gumo-lances",
      category: "deck",
      title: "Deck Comercial Gumô Lances",
      tags: "pitch, vendas",
    },
    { nowIso, nowMs: nowMs + 1000 }
  );

  // Valida limite de 25 MB
  await assert.rejects(
    () =>
      uploadAsset(db, r2, {
        file_name: "gigante.bin",
        mime_type: "application/octet-stream",
        body: new Uint8Array(MAX_ASSET_BYTES + 1),
        product_slug: "gumo-vibe-tech",
        category: "other",
      }),
    (err) =>
      err instanceof AssetEngineError &&
      err.statusCode === 413 &&
      err.code === "FILE_TOO_LARGE"
  );

  // Listagem filtrada e estatísticas
  const allRes = await listAssets(db);
  assert.equal(allRes.stats.totalCount, 2);
  assert.equal(allRes.stats.totalBytes, svgBytes.byteLength + pdfBytes.byteLength);

  const flowLogos = await listAssets(db, { product: "gumo-flow", category: "logo" });
  assert.equal(flowLogos.assets.length, 1);
  assert.equal(flowLogos.assets[0].id, uploaded1.id);

  const searchPitch = await listAssets(db, { q: "pitch" });
  assert.equal(searchPitch.assets.length, 1);
  assert.equal(searchPitch.assets[0].id, uploaded2.id);

  // Atualização de metadados
  const updated = await updateAssetMeta(
    db,
    uploaded1.id,
    { title: "Logo Flow v2.7 Final", tags: "v2.7, oficial" },
    { nowIso }
  );
  assert.equal(updated.title, "Logo Flow v2.7 Final");

  // Download (streaming) com R2 conectado e sem R2
  const streamNoR2 = await getAssetStream(db, null, uploaded1.id);
  assert.equal(streamNoR2.statusCode, 503);
  assert.equal(streamNoR2.code, "R2_NOT_CONFIGURED");

  const streamOk = await getAssetStream(db, r2, uploaded1.id);
  assert.equal(streamOk.statusCode, 200);
  assert.equal(streamOk.contentType, "image/svg+xml");
  assert.ok(streamOk.etag);
  assert.equal(new TextDecoder().decode(streamOk.body), svgContent);

  // Exclusão sincronizada: remove do R2 e do D1
  const delRes = await deleteAsset(db, r2, uploaded1.id);
  assert.equal(delRes.deleted, true);
  assert.equal(r2.store.has(uploaded1.r2_key), false);

  const afterDel = await listAssets(db);
  assert.equal(afterDel.assets.length, 1);
  assert.equal(afterDel.assets[0].id, uploaded2.id);
});

test("2. Estúdio de Conteúdo: CRUD completo, transição de status e formatMuseBrief v2.7", async () => {
  const db = createInMemoryD1();
  const nowIso = "2026-12-16T16:30:00.000Z";

  const p1 = await createContent(
    db,
    {
      title: "Carrossel Lançamento Gumô Flow + Pix Automático",
      product_slug: "gumo-flow",
      channel: "instagram",
      format: "carousel",
      status: "idea",
      hook: "Você ainda envia PDF sem Pix e perde venda no WhatsApp?",
      caption: "Slide 1: O gargalo do orçamento manual.\nSlide 2: Link público + Pix Copia e Cola.",
      cta: "Comente FLOW para receber o acesso.",
      scheduled_for: "2026-12-20",
    },
    { nowIso }
  );

  assert.ok(p1.id.startsWith("cnt-"));
  assert.equal(p1.status, "idea");

  const p2 = await createContent(
    db,
    {
      title: "Demo Gumô Córtex no YouTube",
      product_slug: "gumo-cortex",
      channel: "youtube",
      format: "reel",
      status: "draft",
      hook: "Agentes autônomos operando 24/7 na Cloudflare.",
    },
    { nowIso }
  );

  // Contadores iniciais
  let listed = await listContent(db);
  assert.equal(listed.counts.idea, 1);
  assert.equal(listed.counts.draft, 1);
  assert.equal(listed.counts.ideasAndDrafts, 2);

  // Transição de status: idea -> review -> scheduled -> published
  await updateContent(db, p1.id, { status: "review" }, { nowIso });
  await updateContent(db, p1.id, { status: "scheduled" }, { nowIso });
  const published = await updateContent(
    db,
    p1.id,
    { status: "published", published_url: "https://instagram.com/p/gumoflow" },
    { nowIso }
  );
  assert.equal(published.status, "published");
  assert.equal(published.published_url, "https://instagram.com/p/gumoflow");

  listed = await listContent(db);
  assert.equal(listed.counts.published, 1);
  assert.equal(listed.counts.draft, 1);
  assert.equal(listed.counts.idea, 0);

  // Filtro por produto/canal
  const igItems = await listContent(db, { channel: "instagram", product: "gumo-flow" });
  assert.equal(igItems.items.length, 1);
  assert.equal(igItems.items[0].id, p1.id);

  // formatMuseBrief gera briefing v2.7 com produto, cor oficial, formato, gancho, legenda e CTA
  const brief = formatMuseBrief(published);
  assert.ok(brief.includes("BRIEFING MUSE"));
  assert.ok(brief.includes("Gumô Flow"));
  assert.ok(brief.includes("#2563EB"));
  assert.ok(brief.includes("Carrossel"));
  assert.ok(brief.includes("Você ainda envia PDF sem Pix"));
  assert.ok(brief.includes("O gargalo do orçamento manual"));
  assert.ok(brief.includes("Comente FLOW"));

  // Exclusão
  assert.equal(await deleteContent(db, p2.id), true);
  const afterDelete = await listContent(db);
  assert.equal(afterDelete.items.length, 1);
});

test("3. Regressão Onda 4: SCHEMA_VERSION = 4, zero PRAGMA, wrangler.jsonc com R2 ASSETS_BUCKET, sem badges Onda 4 e min-width month", () => {
  const repoRoot = fileURLToPath(new URL("../", import.meta.url));
  const dirsToScan = ["app", "lib", "components"];
  const allFiles = dirsToScan.flatMap((d) => walkJsFiles(join(repoRoot, d)));

  assert.ok(allFiles.length > 15);

  for (const filePath of allFiles) {
    const raw = readFileSync(filePath, "utf8");
    const withoutComments = raw
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.equal(
      /\bPRAGMA\b/i.test(withoutComments),
      false,
      `Uso proibido de PRAGMA encontrado em ${filePath}`
    );
  }

  const dbSource = readFileSync(join(repoRoot, "lib/db.js"), "utf8");
  const versionMatch = dbSource.match(/export const SCHEMA_VERSION = (\d+);/);
  assert.ok(versionMatch && Number(versionMatch[1]) >= 4);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS brand_assets/);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS content_items/);
  assert.match(dbSource, /idx_brand_assets_product_category/);
  assert.match(dbSource, /idx_content_items_status_product/);
  assert.match(dbSource, /idx_content_items_scheduled_for/);

  const navSource = readFileSync(join(repoRoot, "lib/navigation.js"), "utf8");
  assert.equal(navSource.includes('wave: "Onda 4"'), false);

  const wranglerRaw = readFileSync(join(repoRoot, "wrangler.jsonc"), "utf8").replace(
    /^\s*\/\/.*$/gm,
    ""
  );
  const wrangler = JSON.parse(wranglerRaw);
  assert.equal(wrangler.keep_vars, true);
  assert.ok(wrangler.d1_databases?.[0]?.database_id);
  assert.deepEqual(wrangler.r2_buckets, [
    { binding: "ASSETS_BUCKET", bucket_name: "gumo-nucleo-assets" },
  ]);

  const cssSource = readFileSync(join(repoRoot, "app/globals.css"), "utf8");
  assert.match(cssSource, /input\[type="month"\][\s\S]*?min-width:\s*196px;/);
});
