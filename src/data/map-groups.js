// Hand-made map groups (a set of maps a cue can scope to), edited by an
// admin from the Maps reference page. Mode groups (mode_id set: Escort,
// Control...) follow their mode and can't be edited here.
import { ulid } from "../lib/ulid.js";

export const MAP_GROUP_NAME_MAX = 40;

export async function getMapGroup(db, gameId, id) {
  const g = await db.prepare("SELECT id, name FROM entity_groups WHERE id = ? AND game_id = ? AND member_kind = 'map' AND archived_at IS NULL AND id NOT IN (SELECT group_id FROM ow_map_group_modes)").bind(id, gameId).first();
  if (!g) return null;
  const { results } = await db.prepare("SELECT entity_id AS map_id FROM entity_group_members WHERE group_id = ?").bind(id).all();
  return { ...g, maps: results.map((r) => r.map_id) };
}

export const mapGroupNameTaken = (db, gameId, name, exceptId = "") =>
  db.prepare("SELECT 1 AS y FROM entity_groups WHERE game_id = ? AND member_kind = 'map' AND archived_at IS NULL AND lower(name) = lower(?) AND id != ?").bind(gameId, name, exceptId).first();

export async function saveMapGroup(db, { gameId, id, name, mapIds }) {
  const gid = id || ulid();
  const stmts = [];
  if (id) {
    stmts.push(db.prepare("UPDATE entity_groups SET name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(name, id));
    stmts.push(db.prepare("DELETE FROM entity_group_members WHERE group_id = ?").bind(id));
  } else {
    stmts.push(db.prepare("INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name) VALUES (?, NULL, ?, 'curated', 'map', ?)").bind(gid, gameId, name));
  }
  for (const m of mapIds) stmts.push(db.prepare("INSERT INTO entity_group_members (group_id, entity_id) VALUES (?, ?)").bind(gid, m));
  await db.batch(stmts);
  return gid;
}

// Archived, not deleted: cues scoped to it keep their reference.
export const archiveMapGroup = (db, id) =>
  db.prepare("UPDATE entity_groups SET archived_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? AND member_kind = 'map' AND id NOT IN (SELECT group_id FROM ow_map_group_modes)").bind(id).run();
