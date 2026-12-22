// A goal's scope is the heroes and hero groups it applies to, one row each in
// item_scope (migration 0067). No rows = any hero; several rows = any of them
// fits, exactly as for a cue's "me" slot. Every query that returns goals adds
// goalScopeSql("g") to its SELECT and passes the rows through withGoalScope(),
// which sets
//   goal.scope        the picked ids, in order ([] = any hero)
//   goal.scope_ref    the same as comma text (null = any hero), which every
//                     scope helper (refMatches, ref.name, slotFace) accepts
//   goal.scope_kind   all | hero | group, by the widest pick: used to order
//                     goals (any hero, then groups, then heroes) and to pick
//                     a face
// Rows from a query that doesn't select the scope keep the first pick that
// goals.scope_ref still holds, which is right for every one-pick goal.
import { splitRefs } from "../lib/refs.js";

export const goalScopeSql = (alias = "g") =>
  `(SELECT json_group_array(ref_id) FROM (SELECT ref_id FROM item_scope WHERE goal_id = ${alias}.id ORDER BY position, ref_id)) AS gscope_json,
   (SELECT CASE WHEN COUNT(*) = 0 THEN 'all' WHEN SUM(sr.kind = 'group') > 0 THEN 'group' ELSE 'hero' END
      FROM item_scope s LEFT JOIN scope_refs sr ON sr.id = s.ref_id WHERE s.goal_id = ${alias}.id) AS gscope_kind`;

export function withGoalScope(row) {
  if (!row) return row;
  const { gscope_json: raw, gscope_kind: kind, ...rest } = row;
  if (raw == null) {
    const scope = rest.scope_kind === "all" || !rest.scope_ref ? [] : [rest.scope_ref];
    return { ...rest, scope };
  }
  const scope = JSON.parse(raw);
  return { ...rest, scope, scope_ref: scope.length ? scope.join(",") : null, scope_kind: kind ?? "all" };
}
export const withGoalScopes = (rows) => rows.map(withGoalScope);

// The ids a goal is saved with, whatever shape the caller has: a list, comma
// text, or the old scope_ref (a single id or null).
export const scopeIds = (g) => [...new Set(splitRefs(g?.scope ?? g?.scope_ref))];

// Stable text for comparing two goals' scopes (duplicate checks).
export const goalScopeKey = (g) => scopeIds(g).sort().join(",");

// Statements that make a goal's item_scope rows exactly `ids`.
export function goalScopeStmts(db, goalId, ids) {
  return [
    db.prepare("DELETE FROM item_scope WHERE goal_id = ?").bind(goalId),
    ...ids.map((id, i) => db.prepare("INSERT INTO item_scope (goal_id, slot, ref_id, position) VALUES (?, 'me', ?, ?)").bind(goalId, id, i)),
  ];
}

// SQL for the goals columns kept for a revert: the first pick, and its kind.
export const FIRST_PICK_KIND = "CASE WHEN ?1 IS NULL THEN 'all' ELSE (SELECT kind FROM scope_refs WHERE id = ?1) END";
