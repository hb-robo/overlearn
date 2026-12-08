// The Progress tab (profile): growth in the process, never results.
// Ground rules (Hayden, 2026-12-07):
// - Win/loss never appears here; neither do check-ins or mood, so stats
//   never sit beside a self-report.
// - Every number carries how many games it rests on, and below MIN_GAMES
//   the page says so instead of guessing.
// SQL loads the raw rows; the pure functions below do the math so tests can
// feed them plain arrays.
import { replaySchedule } from "./schedule.js";
import { localDay } from "../lib/time.js";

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
  const [matches, heroes, grades, cues, goals, results, ranks] = await db.batch([
    db.prepare("SELECT id, played_at, reviewed_at, competitive FROM matches WHERE user_id = ? AND game_id = ? ORDER BY played_at").bind(userId, gameId),
    db.prepare("SELECT mh.match_id, mh.hero_id FROM match_heroes mh JOIN matches m ON m.id = mh.match_id WHERE m.user_id = ? AND m.game_id = ?").bind(userId, gameId),
    db
      .prepare(
        `SELECT g.cue_id, g.grade, g.graded_at, g.match_id, m.played_at FROM cue_grades g
         JOIN cues c ON c.id = g.cue_id JOIN matches m ON m.id = g.match_id
         WHERE c.user_id = ? AND c.game_id = ? ORDER BY m.played_at, g.graded_at`,
      )
      .bind(userId, gameId),
    db.prepare("SELECT * FROM cues WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND state != 'suggested' ORDER BY created_at").bind(userId, gameId),
    db.prepare("SELECT * FROM goals WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND status = 'active' ORDER BY queue_pos, created_at").bind(userId, gameId),
    db
      .prepare(
        `SELECT r.goal_id, r.correct, r.total, m.id AS match_id, m.played_at, mh.hero_id FROM goal_results r
         JOIN goals g ON g.id = r.goal_id JOIN match_heroes mh ON mh.id = r.match_hero_id JOIN matches m ON m.id = mh.match_id
         WHERE g.user_id = ? AND g.game_id = ? AND g.archived_at IS NULL AND g.status = 'active' AND r.total > 0
         ORDER BY m.played_at`,
      )
      .bind(userId, gameId),
    db.prepare("SELECT queue, rank_tier, rank_division, taken_at FROM rank_snapshots WHERE user_id = ? AND game_id = ? ORDER BY taken_at").bind(userId, gameId),
  ]);
  return {
    matches: matches.results, heroes: heroes.results, grades: grades.results, cues: cues.results,
    goals: goals.results, results: results.results, ranks: ranks.results,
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
  if (c.enemy_ref) return "enemy";
  if (c.ally_ref) return "ally";
  if (c.part_id || c.map_id) return "map";
  if (c.me_ref) return "me";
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
