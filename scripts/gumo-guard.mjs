#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const errors = [];

function fail(message) {
  errors.push(message);
}

function readJson(relPath) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    fail(`Arquivo obrigatório ausente: ${relPath}`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(fullPath, "utf8"));
  } catch (err) {
    fail(`JSON inválido em ${relPath}: ${err.message}`);
    return null;
  }
}

function stripJsoncComments(raw) {
  return raw.replace(/^\s*\/\/.*$/gm, "");
}

// 1. Validar gumo.manifest.json
const manifest = readJson("gumo.manifest.json");
if (manifest) {
  const requiredFields = [
    "schemaVersion",
    "id",
    "name",
    "category",
    "visibility",
    "version",
    "status",
    "accentHex",
    "productionUrl",
    "healthUrl",
    "repository",
    "supportEmail",
    "docs",
  ];
  for (const field of requiredFields) {
    if (!manifest[field]) {
      fail(`gumo.manifest.json: campo obrigatório ausente ou vazio: "${field}"`);
    }
  }

  if (manifest.schemaVersion !== "1.0") {
    fail(`gumo.manifest.json: schemaVersion esperado "1.0", recebido "${manifest.schemaVersion}"`);
  }

  if (
    typeof manifest.supportEmail === "string" &&
    !manifest.supportEmail.endsWith("@gumovibetech.com.br")
  ) {
    fail(
      `gumo.manifest.json: supportEmail deve usar domínio @gumovibetech.com.br (recebido "${manifest.supportEmail}")`
    );
  }

  if (typeof manifest.productionUrl === "string" && manifest.productionUrl.includes(".workers.dev")) {
    fail("gumo.manifest.json: productionUrl não pode apontar para .workers.dev");
  }

  if (typeof manifest.healthUrl === "string" && manifest.healthUrl.includes(".workers.dev")) {
    fail("gumo.manifest.json: healthUrl não pode apontar para .workers.dev");
  }

  if (manifest.docs && typeof manifest.docs === "object") {
    for (const [docKey, docRelPath] of Object.entries(manifest.docs)) {
      const fullDocPath = path.join(ROOT, String(docRelPath));
      if (!fs.existsSync(fullDocPath)) {
        fail(`gumo.manifest.json: docs.${docKey} aponta para arquivo inexistente: ${docRelPath}`);
      }
    }
  }
}

// 2. Validar sincronização gumo.manifest.json vs package.json
const pkg = readJson("package.json");
if (pkg && manifest && pkg.version !== manifest.version) {
  fail(
    `Divergência de versão: gumo.manifest.json (${manifest.version}) != package.json (${pkg.version})`
  );
}

// 3. Validar sincronização de /api/health (lib/health.js + app/api/health/route.js)
const healthLibPath = path.join(ROOT, "lib/health.js");
const healthRoutePath = path.join(ROOT, "app/api/health/route.js");
if (!fs.existsSync(healthLibPath)) {
  fail("Arquivo obrigatório ausente: lib/health.js");
} else if (manifest) {
  const healthLibSrc = fs.readFileSync(healthLibPath, "utf8");
  const versionMatch = healthLibSrc.match(/cachedVersion\s*=\s*["']([^"']+)["']/);
  if (!versionMatch) {
    fail("lib/health.js: não foi possível localizar a versão padrão de /api/health");
  } else if (versionMatch[1] !== manifest.version) {
    fail(
      `Divergência de versão: gumo.manifest.json (${manifest.version}) != lib/health.js (${versionMatch[1]})`
    );
  }
}
if (!fs.existsSync(healthRoutePath)) {
  fail("Endpoint obrigatório ausente: app/api/health/route.js");
}

// 4. Validar proteção de wrangler.jsonc (bindings DB, ASSETS_BUCKET, keep_vars: true e name)
const wranglerPath = path.join(ROOT, "wrangler.jsonc");
if (!fs.existsSync(wranglerPath)) {
  fail("Arquivo obrigatório ausente: wrangler.jsonc");
} else {
  try {
    const wrangler = JSON.parse(stripJsoncComments(fs.readFileSync(wranglerPath, "utf8")));
    if (wrangler.name !== "gumo-nucleo") {
      fail(
        `wrangler.jsonc: nome do Worker alterado (esperado "gumo-nucleo", recebido "${wrangler.name}")`
      );
    }
    if (wrangler.keep_vars !== true) {
      fail("wrangler.jsonc: keep_vars deve permanecer true");
    }
    const dbBinding = wrangler.d1_databases?.find((d) => d.binding === "DB");
    if (!dbBinding || dbBinding.database_id !== "e42b6e9f-0541-4f2d-930b-b627af6bd33f") {
      fail("wrangler.jsonc: binding D1 'DB' ausente ou database_id alterado");
    }
    const r2Binding = wrangler.r2_buckets?.find((b) => b.binding === "ASSETS_BUCKET");
    if (!r2Binding || r2Binding.bucket_name !== "gumo-nucleo-assets") {
      fail("wrangler.jsonc: binding R2 'ASSETS_BUCKET' ausente ou bucket_name alterado");
    }
    // .open-next/worker.js só existe após o build; qualquer outro entry precisa estar versionado
    if (
      typeof wrangler.main !== "string" ||
      (wrangler.main !== ".open-next/worker.js" && !fs.existsSync(path.join(ROOT, wrangler.main)))
    ) {
      fail(`wrangler.jsonc: main aponta para arquivo inexistente: ${wrangler.main}`);
    }
  } catch (err) {
    fail(`wrangler.jsonc inválido: ${err.message}`);
  }
}

// 5. Varrer arquivos do repositório para regras de bloqueio
const IGNORE_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  ".open-next",
  ".wrangler",
  "dist",
  "build",
]);
const TEXT_EXTENSIONS = new Set([
  ".html",
  ".htm",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".jsx",
  ".css",
  ".json",
  ".jsonc",
  ".toml",
  ".yml",
  ".yaml",
  ".sql",
  ".md",
]);

function walk(dir, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, results);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (TEXT_EXTENSIONS.has(ext)) {
        results.push(path.relative(ROOT, full).replace(/\\/g, "/"));
      }
    }
  }
  return results;
}

const isExemptFile = (rel) =>
  rel.startsWith("tests/") ||
  rel.startsWith("docs/") ||
  rel === "AGENTS.md" ||
  rel === "package-lock.json" ||
  rel === "scripts/gumo-guard.mjs" ||
  rel === ".github/workflows/gumo-guard.yml" ||
  /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);

for (const rel of walk(ROOT)) {
  if (isExemptFile(rel)) continue;

  const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const lines = content.split(/\r?\n/);

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;

    // Bloquear PRAGMA (Cloudflare D1 proíbe)
    if (/\bPRAGMA\s+/i.test(line) || /\bpragma_table_info\b/i.test(line)) {
      fail(`${rel}:${lineNo}: instrução bloqueada "PRAGMA " detectada`);
    }

    // Bloquear dangerouslySetInnerHTML
    if (line.includes("dangerouslySetInnerHTML")) {
      fail(`${rel}:${lineNo}: uso proibido de "dangerouslySetInnerHTML"`);
    }

    // Bloquear .workers.dev hardcoded fora de comentários legacy-fallback
    if (/\.workers\.dev\b/i.test(line) && !/legacy-fallback/i.test(line)) {
      fail(
        `${rel}:${lineNo}: referência hardcoded a ".workers.dev" bloqueada (use domínio oficial ou marque comentário legacy-fallback)`
      );
    }
  });
}

// 6. Verificar integridade dos 4 paths exatos do símbolo oficial 04A
const required04APaths = [
  "M 0 45.50 A 45.50 45.50 0 0 1 45.50 0 L 45.50 18.50 A 27.00 27.00 0 0 0 18.50 45.50 Z",
  "M 100 0 A 45.50 45.50 0 0 1 54.50 45.50 L 54.50 27.00 A 27.00 27.00 0 0 0 81.50 0 Z",
  "M 0 54.50 A 45.50 45.50 0 0 1 45.50 100 L 27.00 100 A 27.00 27.00 0 0 0 0 73.00 Z",
  "M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z",
];
for (const rel of [
  "components/brand-marks.js",
  "app/icon.svg",
  "public/favicon.svg",
  "components/login-kinetic-canvas.js",
]) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) {
    fail(`Arquivo de marca ausente: ${rel}`);
    continue;
  }
  const src = fs.readFileSync(full, "utf8");
  for (const [i, d] of required04APaths.entries()) {
    if (!src.includes(d)) {
      fail(`${rel}: path ${i + 1} do símbolo oficial 04A não encontrado exatamente`);
    }
  }
}

// 7. Verificar integridade do BrandIconGumoIA (GumoIaMark) e PWA
const brandMarksPath = path.join(ROOT, "components/brand-marks.js");
if (fs.existsSync(brandMarksPath)) {
  const src = fs.readFileSync(brandMarksPath, "utf8");
  const requiredGumoIaParts = [
    "M27.6 10.4A12.5 12.5 0 1 0 22.8 29.5",
    "M20 18.2H29.5V25.2C29.5 27.6 27.6 29.5 25.2 29.5H23.8",
    "M17.5 11.8L18.85 16.15L23.2 17.5L18.85 18.85L17.5 23.2L16.15 18.85L11.8 17.5L16.15 16.15L17.5 11.8Z",
    "#7C3AED",
    "#06B6D4",
  ];
  for (const part of requiredGumoIaParts) {
    if (!src.includes(part)) {
      fail(`components/brand-marks.js: elemento obrigatório da marca Gumô IA ausente: ${part}`);
    }
  }
}

for (const pwaFile of ["public/manifest.webmanifest", "public/sw.js", "public/offline.html"]) {
  if (!fs.existsSync(path.join(ROOT, pwaFile))) {
    fail(`Arquivo PWA obrigatório ausente: ${pwaFile}`);
  }
}

// 8. Todas as rotas de API devem declarar export const dynamic = "force-dynamic"
const apiDir = path.join(ROOT, "app/api");
if (fs.existsSync(apiDir)) {
  for (const rel of walk(apiDir)) {
    if (path.basename(rel) !== "route.js") continue;
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    if (!/export const dynamic = ["']force-dynamic["'];/.test(src)) {
      fail(`${rel}: rota de API sem \`export const dynamic = "force-dynamic"\``);
    }
  }
}

if (errors.length > 0) {
  console.error("❌ Gumô Guard falhou com os seguintes erros:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  "✅ Gumô Guard aprovado (Gumô Núcleo): manifesto, versões, /api/health, domínios, segurança, wrangler.jsonc, 04A, Gumô IA, PWA e rotas force-dynamic validados."
);
