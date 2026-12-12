import { html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { activateGoal, moveGoal, pinGoal } from "../data/goals.js";
import { removeCue, startCue } from "../data/cues.js";
import { loadPlan } from "../data/plan.js";
import { goalTier } from "../data/matches.js";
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
  // One ranked list: the coach's goals, then pinned ones, then the rest
  // (widest scope first until rearranged). The first is the focus. A player
  // can't move or pin past a coach's goals; arrows trade places within a kind.
  const list = p.ranked;
  const tierOf = (it) => goalTier(it.goal);
  const showAll = q0(ctx).get("all") === "1";
  const canMove = (it) => sub.coach || tierOf(it) > 0;
  const ctl = (it, i) => {
    const t = tierOf(it);
    const up = i > 0 && tierOf(list[i - 1]) === t;
    const down = i < list.length - 1 && tierOf(list[i + 1]) === t;
    const g = it.goal;
    return html`${t === 2 && post(`${sub.base}/focus`, { g: g.id, h: hq(scope) }, "Make focus")}${t === 1 && post(`${sub.base}/focus`, { g: g.id, unpin: "1", h: hq(scope) }, "Unpin")}
      ${canMove(it) ? html`<span class="mv">${arrow(sub, scope, g.id, "up", up)}${arrow(sub, scope, g.id, "down", down)}</span>` : html`<span class="tiny faint">from your coach</span>`}`;
  };
  const focus = list[0] ?? null;
  const later = list.slice(1).map((it, k) => ({ it, i: k + 1 }));
  const upNext = showAll ? later : later.slice(0, UP_NEXT);
  const upTotal = later.length;
  const body = html`
${sub.coach && html`<p class="pp-note">You're editing ${sub.name}'s plan. Their own goals stay theirs to reorder; yours stay ahead of them.</p>`}
<div class="pp-top">${selector}${tabs}</div>
<div class="pp">
${suggestionsSection(ref, sugg, ctx.user.tz)}
<section class="pp-sec">
  <h2>Goals</h2>
  <p class="lead">One goal is the focus for a game: the first one below. Your coach's goals come first, then goals you pin with "Make focus", then the rest, widest scope first until you rearrange them. Only the focus counts in reviews.</p>
  <div class="pp-sub">Focus</div>
  <div class="pa-list">${focus ? planActiveRow(ref, focus, { tz: ctx.user.tz, rule: RULE, focus: true, controls: ctl(focus, 0) }) : html`<p class="faint">No goal${scope ? ` for ${scopeName}` : ""}. <a href="/goals/new${scope ? `?scope=${scope}` : ""}">Add one</a>.</p>`}</div>
  ${upNext.length ? html`<div class="pp-sub">Up next <span>${upTotal > upNext.length ? `${upNext.length} of ${upTotal}` : "in order"}</span></div>
  <div>${upNext.map(({ it, i }) => planQueueRow(ref, it.goal, { item: it, tz: ctx.user.tz, rule: RULE, why: goalTier(it.goal) === 1 ? "Pinned" : "", controls: ctl(it, i) }))}</div>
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

<details class="rules" open><summary>How goals are ordered</summary><ol class="small muted">
<li>Coach goals come first, in the order your coach sets. You can't move or pin past them.</li>
<li>Goals you pin with "Make focus" come next, newest first. Pin as many as you like and rearrange them with the arrows.</li>
<li>Every other goal follows, widest scope first (Any hero, group, hero) until you rearrange them.</li>
<li>When the focus is done, the next goal takes over. A done goal that fails a spot check comes back to the front of the rest.</li>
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
  await moveGoal(ctx.db, sub.userId, ctx.game.id, f.get("g"), dir, p.ranked.map((it) => it.goal.id), { coach: sub.coach });
  return back(sub, f.get("h"));
}

// Pin a goal as a focus (or release it): pinned goals rank above the rest.
export async function focus(ctx) {
  const sub = await subject(ctx);
  const f = await readForm(ctx.request);
  await pinGoal(ctx.db, sub.userId, ctx.game.id, f.get("g"), { unpin: f.get("unpin") === "1" });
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
