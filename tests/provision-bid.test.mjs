import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { createClient, parseBidProvisionInfo } from "../lib/clients-engine.js";
import {
  DEFAULT_BID_URL,
  provisionClientOnBid,
  provisionClientOneClick,
} from "../lib/provisioning-engine.js";

function createInMemoryClientsD1() {
  const sqlite = new DatabaseSync(":memory:");

  sqlite.exec(`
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
  `);

  function makeStatement(sql, params = []) {
    return {
      bind(...args) {
        return makeStatement(sql, args);
      },
      async first() {
        return sqlite.prepare(sql).get(...params) ?? null;
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...params) };
      },
      async run() {
        const info = sqlite.prepare(sql).run(...params);
        return { success: true, meta: { changes: Number(info.changes ?? 0) } };
      },
    };
  }

  return {
    prepare(sql) {
      return makeStatement(sql);
    },
  };
}

test("1. Provisionamento 1-clique no Gumô Bid: sucesso, Bearer token, timeout e marcação do cliente", async () => {
  const db = createInMemoryClientsD1();
  const nowIso = "2026-12-18T14:30:00.000Z";

  const client = await createClient(
    db,
    {
      name: "Construtora Pantanal Ltda",
      contact_name: "Maria Souza",
      email: "maria@pantanal.com.br",
      document: "12.345.678/0001-90",
      product_slug: "gumo-bid",
      plan_name: "Pro",
      mrr_cents: 49900,
      status: "lead",
    },
    { nowIso }
  );

  assert.equal(parseBidProvisionInfo(client).provisioned, false);

  let capturedRequest = null;
  const mockFetch = async (url, init) => {
    capturedRequest = {
      url,
      method: init.method,
      headers: init.headers,
      signal: init.signal,
      body: JSON.parse(init.body),
    };
    return new Response(
      JSON.stringify({
        ok: true,
        tenantId: "ten-pantanal01",
        tenantName: "Construtora Pantanal Ltda",
        ownerEmail: "maria@pantanal.com.br",
        alreadyExisted: false,
        inviteEmailSent: true,
      }),
      { status: 201, headers: { "Content-Type": "application/json" } }
    );
  };

  const result = await provisionClientOneClick(
    db,
    client.id,
    { mode: "bid_tenant" },
    null,
    {
      syncToken: "sync-secret-bid-2026",
      fetchImpl: mockFetch,
      nowIso,
    }
  );

  assert.equal(result.ok, true);
  assert.equal(result.mode, "bid_tenant");
  assert.equal(result.statusCode, 201);
  assert.equal(capturedRequest.url, `${DEFAULT_BID_URL}/api/internal/provision-tenant`);
  assert.equal(capturedRequest.method, "POST");
  assert.equal(capturedRequest.headers.Authorization, "Bearer sync-secret-bid-2026");
  assert.ok(capturedRequest.signal, "Requisição deve usar AbortSignal.timeout(15000)");
  assert.deepEqual(capturedRequest.body, {
    tenantName: "Construtora Pantanal Ltda",
    cnpj: "12.345.678/0001-90",
    ownerName: "Maria Souza",
    ownerEmail: "maria@pantanal.com.br",
    sendInviteEmail: true,
  });

  assert.equal(result.bidProvision.tenantId, "ten-pantanal01");
  assert.equal(result.bidProvision.alreadyExisted, false);
  assert.equal(result.bidProvision.inviteEmailSent, true);
  assert.equal(result.client.status, "active");

  const parsedInfo = parseBidProvisionInfo(result.client);
  assert.equal(parsedInfo.provisioned, true);
  assert.equal(parsedInfo.tenantId, "ten-pantanal01");
  assert.equal(parsedInfo.ownerEmail, "maria@pantanal.com.br");

  // Re-provisionamento com BID_URL customizada e alreadyExisted=true não duplica marcador em notes
  let customUrlCalled = "";
  const reResult = await provisionClientOnBid(
    db,
    client.id,
    { sendInviteEmail: false },
    {
      bidUrl: "https://staging-bid.gumovibetech.com.br/",
      syncToken: "sync-secret-bid-2026",
      nowIso,
      fetchImpl: async (url) => {
        customUrlCalled = url;
        return new Response(
          JSON.stringify({
            ok: true,
            tenantId: "ten-pantanal01",
            tenantName: "Construtora Pantanal Ltda",
            ownerEmail: "maria@pantanal.com.br",
            alreadyExisted: true,
            inviteEmailSent: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    }
  );

  assert.equal(
    customUrlCalled,
    "https://staging-bid.gumovibetech.com.br/api/internal/provision-tenant"
  );
  assert.equal(reResult.ok, true);
  assert.equal(reResult.statusCode, 200);
  assert.equal(reResult.bidProvision.alreadyExisted, true);
  assert.equal(reResult.bidProvision.inviteEmailSent, false);
  const matches = result.client.notes.match(/\[Tenant Bid provisionado:/gi) || [];
  const reMatches = reResult.client.notes.match(/\[Tenant Bid provisionado:/gi) || [];
  assert.equal(matches.length, 1);
  assert.equal(reMatches.length, 1);
});

test("2. Validação de campos obrigatórios e configuração antes de chamar o Gumô Bid", async () => {
  const db = createInMemoryClientsD1();
  const nowIso = "2026-12-18T14:40:00.000Z";

  const clientNoEmail = await createClient(
    db,
    {
      name: "Empresa Sem Email",
      product_slug: "gumo-bid",
      status: "active",
    },
    { nowIso }
  );

  let fetchCalled = false;
  const failFetch = async () => {
    fetchCalled = true;
    throw new Error("Não deveria chamar fetch");
  };

  // Sem ownerEmail -> 400
  const resNoEmail = await provisionClientOnBid(db, clientNoEmail.id, {}, {
    syncToken: "token-ok",
    fetchImpl: failFetch,
  });
  assert.equal(resNoEmail.ok, false);
  assert.equal(resNoEmail.statusCode, 400);
  assert.match(resNoEmail.error, /e-mail válido/i);
  assert.equal(fetchCalled, false);

  // tenantName vazio sobrescrito -> 400
  const resEmptyTenant = await provisionClientOnBid(
    db,
    clientNoEmail.id,
    { tenantName: "   ", ownerEmail: "ok@empresa.com.br" },
    { syncToken: "token-ok", fetchImpl: failFetch }
  );
  assert.equal(resEmptyTenant.ok, false);
  assert.equal(resEmptyTenant.statusCode, 400);
  assert.match(resEmptyTenant.error, /nome da empresa/i);
  assert.equal(fetchCalled, false);

  // Sem NUCLEO_SYNC_TOKEN -> 503
  const resNoSecret = await provisionClientOnBid(
    db,
    clientNoEmail.id,
    { ownerEmail: "ok@empresa.com.br" },
    { syncToken: "", fetchImpl: failFetch }
  );
  assert.equal(resNoSecret.ok, false);
  assert.equal(resNoSecret.statusCode, 503);
  assert.match(resNoSecret.error, /NUCLEO_SYNC_TOKEN/i);
  assert.equal(fetchCalled, false);

  // BID_URL insegura (não-HTTPS) -> 400
  const resBadUrl = await provisionClientOnBid(
    db,
    clientNoEmail.id,
    { ownerEmail: "ok@empresa.com.br" },
    { bidUrl: "http://inseguro.local", syncToken: "token-ok", fetchImpl: failFetch }
  );
  assert.equal(resBadUrl.ok, false);
  assert.equal(resBadUrl.statusCode, 400);
  assert.match(resBadUrl.error, /BID_URL/i);
  assert.equal(fetchCalled, false);

  // Cliente inexistente -> null
  const resMissing = await provisionClientOnBid(db, "cli-inexistente", {}, {
    syncToken: "token-ok",
    fetchImpl: failFetch,
  });
  assert.equal(resMissing, null);
});

test("3. Tratamento de erros da API do Gumô Bid (401, 500, timeout e resposta inválida)", async () => {
  const db = createInMemoryClientsD1();
  const nowIso = "2026-12-18T14:50:00.000Z";

  const client = await createClient(
    db,
    {
      name: "Fornecedora Cerrado",
      email: "contato@cerrado.com.br",
      product_slug: "gumo-bid",
      status: "active",
    },
    { nowIso }
  );

  // HTTP 401 do Gumô Bid -> 502 amigável em pt-BR
  const res401 = await provisionClientOnBid(db, client.id, {}, {
    syncToken: "token-errado",
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: "Token inválido." }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
  });
  assert.equal(res401.ok, false);
  assert.equal(res401.statusCode, 502);
  assert.match(res401.error, /NUCLEO_SYNC_TOKEN.*401/i);

  // HTTP 500 do Gumô Bid -> 502 com mensagem amigável
  const res500 = await provisionClientOnBid(db, client.id, {}, {
    syncToken: "token-ok",
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: "Erro interno no servidor do Gumô Bid." }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }),
  });
  assert.equal(res500.ok, false);
  assert.equal(res500.statusCode, 502);
  assert.match(res500.error, /Gumô Bid/i);

  // Timeout (AbortSignal.timeout) -> 504
  const resTimeout = await provisionClientOnBid(db, client.id, {}, {
    syncToken: "token-ok",
    fetchImpl: async () => {
      const err = new Error("The operation timed out");
      err.name = "TimeoutError";
      throw err;
    },
  });
  assert.equal(resTimeout.ok, false);
  assert.equal(resTimeout.statusCode, 504);
  assert.match(resTimeout.error, /Tempo esgotado/i);

  // Resposta não-JSON -> 502
  const resBadJson = await provisionClientOnBid(db, client.id, {}, {
    syncToken: "token-ok",
    fetchImpl: async () => new Response("<html>502 Bad Gateway</html>", { status: 200 }),
  });
  assert.equal(resBadJson.ok, false);
  assert.equal(resBadJson.statusCode, 502);

  // Garante que o cliente NÃO foi marcado como provisionado após os erros
  const freshRow = await db.prepare("SELECT notes FROM clients WHERE id = ?").bind(client.id).first();
  assert.equal(parseBidProvisionInfo(freshRow).provisioned, false);
});

test("4. Rota /api/clients/[id]/provision e UI /clientes integram Provisionar no Gumô Bid com segurança", () => {
  const routeSrc = readFileSync(
    new URL("../app/api/clients/[id]/provision/route.js", import.meta.url),
    "utf8"
  );
  assert.match(routeSrc, /export const dynamic = ["']force-dynamic["'];/);
  assert.match(routeSrc, /NUCLEO_SYNC_TOKEN/);
  assert.match(routeSrc, /BID_URL/);
  // v1.3.0: modo padrão resolvido no servidor (gumo-bid → bid_tenant) e override opcional de token.
  assert.match(routeSrc, /BID_PROVISION_TOKEN/);
  assert.match(routeSrc, /resolveProvisionToken/);

  const uiSrc = readFileSync(
    new URL("../components/clients-client.js", import.meta.url),
    "utf8"
  );
  assert.ok(uiSrc.includes("Provisionar no Gumô Bid"));
  assert.ok(uiSrc.includes("Provisionado no Bid"));
  assert.equal(uiSrc.includes("dangerouslySetInnerHTML"), false);
});
