// Curated groups that an admin edits from the reference pages (rows of
// entity_groups / entity_group_members). Members replace wholesale on save. They
// carry valid_from = epoch and an optional only_when note, so past games are
// grouped by the corrected list. Groups made here live only in the database.
//
// `groups` says which ones may be edited: { memberKind, where }, defined by each
// game (ow/editable-groups.js). `where` goes into the SQL as is, so it must
// never hold anything a user typed.
import { ulid } from "../lib/ulid.js";
import { NOW_SQL } from "../lib/time.js";

export const GROUP_NAME_MAX = 40;
export const WHEN_MAX = 40;

const editable = ({ memberKind, where }) => `member_kind = '${memberKind}' AND ${where}`;

// { id, name, members: [{ entity_id, only_when }] } or null.
export async function getGroup(db, groups, gameId, id) {
  const g = await db.prepare(`SELECT id, name FROM entity_groups WHERE id = ? AND game_id = ? AND ${editable(groups)} AND archived_at IS NULL`).bind(id, gameId).first();
  if (!g) return null;
  const { results } = await db.prepare("SELECT entity_id, only_when FROM entity_group_members WHERE group_id = ?").bind(id).all();
  return { ...g, members: results };
}

export const nameTaken = (db, groups, gameId, name, exceptId = "") =>
  db.prepare(`SELECT 1 AS y FROM entity_groups WHERE game_id = ? AND ${editable(groups)} AND archived_at IS NULL AND lower(name) = lower(?) AND id != ?`).bind(gameId, name, exceptId).first();

// members: [{ entity_id, only_when|null }]. Returns the group id.
export async function saveGroup(db, groups, { gameId, id, name, members }) {
  const gid = id || ulid();
  const stmts = [];
  if (id) {
    stmts.push(db.prepare(`UPDATE entity_groups SET name = ?, updated_at = ${NOW_SQL} WHERE id = ?`).bind(name, id));
    stmts.push(db.prepare("DELETE FROM entity_group_members WHERE group_id = ?").bind(id));
  } else {
    stmts.push(db.prepare("INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name) VALUES (?, NULL, ?, 'curated', ?, ?)").bind(gid, gameId, groups.memberKind, name));
  }
  for (const m of members) stmts.push(db.prepare("INSERT INTO entity_group_members (group_id, entity_id, only_when) VALUES (?, ?, ?)").bind(gid, m.entity_id, m.only_when ?? null));
  await db.batch(stmts);
  return gid;
}

// Archived, not deleted: cues and goals scoped to it keep their reference.
export const archiveGroup = (db, groups, id) =>
  db.prepare(`UPDATE entity_groups SET archived_at = ${NOW_SQL} WHERE id = ? AND ${editable(groups)}`).bind(id).run();
