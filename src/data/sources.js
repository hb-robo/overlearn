// Sources (Hayden, 2026-12-20): an outside resource a player learned from,
// with the goals, cues and notes taken from it. Goals and cues point at their
// source (source_id); notes belong to it. Notes are context only. Anyone who
// may open the owner's profile may open the source, and may copy a goal or
// cue from it into their own plan (the copy keeps the tag).
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";

export const ownedSource = (db, userId, id) =>
  db.prepare("SELECT * FROM sources WHERE id = ? AND user_id = ?").bind(id, userId).first();

// A source plus its owner, visible to the viewer: the owner, or anyone when
// the profile is public, or the owner's active coach (same rule as profiles).
export const viewableSource = (db, viewerId, id) =>
  db.prepare(`SELECT s.*, u.username, u.display_name FROM sources s JOIN users u ON u.id = s.user_id
    WHERE s.id = ?1 AND u.username IS NOT NULL AND (s.user_id = ?2 OR u.profile_public = 1
      OR EXISTS (SELECT 1 FROM coach_students cs WHERE cs.coach_id = ?2 AND cs.student_id = u.id AND cs.game_id = s.game_id AND cs.status = 'active'))`)
    .bind(id, viewerId).first();

// Sources of a player, newest first, with how much hangs off each.
export async function listSources(db, userId, gameId) {
  const { results } = await db.prepare(`SELECT s.*,
      (SELECT COUNT(*) FROM goals g WHERE g.source_id = s.id AND g.archived_at IS NULL) AS goals,
      (SELECT COUNT(*) FROM cues c WHERE c.source_id = s.id AND c.archived_at IS NULL) AS cues,
      (SELECT COUNT(*) FROM source_notes n WHERE n.source_id = s.id) AS notes
    FROM sources s WHERE s.user_id = ? AND s.game_id = ? ORDER BY s.created_at DESC`).bind(userId, gameId).all();
  return results;
}

export async function sourceItems(db, sourceId) {
  const [goals, cues, notes] = await Promise.all([
    db.prepare("SELECT * FROM goals WHERE source_id = ? AND archived_at IS NULL ORDER BY created_at").bind(sourceId).all(),
    db.prepare("SELECT * FROM cues WHERE source_id = ? AND archived_at IS NULL ORDER BY created_at").bind(sourceId).all(),
    db.prepare("SELECT * FROM source_notes WHERE source_id = ? ORDER BY created_at").bind(sourceId).all(),
  ]);
  return { goals: goals.results, cues: cues.results, notes: notes.results };
}

// preview: { image, title, desc } read from the link, or undefined to leave
// the stored one alone (the link didn't change).
export async function saveSource(db, { userId, gameId, id, title, url, preview }) {
  const now = nowIso();
  const p = preview ?? { image: null, title: null, desc: null };
  if (id) {
    await db.prepare("UPDATE sources SET title = ?, url = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(title, url, now, id, userId).run();
    if (preview) await db.prepare("UPDATE sources SET preview_image = ?, preview_title = ?, preview_desc = ? WHERE id = ? AND user_id = ?").bind(p.image, p.title, p.desc, id, userId).run();
    return id;
  }
  const newId = ulid();
  await db.prepare("INSERT INTO sources (id, user_id, game_id, title, url, preview_image, preview_title, preview_desc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(newId, userId, gameId, title, url, p.image, p.title, p.desc, now, now).run();
  return newId;
}

// Deleting unlinks goals and cues (ON DELETE SET NULL needs foreign_keys on,
// so do it explicitly) and removes the notes.
export async function deleteSource(db, userId, id) {
  if (!(await ownedSource(db, userId, id))) return false;
  await db.batch([
    db.prepare("UPDATE goals SET source_id = NULL WHERE source_id = ? AND user_id = ?").bind(id, userId),
    db.prepare("UPDATE cues SET source_id = NULL WHERE source_id = ? AND user_id = ?").bind(id, userId),
    db.prepare("DELETE FROM source_notes WHERE source_id = ?").bind(id),
    db.prepare("DELETE FROM sources WHERE id = ? AND user_id = ?").bind(id, userId),
  ]);
  return true;
}

export const addNote = (db, sourceId, body) =>
  db.prepare("INSERT INTO source_notes (id, source_id, body, created_at) VALUES (?, ?, ?, ?)").bind(ulid(), sourceId, body, nowIso()).run();

export const deleteNote = (db, sourceId, noteId) =>
  db.prepare("DELETE FROM source_notes WHERE id = ? AND source_id = ?").bind(noteId, sourceId).run();

// Link or unlink one of the owner's own goals/cues. sourceId null unlinks.
export async function linkItem(db, userId, kind, itemId, sourceId) {
  const table = kind === "cue" ? "cues" : "goals";
  const r = await db.prepare(`UPDATE ${table} SET source_id = ? WHERE id = ? AND user_id = ?`).bind(sourceId, itemId, userId).run();
  return r.meta?.changes > 0;
}

// Own goals/cues not tied to any source, to offer under "Link existing".
export async function unlinkedItems(db, userId, gameId) {
  const [goals, cues] = await Promise.all([
    db.prepare("SELECT id, title FROM goals WHERE user_id = ? AND game_id = ? AND source_id IS NULL AND archived_at IS NULL AND status != 'done' ORDER BY created_at DESC LIMIT 100").bind(userId, gameId).all(),
    db.prepare("SELECT id, if_text, then_text FROM cues WHERE user_id = ? AND game_id = ? AND source_id IS NULL AND archived_at IS NULL ORDER BY created_at DESC LIMIT 100").bind(userId, gameId).all(),
  ]);
  return { goals: goals.results, cues: cues.results };
}

// Recent sources from followed players that have something linked, for the
// follow feed. Same visibility as the games feed.
export async function followedSources(db, viewerId, gameId, limit = 5) {
  const { results } = await db.prepare(`SELECT s.id, s.title, s.url, s.created_at, u.username, u.display_name,
      (SELECT COUNT(*) FROM goals g WHERE g.source_id = s.id AND g.archived_at IS NULL) AS goals,
      (SELECT COUNT(*) FROM cues c WHERE c.source_id = s.id AND c.archived_at IS NULL) AS cues,
      (SELECT COUNT(*) FROM source_notes n WHERE n.source_id = s.id) AS notes
    FROM follows f JOIN users u ON u.id = f.followee_id JOIN sources s ON s.user_id = u.id AND s.game_id = ?2
    WHERE f.follower_id = ?1 AND u.username IS NOT NULL AND u.setup_at IS NOT NULL
      AND (u.profile_public = 1 OR EXISTS (SELECT 1 FROM coach_students cs WHERE cs.coach_id = ?1 AND cs.student_id = u.id AND cs.game_id = ?2 AND cs.status = 'active'))
    ORDER BY s.created_at DESC LIMIT ?3`).bind(viewerId, gameId, limit * 3).all();
  return results.filter((s) => s.goals + s.cues + s.notes > 0).slice(0, limit);
}

// Copy a goal or cue from a viewable source into the viewer's own plan. The
// copy keeps source_id, so the tag still points at where it came from. A goal
// joins the back of the queue; a cue goes to the Backlog (state suggested).
export async function adoptItem(db, viewerId, gameId, source, kind, itemId) {
  if (kind === "cue") {
    const c = await db.prepare("SELECT * FROM cues WHERE id = ? AND source_id = ? AND archived_at IS NULL").bind(itemId, source.id).first();
    if (!c) return null;
    const id = ulid();
    await db.prepare(`INSERT INTO cues (id, user_id, author_id, game_id, if_text, then_text, me_ref, map_id, map_ref, part_id, ally_ref, enemy_ref, state, source_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'suggested', ?)`).bind(id, viewerId, viewerId, gameId, c.if_text, c.then_text, c.me_ref, c.map_id, c.map_ref, c.part_id, c.ally_ref, c.enemy_ref, source.id).run();
    return id;
  }
  const g = await db.prepare("SELECT * FROM goals WHERE id = ? AND source_id = ? AND archived_at IS NULL").bind(itemId, source.id).first();
  if (!g) return null;
  if (await db.prepare("SELECT 1 AS y FROM goals WHERE user_id = ? AND game_id = ? AND source_id = ? AND title = ? AND archived_at IS NULL").bind(viewerId, gameId, source.id, g.title).first()) return null;
  const id = ulid();
  await db.prepare(`INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct, status, queue_pos, source_id)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'queued', (SELECT COALESCE(MAX(queue_pos), 0) + 1 FROM goals WHERE user_id = ?2 AND game_id = ?3), ?10)`)
    .bind(id, viewerId, gameId, g.scope_kind, g.scope_ref, g.title, g.success_text, g.failure_text, g.target_pct, source.id).run();
  return id;
}
