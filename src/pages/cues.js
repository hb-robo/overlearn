import { html, options, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate, fmtDateTime } from "../lib/time.js";
import { cueHistory, getCue, listCues, saveCue, STATES } from "../data/cues.js";
import { owedAfterWidening } from "../data/matches.js";
import { scopeOptions } from "../data/ref.js";
import { cueScope, cueSentence, gradeBar, gradeTag, ifParts, scopePhrase, stateTag, streakDots } from "./cue-bits.js";
import { errorBox, page } from "./layout.js";

// When a cue comes up next: learning cues come up every game in scope.
export const nextLabel = (c, tz) =>
  c.state === "suggested" ? html`<span class="tag info">suggested</span>` : c.state === "learning" ? "every game" : c.due_at ? fmtDate(c.due_at, tz) : "—";

// If and Then as their own columns, the grade split as one bar, and when
// it comes up next. Scope, state and full history are on the cue's page.
// Also used by the example profile, whose rows have no href.
export const cuesTable = (cues) => html`<table class="cues">
<thead><tr><th>If</th><th>Then</th><th style="width:150px">Grades</th><th>Next</th></tr></thead>
<tbody>${cues.map((c) => html`<tr${c.href ? raw(' class="rowlink"') : ""}>
  <td>${c.href ? html`<a class="stretch" href="${c.href}">${c.if.art ?? c.if.scope}</a>` : c.if.art ?? c.if.scope}${c.if.extra ? html`<span class="if-extra">${c.if.extra}</span>` : ""}</td>
  <td class="then">${c.then_text}</td>
  <td>${gradeBar(c)}${c.open_gaps > 0 ? html`<span class="tag bad" style="margin-top:6px">owes ${c.open_gaps}</span>` : ""}</td>
  <td class="num muted nowrap">${c.next}</td>
</tr>`)}</tbody></table>`;

// The Cues tab of the profile.
export async function section(ctx) {
  const ref = await ctx.ref();
  const q = ctx.url.searchParams;
  const archived = q.get("archived") === "1";
  const state = STATES.includes(q.get("state")) ? q.get("state") : null;
  const cues = await listCues(ctx.db, ctx.user.id, ctx.game.id, { state, archived });
  const tab = (href, label, on) => html`<a href="${href}"${on ? raw(' class="on"') : ""}>${label}</a>`;
  const body = html`
<div class="bar"><div class="tabs">
  ${tab("/profile/cues", "All", !state && !archived)}
  ${STATES.map((s) => tab(`/profile/cues?state=${s}`, s[0].toUpperCase() + s.slice(1), state === s && !archived))}
  ${tab("/profile/cues?archived=1", "Archived", archived)}
</div>${ctx.signedIn && html`<a class="btn" href="/cues/new">New cue</a>`}</div>
<p class="sub">If-then checks that come up by hero, map and matchup.</p>
${cues.length ? cuesTable(cues.map((c) => ({ ...c, if: ifParts(ref, c), href: `/cues/${c.id}`, next: nextLabel(c, ctx.user.tz) }))) : html`<div class="empty">No cues here.</div>`}`;
  return { body };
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
${owed > 0 && html`<div class="notice" role="status">The wider scope fits ${owed} earlier game${owed === 1 ? "" : "s"} whose replay you can still watch. ${owed === 1 ? "It owes" : "They owe"} this cue a grade, listed below.</div>`}
<p class="sub">${cueScope(ref, c)} · ${stateTag(c.state)}${c.archived_at ? html` <span class="tag">archived</span>` : ""}${c.source === "owdb" ? html` <span class="tag">imported</span>` : ""}</p>
<div class="grid2">
  <section class="panel box"><dl class="kv cue"><dt>If</dt><dd>${ifParts(ref, c).art ?? ifParts(ref, c).scope}${ifParts(ref, c).extra ? html`<span class="if-extra">${ifParts(ref, c).extra}</span>` : ""}</dd><dt>Then</dt><dd>${c.then_text}</dd></dl></section>
  <section class="panel box"><dl class="kv">
    <dt>Due</dt><dd>${c.state === "learning" ? "every game in scope" : c.due_at ? fmtDate(c.due_at, tz) : "—"}</dd>
    <dt>Interval</dt><dd class="num">${c.interval_days} days</dd>
    <dt>Automatic streak</dt><dd>${streakDots(Math.min(3, c.automatic_streak))}<span class="num">${c.automatic_streak} of 3</span></dd>
  </dl></section>
</div>
<section class="panel"><div class="panel-h"><h2>When it came up</h2><span class="aside">${counts.not_seen ? `${counts.not_seen} more game${counts.not_seen === 1 ? "" : "s"} in scope where it didn't come up.` : ""}</span></div>
  ${gradeBar(counts, { legend: true })}
  ${recent.length ? html`<div class="row small muted" style="gap:8px">Last ${recent.length}, oldest first <span class="gstrip">${recent.map((g) => html`<i class="g-${g.grade}" title="${fmtDateTime(g.played_at, tz)} · ${ref.name(g.map_id)} · ${g.grade}"></i>`)}</span></div>` : ""}
</section>
${h.gaps.length ? html`<h2>Owed grades</h2><table><tbody>${h.gaps.map((g) => html`<tr>
  <td class="num"><a href="/games/${g.match_id}/review">${fmtDateTime(g.played_at, tz)}</a></td><td>${ref.name(g.map_id)}</td>
  <td class="faint">${g.reason === "widened" ? "fits the widened scope; replay still live" : g.old_status === "scheduled" ? "old tracker had graduated it" : "left blank in the old tracker"}</td></tr>`)}</tbody></table>` : ""}
<h2>Grades</h2>
${h.grades.length ? html`<table><tbody>${h.grades.map((g) => html`<tr>
  <td class="num"><a href="/games/${g.match_id}">${fmtDateTime(g.played_at, tz)}</a></td><td>${ref.name(g.map_id)}</td><td class="r">${gradeTag(g.grade)}</td></tr>`)}</tbody></table>`
  : html`<p class="faint">Not graded yet.</p>`}
${h.lessons.length ? html`<h2>Lessons</h2><table><tbody>${h.lessons.map((l) => html`<tr>
  <td class="num"><a href="/games/${l.match_id}">${fmtDateTime(l.played_at, tz)}</a></td><td>${l.kind === "new" ? "Written" : "Sharpened"}</td>
  <td class="muted">${l.before_if ? `was: ${l.before_if} → ${l.before_then}` : ""}</td></tr>`)}</tbody></table>` : ""}`;
  return page(ctx, { title: "Cue", heading: "Cue", crumb: [["/profile", "Profile"], ["/profile/cues", "Cues"]], actions: ctx.signedIn && html`<a class="btn" href="/cues/${c.id}/edit">Edit</a>`, body });
}

function cueForm(ctx, { ref, v, errors, action, title }) {
  const mapOpts = [{ value: "", label: "Any map" }, ...ref.maps.map((m) => ({ value: m.id, label: m.name }))];
  // Parts grouped by map; Stadium rounds last within each map.
  const partOpts = html`${options([{ value: "", label: "Whole map" }], v.part_id)}${ref.maps.filter((m) => ref.parts.some((p) => p.map_id === m.id)).map(
    (m) => html`<optgroup label="${m.name}">${options(
      [...ref.partsFor(m.id, false), ...ref.partsFor(m.id, true)].map((p) => ({ value: p.id, label: `${m.name}: ${p.label}` })),
      v.part_id,
    )}</optgroup>`,
  )}`;
  const body = html`
${errorBox(errors)}
<form class="stack panel" method="post" action="${action}" data-cue-form>
  <fieldset class="if-pick"><legend>If</legend>
  <div class="row">
    <label>Playing<select name="me_ref">${options(scopeOptions(ref, "Any hero"), v.me_ref)}</select></label>
    <label>Map<select name="map_id">${options(mapOpts, v.map_id)}</select></label>
    ${ref.parts.length ? html`<label>Part<select name="part_id">${partOpts}</select></label>` : html`<input type="hidden" name="part_id" value="">`}
  </div>
  <div class="row">
    <label>With<select name="ally_ref">${options(scopeOptions(ref, "Anyone"), v.ally_ref)}</select></label>
    <label>Against<select name="enemy_ref">${options(scopeOptions(ref, "Anyone"), v.enemy_ref)}</select></label>
  </div>
  ${v.legacy_if ? html`<label>Older if text<textarea name="legacy_if">${v.legacy_if}</textarea><span class="faint">Written before the pickers. Clear it to use the picked scope only.</span></label>` : ""}
  </fieldset>
  <label>Then<textarea name="then_text" required placeholder="hold sleep until he commits bubble when he jumps the backline">${v.then_text}</textarea></label>
  <p class="cue-preview"><span class="eyebrow">Reads</span> <span data-cue-preview>${v.if_preview ?? "…"}</span></p>
  <label>State<select name="state">${options(STATES.map((s) => ({ value: s, label: s })), v.state)}</select></label>
  <label class="check"><input type="checkbox" name="archived" value="1"${v.archived ? raw(" checked") : ""}> Archived</label>
  <p class="faint">State changes from grades on the next review; set it here only to correct it.</p>
  <div><button class="primary">Save</button> <a class="btn" href="${ctx.params.id ? `/cues/${ctx.params.id}` : "/profile/cues"}">Cancel</a></div>
</form>`;
  return page(ctx, { title, heading: title, crumb: [["/profile", "Profile"], ["/profile/cues", "Cues"]], body, status: errors?.length ? 400 : 200 });
}

const FIELDS = ["if_text", "then_text", "me_ref", "map_id", "part_id", "ally_ref", "enemy_ref", "state"];

export async function form(ctx) {
  const ref = await ctx.ref();
  if (ctx.params.id) {
    const c = await load(ctx);
    const v = Object.fromEntries(FIELDS.map((k) => [k, c[k] ?? ""]));
    v.archived = !!c.archived_at;
    v.legacy_if = ifParts(ref, c).extra ?? (scopePhrase(ref, c) ? "" : c.if_text ?? "");
    v.if_preview = cueSentence(c);
    return cueForm(ctx, { ref, v, action: `/cues/${c.id}/edit`, title: "Edit cue" });
  }
  const v = Object.fromEntries(FIELDS.map((k) => [k, ""]));
  v.state = "learning";
  return cueForm(ctx, { ref, v, action: "/cues/new", title: "New cue" });
}

export async function save(ctx) {
  const ref = await ctx.ref();
  if (ctx.params.id) await load(ctx);
  const f = await readForm(ctx.request);
  const v = Object.fromEntries(FIELDS.map((k) => [k, f.get(k)]));
  v.archived = f.get("archived") === "1";
  v.legacy_if = String(f.get("legacy_if") ?? "").trim();
  // The If is built from the pickers, like the review builder writes it.
  // Text typed before the pickers existed is kept until it's cleared.
  v.if_text = v.legacy_if || scopePhrase(ref, v) || "";
  const errors = [];
  const context = v.map_id || v.ally_ref || v.enemy_ref;
  if (!scopePhrase(ref, v) && !v.legacy_if) errors.push("Pick the context for this cue: a map, who you're with or who you're against.");
  // Hero-only lessons are goals: nothing in the game triggers them.
  else if (!ctx.params.id && !context) errors.push("A hero alone isn't a trigger the game hands you. Add a map, ally or enemy, or make it a goal instead.");
  if (!v.then_text) errors.push("A cue needs a then.");
  const isSlot = (id) => !id || ref.heroes.some((h) => h.id === id) || ref.groups.some((g) => g.id === id);
  if (![v.me_ref, v.ally_ref, v.enemy_ref].every(isSlot)) errors.push("Unknown hero or group.");
  if (v.map_id && !ref.maps.some((m) => m.id === v.map_id)) errors.push("Unknown map.");
  if (v.part_id && !ref.parts.some((p) => p.id === v.part_id && p.map_id === v.map_id)) errors.push("A part needs its map picked too.");
  if (!STATES.includes(v.state)) errors.push("Unknown state.");
  if (!errors.length) {
    const cue = Object.fromEntries(FIELDS.map((k) => [k, v[k] || null]));
    cue.archived = v.archived;
    const before = ctx.params.id ? await getCue(ctx.db, ctx.user.id, ctx.params.id) : null;
    const id = await saveCue(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, id: ctx.params.id, cue });
    // A wider scope reaches games it didn't before; the ones whose replay
    // can still be watched now owe this cue a grade.
    let owed = 0;
    if (before && !cue.archived) owed = await owedAfterWidening(ctx.db, ref, ctx.game, before, await getCue(ctx.db, ctx.user.id, id));
    return redirect(`/cues/${id}${owed ? `?owed=${owed}` : ""}`);
  }
  return cueForm(ctx, { ref, v, errors, action: ctx.params.id ? `/cues/${ctx.params.id}/edit` : "/cues/new", title: ctx.params.id ? "Edit cue" : "New cue" });
}
