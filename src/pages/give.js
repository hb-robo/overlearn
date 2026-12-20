// One page for handing someone a goal or cue (Hayden, 2026-12-10): a coach
// assigning to a student (/coach/assign/<link>) and a player suggesting
// (/u/<name>/suggest) share it. Top: search for one you already have, with
// pictures (the site's picker). Below: write a new one with the normal goal
// or cue form. Starter goals are in the search for coaches only.
import { html } from "../lib/html.js";
import { coachOwn } from "../data/coaching.js";
import { cueForm, readCueForm } from "./cues.js";
import { goalForm, librarySections, readGoalForm } from "./goals.js";
import { ANY_HERO_FACE, goalFace } from "./goal-bits.js";
import { itemPicker } from "./form-bits.js";
import { mapThumb, slotFace } from "./layout.js";
import { cueMap, splitRefs } from "../lib/refs.js";

const GOAL_KEYS = ["scope_kind", "scope_ref", "title", "success_text", "failure_text", "target_pct"];
const CUE_KEYS = ["if_text", "then_text", "me_ref", "map_id", "map_ref", "part_id", "ally_ref", "enemy_ref"];
const pickGoal = (g) => ({ kind: "goal", item: Object.fromEntries(GOAL_KEYS.map((k) => [k, g[k] ?? null])) });
const pickCue = (c) => ({ kind: "cue", item: { ...Object.fromEntries(CUE_KEYS.map((k) => [k, c[k] ?? null])), id: c.id } });

const scopeName = (ref, g) => (g.scope_ref ? ref.name(g.scope_ref) : "Any hero");
const cueHint = (ref, c) =>
  [c.me_ref && ref.name(c.me_ref), cueMap(c) && ref.name(cueMap(c)), c.ally_ref && `with ${ref.name(c.ally_ref)}`, c.enemy_ref && `vs ${ref.name(c.enemy_ref)}`].filter(Boolean).join(" · ") || "Any hero";
const cueFace = (ref, c) => (cueMap(c) ? mapThumb(ref, splitRefs(cueMap(c))[0]) : slotFace(ref, splitRefs(c.me_ref || c.ally_ref || c.enemy_ref)[0], "", { tip: false }) ?? ANY_HERO_FACE);

// What the search offers for this tab, grouped for the picker.
async function searchItems(ctx, ref, kind, { starter }) {
  const own = await coachOwn(ctx.db, ctx.user.id, ctx.game.id);
  if (kind === "cue") return own.cues.map((c) => ({ value: `c:${c.id}`, group: "Your cues", name: c.then_text, hint: cueHint(ref, c), face: cueFace(ref, c) }));
  const mine = own.goals.map((g) => ({ value: `g:${g.id}`, group: "Your goals", name: g.title, hint: `${scopeName(ref, g)} · ${g.target_pct}%`, face: goalFace(ref, g) }));
  if (!starter) return mine;
  const lib = librarySections(ctx, ref).flatMap((s) => s.goals.map((g) => ({ value: `s:${g.key}`, group: `Starter goals: ${s.label}`, name: g.title, hint: "Starter pack", face: goalFace(ref, g) })));
  return [...mine, ...lib];
}

// The picked key -> { kind, item }, or null. Only what the search offered.
export async function resolvePick(ctx, ref, key, { starter }) {
  const own = await coachOwn(ctx.db, ctx.user.id, ctx.game.id);
  if (key?.startsWith("g:")) { const g = own.goals.find((x) => x.id === key.slice(2)); return g && pickGoal(g); }
  if (key?.startsWith("c:")) { const c = own.cues.find((x) => x.id === key.slice(2)); return c && pickCue(c); }
  if (starter && key?.startsWith("s:")) {
    const g = librarySections(ctx, ref).flatMap((s) => s.goals).find((x) => `s:${x.key}` === key);
    return g && pickGoal({ ...g, target_pct: g.target_pct ?? 80 });
  }
  return null;
}

export { readGoalForm, readCueForm };

// mode.base: where the forms post (<base>/goal, <base>/cue, <base>/pick).
// mode.noun: "Assign" | "Suggest". starter: offer starter goals.
export async function renderGive(ctx, { base, title, backHref, backName, kind, intro, noun, starter, noNote, v, errors }) {
  const ref = await ctx.ref();
  const items = await searchItems(ctx, ref, kind, { starter });
  const tabs = html`<nav class="seg-tabs" aria-label="What to ${noun.toLowerCase()}"><a class="btn sm${kind === "goal" ? " accent" : ""}" href="${base}?kind=goal">Goal</a><a class="btn sm${kind === "cue" ? " accent" : ""}" href="${base}?kind=cue">Cue</a></nav>`;
  const find = html`<form class="panel give-find" method="post" action="${base}/pick">
  <div class="panel-h"><h2>Find one you already have</h2><span class="aside">${kind === "cue" ? "Your cues." : starter ? "Your goals and the starter goals." : "Your goals."} Search by title, hero or map.</span></div>
  ${items.length ? html`<div class="row" style="gap:10px;flex-wrap:wrap">${itemPicker({ name: "pick", items, anyLabel: kind === "cue" ? "Search your cues" : "Search your goals", label: `Find a ${kind}` })}<button class="btn solid">${noun} this</button></div>` : html`<p class="small muted">You have no ${kind}s yet. Write one below.</p>`}
</form>`;
  const before = html`${intro}${tabs}${find}`;
  const ctxForm = { ref, errors, title, suggest: { back: backHref, name: backName, noNote: !!noNote, submit: noun === "Assign" ? `Assign ${kind}` : "Send suggestion" }, action: `${base}/${kind}`, before, extra: html`<h2 class="give-or">Or write a new ${kind}</h2>` };
  return kind === "cue"
    ? cueForm(ctx, { ...ctxForm, v: v ?? { if_text: "", then_text: "", me_ref: "", map_id: "", part_id: "", ally_ref: "", enemy_ref: "", state: "learning", note: "" } })
    : goalForm(ctx, { ...ctxForm, v: v ?? { title: "", scope: "", target_pct: 80, success_text: "", failure_text: "", note: "" } });
}
