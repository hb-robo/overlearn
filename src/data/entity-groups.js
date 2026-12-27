// Curated groups of heroes or maps that an admin edits from the Heroes and Maps
// reference pages (rows of entity_groups / entity_group_members). Members replace
// wholesale on save. Hero members carry valid_from = epoch and an optional
// only_when note, so past games are grouped by the corrected list; seeded hero
// groups came from migration 0025. A map group can't be one of the mode groups
// (those follow their mode and have a row in ow_map_group_modes). Groups made
// here live only in the database.
import { ulid } from "../lib/ulid.js";
import { NOW_SQL } from "../lib/time.js";

export const GROUP_NAME_MAX = 40;
export const WHEN_MAX = 40;

// memberKind: "hero" or "map". The WHERE part that picks the groups an admin
// may edit; `g` is the table alias-free column set of entity_groups.
const EDITABLE = {
  hero: "member_kind = 'hero' AND kind = 'curated'",
  map: "member_kind = 'map' AND id NOT IN (SELECT group_id FROM ow_map_group_modes)",
};

// { id, name, members: [{ entity_id, only_when }] } or null.
export async function getGroup(db, memberKind, gameId, id) {
  const g = await db.prepare(`SELECT id, name FROM entity_groups WHERE id = ? AND game_id = ? AND ${EDITABLE[memberKind]} AND archived_at IS NULL`).bind(id, gameId).first();
  if (!g) return null;
  const { results } = await db.prepare("SELECT entity_id, only_when FROM entity_group_members WHERE group_id = ?").bind(id).all();
  return { ...g, members: results };
}

export const nameTaken = (db, memberKind, gameId, name, exceptId = "") =>
  db.prepare(`SELECT 1 AS y FROM entity_groups WHERE game_id = ? AND ${EDITABLE[memberKind]} AND archived_at IS NULL AND lower(name) = lower(?) AND id != ?`).bind(gameId, name, exceptId).first();

// members: [{ entity_id, only_when|null }]. Returns the group id.
export async function saveGroup(db, memberKind, { gameId, id, name, members }) {
  const gid = id || ulid();
  const stmts = [];
  if (id) {
    stmts.push(db.prepare(`UPDATE entity_groups SET name = ?, updated_at = ${NOW_SQL} WHERE id = ?`).bind(name, id));
    stmts.push(db.prepare("DELETE FROM entity_group_members WHERE group_id = ?").bind(id));
  } else {
    stmts.push(db.prepare("INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name) VALUES (?, NULL, ?, 'curated', ?, ?)").bind(gid, gameId, memberKind, name));
  }
  for (const m of members) stmts.push(db.prepare("INSERT INTO entity_group_members (group_id, entity_id, only_when) VALUES (?, ?, ?)").bind(gid, m.entity_id, m.only_when ?? null));
  await db.batch(stmts);
  return gid;
}

// Archived, not deleted: cues and goals scoped to it keep their reference.
export const archiveGroup = (db, memberKind, id) =>
  db.prepare(`UPDATE entity_groups SET archived_at = ${NOW_SQL} WHERE id = ? AND ${EDITABLE[memberKind]}`).bind(id).run();
