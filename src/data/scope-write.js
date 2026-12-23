// Writes one pick into item_scope (migration 0070). The table has a column per
// kind of thing a pick can be, each a real foreign key; the one that is set is
// the table that holds the id. Writers don't know the kind, so each column is
// filled by looking the id up in its own table. An id that is in none of them
// leaves every column empty, which the table's CHECK rejects.
const KINDS = [
  ["hero_id", "ow_heroes"],
  ["role_id", "ow_roles"],
  ["subrole_id", "ow_subroles"],
  ["group_id", "custom_hero_groups"],
  ["map_id", "ow_maps"],
  ["map_group_id", "map_groups"],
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
