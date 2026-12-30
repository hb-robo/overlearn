/** A value we save in a column; undefined saves as null */
export type ColumnValue = string | number | null | undefined;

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

/** Builds the statement that inserts one row, saving undefined columns as null */
export function insertRowStatement(
  db: D1Database,
  table: string,
  row: Record<string, ColumnValue>
) {
  const columns = Object.keys(row);
  return db
    .prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
    .bind(...columns.map((c) => row[c] ?? null));
}
