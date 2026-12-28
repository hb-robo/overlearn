import { logEvent } from "../data/practice/sources.js";
import { originLine, originTag } from "./origin-bits.js";
import { creditEditable, creditOf } from "../data/practice/provenance.js";
import { html, options, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate, fmtDateTime } from "../lib/time.js";
import { cueHistory, getCue, saveCue, sortByProgress, STATES } from "../data/practice/cues.js";

export { sortByProgress };
import { LEARNED_STREAK } from "../data/practice/schedule.js";
import { owedAfterWidening } from "../data/log/review.js";
import { mapMatches, refsOverlap } from "../data/ref.js";
import { cueMap, joinRefs, splitRefs } from "../lib/refs.js";
import { scopeFromFields, scopeToFields } from "../data/practice/scope.js";
import { cueScope, foldOlderIf, gradeBar, gradeTag, ifParts, isMapRef, isScopeRef, olderIf, scopeArt, scopePhrase, stateTag, streakDots } from "./cue-bits.js";
import { errorBox, page, whenCell } from "./layout.js";
import { linkedSource } from "./sources.js";
import { creditRow, faceTemplate, formActions, formRow, mapPicker, noteRow, readCredit, scopePicker, seg } from "./form-bits.js";

// If and Then as their own columns, the grade split as one bar, and when
// it comes up next. Scope, state and full history are on the cue's page.
// Also used by the example profile, whose rows have no href.
export const cuesTable = (cues) => html`<table class="cues">
<thead><tr><th>If</th><th>Then</th><th>Status</th><th>Automatic days</th><th class="u-w150">Grades</th><th class="r">Seen</th></tr></thead>
<tbody>${cues.map((c) => html`<tr${c.href ? raw(' class="rowlink"') : ""}>
  <td>${c.href ? html`<a class="stretch" href="${c.href}">${c.if.icons ?? c.if.scope}</a>` : c.if.icons ?? c.if.scope}${c.if.extra ? html`<span class="if-extra">${c.if.extra}</span>` : ""}</td>
  <td class="then">${c.then_text}</td>
  <td>${stateTag(c.state)} ${originTag(c)}${c.needs_review ? html` <span class="tag late" title="Only names a hero: nothing in the game triggers it. Add a map, ally or enemy, or make it a goal.">needs review</span>` : ""}${c.older_if ? html` <span class="tag late" title="Its If was typed before the pickers. Open it to move that text into the Then.">older If</span>` : ""}</td>
  <td>${streakDots(Math.min(LEARNED_STREAK, c.automatic_streak))}<span class="vh">${c.automatic_streak} of ${LEARNED_STREAK} days</span></td>
  <td>${gradeBar(c, { icons: true, count: false })}${c.open_gaps > 0 ? html`<span class="tag bad u-mt6">owes ${c.open_gaps}</span>` : ""}</td>
  <td class="r num muted">${["missed", "late", "applied", "automatic"].reduce((n, k) => n + (c[k] ?? 0), 0) || ""}</td>
</tr>`)}</tbody></table>`;

// "As Ana" and nothing else: no map, ally or enemy triggers it, so it reads
// like a goal and is flagged for review (the form refuses new ones).
export const needsReview = (c) => c.scope.me.length > 0 && !c.scope.map.length && !c.scope.ally.length && !c.scope.enemy.length && !c.archived_at;

// Cue filters. One entry per filter; the form, the active count, the links
// and the matching all read this list, so a new filter is one entry.
//   kind "scope": a hero or group picked into one of the cue's slots; a cue
//   matches when its slot names that hero or a group sharing a hero (an
//   unset slot matches nothing).
export const FILTERS = [
  { key: "me", label: "Playing", kind: "scope", slot: "me" },
  { key: "with", label: "With", kind: "scope", slot: "ally" },
  { key: "vs", label: "Against", kind: "scope", slot: "enemy" },
  { key: "map", label: "Map", kind: "map" },
  { key: "q", label: "Wording", kind: "text" },
  { key: "owes", label: "Owes grades", kind: "check" },
];

// Read the active filters from the query string (unknown values dropped).
export function readCueFilters(ref, q) {
  const out = {};
  for (const f of FILTERS) {
    const v = q.get(f.key) ?? "";
    if (!v) continue;
    if (f.kind === "scope" && isScopeRef(ref, v)) out[f.key] = v;
    else if (f.kind === "map" && ref.maps.some((m) => m.id === v)) out[f.key] = v;
    else if (f.kind === "text") out[f.key] = v.slice(0, 60);
    else if (f.kind === "check" && v === "1") out[f.key] = "1";
  }
  return out;
}

export function filterCues(ref, cues, active) {
  return cues.filter((c) =>
    FILTERS.every((f) => {
      const v = active[f.key];
      if (!v) return true;
      if (f.kind === "scope") return refsOverlap(ref, v, c.scope[f.slot]);
      if (f.kind === "map") return !cueMap(c).length ? false : mapMatches(ref, cueMap(c), v);
      if (f.kind === "text") return `${c.then_text} ${c.if_text ?? ""}`.toLowerCase().includes(v.toLowerCase());
      return c.open_gaps > 0;
    }),
  );
}

// One filter's input (shared by the Cues list and the Plan page).
export function cueFilterField(ref, f, v) {
  if (f.kind === "scope") return html`<div class="pickf"><span>${f.label}</span>${scopePicker(ref, { name: f.key, value: v, anyLabel: "Any", label: f.label, autosubmit: true, cls: "" })}</div>`;
  if (f.kind === "map") return html`<div class="pickf"><span>${f.label}</span>${mapPicker(ref, { name: f.key, value: v, label: f.label, autosubmit: true, cls: "", groups: false })}</div>`;
  if (f.kind === "text") return html`<label>${f.label}<input type="search" name="${f.key}" value="${v}" maxlength="60" placeholder="Contains…" data-autosubmit></label>`;
  return html`<label class="check"><input type="checkbox" name="${f.key}" value="1" data-autosubmit${v ? raw(" checked") : ""}> ${f.label}</label>`;
}

async function load(ctx) {
  const c = await getCue(ctx.db, ctx.user.id, ctx.params.id);
  if (!c || c.game_id !== ctx.game.id) throw new HttpError(404, "No such cue.");
  return c;
}

export async function show(ctx) {
  const c = await load(ctx);
  const ref = await ctx.ref();
  const h = await cueHistory(ctx.db, c.id);
  const tz = ctx.user.tz;
  const owed = Number(ctx.url.searchParams.get("owed")) || 0;
  const counts = {};
  for (const g of h.grades) counts[g.grade] = (counts[g.grade] ?? 0) + 1;
  const recent = h.grades.filter((g) => g.grade !== "not_seen").slice(0, 12).reverse();
  const body = html`
${ctx.signedIn && !c.archived_at && olderIf(ref, c) && html`<div class="notice" role="status">This cue's If was typed before the pickers. <a href="/cues/${c.id}/edit">Move it into the Then</a></div>`}
${owed > 0 && html`<div class="notice" role="status">The wider scope fits ${owed} earlier game${owed === 1 ? "" : "s"} whose replay you can still watch. ${owed === 1 ? "It owes" : "They owe"} this cue a grade, listed below.</div>`}
<p class="sub">${cueScope(ref, c)} · ${stateTag(c.state)}${c.archived_at ? html` <span class="tag">archived</span>` : ""}${c.source === "owdb" ? html` <span class="tag">imported</span>` : ""} ${originTag(c)}</p>
${originLine(c)}
<div class="grid2">
  <section class="panel box"><dl class="kv cue"><dt>If</dt><dd>${ifParts(ref, c).art ?? ifParts(ref, c).scope}${ifParts(ref, c).extra ? html`<span class="if-extra">${ifParts(ref, c).extra}</span>` : ""}</dd><dt>Then</dt><dd>${c.then_text}</dd></dl></section>
  <section class="panel box"><dl class="kv">
    <dt>Due</dt><dd>${c.state === "learning" ? "every game in scope" : c.due_at ? fmtDate(c.due_at, tz) : "—"}</dd>
    <dt>Interval</dt><dd class="num">${c.interval_days} days</dd>
    <dt>Automatic days</dt><dd>${streakDots(Math.min(3, c.automatic_streak))}<span class="num">${c.automatic_streak} of 3</span></dd>
  </dl></section>
</div>
<section class="panel"><div class="panel-h"><h2>When it came up</h2><span class="aside">${counts.not_seen ? `${counts.not_seen} more game${counts.not_seen === 1 ? "" : "s"} in scope where it didn't come up.` : ""}</span></div>
  ${gradeBar(counts, { legend: true })}
  ${recent.length ? html`<div class="row small muted u-gap8">Last ${recent.length}, oldest first <span class="gstrip">${recent.map((g) => html`<i class="g-${g.grade}" title="${fmtDateTime(g.played_at, tz)} · ${ref.name(g.map_id)} · ${g.grade}"></i>`)}</span></div>` : ""}
</section>
${h.gaps.length ? html`<h2>Owed grades</h2><table><tbody>${h.gaps.map((g) => html`<tr>
  ${whenCell(g.played_at, tz, `/games/${g.match_id}/review`)}<td>${ref.name(g.map_id)}</td>
  <td class="faint">${g.reason === "widened" ? "fits the widened scope; replay still live" : g.old_status === "scheduled" ? "old tracker had graduated it" : "left blank in the old tracker"}</td></tr>`)}</tbody></table>` : ""}
<h2>Grades</h2>
${h.grades.length ? html`<table><tbody>${h.grades.map((g) => html`<tr>
  ${whenCell(g.played_at, tz, `/games/${g.match_id}`)}<td>${ref.name(g.map_id)}</td><td class="r">${gradeTag(g.grade)}</td></tr>`)}</tbody></table>`
  : html`<p class="faint">Not graded yet.</p>`}
${h.lessons.length ? html`<h2>Wording history</h2><table><tbody>${h.lessons.map((l) => html`<tr>
  ${whenCell(l.played_at, tz, l.match_id ? `/games/${l.match_id}` : null)}<td>${l.kind === "new" ? "Written" : l.match_id ? "Rewritten in review" : "Edited"}</td>
  <td class="muted">${l.before_if ? `was: ${l.before_if} → ${l.before_then}` : ""}</td></tr>`)}</tbody></table>` : ""}`;
  return page(ctx, { title: "Cue", heading: "Cue", crumb: [["/plan", "Plan"]], actions: ctx.signedIn && html`<a class="btn" href="/cues/${c.id}/edit">Edit</a>`, body });
}

// New and edit cue: the same one-panel layout as /log. The If is five
// pickers, each with its picture; the cue reads back below the Then with
// the same pictures cues show everywhere else.
export function cueForm(ctx, { ref, v, errors, action, title, suggest = null, extra = null, before = null }) {
  const editing = !suggest && !!ctx.params.id;
  // Parts grouped by map; Stadium rounds last within each map. The browser
  // offers only the picked map's parts.
  const partOpts = html`${options([{ value: "", label: "Whole map" }], v.part_id)}${ref.maps.filter((m) => ref.parts.some((p) => p.map_id === m.id)).map(
    (m) => html`<optgroup label="${m.name}" data-map="${m.id}">${options(
      [...ref.partsFor(m.id, false), ...ref.partsFor(m.id, true)].map((p) => ({ value: p.id, label: `${m.name}: ${p.label}` })),
      v.part_id,
    )}</optgroup>`,
  )}`;
  const pick = (label, name, anyLabel) => html`<div class="fpick"><span class="fpick-k">${label}</span>${scopePicker(ref, { name, value: v[name], anyLabel, label, multi: true })}</div>`;
  const art = scopeArt(ref, v);
  const then = String(v.then_text ?? "").trim().replace(/[.\s]+$/, "");
  const body = html`
${before}
<form class="form-page" method="post" action="${action}" data-cue-form>
${extra}
${v.source_id ? html`<input type="hidden" name="source_id" value="${v.source_id}">` : ""}
${errorBox(errors)}
<div class="lp">
  ${formRow("If", "the context that triggers it", html`<div class="if-grid">
    ${pick("Playing", "me_ref", "Any hero")}
    <div class="if-map">
      <div class="fpick"><span class="fpick-k">Map</span>${mapPicker(ref, { name: "map_id", value: v.map_id, anyLabel: "Any map", label: "Map", multi: true })}</div>
      ${ref.parts.length ? html`<label class="fpick"><span class="fpick-k">Part</span><select class="field" name="part_id">${partOpts}</select></label>` : html`<input type="hidden" name="part_id" value="">`}
    </div>
    ${pick("With", "ally_ref", "Anyone")}
    ${pick("Against", "enemy_ref", "Anyone")}
  </div>
  ${v.was_if ? html`<div class="notice older-if" role="status"><input type="hidden" name="was_if" value="${v.was_if}">Typed before the pickers: <q>${v.was_if}</q>. ${v.was_if_pick ? "It names who or where, so it's picked above." : "It's a situation, so it's moved into the Then below. Check the wording."} Save to keep it, or cancel to leave the cue as it was.</div>` : ""}
`, { cue: true })}
  ${formRow(html`<label for="c-then">Then</label>`, "what to do when it comes up", html`<textarea class="field" id="c-then" name="then_text" required placeholder="hold sleep until he commits bubble when he jumps the backline">${v.then_text}</textarea>
  <p class="cue-reads" data-cue-preview>${art ? html`${art}, ${then || "…"}.` : "Pick a map, ally or enemy above."}</p>`, { cue: true })}
  ${suggest || v.credit_editable === false ? "" : creditRow(v)}
  ${suggest ? (suggest.noNote ? "" : noteRow(v)) : formRow("State", "grades set this", html`<div class="row u-gap-10-20">${seg("state", STATES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })), v.state, { label: "State" })}<label class="check small"><input type="checkbox" name="archived" value="1"${v.archived ? raw(" checked") : ""}>Archived</label></div>
  <span class="tiny faint">State changes from grades on the next review; set it here only to correct it.</span>`)}
</div>
${formActions(suggest ? suggest.submit : editing ? "Save changes" : "Save cue", suggest ? suggest.back : editing ? `/cues/${ctx.params.id}` : "/plan")}
${faceTemplate(ref, { maps: true })}
</form>`;
  return page(ctx, { title, heading: title, crumb: suggest ? [[suggest.back, suggest.name]] : [["/plan", "Plan"]], body, status: errors?.length ? 400 : 200 });
}

// Form fields. me_ref, map_id, ally_ref and enemy_ref hold comma text in the
// form; the saved cue gets them as lists (cue.scope).
const FIELDS = ["if_text", "then_text", "me_ref", "map_id", "part_id", "ally_ref", "enemy_ref", "state"];

export async function form(ctx) {
  const ref = await ctx.ref();
  if (ctx.params.id) {
    const c = await load(ctx);
    const v = Object.fromEntries(FIELDS.map((k) => [k, c[k] ?? ""]));
    Object.assign(v, scopeToFields(c.scope));
    v.archived = !!c.archived_at;
    Object.assign(v, creditOf(c));
    v.credit_editable = creditEditable(c);
    // Guided cleanup: an older If opens already moved, into the picks
    // when it only names one, otherwise into the Then. Saving clears it.
    const older = olderIf(ref, c);
    if (older) {
      const fold = foldOlderIf(ref, c, older);
      Object.assign(v, fold.picks ?? { then_text: fold.then });
      v.was_if = older;
      v.was_if_pick = !!fold.picks;
    }
    v.scope = scopeFromFields(v);
    return cueForm(ctx, { ref, v, action: `/cues/${c.id}/edit`, title: "Edit cue" });
  }
  const v = Object.fromEntries(FIELDS.map((k) => [k, ""]));
  v.state = "learning";
  v.source_id = (await linkedSource(ctx))?.id ?? "";
  return cueForm(ctx, { ref, v, action: "/cues/new", title: "New cue" });
}

// Shared by the cue form and the suggest-a-cue form. isNew: the "a hero alone
// isn't a trigger" rule applies to new cues only.
export function readCueForm(ref, f, { isNew, suggest = false }) {
  // Hero and map slots take any number of picks (a multi-select): one
  // comma-separated list each.
  const list = (k) => joinRefs((f.getAll ? f.getAll(k) : [f.get(k)]).flatMap(splitRefs));
  const v = Object.fromEntries(FIELDS.map((k) => [k, ["me_ref", "ally_ref", "enemy_ref", "map_id"].includes(k) ? list(k) : f.get(k)]));
  v.source_id = f.get("source_id") || "";
  v.archived = f.get("archived") === "1";
  v.was_if = String(f.get("was_if") ?? "").trim().slice(0, 500);
  v.was_if_pick = !!v.was_if && !!foldOlderIf(ref, {}, v.was_if).picks;
  // The If is built from the pickers, like the review builder writes it.
  // Saving a cue clears any If text typed before the pickers (the edit
  // form opens with it already moved into the picks or the Then).
  v.scope = scopeFromFields(v);
  v.if_text = scopePhrase(ref, v) || "";
  const errors = [];
  Object.assign(v, readCredit(f, errors));
  v.scope = scopeFromFields(v);
  const context = v.scope.map.length || v.scope.ally.length || v.scope.enemy.length;
  if (!scopePhrase(ref, v)) errors.push("Pick the context for this cue: a map, who you're with or who you're against.");
  // Hero-only lessons are goals: nothing in the game triggers them.
  else if (isNew && !context) errors.push("A hero alone isn't a trigger the game hands you. Add a map, ally or enemy, or make it a goal instead.");
  if (!v.then_text) errors.push("A cue needs a then.");
  if (![v.scope.me, v.scope.ally, v.scope.enemy].every((ids) => isScopeRef(ref, ids))) errors.push("Unknown hero or group.");
  if (!isMapRef(ref, v.scope.map)) errors.push("Unknown map.");
  if (v.part_id && !(v.scope.map.length === 1 && ref.parts.some((p) => p.id === v.part_id && p.map_id === v.scope.map[0]))) errors.push("A part needs its map picked too.");
  if (!suggest && !STATES.includes(v.state)) errors.push("Unknown state.");
  return { v, errors };
}

export async function save(ctx) {
  const ref = await ctx.ref();
  if (ctx.params.id) await load(ctx);
  const { v, errors } = readCueForm(ref, await readForm(ctx.request), { isNew: !ctx.params.id });
  if (!errors.length) {
    const cue = Object.fromEntries(["if_text", "then_text", "part_id", "state"].map((k) => [k, v[k] || null]));
    cue.scope = v.scope;
    cue.archived = v.archived;
    cue.credit_text = v.credit_text;
    cue.credit_url = v.credit_url;
    if (!ctx.params.id) cue.source_id = (await linkedSource(ctx, v.source_id))?.id ?? null;
    const before = ctx.params.id ? await getCue(ctx.db, ctx.user.id, ctx.params.id) : null;
    const id = await saveCue(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, id: ctx.params.id, cue });
    // A wider scope reaches games it didn't before; the ones whose replay
    // can still be watched now owe this cue a grade.
    let owed = 0;
    if (before && !cue.archived) owed = await owedAfterWidening(ctx.db, ref, ctx.game, before, await getCue(ctx.db, ctx.user.id, id));
    if (cue.source_id) {
      if (!ctx.params.id) await logEvent(ctx.db, cue.source_id, "added", "cue", id, cue.then_text);
      return redirect(`/sources/${cue.source_id}`);
    }
    return redirect(`/cues/${id}${owed ? `?owed=${owed}` : ""}`);
  }
  return cueForm(ctx, { ref, v, errors, action: ctx.params.id ? `/cues/${ctx.params.id}/edit` : "/cues/new", title: ctx.params.id ? "Edit cue" : "New cue" });
}
