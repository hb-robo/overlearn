import { nowIso } from "../../lib/time.js";
import { ulid } from "../../lib/ulid.js";
import { scopeKey } from "../../lib/refs.js";
import { scopeJson, scopeStmts, withScope, withScopes } from "./scope.js";
import { provJoin, provSelect, provenanceStmts, setCredit } from "./provenance.js";
import { MAP_ID } from "../log/match-sql.js";

export const GRADES = [
  { value: "missed", label: "Missed" },
  { value: "late", label: "Late" },
  { value: "applied", label: "Applied" },
  { value: "automatic", label: "Automatic" },
  { value: "not_seen", label: "Didn't come up" },
];
export const STATES = ["library", "learning", "learned"];

export async function listCues(db, userId, gameId, { state = null, archived = false } = {}) {
  const { results } = await db
    .prepare(
      `SELECT c.*, ${scopeJson("c")}, ${provSelect},
         (SELECT COUNT(*) FROM cue_grades g WHERE g.cue_id = c.id AND g.grade != 'not_seen') AS seen,
         (SELECT COUNT(*) FROM cue_grades g WHERE g.cue_id = c.id AND g.grade = 'automatic') AS automatic,
         (SELECT COUNT(*) FROM cue_grades g WHERE g.cue_id = c.id AND g.grade = 'missed') AS missed,
         (SELECT COUNT(*) FROM cue_grades g WHERE g.cue_id = c.id AND g.grade = 'late') AS late,
         (SELECT COUNT(*) FROM cue_grades g WHERE g.cue_id = c.id AND g.grade = 'applied') AS applied,
         (SELECT COUNT(*) FROM cue_grade_gaps x JOIN ow_matches o ON o.match_id = x.match_id WHERE x.cue_id = c.id AND COALESCE(o.competitive, 1) = 1
            AND NOT EXISTS (SELECT 1 FROM cue_grades g WHERE g.cue_id = x.cue_id AND g.match_id = x.match_id)) AS open_gaps
       FROM cues c ${provJoin("cue", "c")}
       WHERE c.user_id = ?1 AND c.game_id = ?2 AND (c.archived_at IS NULL) = ?3 AND (?4 IS NULL OR c.state = ?4)
       ORDER BY CASE c.state WHEN 'library' THEN 0 WHEN 'learning' THEN 1 ELSE 2 END, c.due_at, c.created_at`,
    )
    .bind(userId, gameId, archived ? 0 : 1, state)
    .all();
  return withScopes(results);
}

export async function getCue(db, userId, id) {
  return withScope(await db.prepare(`SELECT c.*, ${scopeJson("c")}, ${provSelect} FROM cues c ${provJoin("cue", "c")} WHERE c.id = ? AND c.user_id = ?`).bind(id, userId).first());
}

export async function cueHistory(db, cueId) {
  const [grades, gaps, lessons] = await db.batch([
    db
      .prepare(
        `SELECT g.grade, g.graded_at, m.id AS match_id, m.played_at, ${MAP_ID} AS map_id FROM cue_grades g
         JOIN matches m ON m.id = g.match_id WHERE g.cue_id = ? ORDER BY m.played_at DESC`,
      )
      .bind(cueId),
    db
      .prepare(
        `SELECT x.old_status, x.reason, m.id AS match_id, m.played_at, ${MAP_ID} AS map_id FROM cue_grade_gaps x
         JOIN matches m ON m.id = x.match_id WHERE x.cue_id = ?
           AND NOT EXISTS (SELECT 1 FROM cue_grades g WHERE g.cue_id = x.cue_id AND g.match_id = x.match_id)
         ORDER BY m.played_at DESC`,
      )
      .bind(cueId),
    db
      .prepare(
        `SELECT 'sharpen' AS kind, r.before_if, r.before_then, m.id AS match_id, COALESCE(m.played_at, r.created_at) AS played_at FROM cue_revisions r
         LEFT JOIN matches m ON m.id = r.match_id WHERE r.cue_id = ?1
         UNION ALL
         SELECT 'new', NULL, NULL, m.id, m.played_at FROM cues c
         JOIN matches m ON m.id = c.made_in_match_id WHERE c.id = ?1
         ORDER BY played_at DESC`,
      )
      .bind(cueId),
  ]);
  return { grades: grades.results, gaps: gaps.results, lessons: lessons.results };
}

const COLS = ["if_text", "then_text", "state"];

// cue: { if_text, then_text, part_id, state, scope: { me, ally, enemy, map }, ... }
export async function saveCue(db, { userId, gameId, id, cue }) {
  const now = nowIso();
  const archived = cue.archived ? now : null;
  if (id) {
    await db.batch([
      // An edit that changes the wording keeps the old one (no game: not a lesson).
      db
        .prepare("INSERT INTO cue_revisions (id, cue_id, before_if, before_then) SELECT ?1, id, if_text, then_text FROM cues WHERE id = ?2 AND user_id = ?3 AND (if_text IS NOT ?4 OR then_text IS NOT ?5)")
        .bind(ulid(), id, userId, cue.if_text, cue.then_text),
      db
        .prepare(
          `UPDATE cues SET ${COLS.map((k) => `${k} = ?`).join(", ")},
           archived_at = CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(archived_at, ?) END, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        )
        .bind(...COLS.map((k) => cue[k]), archived, archived, now, id, userId),
      ...scopeStmts(db, id, cue.scope, cue.part_id),
    ]);
    if (cue.credit_text !== undefined) await setCredit(db, { itemKind: "cue", itemId: id, userId, gameId, credit: { text: cue.credit_text, url: cue.credit_url } });
    return id;
  }
  const prov = cue.source_id ? { kind: "source", sourceId: cue.source_id } : cue.credit_text ? { credit: { text: cue.credit_text, url: cue.credit_url } } : null;
  const made = createCueStmts(db, { userId, gameId, ...cue, prov, archived_at: archived });
  await db.batch(made.stmts);
  return made.id;
}

// The one way a cue is created, for every path: the cue form, a review lesson,
// a coach assigning, an accepted suggestion, adopting from a source. Returns
// the new id and the statements to run (in a batch with whatever else the
// caller is saving): the cue row and its scope rows together.
// fields: userId, gameId, if_text, then_text, part_id, scope, and optionally
// state ('learning', or 'library' to keep it out of reviews), authorId (who
// wrote it, default the owner), prov (how it got here, see provenanceStmts),
// archived_at, madeInMatchId (the game whose review wrote it).
export function createCueStmts(db, c) {
  const id = ulid();
  return {
    id,
    stmts: [
      db
        .prepare(
          `INSERT INTO cues (id, user_id, author_id, game_id, if_text, then_text, state, archived_at, made_in_match_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, c.userId, c.authorId ?? c.userId, c.gameId, c.if_text, c.then_text, c.state ?? "learning", c.archived_at ?? null, c.madeInMatchId ?? null),
      ...scopeStmts(db, id, c.scope, c.part_id),
      ...provenanceStmts(db, { itemKind: "cue", itemId: id, userId: c.userId, gameId: c.gameId, prov: c.prov }),
    ],
  };
}

// Does this player already have a live cue with the same Then, Part and scope?
// Coach assignments and accepted suggestions skip these.
export async function hasTwinCue(db, userId, gameId, c) {
  const { results } = await db
    .prepare(`SELECT ${scopeJson("c")} FROM cues c WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND lower(then_text) = lower(?)`)
    .bind(userId, gameId, c.then_text)
    .all();
  return withScopes(results).some((t) => t.part_id === (c.part_id ?? null) && scopeKey(t.scope) === scopeKey(c.scope));
}

// Library actions on the Practice plan: a library cue starts (learning, so
// reviews grade it) or is removed (archived, like the cue edit form does).
export async function startCue(db, userId, id, now = nowIso()) {
  const r = await db.prepare("UPDATE cues SET state = 'learning', updated_at = ? WHERE id = ? AND user_id = ? AND state = 'library' AND archived_at IS NULL").bind(now, id, userId).run();
  return r.meta?.changes > 0;
}
export async function deleteCue(db, userId, id, now = nowIso()) {
  const r = await db.prepare("UPDATE cues SET archived_at = ?1, updated_at = ?1 WHERE id = ?2 AND user_id = ?3 AND state = 'library' AND archived_at IS NULL").bind(now, id, userId).run();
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
