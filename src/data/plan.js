// The Practice plan: what a player is working on for one hero (or Any
// hero), from their goals and cues. Reads only; the queue rules that
// change goals are in goals.js.
import { goalCounts, goalOverlaps, listGoals, listLibraryGoals } from "./goals.js";
import { nowIso } from "../lib/time.js";
import { listCues, sortByProgress } from "./cues.js";
import { goalProgress } from "./progress.js";
import { compareGoals, rankGoals } from "./matches.js";
import { refsOverlap } from "./ref.js";

export const PLAN_PAGE = 10;

// ---- Heroes by share of recent games (Hayden, 2026-12-10) ----
// Each of the last SHARE_GAMES games carries one game of credit. It splits
// across the game's segments (the unique map parts any hero played; a game
// with none logged is one segment), and the heroes who played a segment
// split that segment's share evenly. A hero logged with no part played
// every segment. A hero logged twice in a game counts once.
export const SHARE_GAMES = 30;
export const TAB_HEROES = 5;

// rows: { match_id, hero_id, part_id|null, mh_id } for those games.
// Returns { games, credit: Map hero_id -> games of credit }.
export function heroCredit(rows) {
  const games = new Map();
  for (const r of rows) {
    const g = games.get(r.match_id) ?? { heroes: new Map() };
    games.set(r.match_id, g);
    const h = g.heroes.get(r.hero_id) ?? { parts: new Set(), whole: false, rows: new Set() };
    g.heroes.set(r.hero_id, h);
    h.rows.add(r.mh_id);
    if (r.part_id) h.parts.add(r.part_id);
  }
  const credit = new Map();
  for (const g of games.values()) {
    for (const h of g.heroes.values()) h.whole = !h.parts.size;
    const segs = new Set([...g.heroes.values()].flatMap((h) => [...h.parts]));
    const list = segs.size ? [...segs] : [null];
    for (const seg of list) {
      const here = [...g.heroes].filter(([, h]) => h.whole || (seg && h.parts.has(seg)));
      for (const [id] of here) credit.set(id, (credit.get(id) ?? 0) + 1 / list.length / here.length);
    }
  }
  return { games: games.size, credit };
}

// The heroes of the last SHARE_GAMES games, most played first, as
// [{ id, share }] where share is a fraction of those games.
export async function heroShares(db, userId, gameId, now = nowIso()) {
  const { results } = await db
    .prepare(
      `SELECT m.id AS match_id, mh.id AS mh_id, mh.hero_id, p.part_id
       FROM (SELECT id FROM matches WHERE user_id = ? AND game_id = ? AND played_at <= ? ORDER BY played_at DESC LIMIT ?) m
       JOIN match_heroes mh ON mh.match_id = m.id
       LEFT JOIN match_hero_parts p ON p.match_hero_id = mh.id
       ORDER BY mh.ordinal`,
    )
    .bind(userId, gameId, now, SHARE_GAMES)
    .all();
  const { games, credit } = heroCredit(results);
  return [...credit].map(([id, c]) => ({ id, share: c / games })).sort((a, b) => b.share - a.share);
}

// Games each hero was played in over the last 7 days, most first
// ([{ id, games }]), plus the player's games this week and all time.
export async function heroWeek(db, userId, gameId, now = nowIso()) {
  const since = new Date(Date.parse(now) - 7 * 86400000).toISOString();
  const [{ results }, week, total] = await Promise.all([
    db.prepare(`SELECT mh.hero_id AS id, COUNT(DISTINCT m.id) AS games FROM matches m JOIN match_heroes mh ON mh.match_id = m.id
       WHERE m.user_id = ? AND m.game_id = ? AND m.played_at > ? AND m.played_at <= ? GROUP BY mh.hero_id ORDER BY games DESC, MAX(m.played_at) DESC`).bind(userId, gameId, since, now).all(),
    db.prepare("SELECT COUNT(*) AS n FROM matches WHERE user_id = ? AND game_id = ? AND played_at > ? AND played_at <= ?").bind(userId, gameId, since, now).first(),
    db.prepare("SELECT COUNT(*) AS n FROM matches WHERE user_id = ? AND game_id = ? AND played_at <= ?").bind(userId, gameId, now).first(),
  ]);
  return { heroes: results, week: week.n, total: total.n };
}

// scope: a hero id, or "" for Any hero. Cue pages cp (live) and bp (backlog), 1-based.
export async function loadPlan(db, { userId, gameId, ref, scope: asked, tz, cp = 1, bp = 1 }) {
  // "*" = Everything: every cue (the goals lens lists its own).
  const every = asked === "*";
  const scope = every ? "" : asked;
  const [goals, counts, cues, shares, libraryAll] = await Promise.all([
    listGoals(db, userId, gameId),
    goalCounts(db, userId, gameId),
    listCues(db, userId, gameId),
    heroShares(db, userId, gameId),
    listLibraryGoals(db, userId, gameId),
  ]);
  const fits = (g) => (scope ? goalOverlaps(ref, g, scope) : g.scope_kind === "all");
  const items = goalProgress(goals.filter((g) => g.status !== "done" && fits(g)), counts, tz);
  // One ranked list (see rankGoals): the focus is first, the rest follow.
  // For a hero, only goals that fit it (a group goal needs a full member).
  const byId = new Map(items.map((it) => [it.goal.id, it]));
  const rankedGoals = scope ? rankGoals(goals, ref, scope, null) : goals.filter((g) => g.status !== "done" && !g.archived_at && g.scope_kind === "all").sort(compareGoals);
  const ranked = rankedGoals.map((g) => byId.get(g.id) ?? { goal: g, rows: [], pace: null });

  const mine = (c) => every || (scope ? !c.scope.me.length || refsOverlap(ref, scope, c.scope.me) : !c.scope.me.length);
  const scoped = cues.filter(mine);
  // Live cues in the Cues tab's order: closest to learned first.
  const live = sortByProgress(scoped.filter((c) => c.state !== "library"));
  const backlog = scoped.filter((c) => c.state === "library");
  const page = (list, n) => {
    const pages = Math.max(1, Math.ceil(list.length / PLAN_PAGE));
    const at = Math.min(Math.max(1, n), pages);
    return { rows: list.slice((at - 1) * PLAN_PAGE, at * PLAN_PAGE), at, pages, total: list.length, from: list.length ? (at - 1) * PLAN_PAGE + 1 : 0, to: Math.min(list.length, at * PLAN_PAGE) };
  };

  // Quick tabs: the heroes most played lately, filled out with heroes that
  // have a plan. The selector lists every hero: recent (with their share),
  // then those with a goal or cue, then the rest.
  const planned = [];
  for (const g of goals) if (g.status !== "done") for (const id of g.scope) if (ref.heroes.some((h) => h.id === id) && !planned.includes(id)) planned.push(id);
  for (const c of cues) for (const id of c.scope.me) if (ref.heroes.some((h) => h.id === id) && !planned.includes(id)) planned.push(id);
  const recent = shares.map((h) => h.id);
  const tabs = [...recent, ...planned.filter((id) => !recent.includes(id))].slice(0, TAB_HEROES);
  const pick = {
    recent: shares,
    planned: planned.filter((id) => !recent.includes(id)),
  };
  return { ranked, live: page(live, cp), backlog: page(backlog, bp), libraryGoals: libraryAll.filter((g) => every || fits(g)), tabs, pick };
}

