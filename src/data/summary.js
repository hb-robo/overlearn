// The profile's Summary: how much someone plays (range table), what they
// play (role, hero, mode and group breakdowns) and their last 10 games with
// the goal they worked on. Modeled on Tale's alpha spreadsheet Summary tab
// (Hayden, 2026-12-11). Counts and picks only; the last-10 notes are
// private (the caller decides who may see them).
import { localDay, nowIso } from "../lib/time.js";
import { scopeJson, withScopes } from "./cue-scope.js";
import { lessonRows } from "./matches.js";
import { MAP_ID, MATCH_FROM } from "./match-sql.js";

const RANGES = [["7 days", 7], ["14 days", 14], ["30 days", 30], ["90 days", 90]];
export const QUEUES = { comp: "Competitive", qp: "Quick Play", stadium: "Stadium", all: "All modes" };
export const STACKS = { all: "Solo and stacked", solo: "Solo", stacked: "Stacked" };
export const FORMATS = { "5v5": "5v5", "6v6": "6v6", all: "All formats" };
export const DEFAULTS = { q: "comp", f: "5v5", s: "all" };

// Filter from the query string, falling back to Competitive 5v5.
export function readFilter(params) {
  const pick = (k, key, allowed) => (allowed.includes(params.get(k)) ? params.get(k) : DEFAULTS[key]);
  return { q: pick("queue", "q", Object.keys(QUEUES)), f: pick("fmt", "f", Object.keys(FORMATS)), s: pick("stack", "s", Object.keys(STACKS)) };
}

// Games that never recorded a queue, format or group size (older imports)
// stay in, except under Stadium, which is its own mode. One filter drives
// every part of the profile: summary, calendar, goal counts, last 10 games.
// The query reads FROM ${MATCH_FROM} (m = matches, o = ow_matches).
export const filterSql = (f, { skip = [] } = {}) => {
  const stadium = `COALESCE(o.mode_id, '') IN (SELECT id FROM ow_game_modes WHERE slug = 'stadium')`;
  const sql = [];
  const args = [];
  if (!skip.includes("q")) {
    if (f.q === "comp") sql.push(`(o.competitive = 1 OR o.competitive IS NULL) AND NOT ${stadium}`);
    if (f.q === "qp") sql.push(`(o.competitive = 0 OR o.competitive IS NULL) AND NOT ${stadium}`);
    if (f.q === "stadium") sql.push(stadium);
  }
  if (f.f !== "all") {
    sql.push(`(o.format_id IS NULL OR o.format_id IN (SELECT id FROM ow_game_formats WHERE team_size = ?))`);
    args.push(Number.parseInt(f.f, 10));
  }
  if (f.s === "solo") sql.push(`(o.stack_size IS NULL OR o.stack_size <= 1)`);
  if (f.s === "stacked") sql.push("o.stack_size > 1");
  return { sql: sql.length ? ` AND ${sql.join(" AND ")}` : "", args };
};
const where = filterSql;

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// One row per window: days played, share of the window's days, games,
// median games on a day played, average days played per week.
// seasonStart: an ISO time, or null to leave "This season" out.
export async function rangeRows(db, userId, gameId, tz, filter, { now = nowIso(), seasonStart = null } = {}) {
  const w = where(filter);
  const { results } = await db
    .prepare(`SELECT m.played_at FROM ${MATCH_FROM} WHERE m.user_id = ? AND m.game_id = ? AND m.played_at <= ?${w.sql} ORDER BY m.played_at`)
    .bind(userId, gameId, now, ...w.args)
    .all();
  const today = localDay(now, tz);
  const dayMs = (d) => Date.parse(`${d}T12:00:00Z`);
  const spanDays = (from) => Math.max(1, Math.round((dayMs(today) - dayMs(from)) / 86400000) + 1);
  const row = (label, from, days) => {
    const per = new Map();
    for (const r of results) {
      const d = localDay(r.played_at, tz);
      if (d >= from) per.set(d, (per.get(d) ?? 0) + 1);
    }
    const n = [...per.values()].reduce((a, b) => a + b, 0);
    return { label, days: per.size, pct: Math.round((100 * per.size) / days), games: n, median: median([...per.values()]), perWeek: Math.round((10 * per.size) / (days / 7)) / 10 };
  };
  const back = (n) => localDay(new Date(Date.parse(now) - (n - 1) * 86400000).toISOString(), tz);
  const rows = RANGES.map(([label, n]) => ({ key: String(n), ...row(`Last ${label}`, back(n), n) }));
  if (seasonStart) {
    const from = localDay(seasonStart, tz);
    rows.push({ key: "season", ...row("This season", from, spanDays(from)) });
  }
  const first = results.length ? localDay(results[0].played_at, tz) : today;
  rows.push({ key: "all", ...row("Since start", first, spanDays(first)) });
  return rows;
}

// Last 30 days, one row per hero played (a game with two heroes counts for
// both). Role breakdown, hero breakdown and group size come from these.
export async function breakdowns(db, userId, gameId, ref, filter, { now = nowIso() } = {}) {
  const since = new Date(Date.parse(now) - 30 * 86400000).toISOString();
  const w = where(filter);
  const { results: rows } = await db
    .prepare(
      `SELECT m.id AS match_id, o.competitive, o.stack_size, mh.entity_id AS hero_id FROM ${MATCH_FROM}
       JOIN match_picks mh ON mh.match_id = m.id AND mh.slot = 'me'
       WHERE m.user_id = ? AND m.game_id = ? AND m.played_at > ? AND m.played_at <= ?${w.sql}`,
    )
    .bind(userId, gameId, since, now, ...w.args)
    .all();
  const games = new Set(rows.map((r) => r.match_id)).size;
  const byRole = new Map();
  const byHero = new Map();
  for (const r of rows) {
    const role = ref.roleOf.get(r.hero_id) ?? "Other";
    byRole.set(role, (byRole.get(role) ?? 0) + 1);
    byHero.set(r.hero_id, (byHero.get(r.hero_id) ?? 0) + 1);
  }
  const heroes = [...byHero].map(([id, n]) => {
    const role = ref.roleOf.get(id) ?? "Other";
    return { id, n, role, inRole: Math.round((100 * n) / byRole.get(role)), all: Math.round((100 * n) / rows.length) };
  }).sort((a, b) => b.n - a.n || ref.name(a.id).localeCompare(ref.name(b.id)));
  const roles = ["Damage", "Support", "Tank"].map((name) => ({ name, n: byRole.get(name) ?? 0, pct: rows.length ? Math.round((100 * (byRole.get(name) ?? 0)) / rows.length) : 0 }));
  const seen = new Map();
  for (const r of rows) seen.set(r.match_id, r.stack_size);
  const solo = [...seen.values()].filter((n) => n === 1).length;
  const stacked = [...seen.values()].filter((n) => n > 1).length;
  const known = solo + stacked;
  const group = [["Solo", solo], ["Stacked", stacked]].map(([name, n]) => ({ name, n, pct: known ? Math.round((100 * n) / known) : 0 }));
  return { games, roles, heroes, group };
}

// The Mode block ignores the mode filter (it is what that filter chooses
// between) but follows format and group size. Last 30 days, one row per game.
export async function modeRows(db, userId, gameId, filter = { f: "all", s: "all" }, { now = nowIso() } = {}) {
  const w = filterSql(filter, { skip: ["q"] });
  const since = new Date(Date.parse(now) - 30 * 86400000).toISOString();
  const { results } = await db
    .prepare(
      `SELECT o.competitive, f.slug AS fmt, mo.slug AS mode FROM ${MATCH_FROM}
       LEFT JOIN ow_game_formats f ON f.id = o.format_id LEFT JOIN ow_game_modes mo ON mo.id = o.mode_id
       WHERE m.user_id = ? AND m.game_id = ? AND m.played_at > ? AND m.played_at <= ?${w.sql}`,
    )
    .bind(userId, gameId, since, now, ...w.args)
    .all();
  const key = (r) => (r.mode === "stadium" ? "Stadium" : r.competitive === 0 ? "Quick Play" : r.competitive === 1 ? (r.fmt?.startsWith("6v6") ? "Comp 6v6" : "Comp 5v5") : "Other");
  const counts = new Map(["Comp 5v5", "Comp 6v6", "Quick Play"].map((k) => [k, 0]));
  for (const r of results) counts.set(key(r), (counts.get(key(r)) ?? 0) + 1);
  return [...counts].filter(([k, n]) => n || !["Other", "Stadium"].includes(k)).map(([name, n]) => ({ name, n, pct: results.length ? Math.round((100 * n) / results.length) : 0 }));
}

// The last 10 games under the filter: the map, each hero with the goal it
// worked on (count and note), and what the review changed (the cues it
// wrote or sharpened; imported games have the old tracker's free-text note).
export async function lastGames(db, userId, gameId, filter, n = 10, { now = nowIso() } = {}) {
  const w = where(filter);
  const { results: ms } = await db
    .prepare(`SELECT m.id, m.played_at, ${MAP_ID} AS map_id, o.mode_id, o.competitive, o.format_id, o.stack_size, m.legacy_note FROM ${MATCH_FROM} WHERE m.user_id = ? AND m.game_id = ? AND m.played_at <= ?${w.sql} ORDER BY m.played_at DESC LIMIT ${n}`)
    .bind(userId, gameId, now, ...w.args)
    .all();
  if (!ms.length) return [];
  const marks = ms.map(() => "?").join(",");
  const ids = ms.map((m) => m.id);
  const [heroes, lessons] = await Promise.all([
    db.prepare(
      `SELECT mh.match_id, mh.entity_id AS hero_id, g.id AS goal_id, g.title AS goal_title, g.target_pct, gr.correct, gr.total, gr.note
       FROM match_picks mh LEFT JOIN goals g ON g.id = mh.goal_id LEFT JOIN goal_counts gr ON gr.pick_id = mh.id AND gr.kind = 'focus'
       WHERE mh.slot = 'me' AND mh.match_id IN (${marks}) ORDER BY mh.ordinal`,
    ).bind(...ids).all(),
    db.prepare(
      `SELECT l.match_id, l.kind, c.id AS cue_id, c.if_text, c.then_text, ${scopeJson("c")}
       FROM (${lessonRows()}) l JOIN cues c ON c.id = l.cue_id WHERE l.kind IN ('new', 'sharpen') ORDER BY l.created_at`,
    ).bind(JSON.stringify(ids)).all(),
  ]);
  return ms.map((m) => ({
    ...m,
    heroes: heroes.results.filter((h) => h.match_id === m.id),
    lessons: withScopes(lessons.results.filter((l) => l.match_id === m.id)),
  }));
}
