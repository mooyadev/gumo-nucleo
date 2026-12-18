/**
 * Atualiza uptime e versão de um produto do catálogo (`products`) e a `live_version`
 * da governança. Usado pelo /api/uptime/check e pelo cron de 15 minutos
 * (lib/monitor.js), que assim mantém `products.version` sempre atual.
 * Sem aliases "@/" para ser testável com node --test.
 */
export async function recordProductUptime(
  db,
  id,
  { httpStatus, latencyMs, checkedAt, version = null } = {}
) {
  const normalizedVersion =
    typeof version === "string" && version.trim().length > 0
      ? version.trim().slice(0, 24)
      : null;

  if (normalizedVersion) {
    await db
      .prepare(
        `UPDATE products
         SET last_http_status = ?, last_latency_ms = ?, last_checked_at = ?, version = ?
         WHERE id = ?`
      )
      .bind(httpStatus ?? 0, latencyMs ?? null, checkedAt, normalizedVersion, id)
      .run();

    // Sincroniza live_version na tabela de governança (ignora silenciosamente se não houver registro)
    try {
      await db
        .prepare(`UPDATE repo_registry_sync SET live_version = ? WHERE product_id = ?`)
        .bind(normalizedVersion, id)
        .run();
    } catch {
      // ignora em bancos sem tabela v6
    }
    return;
  }

  await db
    .prepare(
      `UPDATE products
       SET last_http_status = ?, last_latency_ms = ?, last_checked_at = ?
       WHERE id = ?`
    )
    .bind(httpStatus ?? 0, latencyMs ?? null, checkedAt, id)
    .run();
}
