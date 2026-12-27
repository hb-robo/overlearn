// Reviewing a game: which cues came up, grading them, saving the review.
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { mapMatches, partialMembers, refMatches } from "./ref.js";
import { cueMap } from "../lib/refs.js";
import { scopeJson, scopeStmts, withScopes } from "./scope.js";
import { replaySchedule } from "./schedule.js";
import { newCue } from "./cues.js";
import { newGoal } from "./goals.js";
import { rescheduleGoals } from "./goal-checks.js";
import { MAP_ID, MATCH_FROM, ME, othersStmt, PICK_PARTS } from "./match-sql.js";

export const reviewExpected = (m) => m.competitive !== 0;

export async function gradedCueIds(db, matchId) {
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
export async function cueCandidates(db, userId, gameId) {
  const { results } = await db
    .prepare(`SELECT c.*, ${scopeJson("c")}, p.kind AS origin FROM cues c LEFT JOIN item_provenance p ON p.cue_id = c.id
      WHERE c.user_id = ? AND c.game_id = ? AND c.archived_at IS NULL AND c.state != 'library' ORDER BY c.created_at`)
    .bind(userId, gameId)
    .all();
  return withScopes(results);
}

export function surfaceFrom(ref, cues, m) {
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
        ? "AND NOT EXISTS (SELECT 1 FROM ow_game_patches p WHERE p.wipes_replays = 1 AND p.released_at > m.played_at AND p.released_at <= strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))"
        : "AND 0";
  const { results: ms } = await db
    .prepare(`SELECT m.id, m.user_id, m.game_id, ${MAP_ID} AS map_id, m.played_at, o.competitive FROM ${MATCH_FROM} WHERE m.user_id = ? AND m.game_id = ? AND m.replay_code IS NOT NULL ${live}`)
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
    db.prepare(`SELECT id, match_id, entity_id AS hero_id FROM match_picks WHERE slot = 'me' AND match_id IN (${marks})`).bind(...ids),
    db.prepare(`SELECT hp.pick_id AS match_hero_id, hp.part_id FROM (${PICK_PARTS}) hp JOIN match_picks mh ON mh.id = hp.pick_id WHERE ${ME} AND mh.match_id IN (${marks})`).bind(...ids),
    othersStmt(db, ids),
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
      `SELECT g.cue_id, m.id, ${MAP_ID} AS map_id, m.played_at FROM cue_grades g JOIN matches m ON m.id = g.match_id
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
export async function reschedule(db, userId, cueIds) {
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
