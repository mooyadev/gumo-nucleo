import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { applyIntegrityMigrations, INTEGRITY_REVISION } from "../lib/integrity-migrations.js";
import { createProposal, listProposals, toPublicProposalView } from "../lib/clients-engine.js";
import { buildNtfyRequest } from "../lib/notify-mobile.js";
import {
  PROPOSAL_VIEW_DEBOUNCE_SECONDS,
  buildProposalTimeline,
  buildProposalViewNotification,
  hashClientIp,
  isBotUserAgent,
  isPrefetchRequest,
  proposalEngagementBadge,
  readClientIp,
  recordProposalView,
} from "../lib/proposal-views.js";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");

/** Banco "legado": tabela proposals como criada pela migração v3 (sem colunas de visualização). */
function createD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE proposals (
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
    );
  `);
  const statement = (sql, params = []) => ({
    bind: (...args) => statement(sql, args),
    first: async () => sqlite.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
    run: async () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...params).changes ?? 0) } }),
  });
  return { prepare: (sql) => statement(sql), sqlite };
}

async function setup() {
  const db = createD1();
  await applyIntegrityMigrations(db);
  const proposal = await createProposal(
    db,
    { client_name: "Fazenda Boa Safra", title: "Gumô Flow Pro", summary: "Resumo", product_slug: "gumo-flow" },
    { nowIso: "2026-12-01T12:00:00.000Z" }
  );
  return { db, proposal };
}

const at = (seconds) => new Date(Date.parse("2026-12-21T15:00:00.000Z") + seconds * 1000).toISOString();

test("migração de integridade revisão 3: colunas de visualização e tabela de debounce, idempotente", async () => {
  assert.equal(INTEGRITY_REVISION, 3);
  const { db, proposal } = await setup();
  const sql = db.sqlite.prepare("SELECT sql FROM sqlite_master WHERE name = 'proposals'").get().sql;
  for (const col of ["first_viewed_at", "last_viewed_at", "view_count", "accepted_at"]) {
    assert.match(sql, new RegExp(col), col);
  }
  assert.equal(proposal.view_count, 0, "view_count DEFAULT 0");
  assert.equal(proposal.first_viewed_at, null);
  assert.ok(db.sqlite.prepare("SELECT sql FROM sqlite_master WHERE name = 'proposal_view_hits'").get());

  db.sqlite.prepare("UPDATE app_meta SET value = '2' WHERE key = 'integrity_revision'").run();
  assert.equal((await applyIntegrityMigrations(db)).applied, true, "reaplicar com colunas existentes é seguro");
  assert.equal((await applyIntegrityMigrations(db)).applied, false);

  for (const file of ["lib/proposal-views.js", "lib/integrity-migrations.js", "lib/proposal-tracking-server.js"]) {
    assert.equal(/PRAGMA\s/i.test(read(file)), false, file);
  }
});

test("debounce de 60 s por IP-hash: F5 não conta, outro IP conta, após 60 s conta de novo", async () => {
  const { db, proposal } = await setup();
  const ipA = await hashClientIp("200.1.2.3", "sal");
  const ipB = await hashClientIp("189.9.9.9", "sal");

  const first = await recordProposalView(db, proposal.id, { ipHash: ipA, nowIso: at(0) });
  assert.deepEqual(first, { counted: true, viewCount: 1, firstView: true });

  assert.equal((await recordProposalView(db, proposal.id, { ipHash: ipA, nowIso: at(30) })).counted, false);
  assert.equal((await recordProposalView(db, proposal.id, { ipHash: ipA, nowIso: at(59) })).counted, false);

  const other = await recordProposalView(db, proposal.id, { ipHash: ipB, nowIso: at(40) });
  assert.deepEqual(other, { counted: true, viewCount: 2, firstView: false });

  const later = await recordProposalView(db, proposal.id, {
    ipHash: ipA,
    nowIso: at(PROPOSAL_VIEW_DEBOUNCE_SECONDS),
  });
  assert.equal(later.viewCount, 3);

  const [row] = (await listProposals(db)).allProposals;
  assert.equal(row.view_count, 3);
  assert.equal(row.first_viewed_at, at(0));
  assert.equal(row.last_viewed_at, at(60));
  assert.equal(row.updated_at, proposal.updated_at, "visualização não reordena a lista");
});

test("o IP nunca é gravado em claro e a visualização não vaza no portal público", async () => {
  const { db, proposal } = await setup();
  const hash = await hashClientIp("200.1.2.3", "sal");
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(hash, await hashClientIp("200.1.2.3", "outro-sal"));
  await recordProposalView(db, proposal.id, { ipHash: hash, nowIso: at(0) });
  const dump = JSON.stringify(db.sqlite.prepare("SELECT * FROM proposal_view_hits").all());
  assert.equal(dump.includes("200.1.2.3"), false);

  const [row] = (await listProposals(db)).allProposals;
  const pub = toPublicProposalView(row);
  for (const key of ["view_count", "first_viewed_at", "last_viewed_at"]) assert.equal(key in pub, false, key);
});

test("bots, previews de link e prefetch são ignorados; navegadores reais contam", () => {
  const bots = [
    "",
    "WhatsApp/2.23.20.0 A",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "TelegramBot (like TwitterBot)",
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36",
    "curl/8.4.0",
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
  ];
  for (const ua of bots) assert.equal(isBotUserAgent(ua), true, ua);

  const humans = [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0",
  ];
  for (const ua of humans) assert.equal(isBotUserAgent(ua), false, ua);

  assert.equal(isPrefetchRequest(new Headers({ "next-router-prefetch": "1" })), true);
  assert.equal(isPrefetchRequest(new Headers({ "sec-purpose": "prefetch;prerender" })), true);
  assert.equal(isPrefetchRequest(new Headers({ accept: "text/html" })), false);

  assert.equal(readClientIp(new Headers({ "cf-connecting-ip": "200.1.2.3", "x-forwarded-for": "1.1.1.1" })), "200.1.2.3");
  assert.equal(readClientIp(new Headers({ "x-forwarded-for": "189.9.9.9, 10.0.0.1" })), "189.9.9.9");
});

test("push ntfy: 'Prospect X abriu sua proposta comercial (visualização #N)'", () => {
  const n1 = buildProposalViewNotification({ client_name: "Fazenda Boa Safra", title: "Gumô Flow Pro" }, 1);
  assert.match(n1.message, /^Prospect Fazenda Boa Safra abriu sua proposta comercial \(visualização #1\)/);
  assert.equal(n1.priority, "high");
  const n3 = buildProposalViewNotification({ client_name: "Fazenda Boa Safra" }, 3);
  assert.equal(n3.message, "Prospect Fazenda Boa Safra abriu sua proposta comercial (visualização #3)");
  assert.equal(n3.priority, "default");

  const req = buildNtfyRequest({ NTFY_TOPIC_URL: "https://ntfy.sh/topico" }, n1);
  assert.equal(req.url, "https://ntfy.sh/topico");
  assert.match(req.init.body, /visualização #1/);
  assert.equal(req.init.headers.Tags, "eyes");
});

test("linha do tempo Enviada → Vista (X vezes) → Aceita e badge de status", () => {
  const base = { status: "sent", created_at: "2026-12-01T12:00:00.000Z", view_count: 0 };
  assert.deepEqual(
    buildProposalTimeline(base).map((s) => [s.label, s.done]),
    [["Enviada", true], ["Não vista", false], ["Aceita", false]]
  );
  assert.equal(buildProposalTimeline({ ...base, view_count: 1 })[1].label, "Vista (1 vez)");
  const accepted = buildProposalTimeline({
    ...base,
    status: "accepted",
    view_count: 4,
    accepted_at: "2026-12-03T10:00:00.000Z",
  });
  assert.deepEqual(accepted.map((s) => s.label), ["Enviada", "Vista (4 vezes)", "Aceita"]);
  assert.equal(accepted[2].at, "2026-12-03T10:00:00.000Z");
  assert.equal(buildProposalTimeline({ ...base, status: "declined" })[2].label, "Recusada");
  assert.equal(buildProposalTimeline({ ...base, status: "draft" })[0].done, false);

  assert.equal(proposalEngagementBadge(base).label, "Enviada · não aberta");
  assert.equal(proposalEngagementBadge({ ...base, view_count: 2 }).label, "Vista · 2×");
  assert.equal(proposalEngagementBadge({ ...base, status: "accepted", view_count: 2 }).label, "Aceita");
  assert.equal(proposalEngagementBadge({ ...base, status: "draft" }).label, "Rascunho");
});

test("rotas públicas /proposta/[slug] e /p/[slug] rastreiam; painel copia /p/ com 'Copiado!'", () => {
  const page = read("app/proposta/[slug]/page.js");
  assert.match(page, /trackPublicProposalView\(db, proposal\)/);
  assert.ok(existsSync(join(root, "app/p/[slug]/page.js")));
  assert.match(read("app/p/[slug]/page.js"), /export const dynamic = "force-dynamic"/);

  const server = read("lib/proposal-tracking-server.js");
  assert.match(server, /isBotUserAgent/);
  assert.match(server, /getUser\(\)/, "fundador autenticado é ignorado");
  assert.match(server, /waitUntil/, "push não bloqueia a página");

  const ui = read("components/clients-client.js");
  assert.match(ui, /"Copiado!"/);
  assert.match(ui, /"Copiar link"/);
  assert.match(ui, /`\/p\/\$\{prop\.slug\}`/);
  assert.match(ui, /buildProposalTimeline/);
  assert.equal(/dangerouslySetInnerHTML/.test(ui), false);
});
