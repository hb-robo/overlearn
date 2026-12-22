// The Progress tab (profile): growth in the process, never results.
// Ground rules (Hayden, 2026-12-07):
// - Win/loss never appears here; neither do check-ins or mood, so stats
//   never sit beside a self-report.
// - Every number carries how many games it rests on, and below MIN_GAMES
//   the page says so instead of guessing.
// SQL loads the raw rows; the pure functions below do the math so tests can
// feed them plain arrays.
import { GOAL_GAMES } from "./goals.js";
import { goalScopeSql, withGoalScopes } from "./goal-scope.js";
import { replaySchedule } from "./schedule.js";
import { localDay } from "../lib/time.js";
import { scopeJson, withScopes } from "./cue-scope.js";

export const MIN_GAMES = 5;
// A goal is completed when its last GOAL_WINDOW counted games pool at or
// above target and span GOAL_DAYS separate play days (Hayden, 2026-12-07;
// mirrors the cue rule of Automatic on 3 separate days).
export const GOAL_WINDOW = 10;
export const GOAL_DAYS = 3;
// The pace line is fit over this many recent games; an estimate past
// PACE_HORIZON games isn't worth showing.
export const PACE_GAMES = 20;
export const PACE_HORIZON = 40;
export const MIN_LEARNED = 3;

export const PERIODS = [
  ["20", "Last 20 games"],
  ["30d", "Last 30 days"],
  ["all", "All time"],
];

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Everything the tab needs for one player and game, all time; the page
// narrows it to a period and a hero or group with narrow().
export async function loadProgress(db, userId, gameId) {
  const [matches, heroes, enemies, grades, cues, goals, results, ranks] = await db.batch([
    db.prepare("SELECT id, played_at, reviewed_at, competitive, stack_size, map_id FROM matches WHERE user_id = ? AND game_id = ? ORDER BY played_at").bind(userId, gameId),
    db.prepare("SELECT mh.match_id, mh.hero_id FROM match_heroes mh JOIN matches m ON m.id = mh.match_id WHERE m.user_id = ? AND m.game_id = ?").bind(userId, gameId),
    db.prepare("SELECT o.match_id, o.hero_id FROM match_others o JOIN matches m ON m.id = o.match_id WHERE m.user_id = ? AND m.game_id = ? AND o.side = 'enemy'").bind(userId, gameId),
    db
      .prepare(
        `SELECT g.cue_id, g.grade, g.graded_at, g.match_id, m.played_at FROM cue_grades g
         JOIN cues c ON c.id = g.cue_id JOIN matches m ON m.id = g.match_id
         WHERE c.user_id = ? AND c.game_id = ? ORDER BY m.played_at, g.graded_at`,
      )
      .bind(userId, gameId),
    db.prepare(`SELECT c.*, ${scopeJson("c")} FROM cues c WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND state != 'library' ORDER BY created_at`).bind(userId, gameId),
    db.prepare(`SELECT g.*, ${goalScopeSql("g")}, p.kind AS origin FROM goals g LEFT JOIN item_provenance p ON p.goal_id = g.id WHERE g.user_id = ? AND g.game_id = ? AND g.archived_at IS NULL AND g.status IN ('active', 'queued') ORDER BY g.position IS NULL, g.position, g.created_at`).bind(userId, gameId),
    db
      .prepare(
        `SELECT r.goal_id, r.correct, r.total, m.id AS match_id, m.played_at, mh.hero_id FROM ${GOAL_GAMES} r
         JOIN goals g ON g.id = r.goal_id JOIN match_heroes mh ON mh.id = r.match_hero_id JOIN matches m ON m.id = mh.match_id
         WHERE g.user_id = ? AND g.game_id = ? AND g.archived_at IS NULL AND g.status IN ('active', 'queued') AND r.total > 0
         ORDER BY m.played_at`,
      )
      .bind(userId, gameId),
    db.prepare("SELECT queue, rank_tier, rank_division, taken_at FROM rank_snapshots WHERE user_id = ? AND game_id = ? ORDER BY taken_at").bind(userId, gameId),
  ]);
  return {
    matches: matches.results, heroes: heroes.results, enemies: enemies.results, grades: grades.results, cues: withScopes(cues.results),
    goals: withGoalScopes(goals.results), results: results.results, ranks: ranks.results,
  };
}

// Narrow to a hero or hero group (games where the player was on it; a
// goal's counts only from those heroes) and a period. "Last 20 games"
// means the last 20 on that hero or group. Cue learned dates still come
// from every grade: a cue is learned or not, whatever was played.
//   fits(scopeRef, heroIds, at): src/data/ref.js refMatches bound to ref.
export function narrow(data, { scope = "", period = "20", fits, nowMs = Date.now() }) {
  const heroesOf = new Map();
  for (const h of data.heroes) {
    if (!heroesOf.has(h.match_id)) heroesOf.set(h.match_id, []);
    heroesOf.get(h.match_id).push(h.hero_id);
  }
  const matches = scope ? data.matches.filter((m) => fits(scope, heroesOf.get(m.id) ?? [], m.played_at)) : data.matches;
  const keep = new Set(matches.map((m) => m.id));
  const since =
    period === "all" ? "" : period === "30d" ? new Date(nowMs - 30 * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z") : (matches.at(-20)?.played_at ?? "");
  const results = scope ? data.results.filter((r) => fits(scope, [r.hero_id], r.played_at)) : data.results;
  const shownGrades = scope ? data.grades.filter((g) => keep.has(g.match_id)) : data.grades;
  return {
    since,
    heroesOf,
    matches: matches.filter((m) => m.played_at >= since),
    shownGrades,
    results,
    goals: scope ? data.goals.filter((g) => results.some((r) => r.goal_id === g.id)) : data.goals,
  };
}

// ---- Cues ----

// When a cue last became learned, replaying its grades the way the
// scheduler does; null if it isn't learned now.
export function learnedAt(grades) {
  let at = null;
  let prev = "learning";
  for (let i = 0; i < grades.length; i++) {
    const s = replaySchedule(grades.slice(0, i + 1)).state;
    if (s === "learned" && prev !== "learned") at = grades[i].played_at ?? grades[i].graded_at;
    prev = s;
  }
  return prev === "learned" ? at : null;
}

const byCue = (grades) => {
  const out = new Map();
  for (const g of grades) {
    if (!out.has(g.cue_id)) out.set(g.cue_id, []);
    out.get(g.cue_id).push(g);
  }
  return out;
};

const SEEN = ["missed", "late", "applied", "automatic"];

// The cue's most specific slot: what the player has to notice to know the
// cue applies.
export function cueScopeKind(c) {
  if (c.scope.enemy.length) return "enemy";
  if (c.scope.ally.length) return "ally";
  if (c.part_id || c.scope.map.length) return "map";
  if (c.scope.me.length) return "me";
  return "any";
}
export const SCOPE_KINDS = [
  ["me", "Your hero"],
  ["map", "Map or side"],
  ["ally", "An ally"],
  ["enemy", "An enemy"],
  ["any", "Any game"],
];

// Grade mix across the period: games in order, cut into at most `bars`
// groups, each the share of Missed/Late/Applied/Automatic grades.
export function gradeMix(grades, since, bars = 10) {
  const seen = grades.filter((g) => g.played_at >= since && SEEN.includes(g.grade));
  const games = [...new Set(seen.map((g) => g.match_id))];
  if (!games.length) return { games: 0, groups: [] };
  const size = Math.ceil(games.length / bars);
  const groupOf = new Map(games.map((id, i) => [id, Math.floor(i / size)]));
  const groups = [];
  for (const g of seen) {
    const i = groupOf.get(g.match_id);
    groups[i] ??= { from: g.played_at, to: g.played_at, games: new Set(), missed: 0, late: 0, applied: 0, automatic: 0 };
    const b = groups[i];
    b.games.add(g.match_id);
    b.to = g.played_at;
    b[g.grade] += 1;
  }
  return { games: games.length, groups: groups.map((b) => ({ ...b, games: b.games.size, n: b.missed + b.late + b.applied + b.automatic })) };
}

// Per cue: its learned date, recent grades (oldest first) and the games it
// took to learn. The ladder table and time to automatic both read this.
// shown: the grades to list (narrowed to a hero or group); learned dates
// use every grade.
export function cueLadder(cues, grades, shown = grades) {
  const per = byCue(grades);
  const perShown = shown === grades ? per : byCue(shown);
  return cues.map((c) => {
    const gs = per.get(c.id) ?? [];
    const vis = (perShown.get(c.id) ?? []).filter((g) => SEEN.includes(g.grade));
    const seen = gs.filter((g) => SEEN.includes(g.grade));
    const at = c.state === "learned" ? learnedAt(gs) : null;
    const gamesToLearn = at ? seen.filter((g) => (g.played_at ?? g.graded_at) <= at).length : null;
    // Imported cues can be newer than their first grade: start at whichever came first.
    const first = gs[0]?.played_at;
    const start = first && first < c.created_at ? first : c.created_at;
    return {
      cue: c,
      kind: cueScopeKind(c),
      learnedAt: at,
      gamesToLearn,
      daysToLearn: at ? Math.max(0, Math.round((Date.parse(at) - Date.parse(start)) / 86400000)) : null,
      recent: vis.slice(-10).map((g) => ({ grade: g.grade, played_at: g.played_at, match_id: g.match_id })),
      seen: vis.length,
      last: vis.at(-1)?.played_at ?? null,
    };
  });
}

// Median games and days from a cue's start to learned, by scope kind.
export function timeToAutomatic(ladder) {
  const learned = ladder.filter((r) => r.learnedAt);
  const rows = SCOPE_KINDS.map(([kind, label]) => {
    const rs = learned.filter((r) => r.kind === kind);
    return { kind, label, cues: rs.length, games: median(rs.map((r) => r.gamesToLearn)), days: median(rs.map((r) => r.daysToLearn)) };
  }).filter((r) => r.cues);
  return { learned: learned.length, rows, all: { games: median(learned.map((r) => r.gamesToLearn)), days: median(learned.map((r) => r.daysToLearn)) } };
}

// ---- Cues to look at ----

// Cues that need a decision, not more games: three kinds, most urgent first.
// Only the games where a cue came up count: a cue tests the player when its
// context happens, so a cue whose context didn't happen isn't behind.
//   slipped: learned, then a Missed in the period put it back to learning
//     (and it hasn't been learned again). Notes a patch released in the
//     SLIP_PATCH_DAYS before the slip: a balance change can move a cue.
//   stuck: learning, came up STUCK_SEEN+ times, and no Automatic in the
//     last STUCK_RECENT times it came up.
//   rare: its context happened (the review asked for a grade) RARE_ASKED+
//     times and the player answered Didn't come up in at least RARE_SHARE
//     of them: the situation in its Then rarely happens within its If.
// ladder: cueLadder rows; grades: every grade (for slips).
export const STUCK_SEEN = 10;
export const STUCK_RECENT = 5;
export const RARE_ASKED = 10;
export const RARE_SHARE = 0.8;
export const SLIP_PATCH_DAYS = 7;
const DAY_MS = 86400000;
export function cueFlags(ladder, grades, { since = "", patches = [] } = {}) {
  const per = byCue(grades);
  const out = [];
  for (const r of ladder) {
    const c = r.cue;
    if (c.state === "learned") continue;
    const gs = per.get(c.id) ?? [];
    const seen = gs.filter((g) => SEEN.includes(g.grade));
    // Slipped: the last learned -> learning step, if it fell in the period.
    let wasLearned = null;
    let slip = null;
    let prev = "learning";
    for (let i = 0; i < gs.length; i++) {
      const st = replaySchedule(gs.slice(0, i + 1)).state;
      if (st === "learned" && prev !== "learned") wasLearned = gs[i].played_at;
      if (prev === "learned" && st !== "learned") slip = { at: gs[i].played_at, learnedAt: wasLearned };
      prev = st;
    }
    if (slip && slip.at >= since) {
      const patch = patches
        .filter((p) => p.released_at <= slip.at && Date.parse(slip.at) - Date.parse(p.released_at) <= SLIP_PATCH_DAYS * DAY_MS)
        .sort((a, b) => (a.released_at < b.released_at ? 1 : -1))[0];
      out.push({ kind: "slipped", row: r, at: slip.at, learnedAt: slip.learnedAt, patch: patch ?? null });
      continue;
    }
    // Stuck: judged only on the times it came up.
    const recent = seen.slice(-STUCK_RECENT);
    if (seen.length >= STUCK_SEEN && !recent.some((g) => g.grade === "automatic")) {
      out.push({ kind: "stuck", row: r, seen: seen.length });
      continue;
    }
    // Rarely comes up: only answers of Didn't come up count against it.
    const asked = gs.filter((g) => g.played_at >= since);
    const didnt = asked.filter((g) => g.grade === "not_seen").length;
    if (asked.length >= RARE_ASKED && didnt / asked.length >= RARE_SHARE) out.push({ kind: "rare", row: r, didnt, asked: asked.length });
  }
  const order = { slipped: 0, stuck: 1, rare: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

// ---- Where cues slip ----

// Cue grades in the period split by the game's context: the map, each enemy
// hero, and the player's own hero. slip = share of Missed + Late. Only
// contexts with MIN_GAMES graded games are kept, worst first, so one bad
// game can't top the list. overall: the same share across every grade.
export function slipContexts(grades, matches, { heroesOf = new Map(), enemiesOf = new Map(), top = 3 } = {}) {
  const byMatch = new Map(matches.map((m) => [m.id, m]));
  const seen = grades.filter((g) => byMatch.has(g.match_id) && SEEN.includes(g.grade));
  const tally = (keysOf) => {
    const t = new Map();
    for (const g of seen) {
      for (const k of keysOf(byMatch.get(g.match_id))) {
        if (!k) continue;
        if (!t.has(k)) t.set(k, { ref: k, games: new Set(), missed: 0, late: 0, applied: 0, automatic: 0 });
        const b = t.get(k);
        b.games.add(g.match_id);
        b[g.grade] += 1;
      }
    }
    return [...t.values()]
      .map((b) => ({ ...b, games: b.games.size, n: b.missed + b.late + b.applied + b.automatic }))
      .map((b) => ({ ...b, slip: (b.missed + b.late) / b.n }))
      .filter((b) => b.games >= MIN_GAMES)
      .sort((a, b) => b.slip - a.slip || b.games - a.games);
  };
  const all = seen.reduce((a, g) => a + (g.grade === "missed" || g.grade === "late"), 0);
  const groups = {
    map: tally((m) => [m.map_id]),
    vs: tally((m) => enemiesOf.get(m.id) ?? []),
    me: tally((m) => heroesOf.get(m.id) ?? []),
  };
  return {
    grades: seen.length,
    games: new Set(seen.map((g) => g.match_id)).size,
    overall: seen.length ? all / seen.length : null,
    map: groups.map.slice(0, top),
    vs: groups.vs.slice(0, top),
    me: groups.me.slice(0, top),
  };
}

// ---- Game of the session ----

// Games within SESSION_GAP_MIN of the one before are one sitting. For each
// place in a sitting (1st, 2nd, ... SESSION_LAST+), the cue grade mix and
// how many goal counts reached target. Process only: no results, no mood.
export const SESSION_GAP_MIN = 90;
export const SESSION_LAST = 5;
export function sessionCurve(matches, grades, results, goals) {
  const sorted = [...matches].sort((a, b) => (a.played_at < b.played_at ? -1 : 1));
  const place = new Map();
  let n = 0;
  let prev = null;
  for (const m of sorted) {
    const t = Date.parse(m.played_at);
    n = prev != null && t - prev <= SESSION_GAP_MIN * 60000 ? n + 1 : 1;
    prev = t;
    place.set(m.id, Math.min(n, SESSION_LAST));
  }
  const target = new Map(goals.map((g) => [g.id, g.target_pct]));
  const rows = Array.from({ length: SESSION_LAST }, (_, i) => ({ place: i + 1, games: new Set(), missed: 0, late: 0, applied: 0, automatic: 0, goalGames: 0, atTarget: 0 }));
  for (const g of grades) {
    const p = place.get(g.match_id);
    if (!p || !SEEN.includes(g.grade)) continue;
    rows[p - 1][g.grade] += 1;
    rows[p - 1].games.add(g.match_id);
  }
  for (const r of results) {
    const p = place.get(r.match_id);
    if (!p || !target.has(r.goal_id) || !r.total) continue;
    rows[p - 1].goalGames += 1;
    if ((100 * r.correct) / r.total >= target.get(r.goal_id)) rows[p - 1].atTarget += 1;
  }
  const counted = new Map();
  for (const p of place.values()) counted.set(p, (counted.get(p) ?? 0) + 1);
  return rows.map((r) => {
    const graded = r.missed + r.late + r.applied + r.automatic;
    return { ...r, games: counted.get(r.place) ?? 0, gradedGames: r.games.size, n: graded, good: graded ? (r.applied + r.automatic) / graded : null };
  });
}

// ---- Goals ----

// Least-squares slope and fitted last value of ys (per game, in points).
function fit(ys) {
  const n = ys.length;
  const mx = (n - 1) / 2;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  ys.forEach((y, x) => {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
  });
  const slope = sxx ? sxy / sxx : 0;
  return { slope, end: my + slope * (n - 1 - mx) };
}

// Where a goal stands against the completion rule, and when it should get
// there at the current rate. rows: its counted games, oldest first.
//   state: "few" (under MIN_GAMES), "complete", "days" (at target, needs
//   more play days), "pace" (on pace: about `games` more), "flat" (not on
//   pace yet).
export function goalPace(goal, rows, tz) {
  const window = rows.slice(-GOAL_WINDOW);
  const sum = window.reduce((a, r) => [a[0] + r.correct, a[1] + r.total], [0, 0]);
  const rate = sum[1] ? (100 * sum[0]) / sum[1] : null;
  const days = new Set(window.map((r) => localDay(r.played_at, tz))).size;
  // Rolling rate after each game, for the line.
  const rolling = rows.map((_, i) => {
    const w = rows.slice(Math.max(0, i - GOAL_WINDOW + 1), i + 1);
    const c = w.reduce((a, r) => [a[0] + r.correct, a[1] + r.total], [0, 0]);
    return (100 * c[0]) / c[1];
  });
  const base = { games: rows.length, window: window.length, rate, days, rolling, target: goal.target_pct };
  if (rows.length < MIN_GAMES) return { ...base, state: "few", need: MIN_GAMES - rows.length };
  const atTarget = rate >= goal.target_pct;
  if (atTarget && window.length >= GOAL_WINDOW && days >= GOAL_DAYS) return { ...base, state: "complete" };
  if (atTarget && days < GOAL_DAYS) return { ...base, state: "days", need: GOAL_DAYS - days, moreGames: Math.max(0, GOAL_WINDOW - window.length) };
  if (atTarget) return { ...base, state: "pace", eta: GOAL_WINDOW - window.length };
  const recent = rolling.slice(-PACE_GAMES);
  const { slope, end } = fit(recent);
  if (slope <= 0) return { ...base, state: "flat", slope };
  const eta = Math.max(1, Math.ceil((goal.target_pct - end) / slope), GOAL_WINDOW - window.length);
  return eta <= PACE_HORIZON ? { ...base, state: "pace", eta, slope } : { ...base, state: "flat", slope };
}

export function goalProgress(goals, results, tz) {
  return goals.map((g) => {
    const rows = results.filter((r) => r.goal_id === g.id);
    return { goal: g, rows, pace: goalPace(g, rows, tz) };
  });
}

// The Goals tab's order: shortest projected time to completion first,
// goals with no projection yet next (their own order kept), then completed
// and done goals, and goals with no counts at all at the very end.
export function sortByProjection(items) {
  const rank = ({ goal, pace }) => (!pace.games ? 3 : goal.status === "done" || pace.state === "complete" ? 2 : pace.state === "pace" || pace.state === "days" ? 0 : 1);
  const eta = ({ pace }) => (pace.state === "days" ? Math.max(pace.moreGames, 1) : pace.eta);
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => rank(a.it) - rank(b.it) || (rank(a.it) === 0 ? eta(a.it) - eta(b.it) : 0) || a.i - b.i)
    .map(({ it }) => it);
}

export const isCompleted = ({ goal, pace }) => goal.status === "done" || pace.state === "complete";

// ---- Review habit ----

// Of the period's games: how many are reviewed, how many were reviewed
// while the replay still played (games whose replay is gone unreviewed
// count against; unreviewed games with a live replay aren't decided yet),
// and the median days from playing to reviewing.
// Quick Play reviews are optional, so an unreviewed Quick Play game
// doesn't count at all; a reviewed one does.
export function reviewHabit(all, replayOf) {
  const matches = all.filter((m) => m.reviewed_at || m.competitive !== 0);
  const reviewed = matches.filter((m) => m.reviewed_at);
  let inTime = 0;
  let decided = 0;
  for (const m of matches) {
    const r = replayOf(m);
    if (m.reviewed_at) {
      decided += 1;
      if (!r || !r.at || m.reviewed_at <= r.at) inTime += 1;
    } else if (r?.state === "wiped") decided += 1;
  }
  const lag = reviewed.map((m) => Math.max(0, (Date.parse(m.reviewed_at) - Date.parse(m.played_at)) / 86400000));
  return { games: matches.length, optional: all.length - matches.length, reviewed: reviewed.length, inTime, decided, lagDays: median(lag) };
}

// ---- Rank ----

// Rank as one number per snapshot (0 = lowest division of the lowest tier),
// one series per queue. Snapshots before `since` contribute the starting
// point only.
export function rankSeries(snaps, ladder, since) {
  if (!ladder) return [];
  const value = (s) => {
    const t = ladder.tiers.indexOf(String(s.rank_tier).toLowerCase());
    if (t < 0) return null;
    const d = Number.isInteger(s.rank_division) ? s.rank_division : ladder.divisions;
    return t * ladder.divisions + (ladder.divisions - d);
  };
  const queues = [...new Set(snaps.map((s) => s.queue ?? ""))];
  return queues
    .map((q) => {
      const all = snaps.filter((s) => (s.queue ?? "") === q).map((s) => ({ at: s.taken_at, v: value(s), tier: s.rank_tier, div: s.rank_division })).filter((p) => p.v != null);
      const before = all.filter((p) => p.at < since).at(-1);
      const points = [...(before ? [{ ...before, at: since }] : []), ...all.filter((p) => p.at >= since)];
      return { queue: q, points };
    })
    .filter((s) => s.points.length >= 2);
}
