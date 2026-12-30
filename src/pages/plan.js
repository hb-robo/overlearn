import { html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { addToPlan, goalCounts, goalOverlaps, listGoals, moveGoal, pinGoal } from "../data/practice/goals.js";
import { listCues, deleteCue, sortByProgress, startCue } from "../data/practice/cues.js";
import { loadPlan, PLAN_PAGE } from "../data/practice/plan.js";
import { goalTier } from "../data/practice/goal-rank.js";
import { GOAL_DAYS, GOAL_WINDOW, goalProgress, sortByProjection } from "../data/stats/progress.js";
import { refsOverlap } from "../data/ref.js";
import { loadRef } from "../data/ow/ref.js";
import { cueLine, ifParts, olderIf, stateTag } from "./cue-bits.js";
import { cueFilterField, cuesTable, filterCues, FILTERS, needsReview, readCueFilters } from "./cues.js";
import { goalFace, goalOverview, planActiveRow, planQueueRow } from "./goal-bits.js";
import { page, slotFace, tabLink } from "./layout.js";
import { studentLink } from "./coach.js";
import { pendingFor } from "../data/social/suggestions.js";
import { suggestionsSection } from "./suggest.js";

// The Practice plan (Hayden, 2026-12-10): one page per hero with the goals
// in play, the cues that are live, and a library of goals and cues kept out of the plan. A
// player edits their own; a coach edits a student's from /coach/plan/<link>.
// Queue rules live in src/data/practice/goals.js.

const UP_NEXT = 3;
const RULE = { window: GOAL_WINDOW, days: GOAL_DAYS };

// Who the page is for: the signed-in player, or a coach's student.
async function subject(ctx) {
  if (!ctx.params.id) return { userId: ctx.user.id, coach: false, base: "/plan", ref: await ctx.ref(), name: null };
  const link = await studentLink(ctx);
  const ref = await loadRef(ctx.db, ctx.game.id, link.student_id);
  return { userId: link.student_id, coach: true, base: `/coach/plan/${link.id}`, ref, name: link.display_name || link.username, link };
}

const EVERYTHING = "*"; // ?h=* : every goal and cue, not one hero
const heroParam = (ref, v) => (v === EVERYTHING ? v : v && ref.heroes.some((h) => h.id === v) ? v : "");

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
// This page's own URL with some query values changed ("" drops one).
const to = (ctx, sub, changes) => {
  const u = new URLSearchParams(ctx.url.searchParams);
  for (const [k, v] of Object.entries(changes)) (v ? u.set(k, v) : u.delete(k));
  return `${sub.base}${u.size ? `?${u}` : ""}`;
};
const post = (action, fields, label, cls = "linkish") =>
  html`<form method="post" action="${action}">${Object.entries(fields).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}<button class="${cls}">${label}</button></form>`;
const arrow = (sub, scope, id, dir, on) =>
  on ? html`<form method="post" action="${sub.base}/move"><input type="hidden" name="g" value="${id}"><input type="hidden" name="dir" value="${dir}"><input type="hidden" name="h" value="${hq(scope)}"><button class="mvb" aria-label="Move ${dir}">${dir === "up" ? "▲" : "▼"}</button></form>` : html`<button class="mvb" disabled aria-label="Move ${dir}">${dir === "up" ? "▲" : "▼"}</button>`;

function pager(ctx, sub, list, key) {
  if (list.pages <= 1) return "";
  const href = (n) => to(ctx, sub, { [key]: n > 1 ? String(n) : "" });
  return html`<nav class="pager" aria-label="Pages"><span class="small muted">Showing ${list.from}–${list.to} of ${list.total}</span><span class="pgr">
  ${list.at > 1 ? html`<a class="btn sm" href="${href(list.at - 1)}">‹ Previous</a>` : html`<span class="btn sm off" aria-disabled="true">‹ Previous</span>`}
  ${list.at < list.pages ? html`<a class="btn sm" href="${href(list.at + 1)}">Next ›</a>` : html`<span class="btn sm off" aria-disabled="true">Next ›</span>`}</span></nav>`;
}

const pageOf = (list, n) => {
  const pages = Math.max(1, Math.ceil(list.length / PLAN_PAGE));
  const at = Math.min(Math.max(1, n), pages);
  return { rows: list.slice((at - 1) * PLAN_PAGE, at * PLAN_PAGE), at, pages, total: list.length, from: list.length ? (at - 1) * PLAN_PAGE + 1 : 0, to: Math.min(list.length, at * PLAN_PAGE) };
};

// What /goals and /cues used to list, now lenses on this page: goals as
// Current / Done / Archived, cues as Live / Needs review / Archived with the
// With / Against / Map / Wording / Owes filters. The hero tab (or Everything)
// is the scope for both.
async function lists(ctx, sub, scope) {
  const q = ctx.url.searchParams;
  const ref = sub.ref;
  const every = scope === EVERYTHING;
  const gt = ["done", "archived"].includes(q.get("goals")) ? q.get("goals") : "current";
  const ct = ["review", "archived"].includes(q.get("cues")) ? q.get("cues") : "live";
  const fitsGoal = (g) => every || (scope ? goalOverlaps(ref, g, scope) : g.scope_kind === "all");
  const [cur, arch, curCounts, archCounts, cues, archCues] = await Promise.all([
    listGoals(ctx.db, sub.userId, ctx.game.id, { archived: false }),
    listGoals(ctx.db, sub.userId, ctx.game.id, { archived: true }),
    gt === "archived" ? null : goalCounts(ctx.db, sub.userId, ctx.game.id, { archived: false }),
    gt === "archived" ? goalCounts(ctx.db, sub.userId, ctx.game.id, { archived: true }) : null,
    listCues(ctx.db, sub.userId, ctx.game.id, {}),
    listCues(ctx.db, sub.userId, ctx.game.id, { archived: true }),
  ]);
  const mine = (c) => every || (scope ? !c.scope.me.length || refsOverlap(ref, scope, c.scope.me) : !c.scope.me.length);
  const goalsHere = cur.filter(fitsGoal);
  const shown = gt === "archived" ? arch.filter(fitsGoal) : goalsHere.filter((g) => (gt === "done" ? g.status === "done" : g.status !== "done"));
  const goalItems = sortByProjection(goalProgress(shown, gt === "archived" ? archCounts : curCounts, ctx.user.tz));
  const flagged = (c) => needsReview(c) || (!c.archived_at && !!olderIf(ref, c));
  const live = cues.filter((c) => c.state !== "library" && mine(c));
  const active = Object.fromEntries(Object.entries(readCueFilters(ref, q)).filter(([k]) => k !== "me"));
  const pool = ct === "archived" ? archCues.filter(mine) : ct === "review" ? live.filter(flagged) : live;
  const cueRows = sortByProgress(filterCues(ref, pool, active));
  return {
    gt, ct, active, goalItems, goalRows: pageOf(goalItems, Number(q.get("gp")) || 1),
    nGoals: { current: goalsHere.filter((g) => g.status !== "done").length, done: goalsHere.filter((g) => g.status === "done").length, archived: arch.filter(fitsGoal).length },
    nCues: { older: live.filter((c) => !!olderIf(ref, c)).length, live: live.length, review: live.filter(flagged).length, archived: archCues.filter(mine).length },
    cueRows: pageOf(cueRows, Number(q.get("cp")) || 1), cueTotal: pool.length,
  };
}

function render(ctx, sub, { scope, p }, sugg = [], L) {
  const ref = sub.ref;
  const own = !sub.coach;
  const every = scope === EVERYTHING;
  const scopeName = every ? "everything" : scope ? ref.name(scope) : "Any hero";
  const tabFace = (id) => (id ? slotFace(ref, id, "sm") : goalFace(ref, { scope_kind: "all" }, "sm"));
  const hero = scope && !every ? scope : "";
  // Quick tabs follow what you play; the selected hero is added if it isn't one.
  const shown = [...p.tabs, ...(scope && !every && !p.tabs.includes(scope) ? [scope] : [])];
  // Phones show faces only (names are the title), so the picks fit one row.
  const tabs = html`<nav class="pp-tabs" aria-label="Quick picks">${[...shown, ""].map((id) => html`<a href="${sub.base}?h=${hq(id)}" title="${id ? ref.name(id) : "Any hero"}"${id === scope ? raw(' class="on" aria-current="page"') : ""}>${tabFace(id)}${id ? html`<span class="pt-n">${ref.name(id)}</span>` : html`<span class="pt-l">Any hero</span><span class="pt-s">Any</span>`}</a>`)}<a href="${sub.base}?h=${EVERYTHING}" class="pp-all${every ? " on" : ""}"${every ? raw(' aria-current="page"') : ""}><span class="pt-l">Everything</span><span class="pt-s">All</span></a></nav>`;
  const sel = (id, label) => html`<option value="${id}"${id === (scope || "all") ? raw(" selected") : ""}>${label}</option>`;
  const inRecent = new Set(p.pick.recent.map((h) => h.id));
  const rest = ref.heroes.filter((h) => !inRecent.has(h.id) && !p.pick.planned.includes(h.id));
  const selector = html`<form method="get" action="${sub.base}" class="pp-pick"><label>Plan for
    <select class="field" name="h" data-autosubmit>
      ${sel("*", "Everything")}${sel("all", "Any hero")}
      ${p.pick.recent.length && html`<optgroup label="Played lately">${p.pick.recent.map((h) => sel(h.id, `${ref.name(h.id)} · ${Math.round(h.share * 100)}%`))}</optgroup>`}
      ${p.pick.planned.length && html`<optgroup label="Have a goal or cue">${p.pick.planned.map((id) => sel(id, ref.name(id)))}</optgroup>`}
      <optgroup label="All heroes">${rest.map((h) => sel(h.id, h.name))}</optgroup>
    </select></label><button class="btn sm nojs">Show</button></form>`;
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
      ${canMove(it) ? (up || down ? html`<span class="mv">${arrow(sub, scope, g.id, "up", up)}${arrow(sub, scope, g.id, "down", down)}</span>` : "") : html`<span class="tiny faint">from your coach</span>`}`;
  };
  const nFilt = Object.keys(L.active).length;
  const focus = list[0] ?? null;
  const later = list.slice(1).map((it, k) => ({ it, i: k + 1 }));
  const laterPage = pageOf(later, Number(q0(ctx).get("gp")) || 1);
  const upNext = showAll ? laterPage.rows : later.slice(0, UP_NEXT);
  const upTotal = later.length;
  const body = html`
${sub.coach && html`<p class="pp-note">You're editing ${sub.name}'s plan. Their own goals stay theirs to reorder; yours stay ahead of them.</p>`}
<div class="pp-top">${selector}${tabs}</div>
<div class="pp">
${suggestionsSection(ref, sugg, ctx.user.tz)}
<section class="pp-sec" id="goals">
  <div class="pp-head"><h2>Goals${every ? "" : html` <span class="count">${L.nGoals.current}</span>`}</h2><span class="pp-acts">${own && html`<a class="btn sm" href="/goals/library">Starter goals</a><a class="btn solid sm" href="/goals/new${hero ? `?scope=${hero}` : ""}">+ New goal</a>`}</span></div>
  <div class="tabs fit pp-lens" role="tablist">${[["current", "Current", L.nGoals.current], ["done", "Done", L.nGoals.done], ["archived", "Archived", L.nGoals.archived]].map(([k, label, n]) => tabLink(to(ctx, sub, { goals: k === "current" ? "" : k, gp: "" }), label, L.gt === k, k !== "current" && n ? html` <span class="faint">${n}</span>` : ""))}</div>
  ${L.gt === "current" && !every ? html`
  <p class="lead">One goal is the focus for a game: the first one below. Your coach's goals come first, then goals you pin with "Make focus", then the rest, widest scope first until you rearrange them. Only the focus counts in reviews.</p>
  <div class="pp-sub">Focus</div>
  <div class="pa-list">${focus ? planActiveRow(ref, focus, { tz: ctx.user.tz, rule: RULE, focus: true, controls: ctl(focus, 0) }) : html`<p class="faint">No goal${scope ? ` for ${scopeName}` : ""}. <a href="/goals/new${scope ? `?scope=${scope}` : ""}">Add one</a>.</p>`}</div>
  ${upNext.length ? html`<div class="pp-sub">Up next <span>${upTotal > upNext.length ? `${upNext.length} of ${upTotal}` : "in order"}</span></div>
  <div>${upNext.map(({ it, i }) => planQueueRow(ref, it.goal, { item: it, tz: ctx.user.tz, rule: RULE, why: goalTier(it.goal) === 1 ? "Pinned" : "", controls: ctl(it, i) }))}</div>
  ${upTotal > upNext.length && html`<p class="small muted">${upTotal - upNext.length} more in line. <a href="${sub.base}?h=${hq(scope)}&all=1">Show all in order</a></p>`}
  ${showAll && upTotal > UP_NEXT && html`${pager(ctx, sub, laterPage, "gp")}<p class="small muted"><a href="${sub.base}?h=${hq(scope)}">Show the next ${UP_NEXT}</a></p>`}` : ""}
  <p class="small muted">Done goals leave this list and come back as spot checks in reviews. A spot check below target puts the goal back at the front of the goals as wide as it is.</p>`
  : html`<p class="lead">${L.gt === "done" ? "Goals you finished. They come back as spot checks in reviews." : L.gt === "archived" ? "Goals you put away." : "Every current goal, closest to done first. Pick a hero above to set the order for that hero."}</p>
  ${L.goalRows.rows.length ? goalOverview(ref, L.goalRows.rows, { tz: ctx.user.tz, rule: RULE }) : html`<div class="empty">No ${L.gt === "current" ? "current" : L.gt} goals${every ? "" : ` for ${scopeName}`}.</div>`}
  ${pager(ctx, sub, L.goalRows, "gp")}`}
</section>

<section class="pp-sec" id="cues">
  <div class="pp-head"><h2>Cues${every ? "" : ` for ${scopeName}`} <span class="count">${L.nCues.live}</span></h2><span class="pp-acts">${own && html`<a class="btn solid sm" href="/cues/new">+ New cue</a>`}</span></div>
  <div class="tabs fit pp-lens">${[["live", "Live", 0], ["review", "Needs review", L.nCues.review], ["archived", "Archived", L.nCues.archived]].map(([k, label, n]) => tabLink(to(ctx, sub, { cues: k === "live" ? "" : k, cp: "" }), label, L.ct === k, n ? html` <span class="faint">${n}</span>` : ""))}</div>
  <div class="cfilter">
    <input type="checkbox" id="cf-toggle" class="vh"${nFilt ? raw(" checked") : ""}>
    <div class="cf-row"><label for="cf-toggle" class="cf-btn">Filters${nFilt ? html` <span class="cf-n">${nFilt}</span>` : ""}</label></div>
    <form method="get" action="${sub.base}" class="cf-panel">
      <input type="hidden" name="h" value="${hq(scope)}">${L.ct !== "live" && html`<input type="hidden" name="cues" value="${L.ct}">`}${L.gt !== "current" && html`<input type="hidden" name="goals" value="${L.gt}">`}
      <div class="cf-grid">${FILTERS.filter((f) => f.key !== "me").map((f) => cueFilterField(ref, f, L.active[f.key] ?? ""))}</div>
      <div class="cf-foot"><button class="btn">Apply</button>${nFilt ? html`<a class="small" href="${to(ctx, sub, Object.fromEntries([...FILTERS.map((f) => [f.key, ""]), ["cp", ""]]))}">Clear filters</a>` : ""}<span class="small faint">${L.cueTotal === L.cueRows.total ? L.cueTotal : `${L.cueRows.total} of ${L.cueTotal}`} cue${L.cueRows.total === 1 ? "" : "s"}</span></div>
    </form>
  </div>
  ${own && L.nCues.older && L.ct !== "review" ? html`<div class="notice" role="status">${L.nCues.older} cue${L.nCues.older === 1 ? " still has" : "s still have"} If text typed before the pickers. A situation belongs in the Then. <a href="${to(ctx, sub, { cues: "review", cp: "" })}">Move ${L.nCues.older === 1 ? "it" : "them"} over</a></div>` : ""}
  <p class="lead">${L.ct === "archived" ? "Cues you put away." : L.ct === "review" ? "These only name a hero, or have If text typed before the pickers. Open one to fix it." : "These come up in reviews now. Cues for any hero also show here."}</p>
  ${L.cueRows.rows.length ? cuesTable(L.cueRows.rows.map((c) => ({ ...c, if: ifParts(ref, c), href: own ? `/cues/${c.id}${L.ct === "review" && olderIf(ref, c) ? "/edit" : ""}` : undefined, needs_review: needsReview(c), older_if: !c.archived_at && !!olderIf(ref, c) }))) : html`<p class="faint">No ${L.ct === "live" ? "live " : ""}cues${nFilt ? " match these filters" : every ? "" : ` for ${scopeName}`}.</p>`}
  ${pager(ctx, sub, L.cueRows, "cp")}
</section>

<section class="pp-sec" id="library">
  <h2>Library <span class="count">${p.backlog.total + p.libraryGoals.length}</span></h2>
  <p class="lead">Goals and cues you've kept but aren't practicing. Nothing here counts in a game or comes up in a review until you add it to your plan.</p>
  <div>${p.libraryGoals.map((g) => html`<div class="pp-cue"><span class="a"><span class="tag accent">Goal</span></span><span class="tx"><a href="/goals/${g.id}">${g.title}</a> <span class="muted">· ${g.scope_ref ? ref.name(g.scope_ref) : "Any hero"} · ${g.target_pct}%</span></span><span class="act">${own && post("/plan/goal", { g: g.id, do: "add", h: hq(scope) }, "Add to plan")}</span></div>`)}${p.backlog.rows.map((c) => html`<div class="pp-cue"><span class="a">${stateTag(c.state)}</span><span class="tx">${cueLine(ref, c)}</span><span class="act">${own && html`${post("/plan/cue", { c: c.id, do: "start", h: hq(scope) }, "Add to plan")}${post("/plan/cue", { c: c.id, do: "remove", h: hq(scope) }, "Remove")}`}</span></div>`)}${p.libraryGoals.length || p.backlog.rows.length ? "" : html`<p class="faint">Nothing kept.</p>`}</div>
  ${pager(ctx, sub, p.backlog, "bp")}
</section>

${!every && html`<details class="rules" open><summary>How goals are ordered</summary><ol class="small muted">
<li>Coach goals come first, in the order your coach sets. You can't move or pin past them.</li>
<li>Goals you pin with "Make focus" come next, newest first. Pin as many as you like and rearrange them with the arrows.</li>
<li>Every other goal follows, widest scope first (Any hero, group, hero) until you rearrange them.</li>
<li>When the focus is done, the next goal takes over. A done goal that fails a spot check comes back at the front of the goals as wide as it is.</li>
</ol></details>`}
</div>`;
  const title = sub.coach ? `${sub.name}'s practice plan` : "Practice plan";
  return page(ctx, {
    title, heading: title, eyebrow: undefined,
    crumb: sub.coach ? [["/coach", "Students"]] : null,
    actions: sub.coach ? html`<a class="btn accent" href="/coach/assign/${sub.link.id}">Assign goals and cues</a>` : html`<a class="btn" href="/sources">Sources</a>`,
    body,
  });
}

export async function show(ctx) {
  const sub = await subject(ctx);
  const [v, sugg] = await Promise.all([view(ctx, sub), sub.coach ? [] : pendingFor(ctx.db, ctx.user.id, ctx.game.id)]);
  return render(ctx, sub, v, sugg, await lists(ctx, sub, v.scope));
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

// Library actions are the player's own.
export async function goalAction(ctx) {
  if (ctx.params.id) throw new HttpError(404, "Not found");
  const f = await readForm(ctx.request);
  if (f.get("do") === "add") await addToPlan(ctx.db, ctx.user.id, ctx.game.id, f.get("g"));
  return back({ base: "/plan" }, f.get("h"));
}

// Library cue actions are the player's own.
export async function cueAction(ctx) {
  if (ctx.params.id) throw new HttpError(404, "Not found");
  const f = await readForm(ctx.request);
  const id = f.get("c");
  if (f.get("do") === "start") await startCue(ctx.db, ctx.user.id, id);
  else if (f.get("do") === "remove") await deleteCue(ctx.db, ctx.user.id, id);
  return back({ base: "/plan" }, f.get("h"));
}
