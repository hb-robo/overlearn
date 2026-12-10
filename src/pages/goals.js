import { html, raw } from "../lib/html.js";
import { GRADE_ICONS } from "../icons.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { activateGoal, getGoal, goalCheckHistory, goalCounts, goalOverlaps, goalResults, listGoals, markDone, saveGoal, addStarterGoals } from "../data/goals.js";
import { GOAL_DAYS, GOAL_WINDOW, goalPace, goalProgress, isCompleted, sortByProjection } from "../data/progress.js";
import { fmtDate } from "../lib/time.js";
import { originTag } from "./origin-bits.js";
import { errorBox, mapThumb, meter, page, slotFace, tok, whenCell } from "./layout.js";

import { goalOverview, goalScopeCell, markDoneButton } from "./goal-bits.js";
import { isScopeRef, scopeSelectOptions } from "./cue-bits.js";
import { facePick, faceTemplate, formActions, formRow, noteRow } from "./form-bits.js";

// The Goals tab of the profile.
export async function section(ctx) {
  const ref = await ctx.ref();
  const q = ctx.url.searchParams;
  const archived = q.get("archived") === "1";
  // h: hero or group filter; hc: hide completed goals.
  const scope = q.get("h") && isScopeRef(ref, q.get("h")) ? q.get("h") : "";
  const hide = q.get("hc") === "1";
  const nActive = (scope ? 1 : 0) + (hide ? 1 : 0);
  const [goals, counts] = await Promise.all([listGoals(ctx.db, ctx.user.id, ctx.game.id, { archived }), goalCounts(ctx.db, ctx.user.id, ctx.game.id, { archived })]);
  const all = goalProgress(goals.filter((g) => goalOverlaps(ref, g, scope)), counts, ctx.user.tz);
  const items = sortByProjection(all).filter((it) => !(hide && isCompleted(it)));
  const link = (arch) => {
    const u = new URLSearchParams();
    if (arch) u.set("archived", "1");
    if (scope) u.set("h", scope);
    if (hide) u.set("hc", "1");
    return `/profile/goals${u.size ? `?${u}` : ""}`;
  };
  const body = html`
<div class="bar"><div class="tabs"><a href="${link(false)}"${archived ? "" : raw(' class="on"')}>Current</a><a href="${link(true)}"${archived ? raw(' class="on"') : ""}>Archived</a></div></div>
<div class="cfilter">
  <input type="checkbox" id="cf-toggle" class="vh"${nActive ? raw(" checked") : ""}>
  <div class="cf-row"><label for="cf-toggle" class="cf-btn">Filters${nActive ? html` <span class="cf-n">${nActive}</span>` : ""}</label>${ctx.signedIn && html`<a class="btn sm" href="/plan">Practice plan</a><a class="btn sm" href="/goals/library">Starter goals</a><a class="btn solid sm" href="/goals/new">+ New goal</a>`}</div>
  <form method="get" action="/profile/goals" class="cf-panel">
    ${archived && html`<input type="hidden" name="archived" value="1">`}
    <div class="cf-grid"><label>Hero or group<select name="h" data-autosubmit>${scopeSelectOptions(ref, "All heroes", scope)}</select></label></div>
    <label class="cf-check"><input type="checkbox" name="hc" value="1" data-autosubmit${hide ? raw(" checked") : ""}> Hide completed goals</label>
    <div class="cf-foot"><button class="btn">Apply</button>${nActive ? html`<a class="small" href="/profile/goals${archived ? "?archived=1" : ""}">Clear filters</a>` : ""}<span class="small faint">${items.length} of ${goals.length} goal${goals.length === 1 ? "" : "s"}</span></div>
  </form>
</div>
<p class="sub">Process goals, counted correct out of total each game. Soonest to complete first, then completed, then goals with no counts. Completed = last ${GOAL_WINDOW} counted games at target, over ${GOAL_DAYS}+ play days.</p>
${items.length ? goalOverview(ref, items, { tz: ctx.user.tz, rule: { window: GOAL_WINDOW, days: GOAL_DAYS } }) : html`<div class="empty">${goals.length ? "No goals match." : "No goals here."}</div>`}`;
  return { body };
}

// The profile's "Practicing now": the goals being worked on, read-only.
export async function practicing(ctx) {
  const ref = await ctx.ref();
  const [goals, counts] = await Promise.all([listGoals(ctx.db, ctx.user.id, ctx.game.id, {}), goalCounts(ctx.db, ctx.user.id, ctx.game.id, {})]);
  const items = sortByProjection(goalProgress(goals.filter((g) => g.status === "active"), counts, ctx.user.tz));
  return items.length ? goalOverview(ref, items, { tz: ctx.user.tz, rule: { window: GOAL_WINDOW, days: GOAL_DAYS } }) : "";
}

async function load(ctx) {
  const g = await getGoal(ctx.db, ctx.user.id, ctx.params.id);
  if (!g || g.game_id !== ctx.game.id) throw new HttpError(404, "No such goal.");
  return g;
}

export async function show(ctx) {
  const g = await load(ctx);
  const ref = await ctx.ref();
  const rows = await goalResults(ctx.db, g.id);
  // One hero: the Hero column would repeat it on every row.
  const multi = g.scope_kind !== "hero";
  const sum = rows.reduce((a, r) => [a[0] + r.correct, a[1] + r.total], [0, 0]);
  const checks = await goalCheckHistory(ctx.db, g.id);
  const tz = ctx.user.tz;
  const notice = ctx.url.searchParams.get("notice") === "coach"
    ? html`<div class="notice" role="status">The goal in front is from your coach, so it stays active. Ask them to move it, or finish it first.</div>`
    : ctx.url.searchParams.has("done")
    ? html`<div class="notice ok" role="status">Marked done. It's off Before you queue now, and a review will ask for its count now and then.${ctx.url.searchParams.get("next") ? html` <a href="/goals/${ctx.url.searchParams.get("next")}">Your next goal</a> is active.` : ""}</div>`
    : null;
  // Where it stands: the Progress tab's completion rule, for an active goal;
  // the spot-check schedule, for a done one.
  let stands = null;
  if (g.status === "done" && g.done_at) {
    stands = html`<div class="goal-stands"><span class="pace-k done">${raw(GRADE_ICONS.automatic)}Done ${fmtDate(g.done_at, tz)}</span><span class="small muted">Not shown before you queue. Next spot check: ${g.check_due_at <= new Date().toISOString() ? "the next" : "the first"} ${g.scope_kind === "all" ? "game" : html`game on ${goalScopeCell(ref, g)}`} you play${g.check_due_at <= new Date().toISOString() ? "" : ` from ${fmtDate(g.check_due_at, tz)}`}. Below target there puts it back in your queue.</span></div>`;
  } else if (g.status === "active" && !g.archived_at) {
    const p = goalPace(g, [...rows].reverse(), tz);
    if (p.state === "complete") stands = html`<div class="goal-stands"><span class="pace-k done">${raw(GRADE_ICONS.automatic)}Completed</span><span class="small muted">Last ${GOAL_WINDOW} games at target over ${p.days} play days.</span>${markDoneButton(g, "Mark done", "btn")}</div>`;
  }
  const body = html`
${notice}
<p class="sub">${goalScopeCell(ref, g)} · target ${g.target_pct}% · <span class="tag">${g.status}</span>${g.archived_at ? html` <span class="tag">archived</span>` : ""} ${originTag(g)}</p>
${stands}
<div class="grid2">
  <section class="panel"><dl class="kv">
    ${g.success_text && html`<dt>Success</dt><dd>${g.success_text}</dd>`}
    ${g.failure_text && html`<dt>Failure</dt><dd>${g.failure_text}</dd>`}
    <dt>Last ${rows.length} games</dt><dd>${meter(sum[0], sum[1], g.target_pct)}</dd>
  </dl></section>
</div>
<h2>Games</h2>
${rows.length ? html`<table class="goal-games"><thead><tr><th>Played</th>${multi && html`<th>Hero</th>`}<th>Map</th><th>Counts</th><th>Note</th></tr></thead><tbody>
${rows.map((r) => {
  const met = r.total > 0 && (100 * r.correct) / r.total >= g.target_pct;
  return html`<tr${met ? raw(' class="met"') : ""}>
  ${whenCell(r.played_at, ctx.user.tz, `/games/${r.match_id}`)}
  ${multi && html`<td>${tok(slotFace(ref, r.hero_id, "sm"), ref.name(r.hero_id))}</td>`}<td>${tok(mapThumb(ref, r.map_id), ref.name(r.map_id))}</td>
  <td class="gcount">${met ? html`<span class="met-k" title="At or above the ${g.target_pct}% target">${raw(GRADE_ICONS.applied)}<span class="vh">Target met</span></span>` : ""}${meter(r.correct, r.total, g.target_pct)}</td><td class="note">${r.note}</td>
</tr>`;
})}</tbody></table>` : html`<p class="faint">Not counted in any game yet.</p>`}
${checks.length ? html`<h2>Spot checks</h2>
<p class="sub">Counted in review after the goal was done, in games you didn't carry it into.</p>
<table class="goal-games"><thead><tr><th>Played</th><th>Map</th><th>Counts</th></tr></thead><tbody>
${checks.map((r) => {
  const met = r.total > 0 && (100 * r.correct) / r.total >= g.target_pct;
  return html`<tr${met ? raw(' class="met"') : ""}>
  ${whenCell(r.played_at, tz, `/games/${r.match_id}`)}<td>${tok(mapThumb(ref, r.map_id), ref.name(r.map_id))}</td>
  <td class="gcount">${r.total ? html`${met ? html`<span class="met-k" title="Held the ${g.target_pct}% target">${raw(GRADE_ICONS.applied)}<span class="vh">Held</span></span>` : ""}${meter(r.correct, r.total, g.target_pct)}` : html`<span class="faint">didn't come up</span>`}</td>
</tr>`;
})}</tbody></table>` : ""}`;
  return page(ctx, { title: g.title, heading: g.title, crumb: [["/plan", "Plan"]], actions: ctx.signedIn && html`${g.status === "queued" && !g.archived_at && html`<form method="post" action="/goals/${g.id}/activate" class="inline-form"><button class="btn">Make active</button></form>`}<a class="btn" href="/goals/${g.id}/edit">Edit</a>`, body });
}

// New and edit goal: the same one-panel layout as /log. "For" shows the
// picked hero, group or Any hero square beside its select.
export function goalForm(ctx, { ref, v, errors, action, title, suggest = null, extra = null }) {
  const editing = !suggest && !!ctx.params.id;
  const body = html`
<form class="form-page" method="post" action="${action}" data-pick-faces>
${extra}
${errorBox(errors)}
<div class="lp">
  ${formRow(html`<label for="g-title">Goal</label>`, "one thing to do every game", html`<input class="field" id="g-title" name="title" value="${v.title}" required maxlength="200" placeholder="Path to high ground before each fight">`)}
  ${formRow("For", null, html`<div class="row">${facePick(ref, { name: "scope", value: v.scope, any: "goal", select: html`<select class="field" name="scope" aria-label="Hero or group">${scopeSelectOptions(ref, "Any hero", v.scope)}</select>` })}</div>`)}
  ${formRow(html`<label for="g-target">Target</label>`, "share of chances done right", html`<div class="row" style="gap:10px"><span class="pct-in"><input class="field mono" id="g-target" type="number" name="target_pct" min="1" max="100" value="${v.target_pct}" required><span aria-hidden="true">%</span></span></div>`)}
  ${formRow("Counts", "optional", html`<div class="pair">
    <label class="fpick"><span class="fpick-k">Correct when</span><textarea class="field" name="success_text" placeholder="On high ground before the first shot">${v.success_text}</textarea></label>
    <label class="fpick"><span class="fpick-k">A miss when</span><textarea class="field" name="failure_text" placeholder="Took the fight from the low ground">${v.failure_text}</textarea></label>
  </div>`)}
  ${suggest ? noteRow(v) : formRow(editing ? "State" : "Queue", null, html`<div class="row" style="gap:10px 20px">
    ${editing ? html`<span class="tag">${v.status}</span>` : html`<label class="check small"><input type="checkbox" name="make_active" value="1"${v.make_active ? raw(" checked") : ""}>Make this the active goal now</label>`}
    ${editing && html`<label class="check small"><input type="checkbox" name="archived" value="1"${v.archived ? raw(" checked") : ""}>Archived</label>`}</div>
  <span class="tiny faint">${editing ? "A queued goal turns active when the active goal for its hero or group is marked done." : "If its hero or group already has an active goal, a new goal joins the back of the line and moves up on its own. Tick this to take over now; the current goal goes to the front of the line."}</span>`)}
</div>
${formActions(suggest ? "Send suggestion" : editing ? "Save changes" : "Save goal", suggest ? suggest.back : editing ? `/goals/${ctx.params.id}` : "/plan")}
${faceTemplate(ref)}
</form>`;
  return page(ctx, { title, heading: title, crumb: suggest ? [[suggest.back, suggest.name]] : [["/plan", "Plan"]], body, status: errors?.length ? 400 : 200 });
}

export async function form(ctx) {
  const ref = await ctx.ref();
  if (ctx.params.id) {
    const g = await load(ctx);
    const v = { ...g, scope: g.scope_ref ?? "", success_text: g.success_text ?? "", failure_text: g.failure_text ?? "", archived: !!g.archived_at };
    return goalForm(ctx, { ref, v, action: `/goals/${g.id}/edit`, title: "Edit goal" });
  }
  // ?scope= prefills "For" (the pre-queue panel links here for a hero
  // with no goal of its own); unknown ids are ignored.
  const want = ctx.url.searchParams.get("scope") ?? "";
  const scope = ref.heroes.some((h) => h.id === want) || ref.groups.some((g) => g.id === want) ? want : "";
  const v = { title: "", scope, target_pct: 80, make_active: false, success_text: "", failure_text: "", archived: false };
  return goalForm(ctx, { ref, v, action: "/goals/new", title: "New goal" });
}

// Shared by the goal form and the suggest-a-goal form.
export function readGoalForm(ref, f, existing = null) {
  const v = {
    title: f.get("title"), scope: f.get("scope"), target_pct: f.get("target_pct"), make_active: f.get("make_active") === "1", status: existing?.status,
    success_text: f.get("success_text"), failure_text: f.get("failure_text"), archived: f.get("archived") === "1",
  };
  const errors = [];
  if (!v.title) errors.push("The goal needs a title.");
  const pct = Number(v.target_pct);
  if (!Number.isInteger(pct) || pct < 1 || pct > 100) errors.push("Target is a whole number from 1 to 100.");
  let scope_kind = "all";
  if (v.scope) {
    if (ref.heroes.some((h) => h.id === v.scope)) scope_kind = "hero";
    else if (ref.groups.some((g) => g.id === v.scope)) scope_kind = "group";
    else errors.push("Unknown hero or group.");
  }
  let goal = null;
  if (!errors.length) {
    goal = { ...v, makeActive: v.make_active, target_pct: pct, scope_kind, scope_ref: v.scope || null, success_text: v.success_text || null, failure_text: v.failure_text || null };
  }
  return { v, errors, goal };
}

export async function save(ctx) {
  const ref = await ctx.ref();
  const existing = ctx.params.id ? await load(ctx) : null;
  const { v, errors, goal } = readGoalForm(ref, await readForm(ctx.request), existing);
  if (!errors.length) {
    const id = await saveGoal(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, id: ctx.params.id, goal });
    return redirect(`/goals/${id}`);
  }
  return goalForm(ctx, { ref, v, errors, action: ctx.params.id ? `/goals/${ctx.params.id}/edit` : "/goals/new", title: ctx.params.id ? "Edit goal" : "New goal" });
}

// Make a queued goal the active one for its scope (the goal page, the
// Practice plan). A player can't replace a coach's goal.
export async function activate(ctx) {
  const g = await load(ctx);
  const ok = await activateGoal(ctx.db, ctx.user.id, ctx.game.id, g.id);
  return redirect(ctx.url.searchParams.get("back") === "plan" ? `/plan${ctx.url.searchParams.get("h") ? `?h=${encodeURIComponent(ctx.url.searchParams.get("h"))}` : ""}` : `/goals/${g.id}${ok ? "" : "?notice=coach"}`);
}

// One click from the goal page or the Progress tab.
export async function done(ctx) {
  const g = await load(ctx);
  const next = await markDone(ctx.db, ctx.user.id, g.id);
  return redirect(`/goals/${g.id}?done=1${next ? `&next=${next}` : ""}`);
}

// --- The starter library: pick goals, add them to your list ---
// One section for every hero and one per role (Hayden, 2026-12-09). What you
// add is yours to edit and is tagged "Starter pack" wherever it shows.

export function librarySections(ctx, ref) {
  return (ctx.gameModule?.starterLibrary ?? [])
    .map((s) => {
      const scope = s.section ? ref.groups.find((g) => !g.owner_id && g.name === s.section) : null;
      if (s.section && !scope) return null;
      const scope_kind = scope ? "group" : "all";
      const scope_ref = scope ? scope.id : null;
      return { ...s, scope_ref, goals: s.goals.map((g, i) => ({ ...g, key: `${s.section ?? "all"}:${i}`, scope_kind, scope_ref, success_text: g.success, failure_text: g.failure })) };
    })
    .filter(Boolean);
}

async function renderLibrary(ctx, { errors = [], status = 200 } = {}) {
  const ref = await ctx.ref();
  const mine = await listGoals(ctx.db, ctx.user.id, ctx.game.id);
  const have = new Set(mine.map((g) => `${g.scope_ref ?? ""}|${g.title.toLowerCase()}`));
  const body = html`<form method="post" action="/goals/library" class="assign">
  ${errorBox(errors)}
  <p class="sub lg">Common goals to start from. Tick the ones you want and they're added to your list, where you can edit them like your own. Each carries a "Starter pack" tag so you can tell it from the ones you wrote. More than one active goal on a hero splits your attention, so a goal for a part of the game you already cover is queued behind your current one.</p>
  ${librarySections(ctx, ref).map((s) => html`<section class="panel">
    <div class="panel-h"><h2>${s.label}</h2></div>
    ${s.goals.map((g) => {
      const added = have.has(`${g.scope_ref ?? ""}|${g.title.toLowerCase()}`);
      return html`<label class="opt"><input type="checkbox" name="g" value="${g.key}"${added ? raw(" disabled") : ""}><span>
      <b>${g.title}</b>${added ? html` <span class="tag">on your list</span>` : ""}
      <span class="small muted">Correct: ${g.success_text}. A miss: ${g.failure_text}.</span></span></label>`;
    })}
  </section>`)}
  <div class="row"><button class="btn accent big">Add to my goals</button><a class="btn" href="/plan">Cancel</a></div>
</form>`;
  return page(ctx, { title: "Starter goals", heading: "Starter goals", eyebrow: "Goals", crumb: [["/plan", "Plan"]], body, status });
}

export const library = (ctx) => renderLibrary(ctx);

export async function addFromLibrary(ctx) {
  const ref = await ctx.ref();
  const want = new Set((await readForm(ctx.request)).getAll("g"));
  const goals = librarySections(ctx, ref).flatMap((s) => s.goals).filter((g) => want.has(g.key));
  if (!goals.length) return renderLibrary(ctx, { errors: ["Pick at least one goal."], status: 400 });
  await addStarterGoals(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, goals });
  return redirect("/plan");
}
