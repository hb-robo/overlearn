// keepEdited(), which every automatic writer of an ow_* fact table uses (the
// OverFast kit sync, rank images, season starts). It lives apart from
// fact-editor.js (the admin screens) so the sync jobs can use it without
// importing the screens. ow_fact_edits is migration 0083.
import { keepEditedIn } from "../fact-keep.js";

export const keepEdited = keepEditedIn("ow_fact_edits");

// For the editors' whole-page saves: remembers a field as set by hand, but only
// if the value posted differs from the one saved. Goes before the UPDATE.
export const lockIfChanged = (db, table, id, field, value, { userId, at }) =>
  db.prepare(`INSERT OR REPLACE INTO ow_fact_edits (table_name, row_id, field, edited_by, edited_at)
    SELECT ?1, t.id, ?2, ?3, ?4 FROM ${table} AS t WHERE t.id = ?5 AND t.${field} IS NOT ?6`).bind(table, field, userId, at, id, value);

// Hands a whole row back to OverFast: the next sync writes its answer again.
export const unlockRow = (db, table, id) =>
  db.prepare("DELETE FROM ow_fact_edits WHERE table_name = ? AND row_id = ?").bind(table, id);

// Ids of a table's rows with any field set by hand.
export async function handEditedRows(db, table) {
  const { results } = await db.prepare("SELECT DISTINCT row_id FROM ow_fact_edits WHERE table_name = ?").bind(table).all();
  return new Set(results.map((r) => r.row_id));
}
