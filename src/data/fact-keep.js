// Which fact fields an admin set by hand is recorded in the game's own edits
// table (ow_fact_edits for Overwatch), with table_name, row_id and field.
// Automatic refreshes write through a game's keepEdited(), so a hand edit
// survives them.

// Makes keepEdited() for one game's edits table. keepEdited() returns SQL for
// "the new value, unless this field was edited by hand". row: the row's id as
// SQL text (default <table>.id). In an upsert, `excluded` is the refreshed
// row; in an UPDATE, pass it the new value as `fresh`.
export const keepEditedIn = (editsTable) => (table, col, { fresh = `excluded.${col}`, row = `${table}.id` } = {}) =>
  `CASE WHEN EXISTS (SELECT 1 FROM ${editsTable} e WHERE e.table_name = '${table}' AND e.row_id = ${row} AND e.field = '${col}') THEN ${table}.${col} ELSE ${fresh} END`;
