// Hand-made map groups (a set of maps a cue can scope to), edited by an
// admin from the Maps reference page. Mode groups (mode_id set: Escort,
// Control...) follow their mode and can't be edited here.
import { ulid } from "../lib/ulid.js";

export const MAP_GROUP_NAME_MAX = 40;

export async function getMapGroup(db, gameId, id) {
  const g = await db.prepare("SELECT id, name FROM map_groups WHERE id = ? AND game_id = ? AND mode_id IS NULL AND archived_at IS NULL").bind(id, gameId).first();
  if (!g) return null;
  const { results } = await db.prepare("SELECT map_id FROM map_group_members WHERE group_id = ?").bind(id).all();
  return { ...g, maps: results.map((r) => r.map_id) };
}

export const mapGroupNameTaken = (db, gameId, name, exceptId = "") =>
  db.prepare("SELECT 1 AS y FROM map_groups WHERE game_id = ? AND archived_at IS NULL AND lower(name) = lower(?) AND id != ?").bind(gameId, name, exceptId).first();

export async function saveMapGroup(db, { gameId, id, name, mapIds }) {
  const gid = id || ulid();
  const stmts = [];
  if (id) {
    stmts.push(db.prepare("UPDATE map_groups SET name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(name, id));
    stmts.push(db.prepare("DELETE FROM map_group_members WHERE group_id = ?").bind(id));
  } else {
    stmts.push(db.prepare("INSERT INTO map_groups (id, game_id, name) VALUES (?, ?, ?)").bind(gid, gameId, name));
  }
  for (const m of mapIds) stmts.push(db.prepare("INSERT INTO map_group_members (group_id, map_id) VALUES (?, ?)").bind(gid, m));
  await db.batch(stmts);
  return gid;
}

// Archived, not deleted: cues scoped to it keep their reference.
export const archiveMapGroup = (db, id) =>
  db.prepare("UPDATE map_groups SET archived_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? AND mode_id IS NULL").bind(id).run();
