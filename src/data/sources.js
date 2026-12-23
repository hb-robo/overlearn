// Sources (Hayden, 2026-12-20): an outside resource a player learned from,
// with the goals, cues and notes taken from it. A goal or cue points at its
// source through item_provenance (kind 'source'); notes belong to it. Notes
// are context only. Anyone who may open the owner's profile may open the
// source, and may copy a goal or cue from it into their own plan (the copy
// keeps the tag). A source with listed = 0 is a credit: it has a title and a
// link for the tag, but no page and no place in any feed.
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { scopeJson, withScope, withScopes } from "./cue-scope.js";
import { newCue } from "./cues.js";
import { goalScopeSql, withGoalScope, withGoalScopes } from "./goal-scope.js";
import { newGoal } from "./goals.js";
import { provenanceStmts, pruneCredits } from "./provenance.js";

// Counts of what hangs off source s (the owner's own items; copies other
// players made keep the tag but are theirs).
const COUNTS = `(SELECT COUNT(*) FROM item_provenance p JOIN goals g ON g.id = p.goal_id WHERE p.source_id = s.id AND g.user_id = s.user_id AND g.archived_at IS NULL) AS goals,
      (SELECT COUNT(*) FROM item_provenance p JOIN cues c ON c.id = p.cue_id WHERE p.source_id = s.id AND c.user_id = s.user_id AND c.archived_at IS NULL) AS cues,
      (SELECT COUNT(*) FROM source_notes n WHERE n.source_id = s.id) AS notes`;

export const ownedSource = (db, userId, id) =>
  db.prepare("SELECT * FROM sources WHERE id = ? AND user_id = ? AND listed = 1").bind(id, userId).first();

// A source plus its owner, visible to the viewer: the owner, or anyone when
// the profile is public, or the owner's active coach (same rule as profiles).
export const viewableSource = (db, viewerId, id) =>
  db.prepare(`SELECT s.*, u.username, u.display_name FROM sources s JOIN users u ON u.id = s.user_id
    WHERE s.id = ?1 AND s.listed = 1 AND u.username IS NOT NULL AND (s.user_id = ?2 OR u.profile_public = 1
      OR EXISTS (SELECT 1 FROM coach_students cs WHERE cs.coach_id = ?2 AND cs.student_id = u.id AND cs.game_id = s.game_id AND cs.status = 'active'))`)
    .bind(id, viewerId).first();

// Sources of a player, newest first, with how much hangs off each.
export async function listSources(db, userId, gameId) {
  const { results } = await db.prepare(`SELECT s.*,
      ${COUNTS}
    FROM sources s WHERE s.user_id = ? AND s.game_id = ? AND s.listed = 1 ORDER BY s.created_at DESC`).bind(userId, gameId).all();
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
    FROM source_events e JOIN sources s ON s.id = e.source_id WHERE s.user_id = ? AND s.game_id = ? AND s.listed = 1 AND e.kind IN ('created', 'added', 'removed')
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

// The owner's own items from a source, for its page.
export async function sourceItems(db, sourceId) {
  const [goals, cues, notes] = await Promise.all([
    db.prepare(`SELECT g.*, ${goalScopeSql("g")} FROM goals g JOIN item_provenance p ON p.goal_id = g.id JOIN sources s ON s.id = p.source_id WHERE p.source_id = ? AND g.user_id = s.user_id AND g.archived_at IS NULL ORDER BY g.created_at`).bind(sourceId).all(),
    db.prepare(`SELECT c.*, ${scopeJson("c")} FROM cues c JOIN item_provenance p ON p.cue_id = c.id JOIN sources s ON s.id = p.source_id WHERE p.source_id = ? AND c.user_id = s.user_id AND c.archived_at IS NULL ORDER BY c.created_at`).bind(sourceId).all(),
    db.prepare("SELECT * FROM source_notes WHERE source_id = ? ORDER BY created_at").bind(sourceId).all(),
  ]);
  return { goals: withGoalScopes(goals.results), cues: withScopes(cues.results), notes: notes.results };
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

// Other players who copied an item from a source keep a tag: each gets a
// credit-style source of their own with the same title and link, so it
// outlives the original. Returns the statements; run them before the source
// goes (ON DELETE CASCADE would drop those players' whole tag).
export async function handOffCopies(db, src) {
  const { results: holders } = await db.prepare(`SELECT DISTINCT i.user_id, i.game_id FROM item_provenance p
      JOIN goals i ON i.id = p.goal_id WHERE p.source_id = ?1 AND i.user_id <> ?2
    UNION SELECT DISTINCT i.user_id, i.game_id FROM item_provenance p
      JOIN cues i ON i.id = p.cue_id WHERE p.source_id = ?1 AND i.user_id <> ?2`).bind(src.id, src.user_id).all();
  const stmts = [];
  for (const h of holders) {
    const copy = ulid();
    const now = nowIso();
    stmts.push(
      db.prepare("INSERT INTO sources (id, user_id, game_id, title, url, created_at, updated_at, listed) VALUES (?, ?, ?, ?, ?, ?, ?, 0)").bind(copy, h.user_id, h.game_id, src.title, src.url, now, now),
      db.prepare(`UPDATE item_provenance SET source_id = ?1 WHERE source_id = ?2
        AND (goal_id IN (SELECT id FROM goals WHERE user_id = ?3 AND game_id = ?4) OR cue_id IN (SELECT id FROM cues WHERE user_id = ?3 AND game_id = ?4))`).bind(copy, src.id, h.user_id, h.game_id),
    );
  }
  return stmts;
}

// The source is the player's own (?2 = user id; ?1 = source id).
const MINE = "?1 IN (SELECT id FROM sources WHERE user_id = ?2)";

// Deleting a source removes the tag from the owner's goals and cues (they are
// never deleted; an item someone handed them keeps its own tag) and removes
// the notes. Done by hand, not by ON DELETE CASCADE, so copies are handed off first.
export async function deleteSource(db, userId, id) {
  const src = await ownedSource(db, userId, id);
  if (!src) return false;
  await db.batch([
    ...(await handOffCopies(db, src)),
    db.prepare(`UPDATE item_provenance SET source_id = NULL WHERE source_id = ?1 AND kind <> 'source' AND ${MINE}`).bind(id, userId),
    db.prepare(`DELETE FROM item_provenance WHERE source_id = ?1 AND ${MINE}`).bind(id, userId),
    db.prepare(`DELETE FROM source_notes WHERE source_id = ?1 AND ${MINE}`).bind(id, userId),
    db.prepare(`DELETE FROM source_events WHERE source_id = ?1 AND ${MINE}`).bind(id, userId),
    db.prepare("DELETE FROM sources WHERE id = ? AND user_id = ?").bind(id, userId),
  ]);
  return true;
}

export async function addNote(db, userId, sourceId, body) {
  const id = ulid();
  const r = await db.prepare("INSERT INTO source_notes (id, source_id, body, created_at) SELECT ?, id, ?, ? FROM sources WHERE id = ? AND user_id = ?").bind(id, body, nowIso(), sourceId, userId).run();
  if (!r.meta.changes) return;
  await logEvent(db, sourceId, "added", "note", id, body);
}

export async function deleteNote(db, userId, sourceId, noteId) {
  const n = await db.prepare("SELECT body FROM source_notes WHERE id = ? AND source_id = ? AND source_id IN (SELECT id FROM sources WHERE user_id = ?)").bind(noteId, sourceId, userId).first();
  if (!n) return;
  await db.prepare("DELETE FROM source_notes WHERE id = ? AND source_id = ?").bind(noteId, sourceId).run();
  await logEvent(db, sourceId, "removed", "note", noteId, n.body);
}

// Link or unlink one of the owner's own goals/cues. sourceId null unlinks.
// Whoever handed the item over keeps their tag; only the source changes.
export async function linkItem(db, userId, kind, itemId, sourceId) {
  const table = kind === "cue" ? "cues" : "goals";
  const col = kind === "cue" ? "cue_id" : "goal_id";
  const item = await db.prepare(`SELECT i.game_id, ${kind === "cue" ? "i.then_text" : "i.title"} AS label, p.kind, p.source_id
    FROM ${table} i LEFT JOIN item_provenance p ON p.${col} = i.id WHERE i.id = ? AND i.user_id = ?`).bind(itemId, userId).first();
  if (!item) return false;
  if ((item.source_id ?? null) === sourceId) return true;
  const set = !item.kind
    ? provenanceStmts(db, { itemKind: kind, itemId, userId, gameId: item.game_id, prov: { kind: "source", sourceId } })
    : item.kind === "source" && !sourceId
      ? [db.prepare(`DELETE FROM item_provenance WHERE ${col} = ? AND ${col} IN (SELECT id FROM ${table} WHERE user_id = ?)`).bind(itemId, userId)]
      : [db.prepare(`UPDATE item_provenance SET source_id = ? WHERE ${col} = ? AND ${col} IN (SELECT id FROM ${table} WHERE user_id = ?)`).bind(sourceId, itemId, userId)];
  await db.batch([...set, pruneCredits(db, userId)]);
  if (item.source_id) await logEvent(db, item.source_id, "removed", kind, itemId, item.label);
  if (sourceId) await logEvent(db, sourceId, "added", kind, itemId, item.label);
  return true;
}

// Own goals/cues not tied to a source, to offer under "Link existing".
export async function unlinkedItems(db, userId, gameId) {
  const [goals, cues] = await Promise.all([
    db.prepare("SELECT id, title FROM goals g WHERE user_id = ? AND game_id = ? AND NOT EXISTS (SELECT 1 FROM item_provenance p WHERE p.goal_id = g.id AND p.source_id IS NOT NULL) AND archived_at IS NULL AND status != 'done' ORDER BY created_at DESC LIMIT 100").bind(userId, gameId).all(),
    db.prepare("SELECT id, if_text, then_text FROM cues c WHERE user_id = ? AND game_id = ? AND NOT EXISTS (SELECT 1 FROM item_provenance p WHERE p.cue_id = c.id AND p.source_id IS NOT NULL) AND archived_at IS NULL ORDER BY created_at DESC LIMIT 100").bind(userId, gameId).all(),
  ]);
  return { goals: goals.results, cues: cues.results };
}

// Recent sources from followed players that have something linked, for the
// follow feed. Same visibility as the games feed.
export async function followedSources(db, viewerId, gameId, limit = 5) {
  const { results } = await db.prepare(`SELECT s.id, s.title, s.url, s.created_at, u.username, u.display_name,
      ${COUNTS}
    FROM follows f JOIN users u ON u.id = f.followee_id JOIN sources s ON s.user_id = u.id AND s.game_id = ?2 AND s.listed = 1
    WHERE f.follower_id = ?1 AND u.username IS NOT NULL AND u.setup_at IS NOT NULL
      AND (u.profile_public = 1 OR EXISTS (SELECT 1 FROM coach_students cs WHERE cs.coach_id = ?1 AND cs.student_id = u.id AND cs.game_id = ?2 AND cs.status = 'active'))
    ORDER BY s.created_at DESC LIMIT ?3`).bind(viewerId, gameId, limit * 3).all();
  return results.filter((s) => s.goals + s.cues + s.notes > 0).slice(0, limit);
}

// Copy a goal or cue from a viewable source into the viewer's own plan. The
// copy is tagged with the same source and keeps the original author. A goal
// joins the back of the queue; a cue goes to the library (state library).
export async function adoptItem(db, viewerId, gameId, source, kind, itemId) {
  const prov = { kind: "source", sourceId: source.id };
  const own = "AND i.user_id = ?3 AND i.archived_at IS NULL";
  if (kind === "cue") {
    const c = withScope(await db.prepare(`SELECT i.*, ${scopeJson("i")} FROM cues i JOIN item_provenance p ON p.cue_id = i.id WHERE i.id = ?1 AND p.source_id = ?2 ${own}`).bind(itemId, source.id, source.user_id).first());
    if (!c) return null;
    const made = newCue(db, { userId: viewerId, gameId, authorId: c.author_id ?? source.user_id, if_text: c.if_text, then_text: c.then_text, part_id: c.part_id, scope: c.scope, state: "library", prov });
    await db.batch(made.stmts);
    return made.id;
  }
  const g = withGoalScope(await db.prepare(`SELECT i.*, ${goalScopeSql("i")} FROM goals i JOIN item_provenance p ON p.goal_id = i.id WHERE i.id = ?1 AND p.source_id = ?2 ${own}`).bind(itemId, source.id, source.user_id).first());
  if (!g) return null;
  if (await db.prepare("SELECT 1 AS y FROM goals g JOIN item_provenance p ON p.goal_id = g.id WHERE g.user_id = ? AND g.game_id = ? AND p.source_id = ? AND g.title = ? AND g.archived_at IS NULL").bind(viewerId, gameId, source.id, g.title).first()) return null;
  const { id, stmts } = await newGoal(db, { userId: viewerId, gameId, authorId: g.author_id ?? source.user_id, scope: g.scope, title: g.title, success_text: g.success_text, failure_text: g.failure_text, target_pct: g.target_pct, prov }, { queue: true });
  await db.batch(stmts);
  return id;
}
