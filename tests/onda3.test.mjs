import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import {
  calculateActiveMrrCents,
  calculateMonthlyInfraCents,
  calculateNetProfitCents,
  toClientMonthlyMrrCents,
} from "../lib/metrics.js";
import {
  DEFAULT_PIX_CONFIG,
  crc16ccitt,
  generatePixBrCode,
  normalizePixKey,
  sanitizePixAscii,
  verifyPixBrCodeCrc,
} from "../lib/pix.js";
import {
  computeClientsFinanceKpis,
  convertProposalToClient,
  createClient,
  createProposal,
  generateMonthlyInvoicesBatch,
  getPixConfig,
  getProposalBySlug,
  listClients,
  listInvoices,
  respondToPublicProposal,
  savePixConfig,
  updateInvoice,
} from "../lib/clients-engine.js";

/**
 * Adaptador D1 em memória sobre node:sqlite para exercitar SQL real da Onda 3 sem PRAGMA.
 */
function createInMemoryD1() {
  const sqlite = new DatabaseSync(":memory:");

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS licenses (
      id TEXT PRIMARY KEY,
      license_key TEXT UNIQUE NOT NULL,
      product_slug TEXT NOT NULL,
      license_type TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      plan TEXT NOT NULL DEFAULT 'pro',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS clients (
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
    );
    CREATE INDEX IF NOT EXISTS idx_clients_status ON clients(status);
    CREATE INDEX IF NOT EXISTS idx_clients_product_slug ON clients(product_slug);
    CREATE TABLE IF NOT EXISTS invoices (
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
    );
    CREATE INDEX IF NOT EXISTS idx_invoices_client_month ON invoices(client_id, reference_month);
    CREATE INDEX IF NOT EXISTS idx_invoices_status_due ON invoices(status, due_date);
    CREATE TABLE IF NOT EXISTS proposals (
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
      updated_at TEXT NOT NULL,
      first_viewed_at TEXT,
      last_viewed_at TEXT,
      view_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_proposals_slug ON proposals(slug);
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
    async batch(statements) {
      const out = [];
      for (const stmt of statements) {
        out.push(await stmt.run());
      }
      return out;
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

test("1. Cálculo real de MRR (mensal, anual ÷ 12, ignorando one_time/paused/churned) e Lucro Líquido Real", () => {
  const clients = [
    { name: "Ativo Mensal", status: "active", billing_cycle: "monthly", mrr_cents: 29700 },
    { name: "Ativo Anual", status: "active", billing_cycle: "yearly", mrr_cents: 120000 }, // 10000/mês
    { name: "Ativo Anual Quebrado", status: "active", billing_cycle: "yearly", mrr_cents: 10000 }, // 833/mês
    { name: "Ativo Avulso", status: "active", billing_cycle: "one_time", mrr_cents: 500000 },
    { name: "Pausado", status: "paused", billing_cycle: "monthly", mrr_cents: 50000 },
    { name: "Churned", status: "churned", billing_cycle: "monthly", mrr_cents: 90000 },
    { name: "Lead", status: "lead", billing_cycle: "monthly", mrr_cents: 40000 },
    { name: "Em Proposta", status: "proposal", billing_cycle: "monthly", mrr_cents: 40000 },
  ];

  assert.equal(toClientMonthlyMrrCents(clients[0]), 29700);
  assert.equal(toClientMonthlyMrrCents(clients[1]), 10000);
  assert.equal(toClientMonthlyMrrCents(clients[2]), 833);
  assert.equal(toClientMonthlyMrrCents(clients[3]), 0);
  assert.equal(toClientMonthlyMrrCents(clients[4]), 0);
  assert.equal(toClientMonthlyMrrCents(clients[5]), 0);
  assert.equal(toClientMonthlyMrrCents(clients[6]), 0);
  assert.equal(toClientMonthlyMrrCents(clients[7]), 0);

  const mrr = calculateActiveMrrCents(clients);
  assert.equal(mrr, 40533); // 29700 + 10000 + 833

  const infra = calculateMonthlyInfraCents([
    { name: "Google AI Pro", cost_cents: 9699, cycle: "mensal", status: "ativo" },
  ]);
  assert.equal(calculateNetProfitCents(mrr, infra), 30834);
  assert.equal(calculateNetProfitCents(0, infra), -9699);
});

test("2. Gerador Pix BR Code EMV puro: CRC16-CCITT (0x1021), normalização de chaves e sanitização ASCII", async () => {
  // Vetor padrão CCITT-FALSE para "123456789" é 0x29B1
  assert.equal(crc16ccitt("123456789"), "29B1");

  // Normalização DICT por keyType
  assert.equal(normalizePixKey("  GumoVibeTech@Gmail.COM ", "email"), "gumovibetech@gmail.com");
  assert.equal(normalizePixKey("(65) 99910-4264", "phone"), "+5565999104264");
  assert.equal(normalizePixKey("5565999104264", "phone"), "+5565999104264");
  assert.equal(normalizePixKey("123.456.789-01", "cpf"), "12345678901");
  assert.equal(normalizePixKey("12.345.678/0001-99", "cnpj"), "12345678000199");
  assert.equal(
    normalizePixKey("  123e4567-e89b-12d3-a456-426614174000 ", "random"),
    "123e4567-e89b-12d3-a456-426614174000"
  );

  // Sanitização ASCII maiúscula e limites BACEN (25 e 15 chars)
  assert.equal(
    sanitizePixAscii("Gumô Vibe Tech Soluções Digitais LTDA", 25),
    "GUMO VIBE TECH SOLUCOES D"
  );
  assert.equal(sanitizePixAscii("Cuiabá - Mato Grosso", 15), "CUIABA - MATO G");

  // Geração completa EMV + verificação CRC16
  const payload = generatePixBrCode({
    keyType: "phone",
    key: "(65) 99910-4264",
    merchantName: "Gumô Vibe Tech Ltda",
    merchantCity: "Cuiabá",
    amountCents: 29750,
    txid: "GUMO-2026-12#01",
  });

  assert.ok(payload.startsWith("000201"));
  assert.ok(payload.includes("br.gov.bcb.pix"));
  assert.ok(payload.includes("+5565999104264"));
  assert.ok(payload.includes("5303986"));
  assert.ok(payload.includes("5406297.50"));
  assert.ok(payload.includes("5802BR"));
  assert.ok(payload.includes("5919GUMO VIBE TECH LTDA"));
  assert.ok(payload.includes("6006CUIABA"));
  assert.ok(payload.includes("0512GUMO20261201"));
  assert.equal(verifyPixBrCodeCrc(payload), true);
  // Payload adulterado falha no CRC16
  assert.equal(verifyPixBrCodeCrc(`${payload.slice(0, -1)}0`), false);

  // Persistência em app_meta.pix_config com fallback padrão
  const db = createInMemoryD1();
  const initialCfg = await getPixConfig(db);
  assert.deepEqual(initialCfg, DEFAULT_PIX_CONFIG);

  const savedCfg = await savePixConfig(db, {
    keyType: "phone",
    key: "(65) 99910-4264",
    merchantName: "Gumô Vibe Tech",
    merchantCity: "Cuiabá",
  });
  assert.equal(savedCfg.key, "+5565999104264");
  assert.equal(savedCfg.merchantCity, "CUIABA");

  const reloaded = await getPixConfig(db);
  assert.equal(reloaded.key, "+5565999104264");
});

test("3. Geração em lote de faturas do mês sem duplicidade + baixa como paid", async () => {
  const db = createInMemoryD1();
  const nowIso = "2026-12-16T12:00:00.000Z";

  const c1 = await createClient(
    db,
    {
      name: "Cliente Mensal Alpha",
      product_slug: "gumo-flow",
      plan_name: "Pro",
      mrr_cents: 29900,
      billing_cycle: "monthly",
      billing_day: 15,
      status: "active",
    },
    { nowIso }
  );

  const c2 = await createClient(
    db,
    {
      name: "Cliente Anual Beta",
      product_slug: "gumo-lances",
      plan_name: "Enterprise",
      mrr_cents: 240000, // 20000/mês
      billing_cycle: "yearly",
      billing_day: 20,
      status: "active",
    },
    { nowIso }
  );

  // Clientes que NÃO devem entrar no lote recorrente
  await createClient(
    db,
    {
      name: "Cliente Avulso Gama",
      product_slug: "sob-medida",
      mrr_cents: 350000,
      billing_cycle: "one_time",
      status: "active",
    },
    { nowIso }
  );
  await createClient(
    db,
    {
      name: "Cliente Pausado Delta",
      product_slug: "gumo-flow",
      mrr_cents: 19900,
      billing_cycle: "monthly",
      status: "paused",
    },
    { nowIso }
  );

  // 1ª execução do lote 2026-12 -> cria exatamente 2 faturas (c1 e c2)
  const batch1 = await generateMonthlyInvoicesBatch(db, "2026-12", { nowIso });
  assert.equal(batch1.reference_month, "2026-12");
  assert.equal(batch1.createdCount, 2);
  assert.equal(batch1.skippedCount, 0);

  const inv1 = batch1.created.find((i) => i.client_id === c1.id);
  const inv2 = batch1.created.find((i) => i.client_id === c2.id);
  assert.ok(inv1 && inv2);
  assert.equal(inv1.amount_cents, 29900);
  assert.equal(inv1.due_date, "2026-12-15");
  assert.equal(verifyPixBrCodeCrc(inv1.pix_payload), true);
  assert.equal(inv2.amount_cents, 20000);
  assert.equal(inv2.due_date, "2026-12-20");
  assert.equal(verifyPixBrCodeCrc(inv2.pix_payload), true);

  // 2ª execução no mesmo mês -> 0 criadas, 2 ignoradas (zero duplicidade!)
  const batch2 = await generateMonthlyInvoicesBatch(db, "2026-12", { nowIso });
  assert.equal(batch2.createdCount, 0);
  assert.equal(batch2.skippedCount, 2);

  // Baixa inv1 como paid
  const paidInv = await updateInvoice(db, inv1.id, { status: "paid" }, { nowIso });
  assert.equal(paidInv.status, "paid");
  assert.equal(paidInv.paid_at, nowIso);

  const [{ allClients }, { allInvoices }] = await Promise.all([
    listClients(db),
    listInvoices(db),
  ]);
  const kpis = computeClientsFinanceKpis(allClients, allInvoices, [], { nowIso });
  assert.equal(kpis.mrrCents, 49900); // 29900 + 20000
  assert.equal(kpis.receivedMonthCents, 29900);
  assert.equal(kpis.pendingCents, 20000);
  assert.equal(kpis.overdueCents, 0);
});

test("4. Propostas comerciais: criação, aceite público, bloqueio de dupla resposta e conversão em cliente ativo", async () => {
  const db = createInMemoryD1();
  const nowIso = "2026-12-16T14:00:00.000Z";

  const proposal = await createProposal(
    db,
    {
      client_name: "Clínica Aurora",
      product_slug: "gumo-flow",
      title: "Implantação Gumô Flow Pro",
      summary: "Sistema de pedidos, catálogo e cobrança Pix automatizada.",
      deliverables: [
        "Configuração inicial e catálogo",
        "Treinamento da equipe comercial",
        "Suporte prioritário",
      ],
      setup_cents: 90000,
      mrr_cents: 39700,
      valid_until: "2027-01-15",
      status: "sent",
    },
    { nowIso }
  );

  assert.ok(proposal.slug);
  assert.equal(proposal.status, "sent");
  assert.equal(proposal.deliverables.length, 3);

  // Consulta pública por slug
  const fetched = await getProposalBySlug(db, proposal.slug);
  assert.equal(fetched.title, "Implantação Gumô Flow Pro");

  // Aceite público sem exigir sessão Google
  const acceptRes = await respondToPublicProposal(
    db,
    proposal.slug,
    {
      action: "accept",
      responder_name: "Dra. Camila Souza",
      responder_email: "camila@aurora.med.br",
    },
    { nowIso }
  );
  assert.equal(acceptRes.statusCode, 200);
  assert.equal(acceptRes.body.proposal.status, "accepted");
  assert.equal(acceptRes.body.proposal.accepted_at, nowIso);
  assert.equal(
    acceptRes.body.proposal.accepted_by,
    "Dra. Camila Souza",
    "o link público devolve só o nome"
  );

  // Tentativa de responder novamente -> 409 Conflict
  const secondRes = await respondToPublicProposal(
    db,
    proposal.slug,
    { action: "decline", responder_name: "Outro" },
    { nowIso }
  );
  assert.equal(secondRes.statusCode, 409);

  // Conversão em cliente ativo -> cria cliente ativo e soma imediatamente no MRR real
  const converted = await convertProposalToClient(db, proposal.id, { nowIso });
  assert.ok(converted.client);
  assert.equal(converted.client.name, "Clínica Aurora");
  assert.equal(converted.client.status, "active");
  assert.equal(converted.client.contract_status, "signed");
  assert.equal(converted.client.mrr_cents, 39700);
  assert.equal(converted.client.billing_cycle, "monthly");
  assert.equal(converted.proposal.client_id, converted.client.id);

  const { allClients } = await listClients(db);
  assert.equal(calculateActiveMrrCents(allClients), 39700);
});

test("5. Regressão Onda 3: zero PRAGMA em todo o projeto, SCHEMA_VERSION = 3, zero seed financeiro e sem badge Onda 3", () => {
  const repoRoot = fileURLToPath(new URL("../", import.meta.url));
  const dirsToScan = ["app", "lib", "components"];
  const allFiles = dirsToScan.flatMap((d) => walkJsFiles(join(repoRoot, d)));

  assert.ok(allFiles.length > 10);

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
  assert.ok(versionMatch && Number(versionMatch[1]) >= 3);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS clients/);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS invoices/);
  assert.match(dbSource, /CREATE TABLE IF NOT EXISTS proposals/);
  assert.match(dbSource, /idx_clients_status/);
  assert.match(dbSource, /idx_clients_product_slug/);
  assert.match(dbSource, /idx_invoices_client_month/);
  assert.match(dbSource, /idx_invoices_status_due/);
  assert.match(dbSource, /idx_proposals_slug/);
  // Garante zero INSERT de seed financeiro em clients/invoices/proposals
  assert.equal(/INSERT\s+(OR\s+IGNORE\s+)?INTO\s+(clients|invoices|proposals)/i.test(dbSource), false);

  const navSource = readFileSync(join(repoRoot, "lib/navigation.js"), "utf8");
  assert.equal(navSource.includes('wave: "Onda 3"'), false);

  const cockpitSource = readFileSync(join(repoRoot, "components/cockpit-client.js"), "utf8");
  assert.equal(cockpitSource.includes(">Onda 3<"), false);
  assert.equal(cockpitSource.includes("na Onda 3"), false);

  const wranglerRaw = readFileSync(join(repoRoot, "wrangler.jsonc"), "utf8").replace(
    /^\s*\/\/.*$/gm,
    ""
  );
  const wrangler = JSON.parse(wranglerRaw);
  assert.equal(wrangler.keep_vars, true);
  assert.ok(wrangler.d1_databases?.[0]?.database_id);
});
