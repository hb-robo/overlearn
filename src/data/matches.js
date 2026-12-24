// Matches ("games" in the UI) and everything hanging off them.
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { mapMatches, partialMembers, refMatches } from "./ref.js";
import { cueMap } from "../lib/refs.js";
import { scopeJson, scopeStmts, withScopes } from "./cue-scope.js";
import { replaySchedule } from "./schedule.js";
import { newCue } from "./cues.js";
import { newGoal, rescheduleGoals } from "./goals.js";
import { goalScopeText } from "./goal-scope.js";

const PAGE = 50;

// Open gap = a game that owes a cue a grade and still has none (imported
// before the cue was graded there, or reached by a widened cue scope).
const OPEN_GAPS = `(SELECT COUNT(*) FROM cue_grade_gaps g WHERE g.match_id = m.id
  AND NOT EXISTS (SELECT 1 FROM cue_grades c WHERE c.cue_id = g.cue_id AND c.match_id = g.match_id))`;

// Reviews are expected of Competitive games (and Stadium, or a queue not
// logged) but optional for Quick Play (Hayden): an unreviewed Quick Play
// game never counts as owing a review, a cue grade or a replay deadline.
const REVIEW_EXPECTED = "COALESCE(m.competitive, 1) = 1";
export const reviewExpected = (m) => m.competitive !== 0;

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
  const sql = `SELECT m.id, m.played_at, m.reviewed_at, m.source, m.map_id, m.mode_id, m.format_id,
      m.competitive, m.stack_size, m.replay_code, ${OPEN_GAPS} AS open_gaps,
      (SELECT COUNT(*) FROM cues WHERE made_in_match_id = m.id) + (SELECT COUNT(*) FROM goals WHERE made_in_match_id = m.id) + (SELECT COUNT(*) FROM cue_revisions WHERE match_id = m.id) AS has_lesson
    FROM ow_match_log m
    WHERE m.user_id = ? AND m.game_id = ? AND ${where} ${before ? "AND m.played_at < ?" : ""}
    ORDER BY m.played_at DESC LIMIT ${PAGE + 1}`;
  const args = [userId, gameId, ...(filter === "optional" && liveSince ? [liveSince] : []), ...(before ? [before] : [])];
  const { results } = await db.prepare(sql).bind(...args).all();
  const rows = results.slice(0, PAGE);
  if (rows.length) {
    const marks = rows.map(() => "?").join(",");
    const { results: heroes } = await db
      .prepare(
        `SELECT mh.match_id, mh.hero_id, gr.correct, gr.total, g.target_pct,
           (SELECT json_group_array(part_id) FROM (SELECT hp.part_id FROM match_hero_parts hp JOIN ow_part_order p ON p.id = hp.part_id
              WHERE hp.match_hero_id = mh.id ORDER BY p.ordinal)) AS parts
         FROM match_heroes mh
         LEFT JOIN goal_counts gr ON gr.pick_id = mh.id AND gr.kind = 'focus'
         LEFT JOIN goals g ON g.id = mh.goal_id
         WHERE mh.match_id IN (${marks}) ORDER BY mh.ordinal`,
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
  const { results: ms } = await db.prepare(`SELECT * FROM ow_match_log WHERE user_id = ? AND id IN (${marks})`).bind(userId, ...ids).all();
  if (!ms.length) return [];
  const own = ms.map((m) => m.id);
  const ownMarks = own.map(() => "?").join(",");
  const [heroes, parts, others, grades, gaps, lessons, places] = await db.batch([
    db
      .prepare(
        `SELECT mh.*, hz.name AS hero_name, gr.id AS result_id, gr.correct, gr.total, gr.note, g.title AS goal_title, g.target_pct
         FROM match_heroes mh JOIN heroes hz ON hz.id = mh.hero_id
         LEFT JOIN goal_counts gr ON gr.pick_id = mh.id AND gr.kind = 'focus'
         LEFT JOIN goals g ON g.id = mh.goal_id
         WHERE mh.match_id IN (${ownMarks}) ORDER BY mh.ordinal`,
      )
      .bind(...own),
    db
      .prepare(
        `SELECT hp.match_hero_id, hp.part_id FROM match_hero_parts hp
         JOIN match_heroes mh ON mh.id = hp.match_hero_id JOIN ow_part_order p ON p.id = hp.part_id
         WHERE mh.match_id IN (${ownMarks}) ORDER BY p.ordinal`,
      )
      .bind(...own),
    db.prepare(`SELECT * FROM match_others WHERE match_id IN (${ownMarks}) ORDER BY side, created_at`).bind(...own),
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
const PATCH_AT = "(SELECT id FROM game_patches WHERE game_id = ?1 AND released_at <= ?2 ORDER BY released_at DESC LIMIT 1)";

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
             patch_id = (SELECT id FROM game_patches WHERE game_id = ?6 AND released_at <= ?7 ORDER BY released_at DESC LIMIT 1)
           WHERE match_id = ?1 AND match_id IN (SELECT id FROM matches WHERE user_id = ?8)`,
        )
        .bind(id, match.mode_id, match.format_id, match.competitive, match.stack_size, gameId, match.played_at, userId),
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
           VALUES (?3, ?5, ?6, ?7, ?8, ${PATCH_AT})`,
        )
        .bind(gameId, match.played_at, matchId, userId, match.mode_id, match.format_id, match.competitive, match.stack_size),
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

async function gradedCueIds(db, matchId) {
  const { results } = await db.prepare("SELECT cue_id FROM cue_grades WHERE match_id = ?").bind(matchId).all();
  return results.map((r) => r.cue_id);
}

// Cues that apply to a match: scope matches (me = heroes played, ally /
// enemy = logged others, map, part = any part a logged hero played) and
// the cue is learning or due by the time the game was played. Suggested
// and archived cues never surface.
export async function surfacedCues(db, ref, m) {
  return surfaceFrom(ref, await cueCandidates(db, m.user_id, m.game_id), m);
}

// Every non-library cue a user has in a game: the pool surfacedCues filters.
// reviewQueue loads it once and filters per match.
async function cueCandidates(db, userId, gameId) {
  const { results } = await db
    .prepare(`SELECT c.*, ${scopeJson("c")}, p.kind AS origin FROM cues c LEFT JOIN item_provenance p ON p.cue_id = c.id
      WHERE c.user_id = ? AND c.game_id = ? AND c.archived_at IS NULL AND c.state != 'library' ORDER BY c.created_at`)
    .bind(userId, gameId)
    .all();
  return withScopes(results);
}

function surfaceFrom(ref, cues, m) {
  // A cue this game's review wrote isn't graded on the game it came from.
  const made = new Set((m.lessons ?? []).filter((l) => l.kind === "new").map((l) => l.cue_id));
  return cues.filter((c) => !made.has(c.id) && (c.state === "learning" || !c.due_at || c.due_at <= m.played_at) && scopeMatches(ref, c, m));
}

// Does a cue's scope (me / ally / enemy / map / part) fit a match? m needs
// heroes (with parts), others, map_id and played_at. full: hero groups
// count only their always-on members (see refMatches).
const sides = (m) => ({
  me: m.heroes.map((h) => h.hero_id),
  ally: m.others.filter((o) => o.side === "ally").map((o) => o.hero_id),
  enemy: m.others.filter((o) => o.side === "enemy").map((o) => o.hero_id),
});
// Did a part (section, sub-map, point, side or OT) come up in the match? A hero
// who played "Some of game" has the parts picked. A hero on for the full game
// has none saved and covers every place the match visited (Places played), and
// on a map with sides both sides in Competitive. A match with no Places played
// can't say which places came up, so a cue scoped to one can't come up there.
function partCame(ref, m, partId) {
  if (m.heroes.some((h) => (h.parts ?? []).includes(partId)) || m.others.some((o) => o.part_id === partId)) return true;
  if (!m.heroes.some((h) => !(h.parts ?? []).length)) return false;
  const p = ref.byId.get(partId);
  if (!p) return false;
  if (p.situation) return p.kind === "side" && m.competitive === 1 && ref.partsFor(m.map_id).some((x) => x.situation);
  return (m.places ?? []).includes(partId);
}

function scopeMatches(ref, c, m, opts = {}) {
  const s = sides(m);
  return (
    refMatches(ref, c.scope.me, s.me, m.played_at, opts) &&
    refMatches(ref, c.scope.ally, s.ally, m.played_at, opts) &&
    refMatches(ref, c.scope.enemy, s.enemy, m.played_at, opts) &&
    mapMatches(ref, cueMap(c), m.map_id) &&
    (!c.part_id || partCame(ref, m, c.part_id))
  );
}

// A cue that fits a match only through partial group members (Kiriko in
// Speed supports): the moment may never have happened, so "Didn't come
// up" there says nothing about the cue. Returns those members, or [] when
// the cue fits in full (or not at all).
export function partialOnly(ref, c, m) {
  if (!scopeMatches(ref, c, m) || scopeMatches(ref, c, m, { full: true })) return [];
  const s = sides(m);
  return ["me", "ally", "enemy"].flatMap((k) =>
    refMatches(ref, c.scope[k], s[k], m.played_at, { full: true }) ? [] : partialMembers(ref, c.scope[k], s[k], m.played_at),
  );
}

// Matches whose replay can still be watched: they have a code and no
// replay-wiping patch has come out since (an expected one doesn't count
// until its date passes) or the TTL hasn't run out,
// with their heroes, parts and others loaded.
async function liveReplayMatches(db, game, userId) {
  const live =
    game.replay_policy === "ttl_days"
      ? `AND m.played_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${Number(game.replay_ttl_days) || 0} days')`
      : game.replay_policy === "patch_wipe"
        ? "AND NOT EXISTS (SELECT 1 FROM game_patches p WHERE p.game_id = m.game_id AND p.wipes_replays = 1 AND p.released_at > m.played_at AND p.released_at <= strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))"
        : "AND 0";
  const { results: ms } = await db
    .prepare(`SELECT m.id, m.user_id, m.game_id, m.map_id, m.played_at, m.competitive FROM ow_match_log m WHERE m.user_id = ? AND m.game_id = ? AND m.replay_code IS NOT NULL ${live}`)
    .bind(userId, game.id)
    .all();
  return withScopeBits(db, ms);
}

// Load what scopeMatches needs (heroes with parts, others) onto matches.
async function withScopeBits(db, ms) {
  if (!ms.length) return ms;
  const marks = ms.map(() => "?").join(",");
  const ids = ms.map((m) => m.id);
  const [heroes, parts, others, places] = await db.batch([
    db.prepare(`SELECT id, match_id, hero_id FROM match_heroes WHERE match_id IN (${marks})`).bind(...ids),
    db.prepare(`SELECT hp.match_hero_id, hp.part_id FROM match_hero_parts hp JOIN match_heroes mh ON mh.id = hp.match_hero_id WHERE mh.match_id IN (${marks})`).bind(...ids),
    db.prepare(`SELECT match_id, side, hero_id, part_id FROM match_others WHERE match_id IN (${marks})`).bind(...ids),
    db.prepare(`SELECT match_id, part_id FROM ow_match_parts WHERE match_id IN (${marks})`).bind(...ids),
  ]);
  for (const m of ms) {
    m.places = places.results.filter((r) => r.match_id === m.id).map((r) => r.part_id);
    m.heroes = heroes.results.filter((h) => h.match_id === m.id);
    for (const h of m.heroes) h.parts = parts.results.filter((p) => p.match_hero_id === h.id).map((p) => p.part_id);
    m.others = others.results.filter((o) => o.match_id === m.id);
  }
  return ms;
}

// After a cue's scope changes: games with a live replay that fit the new
// scope but not the old one, and have no grade for it, now owe one.
export async function owedAfterWidening(db, ref, game, before, after) {
  const ms = await liveReplayMatches(db, game, after.user_id);
  const owe = ms.filter((m) => reviewExpected(m) && scopeMatches(ref, after, m) && !scopeMatches(ref, before, m));
  if (!owe.length) return 0;
  const status = after.state === "learning" ? "learning" : "scheduled";
  const res = await db.batch(
    owe.map((m) =>
      db
        .prepare(
          `INSERT INTO cue_grade_gaps (cue_id, match_id, old_status, reason)
           SELECT ?1, ?2, ?3, 'widened' WHERE NOT EXISTS (SELECT 1 FROM cue_grades WHERE cue_id = ?1 AND match_id = ?2)
           ON CONFLICT (cue_id, match_id) DO NOTHING`,
        )
        .bind(after.id, m.id, status),
    ),
  );
  return res.reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
}

// Goal-split hints: the last few notes on this goal from other games.
export async function recentGoalNotes(db, goalId, matchId, limit = 5) {
  const { results } = await db
    .prepare(
      `SELECT gr.note, m.played_at, m.id AS match_id FROM goal_counts gr
       JOIN match_picks mh ON mh.id = gr.pick_id JOIN matches m ON m.id = mh.match_id
       WHERE gr.kind = 'focus' AND gr.goal_id = ? AND m.id != ? ORDER BY m.played_at DESC LIMIT ?`,
    )
    .bind(goalId, matchId, limit)
    .all();
  return results;
}

// Narrow-cue check: in how many graded games (other than this one) the
// cue's situation came up. Ungraded games don't count, and neither does a
// "Didn't come up" from a game the cue fit only through partial group
// members (pass ref and the cue rows to check that).
export async function cueRates(db, cueIds, matchId, { ref = null, cues = [] } = {}) {
  if (!cueIds.length) return {};
  // The ids go in as one JSON array: a heavy player can have 100+ cues in scope.
  const { results } = await db
    .prepare(
      `SELECT cue_id, COUNT(*) AS shown, SUM(grade != 'not_seen') AS came_up FROM cue_grades
       WHERE cue_id IN (SELECT value FROM json_each(?1)) AND match_id != ?2 GROUP BY cue_id`,
    )
    .bind(JSON.stringify(cueIds), matchId)
    .all();
  const out = Object.fromEntries(results.map((r) => [r.cue_id, { shown: r.shown, cameUp: r.came_up ?? 0 }]));
  const hasPartial = (id) => ref?.members.some((x) => x.group_id === id && x.only_when);
  const touchy = cues.filter((c) => cueIds.includes(c.id) && out[c.id] && [c.scope.me, c.scope.ally, c.scope.enemy].some((l) => l.some(hasPartial)));
  if (!touchy.length) return out;
  const { results: unseen } = await db
    .prepare(
      `SELECT g.cue_id, m.id, m.map_id, m.played_at FROM cue_grades g JOIN ow_match_log m ON m.id = g.match_id
       WHERE g.grade = 'not_seen' AND g.cue_id IN (SELECT value FROM json_each(?1)) AND g.match_id != ?2`,
    )
    .bind(JSON.stringify(touchy.map((c) => c.id)), matchId)
    .all();
  const ms = new Map(unseen.map((u) => [u.id, { id: u.id, map_id: u.map_id, played_at: u.played_at }]));
  await withScopeBits(db, [...ms.values()]);
  for (const u of unseen) {
    const c = touchy.find((x) => x.id === u.cue_id);
    if (partialOnly(ref, c, ms.get(u.id)).length) out[c.id].shown -= 1;
  }
  return out;
}

// What still stops a match from counting as reviewed.
export function reviewGaps(m, surfaced, grades, lesson, checks = []) {
  const missing = [];
  for (const h of m.heroes) {
    if (h.goal_id && !(h.total > 0)) missing.push(`goal counts for ${h.hero_name ?? "a hero"}`);
  }
  // A spot check is answered by a count or by "Didn't come up".
  if (checks.some((k) => !k.answered)) missing.push("the spot check");
  const graded = new Set(Object.keys(grades).filter((k) => grades[k]));
  const owed = surfaced.filter((c) => !graded.has(c.id));
  if (owed.length) missing.push(`${owed.length} cue${owed.length === 1 ? "" : "s"} ungraded`);
  if (!lesson) missing.push("a lesson, or tick Nothing new this game");
  return missing;
}

// Save a self VOD review in one batch: replay code, goal counts, cue grades,
// a lesson to add (a new cue, a sharpened one, or a hero goal; a review
// can add several, one save at a time) and reviewed_at. Then replay the schedule of every cue whose grades changed.
//   goals:   [{ pick_id, goal_id, correct, total, note }]
//   grades:  { cueId: grade | "" }
//   lesson:  { kind: "new", cue: {...new cue fields} }
//                 | { kind: "sharpen", cue_id, then_text, scope?: { if_text, part_id, scope: { me, ally, enemy, map } } }
//                 | { kind: "goal", goal: { scope_ref, title, status } }
//                 | { kind: "keep" }
export async function saveReview(db, { m, replay_code, goals = [], grades = {}, lesson = { kind: "keep" }, reviewed, noLesson = false, checks = [] }) {
  const existing = new Map(m.grades.map((g) => [g.cue_id, g.grade]));
  const now = nowIso();
  const stmts = [];
  const touched = new Set();
  if (replay_code !== undefined) {
    stmts.push(db.prepare("UPDATE matches SET replay_code = ? WHERE id = ? AND user_id = ?").bind(replay_code, m.id, m.user_id));
  }
  for (const g of goals) {
    stmts.push(db.prepare("UPDATE match_picks SET goal_id = ? WHERE id = ? AND match_id = ? AND match_id IN (SELECT id FROM matches WHERE user_id = ?)").bind(g.goal_id, g.pick_id, m.id, m.user_id));
    if (g.goal_id && g.total != null) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO goal_counts (id, match_id, pick_id, goal_id, kind, correct, total, note) VALUES (?, ?, ?, ?, 'focus', ?, ?, ?)
             ON CONFLICT (pick_id) WHERE kind = 'focus' DO UPDATE SET goal_id = excluded.goal_id, correct = excluded.correct,
               total = excluded.total, note = excluded.note`,
          )
          .bind(ulid(), m.id, g.pick_id, g.goal_id, g.correct, g.total, g.note),
      );
    } else {
      stmts.push(db.prepare("DELETE FROM goal_counts WHERE kind = 'focus' AND pick_id = ? AND match_id = ?").bind(g.pick_id, m.id));
    }
  }
  // Spot checks on done goals, one per hero it was asked about: a count
  // (total 0 = didn't come up for that hero), or nothing yet. A check from
  // before heroes were recorded has hero_id null.
  for (const k of checks) {
    stmts.push(db.prepare("DELETE FROM goal_counts WHERE kind = 'check' AND match_id = ? AND goal_id = ? AND entity_id IS ?").bind(m.id, k.goal_id, k.hero_id ?? null));
    if (k.answered) {
      stmts.push(
        db
          .prepare("INSERT INTO goal_counts (id, match_id, entity_id, goal_id, kind, correct, total) VALUES (?, ?, ?, ?, 'check', ?, ?)")
          .bind(ulid(), m.id, k.hero_id ?? null, k.goal_id, k.correct, k.total),
      );
    }
  }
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
  let lessonCueId = null;
  if (lesson?.kind === "new") {
    const c = lesson.cue;
    const made = newCue(db, { userId: m.user_id, gameId: m.game_id, if_text: c.if_text, then_text: c.then_text, part_id: c.part_id, scope: c.scope, madeInMatchId: m.id });
    lessonCueId = made.id;
    stmts.push(...made.stmts);
  } else if (lesson?.kind === "sharpen") {
    // Keep the old wording as a revision, then rewrite the cue. A cue made
    // in this game has no earlier wording, and one already rewritten here
    // keeps its first revision.
    stmts.push(
      db
        .prepare(
          `INSERT INTO cue_revisions (id, match_id, cue_id, before_if, before_then)
           SELECT ?1, ?2, c.id, c.if_text, c.then_text FROM cues c WHERE c.id = ?3 AND c.made_in_match_id IS NOT ?2
           ON CONFLICT (match_id, cue_id) DO NOTHING`,
        )
        .bind(ulid(), m.id, lesson.cue_id),
      db.prepare("UPDATE cues SET then_text = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(lesson.then_text, now, lesson.cue_id, m.user_id),
    );
    // A sharpened If replaces the scope too (the old one stays on the lesson).
    const sc = lesson.scope;
    if (sc) {
      stmts.push(
        db
          .prepare("UPDATE cues SET if_text = ? WHERE id = ? AND user_id = ?")
          .bind(sc.if_text, lesson.cue_id, m.user_id),
        ...scopeStmts(db, lesson.cue_id, sc.scope, sc.part_id),
      );
    }
  } else if (lesson?.kind === "goal") {
    // A hero-only lesson becomes a hero goal at the back of the queue.
    const g = lesson.goal;
    const made = await newGoal(db, { userId: m.user_id, gameId: m.game_id, scope: g.scope_ref, title: g.title, madeInMatchId: m.id }, { queue: g.queue });
    stmts.push(...made.stmts);
  }
  stmts.push(
    db
      .prepare("UPDATE matches SET reviewed_at = ?, no_lesson = ?, updated_at = ? WHERE id = ? AND user_id = ?")
      .bind(reviewed ? (m.reviewed_at ?? now) : null, noLesson ? 1 : 0, now, m.id, m.user_id),
  );
  await db.batch(stmts);
  await reschedule(db, m.user_id, [...touched]);
  await rescheduleGoals(db, checks.map((k) => k.goal_id));
  return lessonCueId;
}

// Replays each cue's whole grade history. Two reads for all the cues (their
// states, then their grades, as IN lists) and one batch of updates, however
// many cues were graded. IN lists are chunked: D1 allows 100 bound parameters.
async function reschedule(db, userId, cueIds) {
  const ids = [...new Set(cueIds)];
  if (!ids.length) return;
  const states = new Map();
  const grades = new Map();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const marks = chunk.map(() => "?").join(",");
    const [cues, graded] = await db.batch([
      db.prepare(`SELECT id, state FROM cues WHERE id IN (${marks})`).bind(...chunk),
      db.prepare(`SELECT cue_id, grade, graded_at FROM cue_grades WHERE cue_id IN (${marks})`).bind(...chunk),
    ]);
    for (const c of cues.results) states.set(c.id, c.state);
    for (const g of graded.results) grades.set(g.cue_id, [...(grades.get(g.cue_id) ?? []), g]);
  }
  const stmts = [];
  for (const cueId of ids) {
    if (!states.has(cueId)) continue;
    const s = replaySchedule(grades.get(cueId) ?? [], states.get(cueId));
    stmts.push(
      db
        .prepare("UPDATE cues SET interval_days = ?, ease = ?, automatic_streak = ?, due_at = ?, state = ?, updated_at = ? WHERE id = ? AND user_id = ?")
        .bind(s.interval_days, s.ease, s.automatic_streak, s.due_at, s.state, nowIso(), cueId, userId),
    );
  }
  if (stmts.length) await db.batch(stmts);
}

// Recent games for the check-in form's "which game" select.
export async function recentMatches(db, userId, gameId, limit = 20) {
  const { results } = await db
    .prepare("SELECT id, played_at, map_id FROM ow_match_log WHERE user_id = ? AND game_id = ? ORDER BY played_at DESC LIMIT ?")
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
    .prepare("SELECT competitive, format_id, mode_id, stack_size FROM ow_match_log WHERE user_id = ? AND game_id = ? AND source = 'app' ORDER BY created_at DESC LIMIT 1")
    .bind(userId, gameId)
    .first();
}

// Unreviewed games logged in the app, newest first, with what each review
// still needs. Imported games stay out (they're reviewed in the games list).
export async function reviewQueue(db, ref, userId, gameId, limit = 12) {
  // COUNT(*) OVER () is computed before LIMIT, so each row carries the full total.
  const { results } = await db
    .prepare(`SELECT m.id, COUNT(*) OVER () AS total FROM ow_match_log m WHERE m.user_id = ? AND m.game_id = ? AND ${FILTERS.to_review} ORDER BY m.played_at DESC LIMIT ?`)
    .bind(userId, gameId, limit)
    .all();
  if (!results.length) return { items: [], total: 0 };
  // Three round trips whatever the queue length: the games (one lookup + one
  // batch), then the user's cues once, filtered per game in JS.
  const [matches, cues] = await Promise.all([getMatches(db, userId, results.map((r) => r.id)), cueCandidates(db, userId, gameId)]);
  const items = matches.map((m) => {
    const surfaced = surfaceFrom(ref, cues, m);
    const graded = new Set(m.grades.map((g) => g.cue_id));
    return {
      m,
      goalsDone: m.heroes.every((h) => !h.goal_id || h.total > 0),
      cuesDone: surfaced.every((c) => graded.has(c.id)) && m.gaps.every((g) => g.closed),
      lessonDone: m.lessons.length > 0,
    };
  });
  return { items, total: results[0].total };
}

// The oldest game still owing a review: where the review banner sends you.
export async function oldestToReviewId(db, userId, gameId) {
  const row = await db.prepare(`SELECT m.id FROM ow_match_log m WHERE m.user_id = ? AND m.game_id = ? AND ${FILTERS.to_review} ORDER BY m.played_at ASC LIMIT 1`).bind(userId, gameId).first();
  return row?.id ?? null;
}

// How far along an active goal is: its pooled rate over the last few counted
// games (preQueue / goalsForPicking add correct and total) against its
// target. Uncounted goals come last; ties keep queue order.
export const goalProgress = (g) => (g.total > 0 ? g.correct / g.total / ((g.target_pct || 100) / 100) : -1);

// One ranked list of goals per hero (Hayden, 2026-12-12). A goal fits a hero
// when any of its picks does (no picks = any hero). Order: (1) coach-assigned
// goals; (2) pinned goals (Make focus); (3) everything else. Inside each of
// those the player's one ordering (goals.position) decides; it starts out
// widest scope first (Any hero, group, hero) and the player can rearrange it.
// The first is the focus; a game counts toward it only. Done and archived
// goals don't rank. A partial group member (Kiriko in Speed supports) isn't
// in the group for a whole game, so a group goal never fits it.
const KIND_RANK = { all: 0, group: 1, hero: 2 };
export const goalTier = (g) => (g.origin === "coach" ? 0 : g.pinned_at ? 1 : 2);
export const isLive = (g) => g.status === "live" && !g.archived_at;
export function compareGoals(a, b) {
  const ta = goalTier(a), tb = goalTier(b);
  if (ta !== tb) return ta - tb;
  // Goals without a position (not placed yet) come after placed ones, widest
  // scope first, then oldest.
  const pa = a.position ?? 1e9, pb = b.position ?? 1e9;
  if (pa !== pb) return pa - pb;
  return (KIND_RANK[a.scope_kind] ?? 2) - (KIND_RANK[b.scope_kind] ?? 2) || String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id));
}
export function rankGoals(goals, ref, heroId, at) {
  const fits = (g) => g.scope_kind === "all" || !g.scope_ref || refMatches(ref, g.scope_ref, [heroId], at, { full: true });
  return goals.filter((g) => g.status !== "done" && g.status !== "library" && !g.archived_at && fits(g)).sort(compareGoals);
}
export const pickGoal = (goals, ref, heroId, at) => rankGoals(goals, ref, heroId, at)[0] ?? null;

