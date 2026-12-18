import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  buildHealthPayload,
  extractVersionFromHealthPayload,
  HEALTH_DOMAIN,
  HEALTH_PRODUCT,
  HEALTH_VERSION,
  normalizeReportedVersion,
  probeProductHealth,
} from "../lib/health.js";

function createProductsDb() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE products (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      version TEXT NOT NULL DEFAULT 'v0.1.0',
      health_url TEXT NOT NULL DEFAULT '',
      last_http_status INTEGER,
      last_latency_ms INTEGER,
      last_checked_at TEXT
    );
  `);
  return {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async run() {
              const info = sqlite.prepare(sql).run(...params);
              return { success: true, meta: { changes: Number(info.changes ?? 0) } };
            },
            async first() {
              return sqlite.prepare(sql).get(...params) ?? null;
            },
          };
        },
      };
    },
  };
}

test("1. gumo.manifest.json está válido, completo e sincronizado com package.json", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../gumo.manifest.json", import.meta.url), "utf8")
  );
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

  assert.equal(manifest.schemaVersion, "1.0");
  assert.equal(manifest.id, "gumo-nucleo");
  assert.equal(manifest.name, "Gumô Núcleo");
  assert.equal(manifest.category, "hq-interno");
  assert.equal(manifest.visibility, "internal");
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.status, "producao");
  assert.equal(manifest.accentHex, "#7C3AED");
  assert.equal(manifest.productionUrl, "https://nucleo.gumovibetech.com.br");
  assert.equal(manifest.healthUrl, "https://nucleo.gumovibetech.com.br/api/health");
  assert.equal(manifest.repository, "mooyadev/gumo-nucleo");
  assert.equal(manifest.supportEmail, "gustavo@gumovibetech.com.br");
  assert.deepEqual(manifest.docs, {
    architecture: "docs/ARCHITECTURE.md",
    changelog: "docs/CHANGELOG.md",
    decisions: "docs/DECISIONS.md",
  });

  for (const relDoc of Object.values(manifest.docs)) {
    assert.equal(existsSync(new URL(`../${relDoc}`, import.meta.url)), true);
  }
});

test("2. GET /api/health retorna payload público padronizado sem expor dados privados", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const fixedDate = new Date("2026-12-17T12:00:00.000Z");
  const payload = buildHealthPayload(fixedDate);

  assert.deepEqual(Object.keys(payload).sort(), [
    "domain",
    "product",
    "status",
    "timestamp",
    "version",
  ]);
  assert.equal(payload.status, "ok");
  assert.equal(payload.product, HEALTH_PRODUCT);
  assert.equal(payload.product, "gumo-nucleo");
  assert.equal(payload.version, HEALTH_VERSION);
  assert.equal(payload.version, pkg.version);
  assert.equal(payload.domain, HEALTH_DOMAIN);
  assert.equal(payload.domain, "nucleo.gumovibetech.com.br");
  assert.equal(payload.timestamp, "2026-12-17T12:00:00.000Z");

  // Rota /api/health é pública (não chama getUser nem consulta D1 privado)
  const routeSrc = readFileSync(new URL("../app/api/health/route.js", import.meta.url), "utf8");
  assert.match(routeSrc, /export async function GET/);
  assert.match(routeSrc, /buildHealthPayload/);
  assert.match(routeSrc, /status:\s*200/);
  assert.equal(routeSrc.includes("getUser"), false);
  assert.equal(routeSrc.includes("getReadyDb"), false);
});

test("3. Parse automático de versão do /api/health: normaliza semver e mantém fallback gracioso para HTML/texto", () => {
  assert.equal(normalizeReportedVersion("1.5.0"), "v1.5.0");
  assert.equal(normalizeReportedVersion("v2.8.0"), "v2.8.0");
  assert.equal(normalizeReportedVersion("  V1.0.0-rc.1  "), "v1.0.0-rc.1");
  assert.equal(normalizeReportedVersion(""), null);
  assert.equal(normalizeReportedVersion(null), null);
  assert.equal(normalizeReportedVersion("<script>alert(1)</script>"), null);

  // JSON padronizado
  assert.equal(
    extractVersionFromHealthPayload(
      JSON.stringify({
        status: "ok",
        product: "gumoflow",
        version: "1.5.0",
        domain: "flow.gumovibetech.com.br",
      }),
      "application/json; charset=utf-8"
    ),
    "v1.5.0"
  );

  // JSON sem header content-type explícito ainda funciona graciosamente
  assert.equal(extractVersionFromHealthPayload('{"status":"ok","version":"2.8.0"}', ""), "v2.8.0");

  // Fallback gracioso para HTML, texto puro, JSON sem version e JSON inválido
  assert.equal(
    extractVersionFromHealthPayload("<!DOCTYPE html><html><body>OK</body></html>", "text/html"),
    null
  );
  assert.equal(extractVersionFromHealthPayload("OK", "text/plain"), null);
  assert.equal(extractVersionFromHealthPayload('{"status":"ok"}', "application/json"), null);
  assert.equal(extractVersionFromHealthPayload("{broken-json", "application/json"), null);
});

test("4. probeProductHealth sincroniza versão via JSON e preserva versão atual quando endpoint retorna HTML ou erro", async () => {
  const fixedNow = () => new Date("2026-12-17T12:15:00.000Z");

  const jsonProbe = await probeProductHealth(
    { id: "prod-gumo-flow", health_url: "https://flow.gumovibetech.com.br/api/health" },
    {
      now: fixedNow,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            status: "ok",
            product: "gumoflow",
            version: "1.5.0",
            domain: "flow.gumovibetech.com.br",
            timestamp: "2026-12-17T12:15:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        ),
    }
  );
  assert.equal(jsonProbe.httpStatus, 200);
  assert.equal(jsonProbe.version, "v1.5.0");
  assert.equal(jsonProbe.checkedAt, "2026-12-17T12:15:00.000Z");

  const htmlProbe = await probeProductHealth(
    { id: "prod-legacy", health_url: "https://exemplo.gumovibetech.com.br" },
    {
      now: fixedNow,
      fetchImpl: async () =>
        new Response("<!doctype html><html><body>Online</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    }
  );
  assert.equal(htmlProbe.httpStatus, 200);
  assert.equal(htmlProbe.version, null);

  const errorProbe = await probeProductHealth(
    { id: "prod-offline", health_url: "https://offline.gumovibetech.com.br/api/health" },
    {
      now: fixedNow,
      fetchImpl: async () => {
        throw new Error("timeout");
      },
    }
  );
  assert.equal(errorProbe.httpStatus, 0);
  assert.equal(errorProbe.version, null);

  // Valida atualização real em SQLite (mesma lógica do recordProductUptime em lib/db.js)
  const db = createProductsDb();
  await db
    .prepare(
      "INSERT INTO products (id, slug, name, version, health_url) VALUES (?, ?, ?, ?, ?)"
    )
    .bind("prod-gumo-flow", "gumo-flow", "Gumô Flow", "v1.4.0", "https://flow.gumovibetech.com.br/api/health")
    .run();
  await db
    .prepare(
      "INSERT INTO products (id, slug, name, version, health_url) VALUES (?, ?, ?, ?, ?)"
    )
    .bind("prod-legacy", "legacy", "Produto HTML", "v2.0.0", "https://exemplo.gumovibetech.com.br")
    .run();

  const applyUptime = async (result) => {
    if (result.version) {
      await db
        .prepare(
          "UPDATE products SET last_http_status = ?, last_latency_ms = ?, last_checked_at = ?, version = ? WHERE id = ?"
        )
        .bind(result.httpStatus, result.latencyMs, result.checkedAt, result.version, result.id)
        .run();
    } else {
      await db
        .prepare(
          "UPDATE products SET last_http_status = ?, last_latency_ms = ?, last_checked_at = ? WHERE id = ?"
        )
        .bind(result.httpStatus, result.latencyMs, result.checkedAt, result.id)
        .run();
    }
  };

  await applyUptime(jsonProbe);
  await applyUptime(htmlProbe);

  const updatedFlow = await db.prepare("SELECT version, last_http_status FROM products WHERE id = ?").bind("prod-gumo-flow").first();
  const updatedLegacy = await db.prepare("SELECT version, last_http_status FROM products WHERE id = ?").bind("prod-legacy").first();

  assert.equal(updatedFlow.version, "v1.5.0");
  assert.equal(updatedFlow.last_http_status, 200);
  assert.equal(updatedLegacy.version, "v2.0.0");
  assert.equal(updatedLegacy.last_http_status, 200);

  // Confirma que a rota /api/uptime/check e lib/db.js ligam probeProductHealth -> recordProductUptime(version)
  const uptimeRouteSrc = readFileSync(
    new URL("../app/api/uptime/check/route.js", import.meta.url),
    "utf8"
  );
  // v1.3.0: a gravação mora em lib/product-uptime.js (usada por lib/db.js e pelo cron).
  const dbSrc = readFileSync(new URL("../lib/db.js", import.meta.url), "utf8");
  const uptimeSrc = readFileSync(new URL("../lib/product-uptime.js", import.meta.url), "utf8");
  assert.match(uptimeRouteSrc, /probeProductHealth/);
  assert.match(uptimeRouteSrc, /version:\s*result\.version/);
  assert.match(dbSrc, /recordProductUptimeCore/);
  assert.match(uptimeSrc, /SET last_http_status = \?, last_latency_ms = \?, last_checked_at = \?, version = \?/);
});

test("5. Placeholders em /infra usam domínio oficial *.gumovibetech.com.br", () => {
  const infraSrc = readFileSync(
    new URL("../components/infra-manager.js", import.meta.url),
    "utf8"
  );
  assert.equal(infraSrc.includes('placeholder="https://produto.gumovibetech.com.br"'), true);
  assert.equal(
    infraSrc.includes('placeholder="https://produto.gumovibetech.com.br/api/health"'),
    true
  );
  assert.equal(infraSrc.includes("produto.workers.dev"), false);
});
