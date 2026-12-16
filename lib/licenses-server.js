import { getEnvVar } from "@/lib/cloudflare-env";
import { getReadyDb } from "@/lib/db";
import {
  getOrCreateLicenseKeyMaterial,
  listLicenses,
} from "@/lib/licenses-engine";

export const PUBLIC_LICENSE_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
  "Access-Control-Max-Age": "86400",
};

export async function getLicensesContext() {
  const [db, envPrivateKeyJwk] = await Promise.all([
    getReadyDb(),
    getEnvVar("LICENSE_PRIVATE_KEY_JWK", ""),
  ]);

  if (!db) {
    return {
      db: null,
      keyMaterial: null,
      dbError:
        "Binding D1 (DB) não encontrado neste ambiente. Verifique wrangler.jsonc.",
    };
  }

  const keyMaterial = await getOrCreateLicenseKeyMaterial(db, envPrivateKeyJwk);
  return {
    db,
    keyMaterial,
    dbError: null,
  };
}

export function formatPublicKeyMeta(keyMaterial) {
  if (!keyMaterial) return null;
  return {
    source: keyMaterial.source,
    algorithm: keyMaterial.algorithm || "Ed25519",
    public_key_pem: keyMaterial.publicKeyPem,
    public_key_jwk: keyMaterial.publicKeyJwk,
  };
}

export async function loadLicensesPageData() {
  try {
    const { db, keyMaterial, dbError } = await getLicensesContext();
    if (!db || !keyMaterial) {
      return {
        dbReady: false,
        dbError: dbError || "D1 indisponível.",
        licenses: [],
        kpis: {
          totalCount: 0,
          activeCount: 0,
          expiringSoonCount: 0,
          revokedOrSuspendedCount: 0,
          totalVerifications: 0,
        },
        keyMeta: null,
      };
    }

    const { licenses, kpis } = await listLicenses(db);
    return {
      dbReady: true,
      dbError: null,
      licenses,
      kpis,
      keyMeta: formatPublicKeyMeta(keyMaterial),
    };
  } catch (error) {
    return {
      dbReady: false,
      dbError: error?.message || "Erro ao carregar motor de licenças Ed25519.",
      licenses: [],
      kpis: {
        totalCount: 0,
        activeCount: 0,
        expiringSoonCount: 0,
        revokedOrSuspendedCount: 0,
        totalVerifications: 0,
      },
      keyMeta: null,
    };
  }
}
