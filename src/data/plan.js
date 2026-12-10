// The Practice plan: what a player is working on for one hero (or Any
// hero), from their goals and cues. Reads only; the queue rules that
// change goals are in goals.js.
import { goalCounts, goalOverlaps, listGoals, preQueue } from "./goals.js";
import { listCues } from "./cues.js";
import { goalProgress } from "./progress.js";
import { pickGoal } from "./matches.js";
import { refsOverlap } from "./ref.js";

export const PLAN_PAGE = 10;
const RANK = { hero: 0, group: 1, all: 2 };
const TABS = 8;

// scope: a hero id, or "" for Any hero. Cue pages cp (live) and bp (backlog), 1-based.
export async function loadPlan(db, { userId, gameId, ref, scope, tz, cp = 1, bp = 1 }) {
  const [goals, counts, cues, recent] = await Promise.all([
    listGoals(db, userId, gameId),
    goalCounts(db, userId, gameId),
    listCues(db, userId, gameId),
    preQueue(db, userId, gameId),
  ]);
  const fits = (g) => (scope ? goalOverlaps(ref, g, scope) : g.scope_kind === "all");
  const items = goalProgress(goals.filter((g) => g.status !== "done" && fits(g)), counts, tz);
  const byQueue = (a, b) => (a.queue_pos ?? 1e9) - (b.queue_pos ?? 1e9) || String(a.created_at).localeCompare(String(b.created_at));
  const active = items.filter((it) => it.goal.status === "active").sort((a, b) => RANK[a.goal.scope_kind] - RANK[b.goal.scope_kind]);
  const queued = items.filter((it) => it.goal.status === "queued").map((it) => it.goal).sort(byQueue);
  // What each queued goal waits behind: the active goal of its scope, and
  // how many queued goals of that scope are ahead of it.
  const key = (g) => `${g.scope_kind}:${g.scope_ref ?? ""}`;
  const seen = new Map();
  const line = queued.map((g) => {
    const ahead = seen.get(key(g)) ?? 0;
    seen.set(key(g), ahead + 1);
    const front = active.find((it) => key(it.goal) === key(g));
    return { goal: g, first: ahead === 0, behind: ahead + (front ? 1 : 0), front: front?.goal ?? null };
  });
  // The goal the next game on this hero counts toward.
  const counted = scope ? pickGoal(goals.filter((g) => g.status === "active"), ref, scope, null) : null;

  const mine = (c) => (scope ? !c.me_ref || refsOverlap(ref, scope, c.me_ref) : !c.me_ref);
  const scoped = cues.filter(mine);
  const live = scoped.filter((c) => c.state !== "suggested");
  const backlog = scoped.filter((c) => c.state === "suggested");
  const page = (list, n) => {
    const pages = Math.max(1, Math.ceil(list.length / PLAN_PAGE));
    const at = Math.min(Math.max(1, n), pages);
    return { rows: list.slice((at - 1) * PLAN_PAGE, at * PLAN_PAGE), at, pages, total: list.length, from: list.length ? (at - 1) * PLAN_PAGE + 1 : 0, to: Math.min(list.length, at * PLAN_PAGE) };
  };

  // Tabs: the last heroes played, then any hero with a goal or cue of its own.
  const heroes = [...recent.recentHeroes];
  for (const g of goals) if (g.scope_kind === "hero" && g.status !== "done" && !heroes.includes(g.scope_ref)) heroes.push(g.scope_ref);
  for (const c of cues) if (c.me_ref && ref.heroes.some((h) => h.id === c.me_ref) && !heroes.includes(c.me_ref)) heroes.push(c.me_ref);
  const tabs = heroes.slice(0, TABS);
  if (scope && !tabs.includes(scope)) tabs.push(scope);
  return { active, line, counted, live: page(live, cp), backlog: page(backlog, bp), tabs };
}

export const queuedIds = (plan) => plan.line.map((l) => l.goal.id);
