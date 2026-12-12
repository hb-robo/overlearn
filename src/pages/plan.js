import { html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { activateGoal, moveGoal, pinGoal } from "../data/goals.js";
import { removeCue, startCue } from "../data/cues.js";
import { loadPlan } from "../data/plan.js";
import { GOAL_DAYS, GOAL_WINDOW } from "../data/progress.js";
import { loadRef } from "../data/ref.js";
import { cueLine, ifParts, olderIf, stateTag } from "./cue-bits.js";
import { cuesTable, needsReview } from "./cues.js";
import { goalFace, planActiveRow, planQueueRow } from "./goal-bits.js";
import { page, slotFace } from "./layout.js";
import { studentLink } from "./coach.js";
import { pendingFor } from "../data/suggestions.js";
import { suggestionsSection } from "./suggest.js";

// The Practice plan (Hayden, 2026-12-10): one page per hero with the goals
// in play, the cues that are live, and a backlog of suggested cues. A
// player edits their own; a coach edits a student's from /coach/plan/<link>.
// Queue rules live in src/data/goals.js.

const UP_NEXT = 3;
const RULE = { window: GOAL_WINDOW, days: GOAL_DAYS };

// Who the page is for: the signed-in player, or a coach's student.
async function subject(ctx) {
  if (!ctx.params.id) return { userId: ctx.user.id, coach: false, base: "/plan", ref: await ctx.ref(), name: null };
  const link = await studentLink(ctx);
  const ref = await loadRef(ctx.db, ctx.game.id, ctx.gameModule, link.student_id);
  return { userId: link.student_id, coach: true, base: `/coach/plan/${link.id}`, ref, name: link.display_name || link.username, link };
}

const heroParam = (ref, v) => (v && ref.heroes.some((h) => h.id === v) ? v : "");

async function plan(ctx, sub, scope) {
  const q = ctx.url.searchParams;
  return loadPlan(ctx.db, { userId: sub.userId, gameId: ctx.game.id, ref: sub.ref, scope, tz: ctx.user.tz, cp: Number(q.get("cp")) || 1, bp: Number(q.get("bp")) || 1 });
}

// The scope shown: ?h= a hero id, "all" for Any hero; else the first tab.
async function view(ctx, sub) {
  const q = ctx.url.searchParams;
  const asked = q.get("h");
  let scope = asked === "all" ? "" : heroParam(sub.ref, asked);
  let p = await plan(ctx, sub, scope);
  if (!asked && p.tabs.length) {
    scope = p.tabs[0];
    p = await plan(ctx, sub, scope);
  }
  return { scope, p };
}

const q0 = (ctx) => ctx.url.searchParams;
const hq = (scope) => (scope ? scope : "all");
const post = (action, fields, label, cls = "linkish") =>
  html`<form method="post" action="${action}">${Object.entries(fields).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}<button class="${cls}">${label}</button></form>`;
const arrow = (sub, scope, id, dir, on) =>
  on ? html`<form method="post" action="${sub.base}/move"><input type="hidden" name="g" value="${id}"><input type="hidden" name="dir" value="${dir}"><input type="hidden" name="h" value="${hq(scope)}"><button class="mvb" aria-label="Move ${dir}">${dir === "up" ? "▲" : "▼"}</button></form>` : html`<button class="mvb" disabled aria-label="Move ${dir}">${dir === "up" ? "▲" : "▼"}</button>`;

function pager(sub, scope, list, key, other) {
  if (list.pages <= 1) return "";
  const href = (n) => {
    const u = new URLSearchParams({ h: hq(scope) });
    if (other.n > 1) u.set(other.key, String(other.n));
    if (n > 1) u.set(key, String(n));
    return `${sub.base}?${u}`;
  };
  return html`<nav class="pager" aria-label="Pages"><span class="small muted">Showing ${list.from}–${list.to} of ${list.total}</span><span class="pgr">
  ${list.at > 1 ? html`<a class="btn sm" href="${href(list.at - 1)}">‹ Previous</a>` : html`<span class="btn sm off" aria-disabled="true">‹ Previous</span>`}
  ${list.at < list.pages ? html`<a class="btn sm" href="${href(list.at + 1)}">Next ›</a>` : html`<span class="btn sm off" aria-disabled="true">Next ›</span>`}</span></nav>`;
}

function render(ctx, sub, { scope, p }, sugg = []) {
  const ref = sub.ref;
  const own = !sub.coach;
  const scopeName = scope ? ref.name(scope) : "Any hero";
  const tabFace = (id) => (id ? slotFace(ref, id, "sm") : goalFace(ref, { scope_kind: "all" }, "sm"));
  // Quick tabs follow what you play; the selected hero is added if it isn't one.
  const shown = [...p.tabs, ...(scope && !p.tabs.includes(scope) ? [scope] : [])];
  const tabs = html`<nav class="pp-tabs" aria-label="Quick picks">${[...shown, ""].map((id) => html`<a href="${sub.base}?h=${hq(id)}"${id === scope ? raw(' class="on" aria-current="page"') : ""}>${tabFace(id)}${id ? ref.name(id) : "Any hero"}</a>`)}</nav>`;
  const sel = (id, label) => html`<option value="${id}"${id === (scope || "all") ? raw(" selected") : ""}>${label}</option>`;
  const inRecent = new Set(p.pick.recent.map((h) => h.id));
  const rest = ref.heroes.filter((h) => !inRecent.has(h.id) && !p.pick.planned.includes(h.id));
  const selector = html`<form method="get" action="${sub.base}" class="pp-pick"><label>Plan for
    <select class="field" name="h" data-autosubmit>
      ${sel("all", "Any hero")}
      ${p.pick.recent.length && html`<optgroup label="Played lately">${p.pick.recent.map((h) => sel(h.id, `${ref.name(h.id)} · ${Math.round(h.share * 100)}%`))}</optgroup>`}
      ${p.pick.planned.length && html`<optgroup label="Have a goal or cue">${p.pick.planned.map((id) => sel(id, ref.name(id)))}</optgroup>`}
      <optgroup label="All heroes">${rest.map((h) => sel(h.id, h.name))}</optgroup>
    </select></label><button class="btn sm">Show</button></form>`;
  // A player can't move a coach's goals, or put their own above one.
  // Arrows move a goal within its own scope's order: the active goal, then
  // the queued ones. Up from the front of the queue takes the active place.
  const sameScope = (a, b) => a.scope_kind === b.scope_kind && (a.scope_ref ?? "") === (b.scope_ref ?? "");
  const canMove = (l) => sub.coach || !l.goal.assigned_by;
  const mates = (g) => p.line.filter((x) => sameScope(x.goal, g));
  const upOk = (l) => {
    const m = mates(l.goal), i = m.indexOf(l);
    if (i > 0) return sub.coach || (canMove(l) && !m[i - 1].goal.assigned_by);
    return !!l.front && (sub.coach || (canMove(l) && !l.front.assigned_by));
  };
  const downOk = (l) => canMove(l) && mates(l.goal).indexOf(l) < mates(l.goal).length - 1;
  // One goal is active: the focus. Every other goal, the active ones
  // waiting behind it first, then the queue, is "up next"; show three.
  const focusId = (p.counted ?? p.active[0]?.goal)?.id;
  const focus = p.active.find((it) => it.goal.id === focusId) ?? p.active[0] ?? null;
  const focusGoal = focus?.goal;
  const waiting = p.active.filter((it) => it !== focus).map((it) => ({ goal: it.goal, item: it, waiting: true, why: focusGoal ? `Counts once ${focusGoal.title} is done` : "" }));
  for (const l of p.line) l.why = l.front ? `Waits behind ${l.behind === 1 ? l.front.title : `${l.behind} goals`}` : l.behind ? `Waits behind ${l.behind} goal${l.behind === 1 ? "" : "s"}` : "";
  const all = [...waiting, ...p.line];
  const showAll = q0(ctx).get("all") === "1";
  const nextMate = p.line.find((l) => focusGoal && sameScope(l.goal, focusGoal));
  const pinBtn = focusGoal?.pinned_at ? post(`${sub.base}/focus`, { g: focusGoal.id, unpin: "1", h: hq(scope) }, "Pinned · back to widest first") : "";
  const activeControls0 = nextMate && (sub.coach || !focusGoal.assigned_by) ? html`<span class="mv">${arrow(sub, scope, focusGoal.id, "up", false)}${arrow(sub, scope, focusGoal.id, "down", true)}</span>` : "";
  const activeControls = html`${pinBtn}${activeControls0}`;
  const upNext = showAll ? all : all.slice(0, UP_NEXT);
  const upTotal = all.length;
  const canActivate = (l) => sub.coach || !l.front?.assigned_by;
  const body = html`
${sub.coach && html`<p class="pp-note">You're editing ${sub.name}'s plan. Their own goals stay theirs to reorder; yours stay ahead of them.</p>`}
<div class="pp-top">${selector}${tabs}</div>
<div class="pp">
${suggestionsSection(ref, sugg, ctx.user.tz)}
<section class="pp-sec">
  <h2>Goals</h2>
  <p class="lead">One goal is the focus for a game. Unless you pick one, it is the widest unfinished goal that fits the hero: Any hero first, then its group, then the hero. "Make focus" pins a goal and overrides that order. The next three wait behind it and move up as goals are done.</p>
  <div class="pp-sub">Active</div>
  <div class="pa-list">${focus ? planActiveRow(ref, focus, { tz: ctx.user.tz, rule: RULE, focus: true, controls: activeControls }) : html`<p class="faint">No active goal${scope ? ` for ${scopeName}` : ""}. <a href="/goals/new${scope ? `?scope=${scope}` : ""}">Add one</a>.</p>`}</div>
  ${upNext.length ? html`<div class="pp-sub">Up next <span>${upTotal > upNext.length ? `${upNext.length} of ${upTotal}` : "in order"}</span></div>
  <div>${upNext.map((l) => {
    const g = l.goal;
    const pin = canActivate(l) && post(`${sub.base}/focus`, { g: g.id, h: hq(scope) }, "Make focus");
    const controls = l.waiting ? pin : html`${pin}
      ${canMove(l) || sub.coach ? html`<span class="mv">${arrow(sub, scope, g.id, "up", upOk(l))}${arrow(sub, scope, g.id, "down", downOk(l))}</span>` : html`<span class="tiny faint">from your coach</span>`}`;
    return planQueueRow(ref, g, { item: l.item, tz: ctx.user.tz, rule: RULE, why: l.why, controls });
  })}</div>
  ${upTotal > upNext.length && html`<p class="small muted">${upTotal - upNext.length} more in line. <a href="${sub.base}?h=${hq(scope)}&all=1">Show all in order</a> · <a href="/goals">All goals</a></p>`}
  ${showAll && upTotal > UP_NEXT && html`<p class="small muted"><a href="${sub.base}?h=${hq(scope)}">Show the next ${UP_NEXT}</a></p>`}` : ""}
  <p class="small muted">Done goals leave this list and come back as spot checks in reviews. A spot check below target puts the goal back at the front of its line.</p>
</section>

<section class="pp-sec">
  <h2>Cues that are live${scope ? ` for ${scopeName}` : ""} <span class="count">${p.live.total}</span></h2>
  <p class="lead">These come up in reviews now. Cues for any hero also show here.</p>
  ${p.live.rows.length ? cuesTable(p.live.rows.map((c) => ({ ...c, if: ifParts(ref, c), href: own ? `/cues/${c.id}` : undefined, needs_review: needsReview(c), older_if: !c.archived_at && !!olderIf(ref, c) }))) : html`<p class="faint">No live cues${scope ? ` for ${scopeName}` : ""}.</p>`}
  ${pager(sub, scope, p.live, "cp", { key: "bp", n: p.backlog.at })}
</section>

<section class="pp-sec">
  <h2>Backlog <span class="count">${p.backlog.total}</span></h2>
  <p class="lead">Suggested cues you haven't started. Nothing here comes up in a review until you start it.</p>
  <div>${p.backlog.rows.length ? p.backlog.rows.map((c) => html`<div class="pp-cue"><span class="a">${stateTag(c.state)}</span><span class="tx">${cueLine(ref, c)}</span><span class="act">${own && html`${post("/plan/cue", { c: c.id, do: "start", h: hq(scope) }, "Start")}${post("/plan/cue", { c: c.id, do: "remove", h: hq(scope) }, "Remove")}`}</span></div>`) : html`<p class="faint">Nothing waiting.</p>`}</div>
  ${pager(sub, scope, p.backlog, "bp", { key: "cp", n: p.live.at })}
</section>

<details class="rules" open><summary>How goals queue</summary><ol class="small muted">
<li>A new goal joins the back of the line unless nothing else is active for its hero, group or Any hero.</li>
<li>A goal you pin with "Make focus" is the focus wherever it fits, even over a wider goal. Coach pins work the same way.</li>
<li>When the active goal is marked done, the next goal in line takes over.</li>
<li>The arrows reorder goals within one scope (one hero, one group, or Any hero). Moving the first queued goal up makes it the active one for that scope.</li>
<li>Coach goals go ahead of your own, in the order they were assigned.</li>
<li>A done goal that fails a spot check goes to the front of its line.</li>
</ol></details>
</div>`;
  const title = sub.coach ? `${sub.name}'s practice plan` : "Practice plan";
  return page(ctx, {
    title, heading: title, eyebrow: undefined,
    crumb: sub.coach ? [["/coach", "Students"]] : null,
    actions: sub.coach ? html`<a class="btn accent" href="/coach/assign/${sub.link.id}">Assign goals and cues</a>` : html`<a class="btn" href="/goals">All goals</a><a class="btn" href="/cues">All cues</a><a class="btn solid" href="/goals/new${scope ? `?scope=${scope}` : ""}">+ New goal</a>`,
    body,
  });
}

export async function show(ctx) {
  const sub = await subject(ctx);
  const [v, sugg] = await Promise.all([view(ctx, sub), sub.coach ? [] : pendingFor(ctx.db, ctx.user.id, ctx.game.id)]);
  return render(ctx, sub, v, sugg);
}

const back = (sub, h) => redirect(`${sub.base}?h=${encodeURIComponent(h || "all")}`);

export async function move(ctx) {
  const sub = await subject(ctx);
  const f = await readForm(ctx.request);
  const scope = f.get("h") === "all" ? "" : heroParam(sub.ref, f.get("h"));
  const p = await plan(ctx, sub, scope);
  const dir = f.get("dir") === "up" ? "up" : "down";
  const id = f.get("g");
  const active = p.active.find((it) => it.goal.id === id)?.goal;
  const g = active ?? p.line.find((l) => l.goal.id === id)?.goal;
  if (!g) return back(sub, f.get("h"));
  const same = (o) => o.scope_kind === g.scope_kind && (o.scope_ref ?? "") === (g.scope_ref ?? "");
  const mates = p.line.filter((l) => same(l.goal));
  const i = mates.findIndex((l) => l.goal.id === id);
  if (active) {
    // Down from the front: the next goal of this scope takes over.
    if (dir === "down" && mates[0]) await activateGoal(ctx.db, sub.userId, ctx.game.id, mates[0].goal.id, { coach: sub.coach });
  } else if (dir === "up" && i === 0) {
    await activateGoal(ctx.db, sub.userId, ctx.game.id, id, { coach: sub.coach });
  } else {
    await moveGoal(ctx.db, sub.userId, ctx.game.id, id, dir, mates.map((l) => l.goal.id), { coach: sub.coach });
  }
  return back(sub, f.get("h"));
}

// Pin a goal as the focus (or release it): a manual pick beats widest-first.
export async function focus(ctx) {
  const sub = await subject(ctx);
  const f = await readForm(ctx.request);
  await pinGoal(ctx.db, sub.userId, ctx.game.id, f.get("g"), { coach: sub.coach, unpin: f.get("unpin") === "1" });
  return back(sub, f.get("h"));
}

export async function activate(ctx) {
  const sub = await subject(ctx);
  const f = await readForm(ctx.request);
  await activateGoal(ctx.db, sub.userId, ctx.game.id, f.get("g"), { coach: sub.coach });
  return back(sub, f.get("h"));
}

// Backlog cue actions are the player's own.
export async function cueAction(ctx) {
  if (ctx.params.id) throw new HttpError(404, "Not found");
  const f = await readForm(ctx.request);
  const id = f.get("c");
  if (f.get("do") === "start") await startCue(ctx.db, ctx.user.id, id);
  else if (f.get("do") === "remove") await removeCue(ctx.db, ctx.user.id, id);
  return back({ base: "/plan" }, f.get("h"));
}
