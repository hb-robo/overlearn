// Reads and writes a cue's scope rows (item_scope). Every query that returns
// cues adds `scopeJson("c")` to its SELECT and passes the rows through
// withScope(), which turns the JSON into row.scope = { me, ally, enemy, map }.
import { emptyScope, SLOTS, splitRefs, toScope } from "../lib/refs.js";
import { pickStmt } from "./scope-write.js";

// SQL expression: the four lists of the cue in alias.id, as one JSON text, and
// the cue's Part (its one 'part' pick, a map segment) as part_id.
export const scopeJson = (alias = "c") =>
  `json_object(${SLOTS.map((k) => `'${k}', json((SELECT json_group_array(ref_id) FROM (SELECT ref_id FROM item_scope WHERE cue_id = ${alias}.id AND slot = '${k}' ORDER BY position)))`).join(", ")}) AS scope_json,
  (SELECT ref_id FROM item_scope WHERE cue_id = ${alias}.id AND slot = 'part') AS part_id`;

export function withScope(row) {
  if (!row) return row;
  const { scope_json: raw, ...rest } = row;
  return { ...rest, scope: raw ? toScope(JSON.parse(raw)) : emptyScope() };
}
export const withScopes = (rows) => rows.map(withScope);

// Statements that replace a cue's scope with `scope` (lists or comma text) and
// its Part (a map segment id or null, one more pick in slot 'part').
export function scopeStmts(db, cueId, scope, partId = null) {
  const s = toScope(scope);
  return [
    db.prepare("DELETE FROM item_scope WHERE cue_id = ?").bind(cueId),
    ...SLOTS.flatMap((k) => s[k].map((id, i) => pickStmt(db, "cue_id", cueId, k, id, i))),
    ...(partId ? [pickStmt(db, "cue_id", cueId, "part", partId, 0)] : []),
  ];
}

// Reads a scope from form-style fields (me_ref, ally_ref, enemy_ref, map_id may
// be comma text, a list, or empty).
export const scopeFromFields = (f) => toScope({ me: f.me_ref, ally: f.ally_ref, enemy: f.enemy_ref, map: f.map_id });
export const scopeToFields = (s) => ({ me_ref: splitRefs(s?.me).join(","), ally_ref: splitRefs(s?.ally).join(","), enemy_ref: splitRefs(s?.enemy).join(","), map_id: splitRefs(s?.map).join(",") });
