// Curated hero groups, edited by an admin from the Heroes reference page.
// Members replace wholesale on save (valid_from = epoch, so past games are
// grouped by the corrected list). Group edits made here live only in the
// database; seeded groups came from migration 0025.
import { ulid } from "../lib/ulid.js";

export const GROUP_NAME_MAX = 40;
export const WHEN_MAX = 40;

export async function getCurated(db, gameId, id) {
  const g = await db.prepare("SELECT id, name FROM entity_groups WHERE id = ? AND game_id = ? AND member_kind = 'hero' AND kind = 'curated' AND archived_at IS NULL").bind(id, gameId).first();
  if (!g) return null;
  const { results } = await db.prepare("SELECT entity_id AS hero_id, only_when FROM entity_group_members WHERE group_id = ?").bind(id).all();
  return { ...g, members: results };
}

export const nameTaken = (db, gameId, name, exceptId = "") =>
  db.prepare("SELECT 1 AS y FROM entity_groups WHERE game_id = ? AND member_kind = 'hero' AND kind = 'curated' AND archived_at IS NULL AND lower(name) = lower(?) AND id != ?").bind(gameId, name, exceptId).first();

// members: [{ hero_id, only_when|null }]. Returns the group id.
export async function saveCurated(db, { gameId, id, name, members }) {
  const gid = id || ulid();
  const stmts = [];
  if (id) {
    stmts.push(db.prepare("UPDATE entity_groups SET name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(name, id));
    stmts.push(db.prepare("DELETE FROM entity_group_members WHERE group_id = ?").bind(id));
  } else {
    stmts.push(db.prepare("INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name) VALUES (?, NULL, ?, 'curated', 'hero', ?)").bind(gid, gameId, name));
  }
  for (const m of members) stmts.push(db.prepare("INSERT INTO entity_group_members (group_id, entity_id, only_when) VALUES (?, ?, ?)").bind(gid, m.hero_id, m.only_when));
  await db.batch(stmts);
  return gid;
}

// Archived, not deleted: cues and goals scoped to it keep their reference.
export const archiveCurated = (db, id) =>
  db.prepare("UPDATE entity_groups SET archived_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? AND kind = 'curated'").bind(id).run();
