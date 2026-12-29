// Which fact fields an admin set by hand, so that automatic refreshes leave
// them alone. Works for any game: a fact table and its game's edits table share
// a prefix (ow_heroes is recorded in ow_fact_edits), and every edits table has
// table_name, row_id, field, edited_by and edited_at.

const editsTable = (
  table: string
) => `${table.slice(0, table.indexOf("_"))}_fact_edits`;

/**
 * SQL for "the new value, unless this field was edited by hand". row: the
 * row's id as SQL text (default <table>.id). In an upsert, `excluded` is the
 * refreshed row; in an UPDATE, pass it the new value as `fresh`.
 */
export function keepEdited(
  table: string,
  col: string,
  { fresh = `excluded.${col}`, row = `${table}.id` } = {}
) {
  return `CASE WHEN EXISTS (SELECT 1 FROM ${editsTable(table)} e WHERE e.table_name = '${table}' AND e.row_id = ${row} AND e.field = '${col}') THEN ${table}.${col} ELSE ${fresh} END`;
}

/** Remembers a field as set by hand, so refreshes leave it alone */
export function rememberHandEdit(
  db: D1Database,
  table: string,
  rowId: string,
  field: string,
  { userId, at }: { userId: string; at: string }
) {
  return db
    .prepare(`INSERT OR REPLACE INTO ${editsTable(table)} (table_name, row_id, field, edited_by, edited_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(table, rowId, field, userId, at);
}

/** Hands a field back to its source: the next refresh writes its answer again */
export function forgetHandEdit(
  db: D1Database,
  table: string,
  rowId: string,
  field: string
) {
  return db
    .prepare(`DELETE FROM ${editsTable(table)} WHERE table_name = ? AND row_id = ? AND field = ?`)
    .bind(table, rowId, field);
}

/** A table's fields set by hand, by row id */
export async function handEdits(
  db: D1Database,
  table: string
) {
  const { results } = await db
    .prepare(`SELECT row_id, field FROM ${editsTable(table)} WHERE table_name = ?`)
    .bind(table)
    .all<{ row_id: string; field: string }>();
  const byRow = new Map<string, Array<string>>();
  for (const { row_id, field } of results) byRow.set(row_id, [...(byRow.get(row_id) ?? []), field]);
  return byRow;
}
