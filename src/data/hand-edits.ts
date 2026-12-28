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

/**
 * For the editors' whole-page saves: remembers a field as set by hand, but only
 * if the value posted differs from the one saved. Goes before the UPDATE.
 */
export function lockIfChanged(
  db: D1Database,
  table: string,
  id: string,
  field: string,
  value: string | number | null,
  { userId, at }: { userId: string; at: string }
) {
  return db
    .prepare(`INSERT OR REPLACE INTO ${editsTable(table)} (table_name, row_id, field, edited_by, edited_at)
      SELECT ?1, t.id, ?2, ?3, ?4 FROM ${table} AS t WHERE t.id = ?5 AND t.${field} IS NOT ?6`)
    .bind(table, field, userId, at, id, value);
}

/** Hands a whole row back to its source: the next sync writes its answer again */
export function unlockRow(
  db: D1Database,
  table: string,
  id: string
) {
  return db
    .prepare(`DELETE FROM ${editsTable(table)} WHERE table_name = ? AND row_id = ?`)
    .bind(table, id);
}

/** Ids of a table's rows with any field set by hand */
export async function handEditedRows(
  db: D1Database,
  table: string
) {
  const { results } = await db
    .prepare(`SELECT DISTINCT row_id FROM ${editsTable(table)} WHERE table_name = ?`)
    .bind(table)
    .all<{ row_id: string }>();
  return new Set(results.map((r) => r.row_id));
}
