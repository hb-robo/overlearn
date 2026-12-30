import { NOW_SQL } from "../lib/time.js";

// Works for any game with roles; "hero" below is whatever has one.
// A hero's role and sub-role are ordinary group memberships: rows of
// entity_group_members in a group of kind 'role' or 'subrole', each with
// valid_from / valid_until (migration 0087). A hero is in one role and one
// sub-role at a time; a move ends the old rows and starts new ones, so games
// played before the move still resolve to the old role (see member-at.js).

// When a first role or sub-role starts: before any game, so older games find it too.
export const BEGINNING = "1970-01-01T00:00:00Z";

// SQL: the membership row `alias` is in force right now.
export const inForce = (alias) =>
  `${alias}.valid_from <= ${NOW_SQL} AND (${alias}.valid_until IS NULL OR ${alias}.valid_until > ${NOW_SQL})`;

// Statements that put a hero in a role from `at` on. A hero already in that
// role is left alone; otherwise its open role and sub-role memberships end at
// `at` (the sub-role belonged to the old role) and the new role starts. A
// hero in no role yet starts at the beginning of time, like the seeded ones.
export function moveRoleStmts(db, entityId, roleId, at) {
  const changing = "NOT EXISTS (SELECT 1 FROM entity_group_members c WHERE c.group_id = ?2 AND c.entity_id = ?1 AND c.valid_until IS NULL)";
  const mine = "entity_id = ?1 AND group_id IN (SELECT id FROM entity_groups WHERE kind IN ('role', 'subrole'))";
  return [
    // A membership that has not started yet is replaced, not ended.
    db.prepare(`DELETE FROM entity_group_members WHERE ${mine} AND valid_from >= ?3 AND ${changing}`).bind(entityId, roleId, at),
    db.prepare(`UPDATE entity_group_members SET valid_until = ?3 WHERE ${mine} AND valid_until IS NULL AND ${changing}`).bind(entityId, roleId, at),
    db.prepare(`INSERT INTO entity_group_members (group_id, entity_id, valid_from)
      SELECT ?2, ?1, COALESCE((SELECT ?3 WHERE EXISTS (SELECT 1 FROM entity_group_members p WHERE p.entity_id = ?1 AND p.group_id IN (SELECT id FROM entity_groups WHERE kind = 'role'))), '${BEGINNING}')
      WHERE ${changing}`).bind(entityId, roleId, at),
  ];
}

// Statement that adds a sub-role under a role. It gets the role's game.
export function addSubroleStmt(db, { id, slug, name, roleId }) {
  return db.prepare(`INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name, slug, parent_id)
    SELECT ?1, NULL, r.game_id, 'subrole', r.member_kind, ?2, ?3, r.id FROM entity_groups r WHERE r.id = ?4 AND r.kind = 'role'`).bind(id, name, slug, roleId);
}

// Statements that set a hero's current sub-role (null = none) as a correction:
// the sub-role takes the period of the hero's current role membership.
export function setSubroleStmts(db, entityId, subroleId) {
  return [
    db.prepare(`DELETE FROM entity_group_members WHERE entity_id = ?1 AND ${inForce("entity_group_members")}
      AND group_id IN (SELECT id FROM entity_groups WHERE kind = 'subrole')`).bind(entityId),
    db.prepare(`INSERT INTO entity_group_members (group_id, entity_id, valid_from, valid_until)
      SELECT ?2, ?1, m.valid_from, m.valid_until FROM entity_group_members m INNER JOIN entity_groups g ON g.id = m.group_id AND g.kind = 'role'
      WHERE m.entity_id = ?1 AND ${inForce("m")} AND ?2 IS NOT NULL`).bind(entityId, subroleId),
  ];
}

// Statements that move a hero to another sub-role from `at` on, keeping the
// old one's history (the sync's change, unlike setSubroleStmts' correction).
// The new sub-role must belong to the hero's current role.
export function moveSubroleStmts(db, entityId, subroleId, at) {
  const sub = "entity_id = ?1 AND group_id IN (SELECT id FROM entity_groups WHERE kind = 'subrole')";
  const same = "NOT EXISTS (SELECT 1 FROM entity_group_members c WHERE c.group_id = ?2 AND c.entity_id = ?1 AND c.valid_until IS NULL)";
  return [
    db.prepare(`DELETE FROM entity_group_members WHERE ${sub} AND valid_from >= ?3 AND ${same}`).bind(entityId, subroleId, at),
    db.prepare(`UPDATE entity_group_members SET valid_until = ?3 WHERE ${sub} AND valid_until IS NULL AND ${same}`).bind(entityId, subroleId, at),
    db.prepare(`INSERT INTO entity_group_members (group_id, entity_id, valid_from)
      SELECT ?2, ?1, ?3 WHERE ${same}
        AND EXISTS (SELECT 1 FROM entity_group_members r WHERE r.entity_id = ?1 AND r.valid_until IS NULL
          AND r.group_id = (SELECT parent_id FROM entity_groups WHERE id = ?2))`).bind(entityId, subroleId, at),
  ];
}
