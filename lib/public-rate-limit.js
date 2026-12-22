/**
 * Limite por IP dos POST públicos (sem sessão), em janela fixa e com contagem atômica.
 * O IP nunca é gravado: a chave leva só o SHA-256 com SESSION_SECRET (ADR-013).
 * Tabela criada sob demanda, sem mexer em SCHEMA_VERSION.
 */
import { hashClientIp, readClientIp } from "./proposal-views.js";

export const PUBLIC_RATE_LIMITS = Object.freeze({
  proposal_respond: { max: 10, windowSeconds: 600 },
  // Todos os clientes do Gumô Bid chegam pelo mesmo Worker, com o mesmo IP: folga maior.
  license_verify: { max: 120, windowSeconds: 60 },
});

const RETENTION_MS = Math.max(...Object.values(PUBLIC_RATE_LIMITS).map((l) => l.windowSeconds)) * 1000;

const SCHEMA = `CREATE TABLE IF NOT EXISTS public_rate_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_started_at TEXT NOT NULL
)`;

/**
 * Conta esta requisição e diz se ela cabe no limite.
 * Erro no banco libera: o limite protege de abuso, não pode derrubar o serviço.
 * @returns {Promise<{ allowed: boolean, retryAfterSeconds?: number }>}
 */
export async function claimPublicRequest(db, action, { headers, salt = "", nowMs = Date.now() }) {
  const { max, windowSeconds } = PUBLIC_RATE_LIMITS[action];
  const windowMs = windowSeconds * 1000;
  try {
    const key = `${action}:${await hashClientIp(readClientIp(headers), salt)}`;
    const cutoff = new Date(nowMs - windowMs).toISOString();
    await db.prepare(SCHEMA).run();
    const row = await db
      .prepare(
        `INSERT INTO public_rate_limits (key, attempts, window_started_at) VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET
           attempts = CASE WHEN window_started_at <= ? THEN 1 ELSE attempts + 1 END,
           window_started_at = CASE WHEN window_started_at <= ? THEN excluded.window_started_at ELSE window_started_at END
         RETURNING attempts, window_started_at`
      )
      .bind(key, new Date(nowMs).toISOString(), cutoff, cutoff)
      .first();
    if (Number(row.attempts) === 1) {
      // Uma vez por janela de cada IP: apaga contadores vencidos (a tabela fica pequena).
      await db
        .prepare("DELETE FROM public_rate_limits WHERE window_started_at < ?")
        .bind(new Date(nowMs - RETENTION_MS).toISOString())
        .run();
    }
    if (Number(row.attempts) <= max) return { allowed: true };
    const retryMs = Date.parse(row.window_started_at) + windowMs - nowMs;
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)) };
  } catch (error) {
    console.warn("[gumo-nucleo] limite de requisições indisponível:", error?.message || error);
    return { allowed: true };
  }
}
