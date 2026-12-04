// Matches ("games" in the UI) and everything hanging off them.
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { refMatches } from "./ref.js";
import { replaySchedule } from "./schedule.js";

export const PAGE = 50;

// Open gap = an imported game that owes a cue a grade and still has none.
const OPEN_GAPS = `(SELECT COUNT(*) FROM cue_grade_gaps g WHERE g.match_id = m.id
  AND NOT EXISTS (SELECT 1 FROM cue_grades c WHERE c.cue_id = g.cue_id AND c.match_id = g.match_id))`;

export const FILTERS = {
  all: "1 = 1",
  to_review: "m.source = 'app' AND m.reviewed_at IS NULL",
  owes_grades: `${OPEN_GAPS} > 0`,
  reviewed: "m.reviewed_at IS NOT NULL",
  imported: "m.source = 'owdb'",
};

// List rows never carry the result: win/loss stays out of game lists.
export async function listMatches(db, { userId, gameId, filter = "all", before = null }) {
  const where = FILTERS[filter] ?? FILTERS.all;
  const sql = `SELECT m.id, m.played_at, m.reviewed_at, m.source, m.map_id, m.mode_id, m.format_id,
      m.competitive, m.stack_size, m.replay_code, ${OPEN_GAPS} AS open_gaps,
      (SELECT COUNT(*) FROM lessons l WHERE l.match_id = m.id) AS has_lesson
    FROM matches m
    WHERE m.user_id = ? AND m.game_id = ? AND ${where} ${before ? "AND m.played_at < ?" : ""}
    ORDER BY m.played_at DESC LIMIT ${PAGE + 1}`;
  const args = [userId, gameId, ...(before ? [before] : [])];
  const { results } = await db.prepare(sql).bind(...args).all();
  const rows = results.slice(0, PAGE);
  if (rows.length) {
    const marks = rows.map(() => "?").join(",");
    const { results: heroes } = await db
      .prepare(
        `SELECT mh.match_id, mh.hero_id, gr.correct, gr.total FROM match_heroes mh
         LEFT JOIN goal_results gr ON gr.match_hero_id = mh.id
         WHERE mh.match_id IN (${marks}) ORDER BY mh.ordinal`,
      )
      .bind(...rows.map((r) => r.id))
      .all();
    for (const r of rows) r.heroes = heroes.filter((h) => h.match_id === r.id);
  }
  return { rows, more: results.length > PAGE ? rows[rows.length - 1].played_at : null };
}

export async function getMatch(db, userId, id) {
  const m = await db.prepare("SELECT * FROM matches WHERE id = ? AND user_id = ?").bind(id, userId).first();
  if (!m) return null;
  const [heroes, others, grades, gaps, lesson] = await db.batch([
    db
      .prepare(
        `SELECT mh.*, hz.name AS hero_name, gr.id AS result_id, gr.correct, gr.total, gr.note, g.title AS goal_title
         FROM match_heroes mh JOIN heroes hz ON hz.id = mh.hero_id
         LEFT JOIN goal_results gr ON gr.match_hero_id = mh.id
         LEFT JOIN goals g ON g.id = mh.goal_id
         WHERE mh.match_id = ? ORDER BY mh.ordinal`,
      )
      .bind(id),
    db.prepare("SELECT * FROM match_others WHERE match_id = ? ORDER BY side, created_at").bind(id),
    db
      .prepare(
        `SELECT cg.*, c.if_text, c.then_text FROM cue_grades cg JOIN cues c ON c.id = cg.cue_id
         WHERE cg.match_id = ? ORDER BY cg.graded_at`,
      )
      .bind(id),
    db
      .prepare(
        `SELECT g.*, c.if_text, c.then_text,
           EXISTS (SELECT 1 FROM cue_grades x WHERE x.cue_id = g.cue_id AND x.match_id = g.match_id) AS closed
         FROM cue_grade_gaps g JOIN cues c ON c.id = g.cue_id WHERE g.match_id = ?`,
      )
      .bind(id),
    db
      .prepare("SELECT l.*, c.if_text, c.then_text FROM lessons l JOIN cues c ON c.id = l.cue_id WHERE l.match_id = ?")
      .bind(id),
  ]);
  m.heroes = heroes.results;
  m.others = others.results;
  m.grades = grades.results;
  m.gaps = gaps.results;
  m.lesson = lesson.results[0] ?? null;
  return m;
}

// Latest patch released at or before played_at (drives replay deadlines).
const PATCH_AT = "(SELECT id FROM game_patches WHERE game_id = ?1 AND released_at <= ?2 ORDER BY released_at DESC LIMIT 1)";

// Create or replace a match from a validated form. Heroes and allies/enemies
// are rewritten whole: deleting match_heroes cascades their goal_results,
// and the new rows are inserted in the same batch (one transaction).
export async function saveMatch(db, { userId, gameId, id = null, match, heroes, others }) {
  const stmts = [];
  const matchId = id ?? ulid(Date.parse(match.played_at));
  const cols = [match.played_at, match.map_id, match.mode_id, match.format_id, match.competitive, match.stack_size, match.replay_code, match.result];
  if (id) {
    stmts.push(
      db
        .prepare(
          `UPDATE matches SET played_at = ?2, map_id = ?3, mode_id = ?4, format_id = ?5, competitive = ?6,
             stack_size = ?7, replay_code = ?8, result = ?9, updated_at = ?10,
             patch_id = (SELECT id FROM game_patches WHERE game_id = ?11 AND released_at <= ?2 ORDER BY released_at DESC LIMIT 1)
           WHERE id = ?1 AND user_id = ?12`,
        )
        .bind(id, ...cols, nowIso(), gameId, userId),
      db.prepare("DELETE FROM match_heroes WHERE match_id = ?").bind(id),
      db.prepare("DELETE FROM match_others WHERE match_id = ?").bind(id),
    );
  } else {
    stmts.push(
      db
        .prepare(
          `INSERT INTO matches (game_id, played_at, id, user_id, map_id, mode_id, format_id, competitive, stack_size, replay_code, result, patch_id)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ${PATCH_AT})`,
        )
        .bind(gameId, match.played_at, matchId, userId, ...cols.slice(1)),
    );
  }
  heroes.forEach((h, i) => {
    const mhId = ulid();
    stmts.push(
      db
        .prepare("INSERT INTO match_heroes (id, match_id, hero_id, part_id, goal_id, ordinal) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(mhId, matchId, h.hero_id, h.part_id, h.goal_id, i),
    );
    if (h.goal_id && h.total != null) {
      stmts.push(
        db
          .prepare("INSERT INTO goal_results (id, match_hero_id, goal_id, correct, total, note) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(ulid(), mhId, h.goal_id, h.correct, h.total, h.note),
      );
    }
  });
  for (const o of others) {
    stmts.push(
      db.prepare("INSERT INTO match_others (id, match_id, side, hero_id) VALUES (?, ?, ?, ?)").bind(ulid(), matchId, o.side, o.hero_id),
    );
  }
  await db.batch(stmts);
  return matchId;
}

export async function deleteMatch(db, userId, id) {
  // Cascades to heroes, results, grades, gaps, lesson; check-ins too.
  const cues = await gradedCueIds(db, id);
  await db.prepare("DELETE FROM matches WHERE id = ? AND user_id = ?").bind(id, userId).run();
  await reschedule(db, cues);
}

async function gradedCueIds(db, matchId) {
  const { results } = await db.prepare("SELECT cue_id FROM cue_grades WHERE match_id = ?").bind(matchId).all();
  return results.map((r) => r.cue_id);
}

// Cues that apply to a match: scope matches (me = heroes played, ally /
// enemy = logged others, map, part) and the cue is learning or due by the
// time the game was played. Suggested and archived cues never surface.
export async function surfacedCues(db, ref, m) {
  const { results } = await db
    .prepare("SELECT * FROM cues WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND state != 'suggested' ORDER BY created_at")
    .bind(m.user_id, m.game_id)
    .all();
  const mine = m.heroes.map((h) => h.hero_id);
  const allies = m.others.filter((o) => o.side === "ally").map((o) => o.hero_id);
  const enemies = m.others.filter((o) => o.side === "enemy").map((o) => o.hero_id);
  const parts = [...m.heroes, ...m.others].map((x) => x.part_id).filter(Boolean);
  return results.filter(
    (c) =>
      (c.state === "learning" || !c.due_at || c.due_at <= m.played_at) &&
      refMatches(ref, c.me_ref, mine, m.played_at) &&
      refMatches(ref, c.ally_ref, allies, m.played_at) &&
      refMatches(ref, c.enemy_ref, enemies, m.played_at) &&
      (!c.map_id || c.map_id === m.map_id) &&
      (!c.part_id || parts.includes(c.part_id)),
  );
}

// What still stops a match from counting as reviewed.
export function reviewGaps(m, surfaced, grades, lesson) {
  const missing = [];
  for (const h of m.heroes) {
    if (h.goal_id && h.total == null) missing.push(`goal counts for ${h.hero_name ?? "a hero"}`);
  }
  const graded = new Set(Object.keys(grades).filter((k) => grades[k]));
  const owed = surfaced.filter((c) => !graded.has(c.id));
  if (owed.length) missing.push(`${owed.length} cue${owed.length === 1 ? "" : "s"} ungraded`);
  if (!lesson) missing.push("a lesson");
  return missing;
}

// Save grades + lesson (+ reviewed_at) in one batch, then replay the
// schedule of every cue whose grades changed. grades: { cueId: grade | "" }.
export async function saveReview(db, { m, grades, lesson, reviewed }) {
  const existing = new Map(m.grades.map((g) => [g.cue_id, g.grade]));
  const now = nowIso();
  const stmts = [];
  const touched = new Set();
  for (const [cueId, grade] of Object.entries(grades)) {
    if (existing.get(cueId) === (grade || undefined)) continue;
    touched.add(cueId);
    if (grade) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (cue_id, match_id) DO UPDATE SET grade = excluded.grade`,
          )
          .bind(ulid(), cueId, m.id, grade, now),
      );
    } else {
      stmts.push(db.prepare("DELETE FROM cue_grades WHERE cue_id = ? AND match_id = ?").bind(cueId, m.id));
    }
  }
  if (lesson) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO lessons (id, match_id, cue_id, kind, before_if, before_then)
           SELECT ?1, ?2, c.id, ?3, CASE WHEN ?3 = 'sharpen' THEN c.if_text END, CASE WHEN ?3 = 'sharpen' THEN c.then_text END
           FROM cues c WHERE c.id = ?4
           ON CONFLICT (match_id) DO UPDATE SET cue_id = excluded.cue_id, kind = excluded.kind,
             before_if = COALESCE(lessons.before_if, excluded.before_if), before_then = COALESCE(lessons.before_then, excluded.before_then)`,
        )
        .bind(ulid(), m.id, lesson.kind, lesson.cue_id),
    );
  } else {
    stmts.push(db.prepare("DELETE FROM lessons WHERE match_id = ?").bind(m.id));
  }
  stmts.push(
    db
      .prepare("UPDATE matches SET reviewed_at = ?, updated_at = ? WHERE id = ?")
      .bind(reviewed ? (m.reviewed_at ?? now) : null, now, m.id),
  );
  await db.batch(stmts);
  await reschedule(db, [...touched]);
}

export async function reschedule(db, cueIds) {
  if (!cueIds.length) return;
  const stmts = [];
  for (const cueId of cueIds) {
    const cue = await db.prepare("SELECT state FROM cues WHERE id = ?").bind(cueId).first();
    if (!cue) continue;
    const { results } = await db.prepare("SELECT grade, graded_at FROM cue_grades WHERE cue_id = ?").bind(cueId).all();
    const s = replaySchedule(results, cue.state);
    stmts.push(
      db
        .prepare("UPDATE cues SET interval_days = ?, ease = ?, automatic_streak = ?, due_at = ?, state = ?, updated_at = ? WHERE id = ?")
        .bind(s.interval_days, s.ease, s.automatic_streak, s.due_at, s.state, nowIso(), cueId),
    );
  }
  if (stmts.length) await db.batch(stmts);
}

// Recent games for the check-in form's "which game" select.
export async function recentMatches(db, userId, gameId, limit = 20) {
  const { results } = await db
    .prepare("SELECT id, played_at, map_id FROM matches WHERE user_id = ? AND game_id = ? ORDER BY played_at DESC LIMIT ?")
    .bind(userId, gameId, limit)
    .all();
  return results;
}

// Replay code deadline under the game's replay policy.
export async function replayDeadline(db, game, m) {
  if (!m.replay_code) return null;
  if (game.replay_policy === "ttl_days") {
    return { at: new Date(Date.parse(m.played_at) + game.replay_ttl_days * 86400000).toISOString() };
  }
  if (game.replay_policy !== "patch_wipe") return null;
  const p = await db
    .prepare("SELECT released_at, version FROM game_patches WHERE game_id = ? AND wipes_replays = 1 AND released_at > ? ORDER BY released_at LIMIT 1")
    .bind(m.game_id, m.played_at)
    .first();
  return p ? { at: p.released_at, version: p.version } : { at: null };
}
