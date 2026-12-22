import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { scopeJson, scopeStmts, withScope, withScopes } from "./cue-scope.js";

export const GRADES = [
  { value: "missed", label: "Missed" },
  { value: "late", label: "Late" },
  { value: "applied", label: "Applied" },
  { value: "automatic", label: "Automatic" },
  { value: "not_seen", label: "Didn't come up" },
];
export const STATES = ["suggested", "learning", "learned"];

export async function listCues(db, userId, gameId, { state = null, archived = false } = {}) {
  const { results } = await db
    .prepare(
      `SELECT c.*, ${scopeJson("c")}, (SELECT u.username FROM users u WHERE u.id = COALESCE(c.suggested_by, c.author_id)) AS coach_name, (SELECT s.title FROM sources s WHERE s.id = c.source_id) AS source_title,
         (SELECT COUNT(*) FROM cue_grades g WHERE g.cue_id = c.id AND g.grade != 'not_seen') AS seen,
         (SELECT COUNT(*) FROM cue_grades g WHERE g.cue_id = c.id AND g.grade = 'automatic') AS automatic,
         (SELECT COUNT(*) FROM cue_grades g WHERE g.cue_id = c.id AND g.grade = 'missed') AS missed,
         (SELECT COUNT(*) FROM cue_grades g WHERE g.cue_id = c.id AND g.grade = 'late') AS late,
         (SELECT COUNT(*) FROM cue_grades g WHERE g.cue_id = c.id AND g.grade = 'applied') AS applied,
         (SELECT COUNT(*) FROM cue_grade_gaps x JOIN matches m ON m.id = x.match_id WHERE x.cue_id = c.id AND COALESCE(m.competitive, 1) = 1
            AND NOT EXISTS (SELECT 1 FROM cue_grades g WHERE g.cue_id = x.cue_id AND g.match_id = x.match_id)) AS open_gaps
       FROM cues c
       WHERE c.user_id = ?1 AND c.game_id = ?2 AND (c.archived_at IS NULL) = ?3 AND (?4 IS NULL OR c.state = ?4)
       ORDER BY CASE c.state WHEN 'suggested' THEN 0 WHEN 'learning' THEN 1 ELSE 2 END, c.due_at, c.created_at`,
    )
    .bind(userId, gameId, archived ? 0 : 1, state)
    .all();
  return withScopes(results);
}

export async function getCue(db, userId, id) {
  return withScope(await db.prepare(`SELECT c.*, ${scopeJson("c")}, (SELECT u.username FROM users u WHERE u.id = COALESCE(c.suggested_by, c.author_id)) AS coach_name, (SELECT s.title FROM sources s WHERE s.id = c.source_id) AS source_title FROM cues c WHERE c.id = ? AND c.user_id = ?`).bind(id, userId).first());
}

export async function cueHistory(db, cueId) {
  const [grades, gaps, lessons] = await db.batch([
    db
      .prepare(
        `SELECT g.grade, g.graded_at, m.id AS match_id, m.played_at, m.map_id FROM cue_grades g
         JOIN matches m ON m.id = g.match_id WHERE g.cue_id = ? ORDER BY m.played_at DESC`,
      )
      .bind(cueId),
    db
      .prepare(
        `SELECT x.old_status, x.reason, m.id AS match_id, m.played_at, m.map_id FROM cue_grade_gaps x
         JOIN matches m ON m.id = x.match_id WHERE x.cue_id = ?
           AND NOT EXISTS (SELECT 1 FROM cue_grades g WHERE g.cue_id = x.cue_id AND g.match_id = x.match_id)
         ORDER BY m.played_at DESC`,
      )
      .bind(cueId),
    db
      .prepare(
        `SELECT l.kind, l.before_if, l.before_then, m.id AS match_id, m.played_at FROM lessons l
         JOIN matches m ON m.id = l.match_id WHERE l.cue_id = ? ORDER BY m.played_at DESC`,
      )
      .bind(cueId),
  ]);
  return { grades: grades.results, gaps: gaps.results, lessons: lessons.results };
}

const COLS = ["if_text", "then_text", "part_id", "state"];

// cue: { if_text, then_text, part_id, state, scope: { me, ally, enemy, map }, ... }
export async function saveCue(db, { userId, gameId, id, cue }) {
  const now = nowIso();
  const archived = cue.archived ? now : null;
  const vals = [...COLS.map((k) => cue[k]), cue.credit_text ?? null, cue.credit_url ?? null];
  if (id) {
    await db.batch([
      db
        .prepare(
          `UPDATE cues SET ${[...COLS, "credit_text", "credit_url"].map((k) => `${k} = ?`).join(", ")},
           archived_at = CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(archived_at, ?) END, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        )
        .bind(...vals, archived, archived, now, id, userId),
      ...scopeStmts(db, id, cue.scope),
    ]);
    return id;
  }
  const newId = ulid();
  await db.batch([
    db
      .prepare(
        `INSERT INTO cues (id, user_id, author_id, game_id, ${COLS.join(", ")}, credit_text, credit_url, archived_at, source_id)
       VALUES (?, ?, ?, ?, ${COLS.map(() => "?").join(", ")}, ?, ?, ?, ?)`,
      )
      .bind(newId, userId, userId, gameId, ...vals, archived, cue.source_id ?? null),
    ...scopeStmts(db, newId, cue.scope),
  ]);
  return newId;
}

// Backlog actions on the Practice plan: a suggested cue starts (learning, so
// reviews grade it) or is removed (archived, like the cue edit form does).
export async function startCue(db, userId, id, now = nowIso()) {
  const r = await db.prepare("UPDATE cues SET state = 'learning', updated_at = ? WHERE id = ? AND user_id = ? AND state = 'suggested' AND archived_at IS NULL").bind(now, id, userId).run();
  return r.meta?.changes > 0;
}
export async function removeCue(db, userId, id, now = nowIso()) {
  const r = await db.prepare("UPDATE cues SET archived_at = ?1, updated_at = ?1 WHERE id = ?2 AND user_id = ?3 AND state = 'suggested' AND archived_at IS NULL").bind(now, id, userId).run();
  return r.meta?.changes > 0;
}

// Learning cues first, closest to learned on top (most Automatic days, then
// most Automatic grades, then most seen); then learned ones; cues that
// haven't come up at all (suggested ones too) last.
export function sortByProgress(cues) {
  const rank = (c) => (!c.seen ? 2 : c.state === "learned" ? 1 : 0);
  return cues
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c) - rank(b.c) || (rank(a.c) === 0 ? b.c.automatic_streak - a.c.automatic_streak || b.c.automatic - a.c.automatic || b.c.seen - a.c.seen : 0) || a.i - b.i)
    .map(({ c }) => c);
}
