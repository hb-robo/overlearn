// Writes one pick into item_scope (migrations 0070, 0074). A pick is an entity
// (hero, role, sub-role, map ...: entities, shared by every game), a hero group
// or a map group. Writers don't know which, so each column is filled by looking
// the id up in its own table. An id that is in none of them leaves every column
// empty, which the table's CHECK rejects. The slot and the pick's game are
// checked by a trigger against game_slot_kinds.
const KINDS = [
  ["entity_id", "entities"],
  ["group_id", "custom_hero_groups"],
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
