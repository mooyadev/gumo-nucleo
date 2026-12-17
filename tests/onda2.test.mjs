import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  buildLicenseTokenPayload,
  computeLicenseKpis,
  exportKeyPairJwk,
  exportPublicKeyPem,
  generateEd25519KeyPair,
  generateLicenseKey,
  importPrivateKeyJwk,
  importPublicKeyJwk,
  signLicensePayload,
  verifyLicenseToken,
} from "../lib/licenses-crypto.js";
import {
  getLicenseById,
  getLicenseEvents,
  getOrCreateLicenseKeyMaterial,
  issueLicense,
  listLicenses,
  updateLicense,
  verifyLicense,
} from "../lib/licenses-engine.js";

/**
 * Adaptador D1 em memória sobre node:sqlite para exercitar SQL real sem PRAGMA.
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
      customer_email TEXT,
      customer_doc TEXT,
      plan TEXT NOT NULL DEFAULT 'pro',
      status TEXT NOT NULL DEFAULT 'active',
      max_seats INTEGER NOT NULL DEFAULT 1,
      machine_id TEXT,
      expires_at TEXT,
      signed_token TEXT NOT NULL,
      notes TEXT,
      last_verified_at TEXT,
      verify_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_licenses_product_slug ON licenses(product_slug);
    CREATE INDEX IF NOT EXISTS idx_licenses_status ON licenses(status);
    CREATE INDEX IF NOT EXISTS idx_licenses_license_key ON licenses(license_key);
    CREATE TABLE IF NOT EXISTS license_events (
      id TEXT PRIMARY KEY,
      license_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      machine_id TEXT,
      detail TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_license_events_license_created
      ON license_events(license_id, created_at);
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

test("Ed25519 Web Crypto: gera chaves, exporta PEM/JWK, assina e rejeita tokens adulterados", async () => {
  const keyPair = await generateEd25519KeyPair();
  const { privateJwk, publicJwk } = await exportKeyPairJwk(keyPair);
  const importedPriv = await importPrivateKeyJwk(privateJwk);
  const importedPub = await importPublicKeyJwk(publicJwk);
  const pem = await exportPublicKeyPem(importedPub);

  assert.equal(privateJwk.kty, "OKP");
  assert.equal(privateJwk.crv, "Ed25519");
  assert.ok(privateJwk.d);
  assert.equal(publicJwk.d, undefined);
  assert.match(pem, /^-----BEGIN PUBLIC KEY-----\n[\s\S]+\n-----END PUBLIC KEY-----$/);

  const key = generateLicenseKey("gumo-flow");
  assert.match(key, /^GUMO-FLOW-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  assert.equal(/[0O1I]/.test(key.slice("GUMO-FLOW-".length)), false);

  const payload = buildLicenseTokenPayload({
    license_key: key,
    product_slug: "gumo-flow",
    license_type: "web",
    plan: "pro",
    status: "active",
    max_seats: 3,
    customer_name: "Cliente Teste",
    machine_id: null,
    expires_at: "2027-12-31T23:59:59.000Z",
    created_at: "2026-12-16T12:00:00.000Z",
  });

  const signedToken = await signLicensePayload(payload, importedPriv);
  assert.equal(signedToken.split(".").length, 2);

  // Verificação positiva
  const ok = await verifyLicenseToken(signedToken, importedPub);
  assert.equal(ok.valid, true);
  assert.equal(ok.reason, "OK");
  assert.equal(ok.payload.license_key, key);
  assert.equal(ok.payload.plan, "pro");

  const flipMiddleBase64UrlChar = (b64) => {
    const mid = Math.floor(b64.length / 2);
    const replacement = b64[mid] === "A" ? "B" : "A";
    return `${b64.slice(0, mid)}${replacement}${b64.slice(mid + 1)}`;
  };

  // Verificação negativa: payload adulterado (caractere do meio para estabilidade 100% determinística)
  const [payloadB64, sigB64] = signedToken.split(".");
  const tamperedPayload = `${flipMiddleBase64UrlChar(payloadB64)}.${sigB64}`;
  const badPayload = await verifyLicenseToken(tamperedPayload, importedPub);
  assert.equal(badPayload.valid, false);

  // Verificação negativa: assinatura adulterada (altera caractere do meio da assinatura Base64URL, evitando bits de padding)
  const tamperedSig = `${payloadB64}.${flipMiddleBase64UrlChar(sigB64)}`;
  const badSig = await verifyLicenseToken(tamperedSig, importedPub);
  assert.equal(badSig.valid, false);

  // Verificação negativa: outra chave pública
  const otherPair = await generateEd25519KeyPair();
  const wrongKey = await verifyLicenseToken(signedToken, otherPair.publicKey);
  assert.equal(wrongKey.valid, false);
});

test("Motor de licenças: emissão Web e Desktop, fallback D1 app_meta, auto-bind, MACHINE_MISMATCH e reset_machine", async () => {
  const db = createInMemoryD1();

  // Sem LICENSE_PRIVATE_KEY_JWK -> gera e persiste fallback em app_meta ('db')
  const keyMaterial1 = await getOrCreateLicenseKeyMaterial(db, "");
  assert.equal(keyMaterial1.source, "db");
  const keyMaterial2 = await getOrCreateLicenseKeyMaterial(db, "");
  assert.equal(keyMaterial2.publicKeyJwk.x, keyMaterial1.publicKeyJwk.x);

  // Com LICENSE_PRIVATE_KEY_JWK -> usa 'env'
  const envPair = await generateEd25519KeyPair();
  const { privateJwk } = await exportKeyPairJwk(envPair);
  const envMaterial = await getOrCreateLicenseKeyMaterial(db, JSON.stringify(privateJwk));
  assert.equal(envMaterial.source, "env");
  assert.equal(envMaterial.publicKeyJwk.x, privateJwk.x);

  const nowIso = "2026-12-16T15:00:00.000Z";
  const futureIso = "2027-06-16T15:00:00.000Z";

  // 1) Licença Web
  const webLic = await issueLicense(
    db,
    {
      product_slug: "gumo-flow",
      license_type: "web",
      customer_name: "Agência Alpha",
      customer_email: "ti@alpha.com.br",
      plan: "pro",
      max_seats: 5,
      expires_at: futureIso,
    },
    keyMaterial1,
    { nowIso }
  );
  assert.match(webLic.license_key, /^GUMO-FLOW-/);
  assert.equal(webLic.status, "active");

  const webVerify = await verifyLicense(
    db,
    { license_key: webLic.license_key, product_slug: "gumo-flow" },
    keyMaterial1,
    { nowIso }
  );
  assert.equal(webVerify.statusCode, 200);
  assert.equal(webVerify.body.valid, true);
  assert.equal(webVerify.body.customer_name, "Agência Alpha");

  // Verificação por signed_token também funciona
  const webTokenVerify = await verifyLicense(
    db,
    { signed_token: webLic.signed_token, product_slug: "gumo-flow" },
    keyMaterial1,
    { nowIso }
  );
  assert.equal(webTokenVerify.statusCode, 200);
  assert.equal(webTokenVerify.body.valid, true);

  // 2) Licença Desktop (Gumô Lances)
  const deskLic = await issueLicense(
    db,
    {
      product_slug: "gumo-lances",
      license_type: "desktop",
      customer_name: "Licitante Pro",
      plan: "enterprise",
      expires_at: futureIso,
    },
    keyMaterial1,
    { nowIso }
  );
  assert.match(deskLic.license_key, /^GUMO-LANC-/);
  assert.equal(deskLic.machine_id, null);

  // Sem machine_id -> 400 MACHINE_ID_REQUIRED
  const missingMachine = await verifyLicense(
    db,
    { license_key: deskLic.license_key, product_slug: "gumo-lances" },
    keyMaterial1,
    { nowIso }
  );
  assert.equal(missingMachine.statusCode, 400);
  assert.equal(missingMachine.body.code, "MACHINE_ID_REQUIRED");

  // 1ª ativação -> auto-bind da máquina WIN-PC-01 + token re-assinado offline
  const firstActivate = await verifyLicense(
    db,
    {
      license_key: deskLic.license_key,
      product_slug: "gumo-lances",
      machine_id: "WIN-PC-01",
    },
    keyMaterial1,
    { nowIso }
  );
  assert.equal(firstActivate.statusCode, 200);
  assert.equal(firstActivate.body.valid, true);
  assert.equal(firstActivate.body.machine_id, "WIN-PC-01");

  const offlineCheck = await verifyLicenseToken(
    firstActivate.body.signed_token,
    keyMaterial1.publicKey
  );
  assert.equal(offlineCheck.valid, true);
  assert.equal(offlineCheck.payload.machine_id, "WIN-PC-01");

  // Tentativa em outra máquina -> 403 MACHINE_MISMATCH
  const mismatch = await verifyLicense(
    db,
    {
      license_key: deskLic.license_key,
      product_slug: "gumo-lances",
      machine_id: "WIN-PC-02",
    },
    keyMaterial1,
    { nowIso }
  );
  assert.equal(mismatch.statusCode, 403);
  assert.equal(mismatch.body.valid, false);
  assert.equal(mismatch.body.code, "MACHINE_MISMATCH");

  // Reset de máquina -> limpa machine_id e permite novo auto-bind em WIN-PC-02
  const reset = await updateLicense(
    db,
    deskLic.id,
    { action: "reset_machine" },
    keyMaterial1,
    { nowIso }
  );
  assert.equal(reset.machine_id, null);

  const rebind = await verifyLicense(
    db,
    {
      license_key: deskLic.license_key,
      product_slug: "gumo-lances",
      machine_id: "WIN-PC-02",
    },
    keyMaterial1,
    { nowIso }
  );
  assert.equal(rebind.statusCode, 200);
  assert.equal(rebind.body.valid, true);
  assert.equal(rebind.body.machine_id, "WIN-PC-02");

  // Auditoria gravou eventos completos
  const events = await getLicenseEvents(db, deskLic.id);
  const eventTypes = events.map((e) => e.event_type);
  assert.equal(eventTypes.includes("created"), true);
  assert.equal(eventTypes.includes("verified_ok"), true);
  assert.equal(eventTypes.includes("verified_denied"), true);
  assert.equal(eventTypes.includes("machine_reset"), true);
});

test("Motor de licenças: revogação, reativação, expiração automática e extensão", async () => {
  const db = createInMemoryD1();
  const keyMaterial = await getOrCreateLicenseKeyMaterial(db, "");
  const nowIso = "2026-12-16T15:00:00.000Z";

  // 1) Revogação e reativação
  const lic = await issueLicense(
    db,
    {
      product_slug: "gumo-cortex",
      license_type: "web",
      customer_name: "Beta Labs",
      plan: "starter",
      expires_at: "2027-01-10T00:00:00.000Z",
    },
    keyMaterial,
    { nowIso }
  );

  await updateLicense(db, lic.id, { action: "revoke" }, keyMaterial, { nowIso });
  const revokedRes = await verifyLicense(
    db,
    { license_key: lic.license_key, product_slug: "gumo-cortex" },
    keyMaterial,
    { nowIso }
  );
  assert.equal(revokedRes.statusCode, 403);
  assert.equal(revokedRes.body.valid, false);
  assert.equal(revokedRes.body.code, "LICENSE_REVOKED");

  await updateLicense(db, lic.id, { action: "reactivate" }, keyMaterial, { nowIso });
  const reactivatedRes = await verifyLicense(
    db,
    { license_key: lic.license_key, product_slug: "gumo-cortex" },
    keyMaterial,
    { nowIso }
  );
  assert.equal(reactivatedRes.statusCode, 200);
  assert.equal(reactivatedRes.body.valid, true);

  // 2) Expiração automática para status = 'expired' + 403 LICENSE_EXPIRED
  const expiredLic = await issueLicense(
    db,
    {
      product_slug: "gumo-radar",
      license_type: "web",
      customer_name: "Cliente Expirado",
      plan: "trial",
      expires_at: "2026-12-01T00:00:00.000Z",
    },
    keyMaterial,
    { nowIso }
  );

  const expiredRes = await verifyLicense(
    db,
    { license_key: expiredLic.license_key, product_slug: "gumo-radar" },
    keyMaterial,
    { nowIso }
  );
  assert.equal(expiredRes.statusCode, 403);
  assert.equal(expiredRes.body.valid, false);
  assert.equal(expiredRes.body.code, "LICENSE_EXPIRED");

  const storedAfterExpiry = await getLicenseById(db, expiredLic.id);
  assert.equal(storedAfterExpiry.status, "expired");

  // Extensão reativa automaticamente a licença expirada
  const extended = await updateLicense(
    db,
    expiredLic.id,
    { action: "extend", add_days: 30 },
    keyMaterial,
    { nowIso }
  );
  assert.equal(extended.status, "active");

  const { licenses, kpis } = await listLicenses(db, {}, Date.parse(nowIso));
  assert.equal(licenses.length, 2);
  assert.equal(kpis.activeCount, 2);
  assert.equal(computeLicenseKpis(licenses, Date.parse(nowIso)).totalVerifications, 1);
});

test("Regressão Onda 2: zero PRAGMA em lib/db.js, SCHEMA_VERSION = 2 e badge Onda 2 removido", () => {
  const dbSource = readFileSync(new URL("../lib/db.js", import.meta.url), "utf8");
  const codeWithoutComments = dbSource
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  assert.equal(/\bPRAGMA\b/i.test(codeWithoutComments), false);
  const versionMatch = codeWithoutComments.match(/export const SCHEMA_VERSION = (\d+);/);
  assert.ok(versionMatch && Number(versionMatch[1]) >= 2);
  assert.match(codeWithoutComments, /CREATE TABLE IF NOT EXISTS licenses/);
  assert.match(codeWithoutComments, /CREATE TABLE IF NOT EXISTS license_events/);
  assert.match(codeWithoutComments, /idx_licenses_product_slug/);
  assert.match(codeWithoutComments, /idx_licenses_status/);
  assert.match(codeWithoutComments, /idx_licenses_license_key/);
  assert.match(codeWithoutComments, /idx_license_events_license_created/);

  const navSource = readFileSync(new URL("../lib/navigation.js", import.meta.url), "utf8");
  assert.equal(navSource.includes('wave: "Onda 2"'), false);
});
