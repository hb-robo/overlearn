import { html, options, raw } from "../lib/html.js";
import { GRADE_ICONS } from "../icons.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { getGoal, goalResults, listGoals, saveGoal } from "../data/goals.js";
import { errorBox, mapThumb, meter, page, slotFace, tok, whenCell } from "./layout.js";

import { goalScopeCell, goalsTable } from "./goal-bits.js";
import { scopeSelectOptions } from "./cue-bits.js";
const STATUS = [{ value: "active", label: "Active" }, { value: "queued", label: "Queued" }, { value: "done", label: "Done" }];

// The Goals tab of the profile.
export async function section(ctx) {
  const ref = await ctx.ref();
  const archived = ctx.url.searchParams.get("archived") === "1";
  const goals = await listGoals(ctx.db, ctx.user.id, ctx.game.id, { archived });
  const body = html`
<div class="bar"><div class="tabs"><a href="/profile/goals"${archived ? "" : raw(' class="on"')}>Current</a><a href="/profile/goals?archived=1"${archived ? raw(' class="on"') : ""}>Archived</a></div>${ctx.signedIn && html`<a class="btn" href="/goals/new">New goal</a>`}</div>
<p class="sub">Process goals, counted correct out of total each game.</p>
${goals.length ? goalsTable(ref, goals) : html`<div class="empty">No goals here.</div>`}`;
  return { body };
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
  const body = html`
<p class="sub">${goalScopeCell(ref, g)} · target ${g.target_pct}% · <span class="tag">${g.status}</span>${g.archived_at ? html` <span class="tag">archived</span>` : ""}</p>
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
})}</tbody></table>` : html`<p class="faint">Not counted in any game yet.</p>`}`;
  return page(ctx, { title: g.title, heading: g.title, crumb: [["/profile", "Profile"], ["/profile/goals", "Goals"]], actions: ctx.signedIn && html`<a class="btn" href="/goals/${g.id}/edit">Edit</a>`, body });
}

function goalForm(ctx, { ref, v, errors, action, title }) {
  const body = html`
${errorBox(errors)}
<form class="stack panel" method="post" action="${action}">
  <label>Goal<input name="title" value="${v.title}" required maxlength="200" placeholder="Path to high ground before each fight"></label>
  <div class="row">
    <label>For<select name="scope">${scopeSelectOptions(ref, "Any hero", v.scope)}</select></label>
    <label>Target %<input type="number" name="target_pct" min="1" max="100" value="${v.target_pct}" required></label>
    <label>Status<select name="status">${options(STATUS, v.status)}</select></label>
  </div>
  <label>Counts as correct when<textarea name="success_text">${v.success_text}</textarea></label>
  <label>Counts as a miss when<textarea name="failure_text">${v.failure_text}</textarea></label>
  <label class="check"><input type="checkbox" name="archived" value="1"${v.archived ? raw(" checked") : ""}> Archived</label>
  <div><button class="primary">Save</button> <a class="btn" href="${ctx.params.id ? `/goals/${ctx.params.id}` : "/profile/goals"}">Cancel</a></div>
</form>`;
  return page(ctx, { title, heading: title, crumb: [["/profile", "Profile"], ["/profile/goals", "Goals"]], body, status: errors?.length ? 400 : 200 });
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
  const v = { title: "", scope, target_pct: 80, status: "active", success_text: "", failure_text: "", archived: false };
  return goalForm(ctx, { ref, v, action: "/goals/new", title: "New goal" });
}

export async function save(ctx) {
  const ref = await ctx.ref();
  if (ctx.params.id) await load(ctx);
  const f = await readForm(ctx.request);
  const v = {
    title: f.get("title"), scope: f.get("scope"), target_pct: f.get("target_pct"), status: f.get("status"),
    success_text: f.get("success_text"), failure_text: f.get("failure_text"), archived: f.get("archived") === "1",
  };
  const errors = [];
  if (!v.title) errors.push("The goal needs a title.");
  const pct = Number(v.target_pct);
  if (!Number.isInteger(pct) || pct < 1 || pct > 100) errors.push("Target is a whole number from 1 to 100.");
  if (!STATUS.some((s) => s.value === v.status)) errors.push("Unknown status.");
  let scope_kind = "all";
  if (v.scope) {
    if (ref.heroes.some((h) => h.id === v.scope)) scope_kind = "hero";
    else if (ref.groups.some((g) => g.id === v.scope)) scope_kind = "group";
    else errors.push("Unknown hero or group.");
  }
  if (!errors.length) {
    const goal = { ...v, target_pct: pct, scope_kind, scope_ref: v.scope || null, success_text: v.success_text || null, failure_text: v.failure_text || null };
    const id = await saveGoal(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, id: ctx.params.id, goal });
    return redirect(`/goals/${id}`);
  }
  return goalForm(ctx, { ref, v, errors, action: ctx.params.id ? `/goals/${ctx.params.id}/edit` : "/goals/new", title: ctx.params.id ? "Edit goal" : "New goal" });
}
