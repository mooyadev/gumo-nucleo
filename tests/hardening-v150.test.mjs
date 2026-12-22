// Hardening v1.5.0 (ADR-013): proposta pública, limites dos POST públicos e gravação em batch.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { createProposal, getProposalBySlug, toPublicProposalView } from "../lib/clients-engine.js";
import { applyIntegrityMigrations } from "../lib/integrity-migrations.js";
import { upsertPilotActivity } from "../lib/pilot-health.js";
import { buildProposalContact, handlePublicProposalResponse } from "../lib/proposal-response.js";
import { PUBLIC_RATE_LIMITS, claimPublicRequest } from "../lib/public-rate-limit.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-22T15:00:00Z");
const NTFY = { NTFY_TOPIC_URL: "https://ntfy.sh/topico-secreto", SESSION_SECRET: "segredo" };

function createD1() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE proposals (
      id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, client_id TEXT, client_name TEXT NOT NULL,
      product_slug TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL, deliverables_json TEXT NOT NULL,
      setup_cents INTEGER NOT NULL DEFAULT 0, mrr_cents INTEGER NOT NULL DEFAULT 0, valid_until TEXT,
      status TEXT NOT NULL DEFAULT 'sent', accepted_at TEXT, accepted_by TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
  `);
  const calls = { queries: 0, batches: 0 };
  const statement = (sql, params = []) => {
    const run = () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...params).changes ?? 0) } });
    return {
      bind: (...args) => statement(sql, args),
      first: async () => ((calls.queries += 1), sqlite.prepare(sql).get(...params) ?? null),
      all: async () => ((calls.queries += 1), { results: sqlite.prepare(sql).all(...params) }),
      run: async () => ((calls.queries += 1), run()),
      runSync: run,
    };
  };
  return {
    prepare: (sql) => statement(sql),
    async batch(statements) {
      calls.batches += 1;
      return statements.map((s) => s.runSync());
    },
    calls,
    sqlite,
  };
}

async function setup() {
  const db = createD1();
  await applyIntegrityMigrations(db);
  const proposal = await createProposal(db, {
    client_name: "Clínica Aurora", title: "Implantação do Flow", summary: "Resumo", product_slug: "gumo-flow", mrr_brl: "100",
  });
  return { db, proposal };
}

function respond(db, slug, body, { ip = "203.0.113.7", env = NTFY, pushes = [], pending = [] } = {}) {
  return handlePublicProposalResponse({
    db, env, slug, nowMs: NOW,
    request: new Request(`https://nucleo.gumovibetech.com.br/api/proposals/public/${slug}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "cf-connecting-ip": ip },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    background: (promise) => pending.push(promise),
    fetchImpl: async (url, init) => (pushes.push({ url, ...init }), new Response("ok")),
  });
}
const accept = { action: "accept", responder_name: "Camila Souza", responder_email: "camila@aurora.med.br" };

// ---------------------------------------------------------------------------
// E-mail de quem respondeu
// ---------------------------------------------------------------------------
test("proposta pública devolve só o nome de quem aceitou; o e-mail fica no painel interno", async () => {
  const { db, proposal } = await setup();
  const res = await respond(db, proposal.slug, accept);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.proposal.accepted_by, "Camila Souza");
  assert.doesNotMatch(JSON.stringify(res.body), /camila@/);

  const stored = await getProposalBySlug(db, proposal.slug);
  assert.equal(stored.accepted_by, "Camila Souza <camila@aurora.med.br>");
  const again = await respond(db, proposal.slug, accept);
  assert.equal(again.statusCode, 409);
  assert.doesNotMatch(JSON.stringify(again.body), /camila@/);
});

test("nome digitado como e-mail também não aparece no link público", () => {
  assert.equal(toPublicProposalView({ status: "accepted", accepted_by: "ana@x.com.br" }).accepted_by, null);
  assert.equal(toPublicProposalView({ status: "accepted", accepted_by: "Ana <ana@x.com.br>" }).accepted_by, "Ana");
  assert.equal(toPublicProposalView({ status: "sent", accepted_by: null }).accepted_by, null);
});

// ---------------------------------------------------------------------------
// ntfy no aceite e na recusa
// ---------------------------------------------------------------------------
test("aceite e recusa avisam o fundador uma vez, em segundo plano e sem e-mail do cliente", async () => {
  for (const [action, title] of [["accept", /Proposta aceita/], ["decline", /Proposta recusada/]]) {
    const { db, proposal } = await setup();
    const pushes = [];
    const pending = [];
    await respond(db, proposal.slug, { ...accept, action }, { pushes, pending });
    await respond(db, proposal.slug, { ...accept, action }, { pushes, pending });
    assert.equal(pending.length, 1, "só a resposta registrada avisa");
    await Promise.all(pending);
    assert.equal(pushes.length, 1);
    assert.match(pushes[0].headers.Title, title);
    assert.match(pushes[0].body, /Clínica Aurora/);
    assert.match(pushes[0].body, /Camila Souza/);
    assert.doesNotMatch(pushes[0].body, /camila@/);
  }
});

test("falha do ntfy não derruba o aceite", async () => {
  const { db, proposal } = await setup();
  const pending = [];
  const res = await handlePublicProposalResponse({
    db, env: NTFY, slug: proposal.slug, nowMs: NOW,
    request: new Request("https://x/", { method: "POST", body: JSON.stringify(accept) }),
    background: (promise) => pending.push(promise),
    fetchImpl: async () => { throw new Error("rede"); },
  });
  assert.equal(res.statusCode, 200);
  await Promise.all(pending);
});

test("corpo inválido responde 400", async () => {
  const { db, proposal } = await setup();
  assert.equal((await respond(db, proposal.slug, "{")).statusCode, 400);
  assert.equal((await respond(db, proposal.slug, "null")).statusCode, 400);
});

// ---------------------------------------------------------------------------
// Limite por IP
// ---------------------------------------------------------------------------
test("resposta de proposta: passa do limite → 429 com Retry-After, e outro IP segue livre", async () => {
  const { db, proposal } = await setup();
  const { max } = PUBLIC_RATE_LIMITS.proposal_respond;
  const results = await Promise.all(Array.from({ length: max + 2 }, () => respond(db, "nao-existe", accept)));
  assert.equal(results.filter((r) => r.statusCode === 404).length, max);
  const blocked = results.at(-1);
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers["Retry-After"]) > 0);
  assert.equal((await respond(db, proposal.slug, accept, { ip: "198.51.100.1" })).statusCode, 200);
});

test("limite: IP só em hash com segredo, por ação, e a janela renova", async () => {
  const db = createD1();
  const headers = new Headers({ "cf-connecting-ip": "203.0.113.7" });
  const claim = (action, nowMs) => claimPublicRequest(db, action, { headers, salt: "s", nowMs });
  const { max, windowSeconds } = PUBLIC_RATE_LIMITS.proposal_respond;
  for (let i = 0; i < max; i += 1) assert.equal((await claim("proposal_respond", NOW)).allowed, true);
  assert.equal((await claim("proposal_respond", NOW)).allowed, false);
  assert.equal((await claim("license_verify", NOW)).allowed, true);
  const keys = db.sqlite.prepare("SELECT key FROM public_rate_limits").all().map((r) => r.key);
  assert.ok(keys.every((key) => /^[a-z_]+:[0-9a-f]{64}$/.test(key)), keys.join());
  assert.equal((await claim("proposal_respond", NOW + windowSeconds * 1000 + 1)).allowed, true);
  assert.equal(Number(db.sqlite.prepare("SELECT COUNT(*) AS n FROM public_rate_limits").get().n), 1, "janelas vencidas são apagadas");
});

test("limite: banco com erro não bloqueia o visitante", async () => {
  const broken = { prepare: () => { throw new Error("D1 fora"); } };
  assert.equal((await claimPublicRequest(broken, "license_verify", { headers: new Headers() })).allowed, true);
});

test("licenses/verify: limite responde 503, porque o Bid trata 4xx como licença inválida", () => {
  const route = read("app/api/licenses/verify/route.js");
  assert.match(route, /claimPublicRequest\(db, "license_verify"/);
  assert.match(route, /status: 503/);
  assert.doesNotMatch(route, /status: 429/);
  for (const file of ["app/api/licenses/verify/route.js", "app/api/proposals/public/[slug]/respond/route.js"]) {
    assert.match(read(file), /export const runtime = "nodejs"/, file);
  }
});

// ---------------------------------------------------------------------------
// WhatsApp comercial
// ---------------------------------------------------------------------------
test("contato da proposta: WhatsApp comercial com destinatário; sem número, e-mail", () => {
  const proposal = { title: "Implantação", client_name: "Aurora" };
  for (const number of ["65999990000", "+55 (65) 99999-0000"]) {
    const contact = buildProposalContact(proposal, number);
    assert.equal(contact.channel, "whatsapp");
    assert.match(contact.href, /^https:\/\/wa\.me\/5565999990000\?text=/);
    assert.match(decodeURIComponent(contact.href), /"Implantação" \(Aurora\)/);
  }
  for (const number of ["", null, "123"]) {
    const contact = buildProposalContact(proposal, number);
    assert.equal(contact.channel, "email");
    assert.match(contact.href, /^mailto:suporte@gumovibetech\.com\.br\?subject=/);
  }
});

test("página pública usa o contato do servidor e o formulário fica em 1 coluna no celular", () => {
  const client = read("components/public-proposal-client.js");
  assert.doesNotMatch(client, /buildWhatsAppLink/);
  assert.doesNotMatch(client, /gridTemplateColumns/);
  assert.match(client, /proposal-form-grid/);
  assert.match(read("app/proposta/[slug]/page.js"), /COMMERCIAL_WHATSAPP/);
  const css = read("app/globals.css");
  assert.match(css, /\.proposal-form-grid \{\s*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(css, /@media \(min-width: 641px\) \{\s*\.proposal-form-grid \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
});

// ---------------------------------------------------------------------------
// Pilotos em batch
// ---------------------------------------------------------------------------
test("pilotos: 120 empresas são gravadas em batch, sem uma chamada por empresa", async () => {
  const db = createD1();
  const activity = Array.from({ length: 120 }, (_, i) => ({ company_id: i + 1, company_name: `E${i}`, actions_7d: i, last_activity_kind: "pedido" }));
  assert.equal(await upsertPilotActivity(db, { productId: "prod-gumo-flow", activity: [...activity, { company_name: "sem id" }] }), 120);
  assert.equal(Number(db.sqlite.prepare("SELECT COUNT(*) AS n FROM pilot_activity").get().n), 120);
  assert.equal(db.calls.queries, 1, "só a criação da tabela fora do batch");
  assert.equal(db.calls.batches, 2);
});

test("package-lock.json versionado e na mesma versão do pacote", () => {
  assert.ok(existsSync(new URL("../package-lock.json", import.meta.url)));
  const pkg = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[""].version, pkg.version);
  assert.match(pkg.scripts.test, /hardening-v150\.test\.mjs/);
});
