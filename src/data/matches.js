// Matches ("games" in the UI) and everything hanging off them.
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { goalScopeText, scopeJson, withScopes } from "./scope.js";
import { rescheduleGoals } from "./goal-checks.js";
import { gradedCueIds, reschedule } from "./review.js";
import { MAP_ID, MATCH_COLS, MATCH_FROM, ME, othersStmt, partsJson, PICK_COLS, PICK_PARTS } from "./match-sql.js";

const PAGE = 50;

// Open gap = a game that owes a cue a grade and still has none (imported
// before the cue was graded there, or reached by a widened cue scope).
const OPEN_GAPS = `(SELECT COUNT(*) FROM cue_grade_gaps g WHERE g.match_id = m.id
  AND NOT EXISTS (SELECT 1 FROM cue_grades c WHERE c.cue_id = g.cue_id AND c.match_id = g.match_id))`;

// Reviews are expected of Competitive games (and Stadium, or a queue not
// logged) but optional for Quick Play (Hayden): an unreviewed Quick Play
// game never counts as owing a review, a cue grade or a replay deadline.
const REVIEW_EXPECTED = "COALESCE(o.competitive, 1) = 1";

export const FILTERS = {
  all: "1 = 1",
  // Imported games follow the same rules: not reviewed, or owing a cue
  // grade, means still to review.
  to_review: `(${REVIEW_EXPECTED} AND (m.reviewed_at IS NULL OR ${OPEN_GAPS} > 0))`,
  // Quick Play games nobody has reviewed: worth doing, never owed.
  optional: `(NOT ${REVIEW_EXPECTED} AND m.reviewed_at IS NULL)`,
  reviewed: `m.reviewed_at IS NOT NULL AND ${OPEN_GAPS} = 0`,
};

// What a review left on its games, as rows: a cue or a goal it made
// (kind new / goal) and a cue it rewrote (kind sharpen, with the old
// wording). There is no lessons table: this reads cues.made_in_match_id,
// goals.made_in_match_id and cue_revisions. Binds ONE parameter: the match ids
// as a JSON array (JSON.stringify(ids)), read three times through ?1. Listing
// the ids three times blew D1's 100-variable limit on a full page of 50.
export const lessonRows = () => `
  SELECT made_in_match_id AS match_id, 'new' AS kind, id AS cue_id, NULL AS goal_id, NULL AS before_if, NULL AS before_then, created_at, id AS row_id
    FROM cues WHERE made_in_match_id IN (SELECT value FROM json_each(?1))
  UNION ALL
  SELECT made_in_match_id, 'goal', NULL, id, NULL, NULL, created_at, id FROM goals WHERE made_in_match_id IN (SELECT value FROM json_each(?1))
  UNION ALL
  SELECT match_id, 'sharpen', cue_id, NULL, before_if, before_then, created_at, id FROM cue_revisions WHERE match_id IN (SELECT value FROM json_each(?1))`;

// List rows never carry the result: win/loss stays out of game lists.
// liveSince: games played before it have lost their replay. They can't be
// reviewed any more, so the optional list leaves them out.
export async function listMatches(db, { userId, gameId, filter = "all", before = null, liveSince = "" }) {
  const where = (FILTERS[filter] ?? FILTERS.all) + (filter === "optional" && liveSince ? " AND m.played_at > ?" : "");
  const sql = `SELECT m.id, m.played_at, m.reviewed_at, m.source, ${MAP_ID} AS map_id, o.mode_id, o.format_id,
      o.competitive, o.stack_size, m.replay_code, ${OPEN_GAPS} AS open_gaps,
      (SELECT COUNT(*) FROM cues WHERE made_in_match_id = m.id) + (SELECT COUNT(*) FROM goals WHERE made_in_match_id = m.id) + (SELECT COUNT(*) FROM cue_revisions WHERE match_id = m.id) AS has_lesson
    FROM ${MATCH_FROM}
    WHERE m.user_id = ? AND m.game_id = ? AND ${where} ${before ? "AND m.played_at < ?" : ""}
    ORDER BY m.played_at DESC LIMIT ${PAGE + 1}`;
  const args = [userId, gameId, ...(filter === "optional" && liveSince ? [liveSince] : []), ...(before ? [before] : [])];
  const { results } = await db.prepare(sql).bind(...args).all();
  const rows = results.slice(0, PAGE);
  if (rows.length) {
    const marks = rows.map(() => "?").join(",");
    const { results: heroes } = await db
      .prepare(
        `SELECT mh.match_id, mh.entity_id AS hero_id, gr.correct, gr.total, g.target_pct,
           ${partsJson("mh.id")} AS parts
         FROM match_picks mh
         LEFT JOIN goal_counts gr ON gr.pick_id = mh.id AND gr.kind = 'focus'
         LEFT JOIN goals g ON g.id = mh.goal_id
         WHERE ${ME} AND mh.match_id IN (${marks}) ORDER BY mh.ordinal`,
      )
      .bind(...rows.map((r) => r.id))
      .all();
    for (const h of heroes) h.parts = JSON.parse(h.parts ?? "[]");
    // What each review found, for the row's outcome strip: the grades of
    // cues that came up, and how many lessons of each kind it saved.
    const ids = rows.map((r) => r.id);
    const [{ results: grades }, { results: lessons }] = await Promise.all([
      db.prepare(`SELECT cg.match_id, cg.grade, c.if_text, c.then_text, ${scopeJson("c")} FROM cue_grades cg JOIN cues c ON c.id = cg.cue_id
           WHERE cg.match_id IN (${marks}) AND cg.grade <> 'not_seen' ORDER BY cg.graded_at`).bind(...ids).all(),
      db.prepare(`SELECT match_id, kind, COUNT(*) AS n FROM (${lessonRows()}) GROUP BY match_id, kind`).bind(JSON.stringify(ids)).all(),
    ]);
    for (const r of rows) {
      r.heroes = heroes.filter((h) => h.match_id === r.id);
      r.grades = withScopes(grades.filter((g) => g.match_id === r.id));
      r.lesson_counts = Object.fromEntries(lessons.filter((l) => l.match_id === r.id).map((l) => [l.kind, l.n]));
    }
  }
  return { rows, more: results.length > PAGE ? rows[rows.length - 1].played_at : null };
}

export async function getMatch(db, userId, id) {
  return (await getMatches(db, userId, [id]))[0] ?? null;
}

// Several matches in one go: one lookup, then one batch of six queries over
// every id (IN lists), grouped in JS. Same shape as getMatch; ids that aren't
// the user's are left out. Keep ids under D1's 100 bound-parameter limit.
export async function getMatches(db, userId, ids) {
  if (!ids.length) return [];
  const marks = ids.map(() => "?").join(",");
  const { results: ms } = await db.prepare(`SELECT ${MATCH_COLS} FROM ${MATCH_FROM} WHERE m.user_id = ? AND m.id IN (${marks})`).bind(userId, ...ids).all();
  if (!ms.length) return [];
  const own = ms.map((m) => m.id);
  const ownMarks = own.map(() => "?").join(",");
  const [heroes, parts, others, grades, gaps, lessons, places] = await db.batch([
    db
      .prepare(
        `SELECT ${PICK_COLS}, hz.name AS hero_name, gr.id AS result_id, gr.correct, gr.total, gr.note, g.title AS goal_title, g.target_pct
         FROM match_picks mh JOIN ow_heroes hz ON hz.id = mh.entity_id
         LEFT JOIN goal_counts gr ON gr.pick_id = mh.id AND gr.kind = 'focus'
         LEFT JOIN goals g ON g.id = mh.goal_id
         WHERE ${ME} AND mh.match_id IN (${ownMarks}) ORDER BY mh.ordinal`,
      )
      .bind(...own),
    db
      .prepare(
        `SELECT hp.pick_id AS match_hero_id, hp.part_id FROM (${PICK_PARTS}) hp
         JOIN match_picks mh ON mh.id = hp.pick_id
         WHERE ${ME} AND mh.match_id IN (${ownMarks}) ORDER BY hp.ordinal`,
      )
      .bind(...own),
    othersStmt(db, own),
    db
      .prepare(
        `SELECT cg.*, c.if_text, c.then_text, ${scopeJson("c")} FROM cue_grades cg JOIN cues c ON c.id = cg.cue_id
         WHERE cg.match_id IN (${ownMarks}) ORDER BY cg.graded_at`,
      )
      .bind(...own),
    db
      .prepare(
        `SELECT g.*, c.if_text, c.then_text, ${scopeJson("c")},
           EXISTS (SELECT 1 FROM cue_grades x WHERE x.cue_id = g.cue_id AND x.match_id = g.match_id) AS closed
         FROM cue_grade_gaps g JOIN cues c ON c.id = g.cue_id WHERE g.match_id IN (${ownMarks})`,
      )
      .bind(...own),
    db
      .prepare(
        `SELECT l.*, c.if_text, c.then_text, ${scopeJson("c")}, g.title AS goal_title, ${goalScopeText("g")} AS goal_hero, g.status AS goal_status
         FROM (${lessonRows()}) l LEFT JOIN cues c ON c.id = l.cue_id LEFT JOIN goals g ON g.id = l.goal_id
         ORDER BY l.created_at, l.row_id`,
      )
      .bind(JSON.stringify(own)),
    db
      .prepare(`SELECT mp.match_id, mp.part_id FROM ow_match_parts mp JOIN ow_map_parts p ON p.id = mp.part_id WHERE mp.match_id IN (${ownMarks}) ORDER BY p.ordinal`)
      .bind(...own),
  ]);
  const byMatch = (rows, id) => rows.filter((r) => r.match_id === id);
  const order = new Map(ids.map((id, i) => [id, i]));
  ms.sort((x, y) => order.get(x.id) - order.get(y.id));
  for (const m of ms) {
    m.heroes = byMatch(heroes.results, m.id);
    for (const h of m.heroes) h.parts = parts.results.filter((p) => p.match_hero_id === h.id).map((p) => p.part_id);
    m.places = byMatch(places.results, m.id).map((r) => r.part_id);
    m.others = byMatch(others.results, m.id);
    m.grades = withScopes(byMatch(grades.results, m.id));
    m.gaps = withScopes(byMatch(gaps.results, m.id));
    m.lessons = withScopes(byMatch(lessons.results, m.id));
  }
  return ms;
}

// Latest patch released at or before played_at (drives replay deadlines).
const PATCH_AT = "(SELECT id FROM ow_game_patches WHERE released_at <= ?2 ORDER BY released_at DESC LIMIT 1)";

// Create or replace a match from a validated form. Its picks (map, heroes,
// allies, enemies) are rewritten whole: deleting match_picks cascades their
// focus counts and map segments, and the new rows are inserted in the same
// batch (one transaction). Spot checks name a hero, not a pick, so they stay.
export async function saveMatch(db, { userId, gameId, id = null, match, heroes, others, places = [], checkins = [] }) {
  const stmts = [];
  const matchId = id ?? ulid(Date.parse(match.played_at));
  if (id) {
    stmts.push(
      db
        .prepare("UPDATE matches SET played_at = ?2, replay_code = ?3, result = ?4, updated_at = ?5 WHERE id = ?1 AND user_id = ?6")
        .bind(id, match.played_at, match.replay_code, match.result, nowIso(), userId),
      db
        .prepare(
          `UPDATE ow_matches SET mode_id = ?2, format_id = ?3, competitive = ?4, stack_size = ?5,
             patch_id = (SELECT id FROM ow_game_patches WHERE released_at <= ?6 ORDER BY released_at DESC LIMIT 1)
           WHERE match_id = ?1 AND match_id IN (SELECT id FROM matches WHERE user_id = ?7)`,
        )
        .bind(id, match.mode_id, match.format_id, match.competitive, match.stack_size, match.played_at, userId),
      db.prepare("DELETE FROM match_picks WHERE match_id = ?1 AND match_id IN (SELECT id FROM matches WHERE user_id = ?2)").bind(id, userId),
      db.prepare("DELETE FROM ow_match_parts WHERE match_id = ?1 AND match_id IN (SELECT id FROM matches WHERE user_id = ?2)").bind(id, userId),
      // A game's check-ins sit at its Played time, so editing it moves them.
      db.prepare("UPDATE checkins SET created_at = ?1, updated_at = ?2 WHERE match_id = ?3 AND user_id = ?4").bind(match.played_at, nowIso(), id, userId),
    );
  } else {
    stmts.push(
      db
        .prepare("INSERT INTO matches (game_id, played_at, id, user_id, replay_code, result, coming_in_skipped) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
        .bind(gameId, match.played_at, matchId, userId, match.replay_code, match.result, match.coming_in_skipped ? 1 : 0),
      db
        .prepare(
          `INSERT INTO ow_matches (match_id, mode_id, format_id, competitive, stack_size, patch_id)
           VALUES (?1, ?3, ?4, ?5, ?6, ${PATCH_AT})`,
        )
        .bind(matchId, match.played_at, match.mode_id, match.format_id, match.competitive, match.stack_size),
    );
  }
  // The places the match visited (sections, sub-maps, points).
  for (const partId of new Set(places)) {
    stmts.push(db.prepare("INSERT INTO ow_match_parts (match_id, part_id) SELECT ?1, id FROM ow_map_parts WHERE id = ?2").bind(matchId, partId));
  }
  // The map is a pick like the heroes (it has to exist before any map segment).
  stmts.push(
    db.prepare("INSERT INTO match_picks (id, match_id, slot, entity_id, ordinal) VALUES (?, ?, 'map', ?, 0)").bind(ulid(), matchId, match.map_id),
  );
  heroes.forEach((h, i) => {
    const mhId = ulid();
    stmts.push(
      db
        .prepare("INSERT INTO match_picks (id, match_id, slot, entity_id, goal_id, ordinal) VALUES (?, ?, 'me', ?, ?, ?)")
        .bind(mhId, matchId, h.hero_id, h.goal_id, i),
    );
    // A part id is a map part (ow_map_parts) or a situation (ow_situations: a
    // side or the clutch-time swap); each insert matches only its own table.
    for (const partId of new Set(h.parts ?? [])) {
      stmts.push(db.prepare("INSERT INTO ow_pick_parts (pick_id, part_id) SELECT ?1, id FROM ow_map_parts WHERE id = ?2").bind(mhId, partId));
      stmts.push(db.prepare("INSERT INTO ow_pick_situations (pick_id, situation_id) SELECT ?1, id FROM ow_situations WHERE id = ?2").bind(mhId, partId));
    }
    if (h.goal_id && h.total != null) {
      stmts.push(
        db
          .prepare("INSERT INTO goal_counts (id, match_id, pick_id, goal_id, kind, correct, total, note) VALUES (?, ?, ?, ?, 'focus', ?, ?, ?)")
          .bind(ulid(), matchId, mhId, h.goal_id, h.correct, h.total, h.note),
      );
    }
  });
  const perSide = { ally: 0, enemy: 0 };
  for (const o of others) {
    stmts.push(
      db
        .prepare("INSERT INTO match_picks (id, match_id, slot, entity_id, ordinal) VALUES (?, ?, ?, ?, ?)")
        .bind(ulid(), matchId, o.side, o.hero_id, perSide[o.side]++),
    );
  }
  // Check-ins from the quick log land in the same transaction.
  for (const c of checkins) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO checkins (id, user_id, match_id, game_id, phase, valence, arousal, in_control, tilt_flag, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(ulid(), userId, matchId, gameId, c.phase, c.valence, c.arousal, c.in_control ?? null, c.tilt_flag ? 1 : 0, c.created_at),
    );
  }
  await db.batch(stmts);
  return matchId;
}

// Replace the lobby (Played with / against) of a saved game, leaving the
// heroes, map and counts alone.
export async function saveLobby(db, { userId, matchId, others }) {
  const own = "match_id = ?1 AND match_id IN (SELECT id FROM matches WHERE user_id = ?2)";
  const perSide = { ally: 0, enemy: 0 };
  await db.batch([
    db.prepare(`DELETE FROM match_picks WHERE slot IN ('ally', 'enemy') AND ${own}`).bind(matchId, userId),
    ...others.map((o) =>
      db
        .prepare("INSERT INTO match_picks (id, match_id, slot, entity_id, ordinal) SELECT ?, id, ?, ?, ? FROM matches WHERE id = ? AND user_id = ?")
        .bind(ulid(), o.side, o.hero_id, perSide[o.side]++, matchId, userId),
    ),
  ]);
}

export async function deleteMatch(db, userId, id) {
  // Cascades to heroes, results, grades, gaps, revisions; check-ins too. Cues and goals the review made stay.
  const cues = await gradedCueIds(db, id);
  const { results: checked } = await db.prepare("SELECT goal_id FROM goal_counts WHERE kind = 'check' AND match_id = ?").bind(id).all();
  await db.prepare("DELETE FROM matches WHERE id = ? AND user_id = ?").bind(id, userId).run();
  await reschedule(db, userId, cues);
  await rescheduleGoals(db, checked.map((k) => k.goal_id));
}

// Recent games for the check-in form's "which game" select.
export async function recentMatches(db, userId, gameId, limit = 20) {
  const { results } = await db
    .prepare(`SELECT m.id, m.played_at, ${MAP_ID} AS map_id FROM matches m WHERE m.user_id = ? AND m.game_id = ? ORDER BY m.played_at DESC LIMIT ?`)
    .bind(userId, gameId, limit)
    .all();
  return results;
}

// The most recent check-in in the last 30 minutes: how the player probably
// still feels coming into the next game.
// excludeMatchId leaves out a saved game's own check-ins (editing it).
export async function carriedCheckin(db, userId, gameId, nowMs = Date.now(), excludeMatchId = null) {
  return db
    .prepare(
      `SELECT phase, valence, arousal, created_at FROM checkins
       WHERE user_id = ? AND game_id = ? AND created_at >= ? AND created_at <= ?
         AND (?5 IS NULL OR match_id IS NULL OR match_id <> ?5)
       ORDER BY created_at DESC, CASE phase WHEN 'now' THEN 0 ELSE 1 END LIMIT 1`,
    )
    .bind(userId, gameId, nowIso(nowMs - 30 * 60000), nowIso(nowMs + 60000), excludeMatchId)
    .first();
}

// A saved game with no Coming in, not left blank on purpose, takes the
// carry-over at its Played time (e.g. after the Played time is edited).
// Returns true when one was added.
export async function fillComingIn(db, userId, gameId, matchId) {
  const m = await db
    .prepare(
      `SELECT m.played_at FROM matches m JOIN user_settings u ON u.user_id = m.user_id
       WHERE m.id = ? AND m.user_id = ? AND m.game_id = ? AND m.coming_in_skipped = 0 AND u.track_checkins = 1
         AND NOT EXISTS (SELECT 1 FROM checkins x WHERE x.match_id = m.id AND x.phase = 'coming_in')`,
    )
    .bind(matchId, userId, gameId)
    .first();
  if (!m) return false;
  const c = await carriedCheckin(db, userId, gameId, Date.parse(m.played_at), matchId);
  if (!c) return false;
  await db
    .prepare(
      `INSERT INTO checkins (id, user_id, match_id, game_id, phase, valence, arousal, created_at)
       VALUES (?, ?, ?, ?, 'coming_in', ?, ?, ?)`,
    )
    .bind(ulid(), userId, matchId, gameId, c.valence, c.arousal, m.played_at)
    .run();
  return true;
}

// Queue and format of the last logged game, kept for the next one.
export async function lastLogged(db, userId, gameId) {
  return db
    .prepare(`SELECT o.competitive, o.format_id, o.mode_id, o.stack_size FROM ${MATCH_FROM} WHERE m.user_id = ? AND m.game_id = ? AND m.source = 'app' ORDER BY m.created_at DESC LIMIT 1`)
    .bind(userId, gameId)
    .first();
}
