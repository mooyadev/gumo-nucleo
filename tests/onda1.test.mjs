import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_ALLOWED_EMAIL,
  isEmailAllowed,
  parseAllowedEmails,
  signSessionToken,
  timingSafeEqualStrings,
  verifySessionToken,
} from "../lib/auth-core.js";
import {
  calculateMonthlyInfraCents,
  calculateNetProfitCents,
  calculateProductHealthSummary,
  isSafeHttpsUrl,
  parseBRLToCents,
  toMonthlyCostCents,
} from "../lib/metrics.js";

const TEST_SECRET = "gumo-nucleo-super-secret-key-for-hmac-256-tests";

test("allowlist de e-mails: usa gumovibetech@gmail.com por padrão e bloqueia não autorizados", () => {
  assert.deepEqual(parseAllowedEmails(undefined), [DEFAULT_ALLOWED_EMAIL]);
  assert.deepEqual(parseAllowedEmails(""), ["gumovibetech@gmail.com"]);

  assert.equal(isEmailAllowed("gumovibetech@gmail.com"), true);
  assert.equal(isEmailAllowed("  GUMOVIBETECH@GMAIL.COM "), true);
  assert.equal(isEmailAllowed("intruder@example.com"), false);
  assert.equal(isEmailAllowed(""), false);
  assert.equal(isEmailAllowed(null), false);
});

test("allowlist de e-mails: aceita múltiplos e-mails normalizados por vírgula ou quebra de linha", () => {
  const raw = "  Founder@Gumo.dev , gumovibetech@gmail.com;\nops@gumo.dev ";
  assert.deepEqual(parseAllowedEmails(raw), [
    "founder@gumo.dev",
    "gumovibetech@gmail.com",
    "ops@gumo.dev",
  ]);

  assert.equal(isEmailAllowed("OPS@GUMO.DEV", raw), true);
  assert.equal(isEmailAllowed("other@gumo.dev", raw), false);
});

test("sessão HMAC-SHA256: assina e verifica payload válido via Web Crypto API", async () => {
  const now = 1_800_000_000;
  const token = await signSessionToken(
    {
      email: "GumoVibeTech@gmail.com",
      name: "Fundador Gumô",
      picture: "https://example.com/avatar.png",
    },
    TEST_SECRET,
    { nowSeconds: now, ttlSeconds: 3600 }
  );

  assert.equal(token.split(".").length, 2);

  const verified = await verifySessionToken(token, TEST_SECRET, {
    nowSeconds: now + 60,
    allowedEmails: "gumovibetech@gmail.com",
  });

  assert.ok(verified);
  assert.equal(verified.email, "gumovibetech@gmail.com");
  assert.equal(verified.name, "Fundador Gumô");
  assert.equal(verified.iat, now);
  assert.equal(verified.exp, now + 3600);
});

test("sessão HMAC-SHA256: rejeita token adulterado, segredo incorreto, expirado ou fora da allowlist", async () => {
  const now = 1_800_000_000;
  const token = await signSessionToken(
    { email: "gumovibetech@gmail.com", name: "Fundador" },
    TEST_SECRET,
    { nowSeconds: now, ttlSeconds: 120 }
  );

  const [payloadB64, sigB64] = token.split(".");
  const tamperedPayload = `${payloadB64.slice(0, -2)}AA.${sigB64}`;
  const tamperedSignature = `${payloadB64}.${sigB64.slice(0, -2)}BB`;

  assert.equal(
    await verifySessionToken(tamperedPayload, TEST_SECRET, { nowSeconds: now + 10 }),
    null
  );
  assert.equal(
    await verifySessionToken(tamperedSignature, TEST_SECRET, { nowSeconds: now + 10 }),
    null
  );
  assert.equal(
    await verifySessionToken(token, "wrong-secret-key-different-value-1234", {
      nowSeconds: now + 10,
    }),
    null
  );
  assert.equal(
    await verifySessionToken(token, TEST_SECRET, { nowSeconds: now + 121 }),
    null
  );
  assert.equal(
    await verifySessionToken(token, TEST_SECRET, {
      nowSeconds: now + 10,
      allowedEmails: "outro@empresa.com",
    }),
    null
  );

  assert.equal(await timingSafeEqualStrings("abc123", "abc123"), true);
  assert.equal(await timingSafeEqualStrings("abc123", "abc124"), false);
});

test("cálculo mensal de custos de infra: converte anual ÷ 12 e ignora itens inativos", () => {
  const costs = [
    { name: "Google AI Pro", cost_cents: 9699, cycle: "mensal", status: "ativo" },
    { name: "Cloudflare Free", cost_cents: 0, cycle: "mensal", status: "ativo" },
    { name: "Domínio .com.br", cost_cents: 12000, cycle: "anual", status: "ativo" },
    { name: "Serviço pausado", cost_cents: 5000, cycle: "mensal", status: "pausado" },
    { name: "Serviço cancelado", cost_cents: 24000, cycle: "anual", status: "cancelado" },
  ];

  assert.equal(toMonthlyCostCents(costs[0]), 9699);
  assert.equal(toMonthlyCostCents(costs[1]), 0);
  assert.equal(toMonthlyCostCents(costs[2]), 1000); // 12000 / 12
  assert.equal(toMonthlyCostCents(costs[3]), 0);
  assert.equal(toMonthlyCostCents(costs[4]), 0);

  assert.equal(calculateMonthlyInfraCents(costs), 10699);

  // Arredondamento em divisão anual não exata (ex: R$ 100,00/ano -> R$ 8,33/mês)
  assert.equal(
    toMonthlyCostCents({ cost_cents: 10000, cycle: "anual", status: "ativo" }),
    833
  );
});

test("cálculo de lucro líquido real (MRR - Infra), resumo de saúde e validação HTTPS", () => {
  // Cenário Onda 1: MRR = R$ 0,00 e Infra = R$ 96,99 -> Lucro = -R$ 96,99
  assert.equal(calculateNetProfitCents(0, 9699), -9699);
  // Cenário Onda 3+: MRR = R$ 1.500,00 e Infra = R$ 106,99 -> Lucro = R$ 1.393,01
  assert.equal(calculateNetProfitCents(150000, 10699), 139301);
  // Cenário breakeven
  assert.equal(calculateNetProfitCents(9699, 9699), 0);

  assert.equal(parseBRLToCents("96,99"), 9699);
  assert.equal(parseBRLToCents("R$ 1.250,50"), 125050);

  const health = calculateProductHealthSummary([
    {
      health_url: "https://gumoflow.site-gumo-vibe-tech.workers.dev",
      last_http_status: 200,
    },
    {
      health_url: "https://gumo-vibe-tech.site-gumo-vibe-tech.workers.dev",
      last_http_status: 503,
    },
    { health_url: "", last_http_status: null, status: "planejado" },
    { health_url: "https://docs.gumovibetech.com.br", last_http_status: null },
  ]);
  assert.equal(health.totalCount, 4);
  assert.equal(health.monitoredCount, 3);
  assert.equal(health.unmonitoredCount, 1);
  assert.equal(health.plannedCount, 1);
  assert.equal(health.onlineCount, 1);
  assert.equal(health.degradedCount, 1);
  // Produto planejado sem URL não conta como "sem check" (não penaliza o KPI)
  assert.equal(health.uncheckedCount, 1);

  assert.equal(isSafeHttpsUrl("https://gumoflow.site-gumo-vibe-tech.workers.dev"), true);
  assert.equal(isSafeHttpsUrl("http://gumoflow.site-gumo-vibe-tech.workers.dev"), false);
  assert.equal(isSafeHttpsUrl("https://localhost:3000"), false);
  assert.equal(isSafeHttpsUrl("https://127.0.0.1/health"), false);
  assert.equal(isSafeHttpsUrl("https://169.254.169.254/latest"), false);
});

test("compatibilidade D1: lib/db.js não usa PRAGMA e versiona schema via app_meta com seed Gumô Flow do catálogo", async () => {
  const { readFileSync } = await import("node:fs");
  const dbSource = readFileSync(new URL("../lib/db.js", import.meta.url), "utf8");
  const codeWithoutComments = dbSource
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  assert.equal(/\bPRAGMA\b/i.test(codeWithoutComments), false);
  assert.match(codeWithoutComments, /CREATE TABLE IF NOT EXISTS app_meta/);
  assert.match(codeWithoutComments, /SELECT value FROM app_meta WHERE key = 'schema_version'/);
  assert.match(
    codeWithoutComments,
    /INSERT OR REPLACE INTO app_meta \(key, value\) VALUES \('schema_version', \?\)/
  );
  // v1.3.0: o seed do Flow vem do catálogo oficial (lib/catalog.js), com a versão atual.
  assert.match(codeWithoutComments, /CATALOG_PRODUCT_FLOW/);
  const catalogSource = readFileSync(new URL("../lib/catalog.js", import.meta.url), "utf8");
  assert.match(catalogSource, /repo:\s*"mooyadev\/gumoflow"/);
  assert.match(catalogSource, /version:\s*"v1\.9\.0"/);
});

test("identidade 04A oficial e wrangler.jsonc keep_vars: valida os 4 paths exatos e keep_vars true", async () => {
  const { readFileSync } = await import("node:fs");

  const expectedPaths = [
    "M 0 45.50 A 45.50 45.50 0 0 1 45.50 0 L 45.50 18.50 A 27.00 27.00 0 0 0 18.50 45.50 Z",
    "M 100 0 A 45.50 45.50 0 0 1 54.50 45.50 L 54.50 27.00 A 27.00 27.00 0 0 0 81.50 0 Z",
    "M 0 54.50 A 45.50 45.50 0 0 1 45.50 100 L 27.00 100 A 27.00 27.00 0 0 0 0 73.00 Z",
    "M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z",
  ];

  const brandFiles = [
    "../components/brand-marks.js",
    "../app/icon.svg",
    "../public/favicon.svg",
    "../components/login-kinetic-canvas.js",
  ];

  for (const relPath of brandFiles) {
    const content = readFileSync(new URL(relPath, import.meta.url), "utf8");
    for (const d of expectedPaths) {
      assert.equal(
        content.includes(d),
        true,
        `Path oficial 04A ausente em ${relPath}: ${d}`
      );
    }
    assert.equal(content.includes("#7C3AED"), true, `Cor #7C3AED ausente em ${relPath}`);
  }

  const wranglerRaw = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(
    /^\s*\/\/.*$/gm,
    ""
  );
  const wrangler = JSON.parse(wranglerRaw);
  assert.equal(wrangler.keep_vars, true);
});


