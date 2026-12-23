import { html, raw } from "../lib/html.js";
import { GRADE_ICONS } from "../icons.js";
import { modeIcon, slotFace, tok } from "./layout.js";
import { scopeOf, splitRefs } from "../lib/refs.js";

// "as Ana · on Busan (ATT) · with Zarya · vs Orisa"; "any" slots are left out.
export function cueScope(ref, c) {
  const s = scopeOf(c);
  const bits = [];
  if (s.me.length) bits.push(`as ${ref.name(s.me) ?? "?"}`);
  if (s.map.length) bits.push(`on ${ref.name(s.map) ?? "?"}${c.part_id ? ` (${ref.name(c.part_id)})` : ""}`);
  if (s.ally.length) bits.push(`with ${ref.name(s.ally) ?? "?"}`);
  if (s.enemy.length) bits.push(`vs ${ref.name(s.enemy) ?? "?"}`);
  return bits.length ? bits.join(" · ") : "any game";
}

// A cue's "if" is its scope, built the way the review's cue builder
// writes it: "As Ana, vs. Winston", "On Lijiang Tower (Night Market)".
// The situation itself ("when he jumps the backline") lives in the then.
// null when the cue covers any game.
export function scopePhrase(ref, c) {
  const s = scopeOf(c);
  const bits = [
    s.me.length && `as ${ref.name(s.me) ?? "?"}`,
    s.map.length && `on ${ref.name(s.map) ?? "?"}${c.part_id ? ` (${ref.name(c.part_id)})` : ""}`,
    s.ally.length && `with ${ref.name(s.ally) ?? "?"}`,
    s.enemy.length && `vs. ${ref.name(s.enemy) ?? "?"}`,
  ].filter(Boolean);
  if (!bits.length) return null;
  const text = bits.join(", ");
  return text[0].toUpperCase() + text.slice(1);
}

// A map inline in a cue: its mode's icon (Escort, Control...) in the same
// small square a hero portrait uses.
export const mapFace = (ref, id, size = "xxs") => {
  const mode = ref.byId.get(id)?.mode_id;
  return mode ? html`<span class="portrait ${size} mode-sq" aria-hidden="true">${modeIcon(ref, mode)}</span>` : "";
};

// The same If with small pictures: "As [Ana] Ana, vs. [Winston] Winston".
// Words stay text; the pictures are decoration. null when any game.
// One token per id in a list, joined with "or": "[Ana] Ana or [Kiriko] Kiriko".
const anyOf = (list, mk) => {
  const ids = splitRefs(list);
  return ids.length === 1 ? mk(ids[0]) : html`${ids.map((id, i) => html`${i ? " or " : ""}${mk(id)}`)}`;
};
// A map plus its part, as the picture-and-name token both scope renderers use.
const mapToken = (ref, c, size) => (id) => tok(mapFace(ref, id, size), `${ref.name(id) ?? "?"}${c.part_id ? ` (${ref.name(c.part_id)})` : ""}`);

export function scopeArt(ref, c) {
  const s = scopeOf(c);
  const face = (id) => slotFace(ref, id, "xxs");
  const bits = [
    s.me.length && ["as", anyOf(s.me, (id) => tok(face(id), ref.name(id) ?? "?"))],
    s.map.length && ["on", anyOf(s.map, mapToken(ref, c, "xxs"))],
    s.ally.length && ["with", anyOf(s.ally, (id) => tok(face(id), ref.name(id) ?? "?"))],
    s.enemy.length && ["vs.", anyOf(s.enemy, (id) => tok(face(id), ref.name(id) ?? "?"))],
  ].filter(Boolean);
  if (!bits.length) return null;
  return html`${bits.map(([w, t], i) => html`${i ? ", " : ""}${i ? w : w[0].toUpperCase() + w.slice(1)} ${t}`)}`;
}

// The cue table's If, pictures only: "[Ana] with [Rein] vs. [Winston]",
// "[Ana] on [Control] Lijiang Tower (Night Market)". Heroes and role groups
// show just their square (name in a tooltip and for screen readers); maps
// keep their name, since a mode icon alone doesn't say which map. A custom
// group has no picture, so it reads as its name. null when any game.
function scopeIcons(ref, c, size = "sm") {
  const pic = (id) => {
    const name = ref.name(id) ?? "?";
    const face = slotFace(ref, id, size);
    return face ? html`<span class="if-pic" title="${name}">${face}<span class="vh">${name}</span></span>` : html`<span class="if-name">${name}</span>`;
  };
  const s = scopeOf(c);
  const pics = (list) => html`${splitRefs(list).map((id, i) => html`${i ? html`<span class="if-w">or</span>` : ""}${pic(id)}`)}`;
  const bits = [
    s.me.length && ["", pics(s.me)],
    s.ally.length && ["with", pics(s.ally)],
    s.enemy.length && ["vs.", pics(s.enemy)],
    s.map.length && ["on", anyOf(s.map, mapToken(ref, c, size))],
  ].filter(Boolean);
  if (!bits.length) return null;
  return html`<span class="if-icons">${bits.map(([w, t]) => html`${w ? html`<span class="if-w">${w}</span>` : ""}${t}`)}</span>`;
}

// A cue as one sentence with pictures in its If, when the If is the picked
// scope; hand-typed Ifs read as plain text.
export function cueLine(ref, c) {
  const { ifp, then } = cueParts(ref, c);
  return html`${ifp}, ${then}`;
}

// The same sentence in its two halves, for rows that style them apart: the
// If (pictures when it is the picked scope) and what to do.
// icons: pictures only for heroes and hero groups ("[Wu] with [Zar]"),
// as the cue table's If column does; maps and custom groups keep names.
export function cueParts(ref, c, { icons = false, size } = {}) {
  const art = icons ? scopeIcons(ref, c, size) : scopeArt(ref, c);
  const then = String(c.then_text).trim().replace(/[.\s]+$/, "");
  if (art && ifIsScope(ref, c)) return { ifp: art, then: `${then}.` };
  const ifText = String(c.if_text).trim();
  if (/^(As|On|With|Vs\.?)\s/.test(ifText)) return { ifp: ifText, then: `${then}.` };
  return { ifp: `If ${lead(ifText)}`, then: `then ${then}.` };
}

// Does the cue's typed If say nothing beyond its picked scope? True for
// the builder's wording (current and older) and for the old tracker's
// imported "On Busan" / "Vs Orisa" / "Playing Ana", which name one slot
// of a scope that may hold more (the imported hero). Those cues then read
// from the scope, with pictures, like every other cue.
function ifIsScope(ref, c) {
  const typed = String(c.if_text ?? "").trim();
  if (!typed || typed === scopePhrase(ref, c) || typed === oldPhrase(ref, c)) return true;
  const m = /^(On|Vs|Playing) (.+)$/.exec(typed);
  const sc = scopeOf(c);
  const slot = m && { On: sc.map, Vs: sc.enemy, Playing: sc.me }[m[1]];
  return !!slot && ref.name(slot) === m[2];
}

// The builder's older wording ("I'm Ana on Busan vs Winston"), so cues it
// wrote aren't shown as having extra if text.
const oldPhrase = (ref, c, s = scopeOf(c)) =>
  [s.me.length && `I'm ${ref.name(s.me)}`, s.map.length && `on ${ref.name(s.map)}${c.part_id ? ` ${ref.name(c.part_id)}` : ""}`, s.ally.length && `with ${ref.name(s.ally)}`, s.enemy.length && `vs ${ref.name(s.enemy)}`]
    .filter(Boolean).join(" ").replace(/^./, (x) => x.toUpperCase());

// What the If column shows: the scope, plus any if text typed by hand (or
// imported) that says more than the scope does.
// icons is the table's compact form (scopeIcons). The old tracker's
// imported "On Busan" / "Vs Orisa" says nothing the scope doesn't, so it
// isn't repeated as extra text.
export function ifParts(ref, c) {
  const scope = scopePhrase(ref, c);
  const typed = String(c.if_text ?? "").trim();
  const extra = typed && !ifIsScope(ref, c) ? typed : null;
  return { scope: scope ?? extra ?? "Any game", art: scope ? scopeArt(ref, c) : null, icons: scope ? scopeIcons(ref, c) : null, extra: scope ? extra : null };
}

// If text a cue still carries from before the pickers (the old free-text
// If box, or the "Older if text" box), or null when its If is its picks.
export function olderIf(ref, c) {
  const typed = String(c.if_text ?? "").trim();
  if (!typed) return null;
  return scopePhrase(ref, c) ? ifParts(ref, c).extra : typed;
}

// Guided cleanup of an older If. When it only names a hero, group or map
// ("Vs Winston", "On Busan") and that slot is free, it becomes the pick.
// Otherwise it's a situation, which belongs in the Then:
// "Orisa has javelin up" + "wait it out" -> "when Orisa has javelin up, wait it out".
// Form field name -> scope slot.
const SLOT_KEYS = { me_ref: "me", map_id: "map", ally_ref: "ally", enemy_ref: "enemy" };
const SLOT_WORDS = { as: "me_ref", playing: "me_ref", "i'm": "me_ref", on: "map_id", with: "ally_ref", vs: "enemy_ref", "vs.": "enemy_ref", against: "enemy_ref" };
export function foldOlderIf(ref, c, older) {
  const text = String(older).trim().replace(/[.,\s]+$/, "");
  const m = /^(as|playing|i'm|on|with|vs\.?|against)\s+(.+)$/i.exec(text);
  if (m) {
    const slot = SLOT_WORDS[m[1].toLowerCase()];
    const name = m[2].toLowerCase();
    const pool = slot === "map_id" ? [...ref.maps, ...(ref.mapGroups ?? [])] : [...ref.heroes, ...ref.groups];
    const hit = pool.find((x) => x.name.toLowerCase() === name);
    const have = scopeOf(c)[SLOT_KEYS[slot]];
    if (hit && (!have.length || (have.length === 1 && have[0] === hit.id))) return { picks: { [slot]: hit.id } };
  }
  // Keep a capital only where a hero or map name starts the phrase.
  const named = (s) => [...ref.heroes, ...ref.maps].some((x) => s.toLowerCase().startsWith(x.name.toLowerCase()));
  const low = (s) => (named(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
  const situation = low(text.replace(/^(if|when)\s+/i, ""));
  const then = String(c.then_text ?? "").trim();
  return { then: `when ${situation}, ${then ? low(then) : ""}`.trimEnd() };
}

// One sentence, as the sketch writes cues: "If I'm Cassidy vs Tracer, then
// hold flashbang until she blinks in."
const lead = (s) => String(s).trim().replace(/^(On|Vs|Playing|With|When|Against)\b/, (w) => w.toLowerCase());
// Builder-made cues read "As Ana, vs. Winston, hold sleep until…".
export function cueSentence(c) {
  const then = String(c.then_text).trim().replace(/[.\s]+$/, "");
  const ifText = String(c.if_text).trim();
  if (/^(As|On|With|Vs\.?)\s/.test(ifText)) return `${ifText}, ${then}.`;
  return `If ${lead(ifText)}, then ${then}.`;
}

const SOURCE = { owdb: "imported", app: "self" };
export const cueSource = (c) => (c.origin === "coach" ? "coach" : SOURCE[c.source] ?? "self");

const GRADE_TAG = { missed: "bad", late: "late", applied: "", automatic: "good", not_seen: "" };
const GRADE_LABEL = { missed: "Missed", late: "Late", applied: "Applied", automatic: "Automatic", not_seen: "Didn't come up" };
// How a cue has gone when it came up: one bar split Missed, Late, Applied,
// Automatic (left to right, worst to best). Didn't come up is left out.
const BAR = [["missed", "Missed"], ["late", "Late"], ["applied", "Applied"], ["automatic", "Automatic"]];
// icons: the grade icon inside each section wide enough to hold one (the Cues table).
export function gradeBar(c, { legend = false, icons = false, count = true } = {}) {
  const seen = BAR.reduce((n, [k]) => n + (c[k] ?? 0), 0);
  if (!seen) return html`<span class="faint small">not seen yet</span>`;
  const title = BAR.filter(([k]) => c[k]).map(([k, l]) => `${l} ${c[k]}`).join(" · ");
  return html`<div class="gbar-wrap"><div class="gbar${icons ? " ic" : ""}" role="img" aria-label="${title}" title="${title}">${BAR.filter(([k]) => c[k]).map(([k]) => html`<i class="g-${k}" style="flex-grow:${c[k]}">${icons && c[k] / seen >= 0.15 ? raw(GRADE_ICONS[k]) : ""}</i>`)}</div>${
    legend
      ? html`<div class="glegend">${BAR.map(([k, l]) => html`<span><i class="g-${k}"></i>${l} <b class="num">${c[k] ?? 0}</b></span>`)}</div>`
      : count ? html`<span class="num faint small">${seen} seen</span>` : ""
  }</div>`;
}

// Automatic on n of the 3 separate days a cue needs to count as learned.
export const streakDots = (n) => html`<span class="streak" aria-hidden="true">${[0, 1, 2].map((i) => html`<i${i < n ? raw(' class="on"') : ""}></i>`)}</span>`;

export const gradeTag = (g) => html`<span class="tag ${GRADE_TAG[g] ?? ""}">${GRADE_LABEL[g] ?? g}</span>`;
export const stateTag = (s) => html`<span class="tag ${s === "learned" ? "good" : s === "library" ? "info" : ""}">${s}</span>`;

// The lesson a review left: a new cue, a sharpened cue (with its old
// wording), or a hero-only lesson saved as a goal.
export function lessonSummary(ref, l) {
  const tag = (t) => html`<span class="small" style="color:var(--accent-2);font-weight:600">${t}</span>`;
  if (l.kind === "goal") {
    return html`<div class="lesson-now"><div style="display:flex;flex-direction:column;gap:2px;min-width:0">
  ${tag(`new goal · ${l.goal_status === "queued" ? "queued" : l.goal_status}`)}
  <span>${ref.name(l.goal_hero) ?? "?"}: <a href="/goals/${l.goal_id}" style="color:var(--text)">${l.goal_title}</a></span>
  <a class="small" href="/goals/${l.goal_id}/edit">Add success and failure criteria →</a>
</div></div>`;
  }
  return html`<div class="lesson-now"><div style="display:flex;flex-direction:column;gap:2px;min-width:0">
  ${tag(l.kind === "new" ? "new cue" : "rewritten cue")}
  <span>${cueSentence(l)}</span>
  ${l.kind === "sharpen" && l.before_then ? html`<span class="was">${cueSentence({ if_text: l.before_if, then_text: l.before_then })}</span>` : ""}
</div></div>`;
}

// A "hero or group" select's options, grouped: roles, then curated and
// your own hero groups, then every hero. "" is the any/none option.
export const GROUP_KINDS = [["role", "Roles"], ["subrole", "Sub-roles"], ["curated", "Hero groups"], ["custom", "Your groups"]];
export function scopeSelectOptions(ref, anyLabel, selected) {
  const opt = (value, label) => html`<option value="${value}"${String(value) === String(selected ?? "") ? raw(" selected") : ""}>${label}</option>`;
  return html`${opt("", anyLabel)}${GROUP_KINDS.map(([kind, label]) => {
    const gs = ref.groups.filter((g) => g.kind === kind);
    return gs.length ? html`<optgroup label="${label}">${gs.map((g) => opt(g.id, g.name))}</optgroup>` : "";
  })}<optgroup label="Heroes">${ref.heroes.map((h) => opt(h.id, h.name))}</optgroup>`;
}

// Is id a hero or a group the player can pick (or empty, for any)?
export const isScopeRef = (ref, list) => splitRefs(list).every((id) => ref.heroes.some((h) => h.id === id) || ref.groups.some((g) => g.id === id));
// Is every id in the list a map or a map group?
export const isMapRef = (ref, list) => splitRefs(list).every((id) => ref.maps.some((m) => m.id === id) || (ref.mapGroups ?? []).some((g) => g.id === id));
