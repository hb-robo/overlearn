// Sources (Hayden, 2026-12-20): an outside resource a player learned from,
// with the goals, cues and notes taken from it. Goals and cues point at their
// source (source_id); notes belong to it. Notes are context only. Anyone who
// may open the owner's profile may open the source, and may copy a goal or
// cue from it into their own plan (the copy keeps the tag).
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { scopeJson, withScopes } from "./cue-scope.js";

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

// One change on a source, for the History feed. label: the item's words now,
// kept so a removed item can still be named.
export const logEvent = (db, sourceId, kind, itemKind = null, itemId = null, label = null) =>
  db.prepare("INSERT INTO source_events (id, source_id, kind, item_kind, item_id, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(ulid(), sourceId, kind, itemKind, itemId, label ? String(label).slice(0, 200) : null, nowIso()).run();

// The owner's sources as feed entries: each source's changes, newest last,
// split wherever more than GROUP_HOURS pass between two of them. An entry is
// dated by its latest change.
const GROUP_MS = 6 * 3600_000;
export async function sourceFeed(db, userId, gameId) {
  const { results } = await db.prepare(`SELECT e.kind, e.item_kind, e.item_id, e.label, e.created_at AS at,
      s.id, s.title, s.url, s.preview_checked_at, s.preview_image, s.preview_title, s.preview_desc
    FROM source_events e JOIN sources s ON s.id = e.source_id WHERE s.user_id = ? AND s.game_id = ? AND e.kind IN ('created', 'added', 'removed')
    ORDER BY e.source_id, e.created_at, e.id`).bind(userId, gameId).all();
  const out = [];
  let cur = null;
  for (const r of results) {
    if (!cur || cur.id !== r.id || Date.parse(r.at) - Date.parse(cur.at) > GROUP_MS) {
      cur = { id: r.id, title: r.title, url: r.url, preview_checked_at: r.preview_checked_at, preview_image: r.preview_image, preview_title: r.preview_title, preview_desc: r.preview_desc, at: r.at, changes: [] };
      out.push(cur);
    }
    cur.at = r.at;
    cur.changes.push({ kind: r.kind, item_kind: r.item_kind, label: r.label });
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}

// Catch-up for sources whose preview was never read (made before previews, or
// saved without one): read a few per call and store the result, empty or not,
// so a dead link is not retried on every page load.
export async function backfillPreviews(db, fetchImpl, feed, fetchPreview, limit = 3) {
  const todo = [...new Map(feed.filter((x) => x.url && !x.preview_checked_at).map((x) => [x.id, x])).values()].slice(0, limit);
  await Promise.all(todo.map(async (x) => {
    const p = await fetchPreview(fetchImpl, x.url);
    await db.prepare("UPDATE sources SET preview_image = ?, preview_title = ?, preview_desc = ?, preview_checked_at = ? WHERE id = ? AND preview_checked_at IS NULL").bind(p.image, p.title, p.desc, nowIso(), x.id).run();
  }));
  return todo.length;
}

export async function sourceItems(db, sourceId) {
  const [goals, cues, notes] = await Promise.all([
    db.prepare("SELECT * FROM goals WHERE source_id = ? AND archived_at IS NULL ORDER BY created_at").bind(sourceId).all(),
    db.prepare(`SELECT c.*, ${scopeJson("c")} FROM cues c WHERE source_id = ? AND archived_at IS NULL ORDER BY created_at`).bind(sourceId).all(),
    db.prepare("SELECT * FROM source_notes WHERE source_id = ? ORDER BY created_at").bind(sourceId).all(),
  ]);
  return { goals: goals.results, cues: withScopes(cues.results), notes: notes.results };
}

// preview: { image, title, desc } read from the link, or undefined to leave
// the stored one alone (the link didn't change).
export async function saveSource(db, { userId, gameId, id, title, url, preview }) {
  const now = nowIso();
  const p = preview ?? { image: null, title: null, desc: null };
  if (id) {
    const was = await ownedSource(db, userId, id);
    await db.prepare("UPDATE sources SET title = ?, url = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(title, url, now, id, userId).run();
    if (was && was.title !== title) await logEvent(db, id, "renamed", null, null, title);
    if (was && (was.url ?? null) !== url) await logEvent(db, id, "relinked", null, null, url);
    if (preview) await db.prepare("UPDATE sources SET preview_image = ?, preview_title = ?, preview_desc = ?, preview_checked_at = ? WHERE id = ? AND user_id = ?").bind(p.image, p.title, p.desc, now, id, userId).run();
    return id;
  }
  const newId = ulid();
  await db.prepare("INSERT INTO sources (id, user_id, game_id, title, url, preview_image, preview_title, preview_desc, preview_checked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(newId, userId, gameId, title, url, p.image, p.title, p.desc, preview ? now : null, now, now).run();
  await logEvent(db, newId, "created");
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
    db.prepare("DELETE FROM source_events WHERE source_id = ?").bind(id),
    db.prepare("DELETE FROM sources WHERE id = ? AND user_id = ?").bind(id, userId),
  ]);
  return true;
}

export async function addNote(db, sourceId, body) {
  const id = ulid();
  await db.prepare("INSERT INTO source_notes (id, source_id, body, created_at) VALUES (?, ?, ?, ?)").bind(id, sourceId, body, nowIso()).run();
  await logEvent(db, sourceId, "added", "note", id, body);
}

export async function deleteNote(db, sourceId, noteId) {
  const n = await db.prepare("SELECT body FROM source_notes WHERE id = ? AND source_id = ?").bind(noteId, sourceId).first();
  if (!n) return;
  await db.prepare("DELETE FROM source_notes WHERE id = ? AND source_id = ?").bind(noteId, sourceId).run();
  await logEvent(db, sourceId, "removed", "note", noteId, n.body);
}

// Link or unlink one of the owner's own goals/cues. sourceId null unlinks.
export async function linkItem(db, userId, kind, itemId, sourceId) {
  const table = kind === "cue" ? "cues" : "goals";
  const item = await db.prepare(`SELECT source_id, ${kind === "cue" ? "then_text" : "title"} AS label FROM ${table} WHERE id = ? AND user_id = ?`).bind(itemId, userId).first();
  const r = await db.prepare(`UPDATE ${table} SET source_id = ? WHERE id = ? AND user_id = ?`).bind(sourceId, itemId, userId).run();
  if (item && item.source_id !== sourceId) {
    if (item.source_id) await logEvent(db, item.source_id, "removed", kind, itemId, item.label);
    if (sourceId) await logEvent(db, sourceId, "added", kind, itemId, item.label);
  }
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
    await db.batch([
      db.prepare(`INSERT INTO cues (id, user_id, author_id, game_id, if_text, then_text, part_id, state, source_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'suggested', ?)`).bind(id, viewerId, viewerId, gameId, c.if_text, c.then_text, c.part_id, source.id),
      db.prepare("INSERT INTO cue_scope (cue_id, slot, ref_id, position) SELECT ?, slot, ref_id, position FROM cue_scope WHERE cue_id = ?").bind(id, c.id),
    ]);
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
