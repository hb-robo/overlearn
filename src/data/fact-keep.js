// Small helpers every writer of an ow_* fact table shares. They live apart from
// fact-edits.js (the admin screens) so the sync jobs can use them without
// importing the screens.

// Which fact fields an admin set by hand is recorded in ow_fact_edits (migration
// 0083). The automatic refreshes (OverFast kit sync, rank images, season
// starts) write through keepEdited(), so a hand edit survives them.
// SQL for "the new value, unless this field was edited by hand". row: the
// row's id as SQL text (default <table>.id). In an upsert, `excluded` is the
// refreshed row; in an UPDATE, pass it the new value as `fresh`.
export function keepEdited(table, col, { fresh = `excluded.${col}`, row = `${table}.id` } = {}) {
  return `CASE WHEN EXISTS (SELECT 1 FROM ow_fact_edits e WHERE e.table_name = '${table}' AND e.row_id = ${row} AND e.field = '${col}') THEN ${table}.${col} ELSE ${fresh} END`;
}

// "Soldier: 76" -> "soldier-76".
export const slugOf = (name) =>
  String(name).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
