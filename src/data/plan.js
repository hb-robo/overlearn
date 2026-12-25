// The Practice plan: what a player is working on for one hero (or Any
// hero), from their goals and cues. Reads only; the queue rules that
// change goals are in goals.js.
import { goalCounts, goalOverlaps, listGoals, listLibraryGoals } from "./goals.js";
import { nowIso } from "../lib/time.js";
import { listCues, sortByProgress } from "./cues.js";
import { goalProgress } from "./progress.js";
import { compareGoals, rankGoals } from "./matches.js";
import { refsOverlap } from "./ref.js";
import { PICK_PARTS } from "./match-sql.js";

export const PLAN_PAGE = 10;

// ---- Heroes by share of recent games (Hayden, 2026-12-10) ----
// Each of the last SHARE_GAMES games carries one game of credit. It splits
// across the game's segments (the unique map parts any hero played; a game
// with none logged is one segment), and the heroes who played a segment
// split that segment's share evenly. A hero logged with no part played
// every segment. A hero logged twice in a game counts once.
const SHARE_GAMES = 30;
const TAB_HEROES = 5;

// rows: { match_id, hero_id, part_id|null, dim, mh_id } for those games. dim
// says what the part splits a game on: 'stage' (a section, sub-map or round)
// or 'side' (attack or defense); the OT swap ('swap') marks a hero but is not
// a stretch of the game, so it is ignored. A part with no dim counts as a stage.
// A game is cut into every combination of the stages and sides logged, each
// worth the same, shared by the heroes who covered it (a dimension a hero
// logged nothing in counts as all of it).
// Returns { games, credit: Map hero_id -> games of credit }.
export function heroCredit(rows) {
  const games = new Map();
  for (const r of rows) {
    const g = games.get(r.match_id) ?? { heroes: new Map() };
    games.set(r.match_id, g);
    const h = g.heroes.get(r.hero_id) ?? { parts: new Map(), rows: new Set() };
    g.heroes.set(r.hero_id, h);
    h.rows.add(r.mh_id);
    const dim = r.dim ?? "stage";
    if (r.part_id && dim !== "swap") h.parts.set(dim, (h.parts.get(dim) ?? new Set()).add(r.part_id));
  }
  const credit = new Map();
  for (const g of games.values()) {
    const dims = new Map();
    for (const h of g.heroes.values()) for (const [d, set] of h.parts) dims.set(d, new Set([...(dims.get(d) ?? []), ...set]));
    // Every combination of one segment per dimension; [{}] when nothing was logged.
    let cells = [new Map()];
    for (const [d, set] of dims) cells = cells.flatMap((c) => [...set].map((seg) => new Map(c).set(d, seg)));
    for (const cell of cells) {
      const here = [...g.heroes].filter(([, h]) => [...cell].every(([d, seg]) => !h.parts.has(d) || h.parts.get(d).has(seg)));
      for (const [id] of here) credit.set(id, (credit.get(id) ?? 0) + 1 / cells.length / here.length);
    }
  }
  return { games: games.size, credit };
}

// The heroes of the last SHARE_GAMES games, most played first, as
// [{ id, share }] where share is a fraction of those games.
async function heroShares(db, userId, gameId, now = nowIso()) {
  const { results } = await db
    .prepare(
      `SELECT m.id AS match_id, mh.id AS mh_id, mh.entity_id AS hero_id, p.part_id, o.dim
       FROM (SELECT id FROM matches WHERE user_id = ? AND game_id = ? AND played_at <= ? ORDER BY played_at DESC LIMIT ?) m
       JOIN match_picks mh ON mh.match_id = m.id AND mh.slot = 'me'
       LEFT JOIN (${PICK_PARTS}) p ON p.pick_id = mh.id
       LEFT JOIN ow_part_order o ON o.id = p.part_id
       ORDER BY mh.ordinal`,
    )
    .bind(userId, gameId, now, SHARE_GAMES)
    .all();
  const { games, credit } = heroCredit(results);
  return [...credit].map(([id, c]) => ({ id, share: c / games })).sort((a, b) => b.share - a.share);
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

