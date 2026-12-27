// How a goal's or cue's scope is stored and read: rows of item_scope (migrations
// 0067, 0070, 0074, 0075), one row per pick. A pick is an entity (hero, role,
// sub-role, map ...: entities, shared by every game) or a group of entities
// (entity_groups). Writers don't know which, so pickStmt fills each column by
// looking the id up in its own table; an id in none of them leaves every column
// empty, which the table's CHECK rejects. The slot and the pick's game are
// checked by a trigger against game_slot_kinds.
//
// Two shapes share the table. A GOAL has one list of heroes/groups (slot 'me'):
// the first section. A CUE has up to four lists (me, ally, enemy, map) plus a
// Part: the second section. Every query that returns goals adds goalScopeSql()
// to its SELECT and passes rows through withGoalScope(); every query that
// returns cues adds scopeJson() and passes rows through withScope().
import { emptyScope, SLOTS, splitRefs, toScope } from "../lib/refs.js";

// ---- picks (shared) ----

const KINDS = [
  ["entity_id", "entities"],
  ["group_id", "entity_groups"],
];

// owner is "goal_id" or "cue_id".
export function pickStmt(db, owner, ownerId, slot, refId, position) {
  return db
    .prepare(
      `INSERT INTO item_scope (${owner}, slot, position, ${KINDS.map(([c]) => c).join(", ")})
       SELECT ?1, ?2, ?3, ${KINDS.map(([, t]) => `(SELECT id FROM ${t} WHERE id = ?4)`).join(", ")}`,
    )
    .bind(ownerId, slot, position, refId);
}

// Statements that make owner's item_scope rows exactly `picks` ([slot, id]
// pairs; position counts within the slot).
function replaceScopeStmts(db, owner, ownerId, picks) {
  const next = new Map();
  return [
    db.prepare(`DELETE FROM item_scope WHERE ${owner} = ?`).bind(ownerId),
    ...picks.map(([slot, id]) => {
      const pos = next.get(slot) ?? 0;
      next.set(slot, pos + 1);
      return pickStmt(db, owner, ownerId, slot, id, pos);
    }),
  ];
}

// ---- goals ----

export const goalScopeSql = (alias = "g") =>
  `(SELECT json_group_array(ref_id) FROM (SELECT ref_id FROM item_scope WHERE goal_id = ${alias}.id ORDER BY position, ref_id)) AS gscope_json,
   (SELECT CASE WHEN COUNT(*) = 0 THEN 'all' WHEN SUM(s.group_id IS NOT NULL) > 0 THEN 'group' ELSE 'hero' END
      FROM item_scope s WHERE s.goal_id = ${alias}.id) AS gscope_kind`;

// The picked ids as comma text (null = any hero), for a query that wants only
// the scope of a goal and not the whole row.
export const goalScopeText = (alias = "g") =>
  `(SELECT group_concat(ref_id, ',') FROM (SELECT ref_id FROM item_scope WHERE goal_id = ${alias}.id ORDER BY position, ref_id))`;

export function withGoalScope(row) {
  if (!row) return row;
  const { gscope_json: raw, gscope_kind: kind, ...rest } = row;
  if (raw === undefined) throw new Error("withGoalScope: the query did not select goalScopeSql");
  const scope = JSON.parse(raw);
  return { ...rest, scope, scope_ref: scope.length ? scope.join(",") : null, scope_kind: kind ?? "all" };
}
export const withGoalScopes = (rows) => rows.map(withGoalScope);

// The ids a goal is saved with, whatever shape the caller has: a list or
// comma text (or null for any hero).
export const scopeIds = (g) => [...new Set(splitRefs(g?.scope ?? g?.scope_ref))];

// Stable text for comparing two goals' scopes (duplicate checks).
export const goalScopeKey = (g) => scopeIds(g).sort().join(",");

// Statements that make a goal's item_scope rows exactly `ids`.
export const goalScopeStmts = (db, goalId, ids) => replaceScopeStmts(db, "goal_id", goalId, ids.map((id) => ["me", id]));

// ---- cues ----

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
  return replaceScopeStmts(db, "cue_id", cueId, [...SLOTS.flatMap((k) => s[k].map((id) => [k, id])), ...(partId ? [["part", partId]] : [])]);
}

// Reads a scope from form-style fields (me_ref, ally_ref, enemy_ref, map_id may
// be comma text, a list, or empty).
export const scopeFromFields = (f) => toScope({ me: f.me_ref, ally: f.ally_ref, enemy: f.enemy_ref, map: f.map_id });
export const scopeToFields = (s) => ({ me_ref: splitRefs(s?.me).join(","), ally_ref: splitRefs(s?.ally).join(","), enemy_ref: splitRefs(s?.enemy).join(","), map_id: splitRefs(s?.map).join(",") });
