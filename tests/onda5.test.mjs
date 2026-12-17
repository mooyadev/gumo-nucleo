import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import {
  CORTEX_PRODUCTS,
  buildAntigravityPromptFromFeedback,
  calculatePricingSimulation,
  computePriorityScore,
  createCompetitor,
  createFeedback,
  createIdea,
  createPricingScenario,
  deleteCompetitor,
  deleteFeedback,
  deleteIdea,
  deletePricingScenario,
  listCompetitors,
  listFeedbacks,
  listIdeas,
  listPricingScenarios,
  updateCompetitor,
  updateFeedback,
  updateIdea,
  updatePricingScenario,
} from "../lib/cortex-engine.js";

import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_INTERACTIONS_ENDPOINT,
  buildExecutiveSnapshot,
  buildGumoIASystemInstruction,
  buildInteractionInput,
  callGeminiInteractionsWithRetry,
  extractInteractionText,
  resolveGeminiConfig,
  runGumoIAChat,
} from "../lib/gumo-ia.js";
import {
  flattenInlineTokens,
  parseInlineMarkdown,
  parseMarkdownBlocks,
} from "../lib/markdown.js";

/**
 * Adaptador D1 em memória sobre node:sqlite para exercitar Migration v5 e SQL real sem PRAGMA.
 */
function createInMemoryD1V5() {
  const sqlite = new DatabaseSync(":memory:");

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS products (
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
    );
    CREATE TABLE IF NOT EXISTS infra_costs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      cost_cents INTEGER NOT NULL DEFAULT 0,
      cycle TEXT NOT NULL DEFAULT 'mensal',
      renew_info TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ativo',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS licenses (
      id TEXT PRIMARY KEY,
      license_key TEXT UNIQUE NOT NULL,
      product_slug TEXT NOT NULL,
      license_type TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      signed_token TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS clients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      product_slug TEXT NOT NULL,
      mrr_cents INTEGER NOT NULL DEFAULT 0,
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS content_items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      product_slug TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'instagram',
      format TEXT NOT NULL DEFAULT 'carousel',
      status TEXT NOT NULL DEFAULT 'idea',
      scheduled_for TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ideas (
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
    );
    CREATE INDEX IF NOT EXISTS idx_ideas_status_score ON ideas(status, priority_score DESC);
    CREATE INDEX IF NOT EXISTS idx_ideas_product_slug ON ideas(product_slug);

    CREATE TABLE IF NOT EXISTS pilot_feedbacks (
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
    );
    CREATE INDEX IF NOT EXISTS idx_pilot_feedbacks_status_severity ON pilot_feedbacks(status, severity);
    CREATE INDEX IF NOT EXISTS idx_pilot_feedbacks_product_slug ON pilot_feedbacks(product_slug);

    CREATE TABLE IF NOT EXISTS competitors (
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
    );
    CREATE INDEX IF NOT EXISTS idx_competitors_product_threat ON competitors(product_slug, threat_level);

    CREATE TABLE IF NOT EXISTS pricing_scenarios (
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
    );
    CREATE INDEX IF NOT EXISTS idx_pricing_scenarios_product_slug ON pricing_scenarios(product_slug);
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

test("1. computePriorityScore: fórmula determinística, clamping e ordenação Impacto × Esforço", () => {
  assert.equal(computePriorityScore(5, 1), 100);
  assert.equal(computePriorityScore(4, 2), 75);
  assert.equal(computePriorityScore(3, 3), 50);
  assert.equal(computePriorityScore(1, 5), 0);

  // Maior impacto / menor esforço sempre vence
  assert.ok(computePriorityScore(5, 2) > computePriorityScore(4, 2));
  assert.ok(computePriorityScore(4, 1) > computePriorityScore(4, 4));

  // Clamping seguro fora da escala 1..5
  assert.equal(computePriorityScore(99, -3), 100);
  assert.equal(computePriorityScore(0, 10), 0);
  assert.equal(computePriorityScore("abc", null), 50);
});

test("2. buildAntigravityPromptFromFeedback: gera prompt estruturado com guardrails v2.7", () => {
  const prompt = buildAntigravityPromptFromFeedback({
    id: "fbk-001",
    product_slug: "gumo-flow",
    client_name: "Oficina Horizonte",
    channel: "whatsapp",
    type: "bug",
    severity: "critica",
    summary: "Botão de duplicar orçamento não copia observações do cliente",
    details: "Ao clicar em duplicar, os itens vêm certos mas o campo observações fica vazio.",
  });

  assert.ok(prompt.includes("Gumô Flow"));
  assert.ok(prompt.includes("mooyadev/gumoflow"));
  assert.ok(prompt.includes("#2563EB"));
  assert.ok(prompt.includes("Oficina Horizonte"));
  assert.ok(prompt.includes("CRÍTICA"));
  assert.ok(prompt.includes("Botão de duplicar orçamento"));
  assert.ok(prompt.includes("04A"));
  assert.ok(prompt.includes("app_meta"));
  assert.ok(prompt.includes("wrangler.jsonc"));
  assert.ok(prompt.includes("sem auto-merge"));
});

test("3. calculatePricingSimulation: MRR, ARR, Setup, Margem, Break-even e proteção para churn = 0%", () => {
  // Cenário padrão lucrativo
  const sim = calculatePricingSimulation({
    setup_fee_cents: 50000, // R$ 500
    monthly_price_cents: 20000, // R$ 200
    estimated_clients: 10,
    variable_cost_cents: 2000, // R$ 20
    fixed_infra_cents: 9699, // R$ 96,99 (Google AI Pro)
    churn_rate_pct: 5, // vida média = 20 meses
  });

  assert.equal(sim.mrrCents, 200000);
  assert.equal(sim.arrCents, 2400000);
  assert.equal(sim.setupRevenueCents, 500000);
  assert.equal(sim.variableTotalCents, 20000);
  assert.equal(sim.totalMonthlyCostCents, 29699);
  assert.equal(sim.netProfitMonthlyCents, 170301);
  assert.equal(sim.marginPct, 85.2);
  // Contribuição por cliente = R$ 180,00 -> ceil(9699 / 18000) = 1 cliente
  assert.equal(sim.breakEvenClients, 1);
  assert.equal(sim.churnProtected, false);
  assert.equal(sim.avgLifetimeMonths, 20);
  // LTV = 500 + 200 * 20 = 4500 reais = 450000 cents
  assert.equal(sim.ltvCents, 450000);

  // Proteção explícita para churn = 0% (sem Infinity ou NaN!)
  const zeroChurn = calculatePricingSimulation({
    setup_fee_cents: 30000,
    monthly_price_cents: 10000,
    estimated_clients: 5,
    variable_cost_cents: 1000,
    fixed_infra_cents: 9699,
    churn_rate_pct: 0,
  });

  assert.equal(zeroChurn.churnProtected, true);
  assert.equal(Number.isFinite(zeroChurn.ltvCents), true);
  assert.equal(Number.isNaN(zeroChurn.ltvCents), false);
  assert.equal(zeroChurn.avgLifetimeMonths, 24);
  assert.equal(zeroChurn.ltvCents, 30000 + 10000 * 24);

  // Cenário inviável (custo variável >= mensalidade) -> breakEvenClients = null
  const negativeUnit = calculatePricingSimulation({
    monthly_price_cents: 5000,
    variable_cost_cents: 6000,
    fixed_infra_cents: 10000,
    estimated_clients: 4,
    churn_rate_pct: 4,
  });
  assert.equal(negativeUnit.breakEvenClients, null);
  assert.ok(negativeUnit.netProfitMonthlyCents < 0);
});

test("4. CRUD completo Onda 5 no D1 em memória: ideas, pilot_feedbacks, competitors e pricing_scenarios", async () => {
  const db = createInMemoryD1V5();
  const nowIso = "2026-12-16T18:00:00.000Z";

  // 4.1 Ideias
  const idea = await createIdea(
    db,
    {
      title: "Notificação WhatsApp de proposta aceita",
      product_slug: "gumo-flow",
      category: "automacao",
      impact: 5,
      effort: 2,
      status: "inbox",
      notes: "Disparar webhook assim que cliente aceitar.",
    },
    { nowIso }
  );
  assert.ok(idea.id.startsWith("idea-"));
  assert.equal(idea.priority_score, 92);

  const updatedIdea = await updateIdea(
    db,
    idea.id,
    { impact: 5, effort: 1, status: "aprovada" },
    { nowIso }
  );
  assert.equal(updatedIdea.priority_score, 100);
  assert.equal(updatedIdea.status, "aprovada");

  const listedIdeas = await listIdeas(db, { product: "gumo-flow", status: "aprovada" });
  assert.equal(listedIdeas.ideas.length, 1);
  assert.equal(listedIdeas.stats.aprovada, 1);

  // 4.2 Feedbacks de Pilotos
  const fb = await createFeedback(
    db,
    {
      product_slug: "gumo-flow",
      client_name: "Studio Prime",
      channel: "whatsapp",
      type: "ux",
      severity: "alta",
      status: "aberto",
      summary: "Facilitar exportação de catálogo em PDF",
      details: "Cliente quer mandar tabela de preços para representantes.",
    },
    { nowIso }
  );
  assert.ok(fb.id.startsWith("fbk-"));
  const promotedFb = await updateFeedback(db, fb.id, { status: "virou_prompt" }, { nowIso });
  assert.equal(promotedFb.status, "virou_prompt");

  const listedFbs = await listFeedbacks(db, { severity: "alta" });
  assert.equal(listedFbs.feedbacks.length, 1);
  assert.equal(listedFbs.stats.virou_prompt, 1);

  // 4.3 Radar de Concorrentes
  const comp = await createCompetitor(
    db,
    {
      name: "ERP Legado X",
      product_slug: "gumo-flow",
      website: "https://erplegadox.com.br",
      pricing_summary: "R$ 249/mês + taxa por usuário",
      strengths: "Muitas integrações contábeis",
      weaknesses: "Lento no celular e sem Pix automático nativo",
      our_edge: "Edge instantâneo na Cloudflare + Pix EMV + UX limpa v2.7",
      threat_level: "medio",
    },
    { nowIso }
  );
  assert.ok(comp.id.startsWith("cmp-"));
  const updatedComp = await updateCompetitor(db, comp.id, { threat_level: "alto" }, { nowIso });
  assert.equal(updatedComp.threat_level, "alto");

  const listedComps = await listCompetitors(db, { threat: "alto" });
  assert.equal(listedComps.competitors.length, 1);

  // 4.4 Cenários de Precificação
  const scenario = await createPricingScenario(
    db,
    {
      name: "Meta Q1 Gumô Flow",
      product_slug: "gumo-flow",
      setup_fee_cents: 49000,
      monthly_price_cents: 19700,
      estimated_clients: 15,
      variable_cost_cents: 1500,
      fixed_infra_cents: 9699,
      churn_rate_pct: 3,
      notes: "Cenário conservador Q1",
    },
    { nowIso }
  );
  assert.ok(scenario.id.startsWith("prc-"));
  assert.equal(scenario.simulation.mrrCents, 295500);

  const updatedScenario = await updatePricingScenario(
    db,
    scenario.id,
    { estimated_clients: 20 },
    { nowIso }
  );
  assert.equal(updatedScenario.simulation.mrrCents, 394000);

  const listedScenarios = await listPricingScenarios(db, { product: "gumo-flow" });
  assert.equal(listedScenarios.scenarios.length, 1);

  // Exclusões
  assert.equal(await deleteIdea(db, idea.id), true);
  assert.equal(await deleteFeedback(db, fb.id), true);
  assert.equal(await deleteCompetitor(db, comp.id), true);
  assert.equal(await deletePricingScenario(db, scenario.id), true);

  // Guardrail: Gumô Núcleo nunca listado como produto comercial
  assert.equal(
    CORTEX_PRODUCTS.some((p) => p.slug === "gumo-nucleo"),
    false
  );
});

test("5. Gumô IA (lib/gumo-ia.js): fallback seguro sem GEMINI_API_KEY, override GEMINI_MODEL e Interactions API v1", async () => {
  const db = createInMemoryD1V5();
  const nowIso = "2026-12-16T18:10:00.000Z";

  // Popula estado operacional real no D1
  await db
    .prepare(
      "INSERT INTO infra_costs (id, name, cost_cents, cycle, status) VALUES ('inf-1', 'Google AI Pro', 9699, 'mensal', 'ativo')"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO clients (id, name, product_slug, mrr_cents, billing_cycle, status, created_at, updated_at) VALUES ('cli-1', 'Cliente Piloto Alpha', 'gumo-flow', 29700, 'monthly', 'active', ?, ?)"
    )
    .bind(nowIso, nowIso)
    .run();
  await db
    .prepare(
      "INSERT INTO licenses (id, license_key, product_slug, license_type, customer_name, status, signed_token, created_at, updated_at) VALUES ('lic-1', 'GUMO-FLOW-1234', 'gumo-flow', 'web', 'Cliente Piloto Alpha', 'active', 'tok', ?, ?)"
    )
    .bind(nowIso, nowIso)
    .run();
  await createIdea(
    db,
    { title: "Botão de cobrança 1 clique", product_slug: "gumo-flow", impact: 5, effort: 1 },
    { nowIso }
  );
  await createFeedback(
    db,
    {
      product_slug: "gumo-flow",
      client_name: "Alpha",
      severity: "critica",
      summary: "Ajustar mobile no checkout",
    },
    { nowIso }
  );

  // Sem GEMINI_API_KEY -> retorna configured: false sem lançar erro
  const noKeyConfig = await resolveGeminiConfig({});
  assert.equal(noKeyConfig.configured, false);
  assert.equal(noKeyConfig.model, DEFAULT_GEMINI_MODEL);
  assert.equal(DEFAULT_GEMINI_MODEL, "gemini-4-hydrogen");

  const fallbackRes = await runGumoIAChat({
    message: "Resumo executivo",
    db,
    env: {},
  });
  assert.equal(fallbackRes.configured, false);
  assert.equal(fallbackRes.model, DEFAULT_GEMINI_MODEL);
  assert.ok(fallbackRes.reply.includes("GEMINI_API_KEY"));

  // Snapshot read-only e system_instruction contêm métricas reais
  const snapshot = await buildExecutiveSnapshot(db);
  assert.equal(snapshot.mrrCents, 29700);
  assert.equal(snapshot.monthlyInfraCents, 9699);
  assert.equal(snapshot.netProfitCents, 20001);
  assert.equal(snapshot.activeClientsCount, 1);
  assert.equal(snapshot.activeLicensesCount, 1);
  assert.equal(snapshot.topIdeas.length, 1);
  assert.equal(snapshot.openFeedbacks.length, 1);

  const sysInstruction = buildGumoIASystemInstruction(snapshot, {
    contextRoute: "/cortex",
    contextTitle: "Córtex & Pilotos",
  });
  assert.ok(sysInstruction.includes("297,00"));
  assert.ok(sysInstruction.includes("96,99"));
  assert.ok(sysInstruction.includes("Botão de cobrança 1 clique"));
  assert.ok(sysInstruction.includes("Ajustar mobile no checkout"));

  // Multi-turn history formatting & response extraction
  const steps = buildInteractionInput("Qual a prioridade #1?", [
    { role: "user", text: "Oi Gumô IA" },
    { role: "assistant", text: "Olá Gustavo!" },
  ]);
  assert.equal(Array.isArray(steps), true);
  assert.equal(steps.length, 3);
  assert.equal(steps[0].type, "user_input");
  assert.equal(steps[1].type, "model_output");
  assert.equal(steps[2].type, "user_input");

  assert.equal(
    extractInteractionText({
      steps: [
        { type: "thought", signature: "sig", summary: [{ type: "text", text: "pensando" }] },
        { type: "model_output", content: [{ type: "text", text: "Prioridade #1: Checkout mobile." }] },
      ],
    }),
    "Prioridade #1: Checkout mobile."
  );

  // Chamada simulada com GEMINI_API_KEY + override GEMINI_MODEL
  let capturedUrl = "";
  let capturedHeaders = null;
  let capturedBody = null;

  const mockFetch = async (url, init) => {
    capturedUrl = url;
    capturedHeaders = init.headers;
    capturedBody = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          id: "int-mock-1",
          status: "completed",
          steps: [
            {
              type: "model_output",
              content: [{ type: "text", text: "Resumo pronto: MRR R$ 297,00 e lucro positivo." }],
            },
          ],
        };
      },
    };
  };

  const liveRes = await runGumoIAChat({
    message: "Me dê o resumo executivo",
    history: [{ role: "user", text: "Contexto inicial" }],
    db,
    env: { GEMINI_API_KEY: "test-key-123", GEMINI_MODEL: "gemini-4-neon" },
    contextRoute: "/cortex",
    contextTitle: "Córtex & Pilotos",
    fetchImpl: mockFetch,
  });

  assert.equal(capturedUrl, GEMINI_INTERACTIONS_ENDPOINT);
  assert.equal(capturedHeaders["x-goog-api-key"], "test-key-123");
  assert.equal(capturedBody.model, "gemini-4-neon");
  assert.equal(capturedBody.store, false);
  assert.ok(capturedBody.system_instruction.includes("297,00"));
  assert.equal(liveRes.configured, true);
  assert.equal(liveRes.model, "gemini-4-neon");
  assert.equal(liveRes.reply, "Resumo pronto: MRR R$ 297,00 e lucro positivo.");
});

test("6. Regressão Onda 5: SCHEMA_VERSION = 5, zero PRAGMA, wrangler.jsonc intacto, sem badge Onda 5 e micro-polimento Onda 4", () => {
  const repoRoot = fileURLToPath(new URL("../", import.meta.url));
  const dirsToScan = ["app", "lib", "components"];
  const allFiles = dirsToScan.flatMap((d) => walkJsFiles(join(repoRoot, d)));

  assert.ok(allFiles.length > 20);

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

  // Migration v5+ em lib/db.js
  const dbSource = readFileSync(join(repoRoot, "lib/db.js"), "utf8");
  const versionMatch = dbSource.match(/export const SCHEMA_VERSION = (\d+);/);
  assert.ok(versionMatch && Number(versionMatch[1]) >= 5);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS ideas/);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS pilot_feedbacks/);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS competitors/);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS pricing_scenarios/);
  assert.match(dbSource, /idx_ideas_status_score/);
  assert.match(dbSource, /idx_pilot_feedbacks_status_severity/);
  assert.match(dbSource, /idx_competitors_product_threat/);
  assert.match(dbSource, /idx_pricing_scenarios_product_slug/);

  // Badge "Onda 5" removido da navegação (todas as 5 ondas concluídas)
  const navSource = readFileSync(join(repoRoot, "lib/navigation.js"), "utf8");
  assert.equal(navSource.includes('wave: "Onda 5"'), false);
  assert.equal(navSource.includes("wave:"), false);

  // Micro-polimento Onda 4: placeholder do campo Legenda / Roteiro sem "\n" literal em atributo HTML
  const contentClientSource = readFileSync(
    join(repoRoot, "components/content-client.js"),
    "utf8"
  );
  assert.equal(
    contentClientSource.includes('placeholder="Slide 1: Problema real...\\nSlide 2:'),
    false
  );
  assert.equal(
    contentClientSource.includes('placeholder={"Slide 1: Problema real...\\nSlide 2:'),
    true
  );

  // Integridade do wrangler.jsonc
  const wranglerRaw = readFileSync(join(repoRoot, "wrangler.jsonc"), "utf8").replace(
    /^\s*\/\/.*$/gm,
    ""
  );
  const wrangler = JSON.parse(wranglerRaw);
  assert.equal(wrangler.keep_vars, true);
  assert.equal(wrangler.d1_databases?.[0]?.binding, "DB");
  assert.equal(wrangler.d1_databases?.[0]?.database_id, "e42b6e9f-0541-4f2d-930b-b627af6bd33f");
  assert.deepEqual(wrangler.r2_buckets, [
    { binding: "ASSETS_BUCKET", bucket_name: "gumo-nucleo-assets" },
  ]);

  // Drawer da Gumô IA nunca usa dangerouslySetInnerHTML
  const drawerSource = readFileSync(join(repoRoot, "components/gumo-ia-drawer.js"), "utf8");
  assert.equal(drawerSource.includes("dangerouslySetInnerHTML"), false);
});

test("7. Renderizador Markdown seguro (lib/markdown.js): títulos, negrito, itálico, código, listas e bloqueio XSS", () => {
  const md = [
    "## Resumo Executivo",
    "",
    "### **Prioridades** da Semana",
    "MRR atual: **R$ 297,00** com *margem positiva* e modelo `gemini-4-hydrogen`.",
    "",
    "- Fechar piloto **Gumô Flow**",
    "- Publicar pauta no Muse",
    "",
    "1. Rodar testes",
    "2. Revisar PR",
    "",
    "> Link seguro [Site](https://gumovibetech.com.br) e bloqueado [XSS](javascript:alert(1)).",
    "",
    "```bash",
    "npx wrangler secret put GEMINI_API_KEY",
    "```",
  ].join("\n");

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0].type, "heading");
  assert.equal(blocks[0].level, 2);
  assert.equal(flattenInlineTokens(blocks[0].tokens), "Resumo Executivo");

  assert.equal(blocks[1].type, "heading");
  assert.equal(blocks[1].level, 3);
  assert.equal(blocks[1].tokens[0].type, "bold");
  assert.equal(flattenInlineTokens(blocks[1].tokens), "Prioridades da Semana");
  assert.equal(flattenInlineTokens(blocks[1].tokens).includes("**"), false);

  assert.equal(blocks[2].type, "paragraph");
  const pTokens = blocks[2].lines[0];
  assert.ok(pTokens.some((t) => t.type === "bold" && flattenInlineTokens(t.children) === "R$ 297,00"));
  assert.ok(pTokens.some((t) => t.type === "italic" && flattenInlineTokens(t.children) === "margem positiva"));
  assert.ok(pTokens.some((t) => t.type === "code" && t.text === "gemini-4-hydrogen"));

  assert.equal(blocks[3].type, "ul");
  assert.equal(blocks[3].items.length, 2);
  assert.equal(blocks[4].type, "ol");
  assert.equal(blocks[4].items.length, 2);

  assert.equal(blocks[5].type, "blockquote");
  const qTokens = blocks[5].lines[0];
  assert.ok(qTokens.some((t) => t.type === "link" && t.href === "https://gumovibetech.com.br"));
  assert.equal(qTokens.some((t) => t.type === "link" && String(t.href).startsWith("javascript:")), false);

  assert.equal(blocks[6].type, "code_block");
  assert.equal(blocks[6].code, "npx wrangler secret put GEMINI_API_KEY");

  const inline = parseInlineMarkdown("Texto **forte**, *suave* e `code`.");
  assert.equal(flattenInlineTokens(inline), "Texto forte, suave e code.");
});

test("8. Retry automático em HTTP 503 e 429 transitório (lib/gumo-ia.js)", async () => {
  let attempts = 0;
  const delays = [];

  const fetch503Then200 = async () => {
    attempts += 1;
    if (attempts === 1) {
      return {
        ok: false,
        status: 503,
        async json() {
          return { error: { message: "Temporary overload" } };
        },
      };
    }
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          id: "int-retry-ok",
          status: "completed",
          steps: [{ type: "model_output", content: [{ type: "text", text: "## Recuperado com sucesso" }] }],
        };
      },
    };
  };

  const res = await runGumoIAChat({
    message: "Resumo executivo",
    env: { GEMINI_API_KEY: "test-key" },
    fetchImpl: fetch503Then200,
    sleepImpl: async (ms) => {
      delays.push(ms);
    },
    retryDelayMs: 1200,
  });

  assert.equal(attempts, 2);
  assert.deepEqual(delays, [1200]);
  assert.equal(res.statusCode, 200);
  assert.equal(res.retried, true);
  assert.equal(res.reply, "## Recuperado com sucesso");

  // 503 persistente -> retorna erro amigável após 2 tentativas
  let failAttempts = 0;
  const persistent503 = await callGeminiInteractionsWithRetry({
    apiKey: "test-key",
    model: DEFAULT_GEMINI_MODEL,
    systemInstruction: "sys",
    input: "oi",
    fetchImpl: async () => {
      failAttempts += 1;
      return {
        ok: false,
        status: 503,
        async json() {
          return { error: { message: "Overloaded" } };
        },
      };
    },
    sleepImpl: async () => {},
    retryDelayMs: 10,
  });

  assert.equal(failAttempts, 2);
  assert.equal(persistent503.ok, false);
  assert.equal(persistent503.status, 503);
  assert.equal(persistent503.retried, true);
  assert.ok(persistent503.error.includes("sobrecarregada"));
});
