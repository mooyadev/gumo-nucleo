import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("../", import.meta.url));
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngDimensions(absPath) {
  const buf = readFileSync(absPath);
  assert.ok(buf.length >= 24, `Arquivo PNG muito pequeno: ${absPath}`);
  assert.equal(
    buf.subarray(0, 8).equals(PNG_SIGNATURE),
    true,
    `Assinatura PNG inválida em ${absPath}`
  );
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR", `Chunk IHDR ausente em ${absPath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bytes: buf.length,
  };
}

function walkCodeFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkCodeFiles(full));
    } else if (/\.(js|mjs|jsx|ts|tsx)$/i.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

test("1. Manifest PWA (public/manifest.webmanifest): estrutura completa e paleta H2", () => {
  const manifestPath = join(REPO_ROOT, "public/manifest.webmanifest");
  assert.equal(existsSync(manifestPath), true, "public/manifest.webmanifest deve existir");

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.name, "Gumô Núcleo — HQ");
  assert.equal(manifest.short_name, "Gumô Núcleo");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.background_color, "#09090F");
  assert.equal(manifest.theme_color, "#09090F");
  assert.equal(manifest.orientation, "portrait");

  assert.ok(Array.isArray(manifest.icons), "manifest.icons deve ser um array");
  const icon192 = manifest.icons.find((i) => i.src === "/icons/icon-192.png");
  const icon512 = manifest.icons.find((i) => i.src === "/icons/icon-512.png");
  const iconMaskable = manifest.icons.find((i) => i.src === "/icons/icon-maskable-512.png");

  assert.ok(icon192, "icon-192.png ausente no manifest");
  assert.equal(icon192.sizes, "192x192");
  assert.equal(icon192.type, "image/png");

  assert.ok(icon512, "icon-512.png ausente no manifest");
  assert.equal(icon512.sizes, "512x512");
  assert.equal(icon512.type, "image/png");

  assert.ok(iconMaskable, "icon-maskable-512.png ausente no manifest");
  assert.equal(iconMaskable.sizes, "512x512");
  assert.equal(iconMaskable.purpose, "maskable");
});

test("2. Ícones PNG reais da marca 04A: 192, 512, maskable 512 e apple-touch-icon 180", () => {
  const expectedIcons = [
    { rel: "public/icons/icon-192.png", width: 192, height: 192 },
    { rel: "public/icons/icon-512.png", width: 512, height: 512 },
    { rel: "public/icons/icon-maskable-512.png", width: 512, height: 512 },
    { rel: "public/icons/apple-touch-icon.png", width: 180, height: 180 },
  ];

  for (const item of expectedIcons) {
    const absPath = join(REPO_ROOT, item.rel);
    assert.equal(existsSync(absPath), true, `Ícone ausente: ${item.rel}`);
    const dims = readPngDimensions(absPath);
    assert.equal(dims.width, item.width, `Largura inválida em ${item.rel}`);
    assert.equal(dims.height, item.height, `Altura inválida em ${item.rel}`);
    assert.ok(dims.bytes > 1000, `Ícone PNG suspeitosamente vazio: ${item.rel}`);
  }
});

test("3. Service Worker seguro (public/sw.js), fallback offline e public/_headers", () => {
  const swPath = join(REPO_ROOT, "public/sw.js");
  assert.equal(existsSync(swPath), true, "public/sw.js deve existir");
  const sw = readFileSync(swPath, "utf8");

  // Regras estritas de exclusão de API e autenticação
  assert.match(sw, /pathname\.startsWith\(["']\/api\/["']\)/);
  assert.match(sw, /pathname\s*===\s*["']\/login["']/);
  assert.match(sw, /pathname\.startsWith\(["']\/auth["']\)/);
  assert.match(sw, /if\s*\(isBypassedPath\(url\.pathname\)\)\s*\{\s*return;\s*\}/);

  // Cache permitido apenas para assets estáticos
  assert.match(sw, /pathname\.startsWith\(["']\/_next\/static\/["']\)/);
  assert.match(sw, /pathname\.startsWith\(["']\/icons\/["']\)/);
  assert.match(sw, /\/manifest\.webmanifest/);
  assert.match(sw, /\/offline\.html/);

  // Página offline com símbolo 04A oficial (4 paths exatos)
  const offlinePath = join(REPO_ROOT, "public/offline.html");
  assert.equal(existsSync(offlinePath), true, "public/offline.html deve existir");
  const offlineHtml = readFileSync(offlinePath, "utf8");
  const officialPaths = [
    "M 0 45.50 A 45.50 45.50 0 0 1 45.50 0 L 45.50 18.50 A 27.00 27.00 0 0 0 18.50 45.50 Z",
    "M 100 0 A 45.50 45.50 0 0 1 54.50 45.50 L 54.50 27.00 A 27.00 27.00 0 0 0 81.50 0 Z",
    "M 0 54.50 A 45.50 45.50 0 0 1 45.50 100 L 27.00 100 A 27.00 27.00 0 0 0 0 73.00 Z",
    "M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z",
  ];
  for (const d of officialPaths) {
    assert.equal(offlineHtml.includes(d), true, `Path 04A ausente em offline.html: ${d}`);
  }
  assert.equal(offlineHtml.includes("#7C3AED"), true);

  // Headers de não-cache para o Service Worker
  const headers = readFileSync(join(REPO_ROOT, "public/_headers"), "utf8");
  assert.match(headers, /\/sw\.js/);
  assert.match(headers, /no-cache/);
});

test("4. Metadados Mobile/iOS em app/layout.js e registro PWA em components/pwa-register.js", () => {
  const layoutSrc = readFileSync(join(REPO_ROOT, "app/layout.js"), "utf8");
  assert.match(layoutSrc, /export\s+const\s+viewport\s*=/);
  assert.match(layoutSrc, /viewportFit:\s*["']cover["']/);
  assert.match(layoutSrc, /#09090F/);
  assert.match(layoutSrc, /#F7F8FC/);
  assert.match(layoutSrc, /appleWebApp:\s*\{/);
  assert.match(layoutSrc, /capable:\s*true/);
  assert.match(layoutSrc, /title:\s*["']Gumô Núcleo["']/);
  assert.match(layoutSrc, /statusBarStyle:\s*["']black-translucent["']/);
  assert.match(layoutSrc, /manifest:\s*["']\/manifest\.webmanifest["']/);
  assert.match(layoutSrc, /apple-touch-icon\.png/);
  assert.match(layoutSrc, /<PwaRegister\s*\/>/);

  const registerSrc = readFileSync(join(REPO_ROOT, "components/pwa-register.js"), "utf8");
  assert.match(registerSrc, /navigator\.serviceWorker/);
  assert.match(registerSrc, /register\(["']\/sw\.js["']/);
  assert.match(registerSrc, /beforeinstallprompt/);
  assert.match(registerSrc, /display-mode:\s*standalone/);
  assert.equal(registerSrc.includes("dangerouslySetInnerHTML"), false);
});

test("5. Otimização Mobile-First: bottom nav, Instalar App, Gumô IA 100dvh e CSS balanceado", () => {
  const appShellSrc = readFileSync(join(REPO_ROOT, "components/app-shell.js"), "utf8");
  assert.match(appShellSrc, /usePwaInstall/);
  assert.match(appShellSrc, /Instalar App/);
  assert.match(appShellSrc, /mobile-bottom-nav/);
  assert.match(appShellSrc, /Cockpit/);
  assert.match(appShellSrc, /Clientes/);
  assert.match(appShellSrc, /Conteúdo/);
  assert.match(appShellSrc, /Pilotos/);
  assert.equal(appShellSrc.includes("dangerouslySetInnerHTML"), false);

  const drawerSrc = readFileSync(join(REPO_ROOT, "components/gumo-ia-drawer.js"), "utf8");
  assert.equal(drawerSrc.includes("dangerouslySetInnerHTML"), false);

  const css = readFileSync(join(REPO_ROOT, "app/globals.css"), "utf8");
  assert.match(css, /overflow-x:\s*clip/);
  assert.match(css, /\.mobile-bottom-nav\b/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /100dvh/);
  assert.match(css, /100vw/);
  assert.match(css, /scroll-snap-type:\s*x\s+proximity/);
  assert.match(css, /max-height:\s*92dvh/);
  assert.match(css, /font-size:\s*16px/);

  // Valida chaves CSS balanceadas (ignorando comentários /* ... */)
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let depth = 0;
  for (const ch of cssNoComments) {
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    assert.ok(depth >= 0, "Chave '}' sem abertura correspondente em app/globals.css");
  }
  assert.equal(depth, 0, `Chaves CSS desbalanceadas em app/globals.css (saldo=${depth})`);
});

test("6. Guardrails obrigatórios: ZERO PRAGMA no repositório e wrangler.jsonc intacto", () => {
  const dirs = ["app", "lib", "components"];
  const files = [
    ...dirs.flatMap((d) => walkCodeFiles(join(REPO_ROOT, d))),
    join(REPO_ROOT, "public/sw.js"),
  ];

  for (const filePath of files) {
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

  const wranglerRaw = readFileSync(join(REPO_ROOT, "wrangler.jsonc"), "utf8").replace(
    /^\s*\/\/.*$/gm,
    ""
  );
  const wrangler = JSON.parse(wranglerRaw);
  assert.equal(wrangler.keep_vars, true);
  assert.equal(wrangler.d1_databases?.[0]?.binding, "DB");
  assert.equal(wrangler.r2_buckets?.[0]?.binding, "ASSETS_BUCKET");
});
