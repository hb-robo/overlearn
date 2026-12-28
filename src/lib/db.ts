/** Runs a SELECT and returns just its rows */
export async function selectRows<Row>(
  db: D1Database,
  sql: string,
  ...args: Array<string>
) {
  const { results } = await db
    .prepare(sql)
    .bind(...args)
    .all<Row>();
  return results;
}

/** Runs statements 50 at a time; each batch is its own transaction */
export async function runInBatches(
  db: D1Database,
  stmts: Array<D1PreparedStatement>
) {
  for (let i = 0; i < stmts.length; i += 50) {
    await db.batch(stmts.slice(i, i + 50));
  }
}
