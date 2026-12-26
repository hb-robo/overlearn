// Shared pieces for the site's data-entry forms (/log, goal and cue forms):
// one panel with a label column, segmented radios, and pickers that show
// the picked hero, group or map as a picture beside the select.
import { html, raw } from "../lib/html.js";
import { anyHeroFace, mapThumb, slotFace } from "./layout.js";

import { GROUP_KINDS, mapFace, scopeSelectOptions } from "./cue-bits.js";
import { splitRefs } from "../lib/refs.js";

// One row of the panel: the label on the left, the fields on the right.
// cue: the label is a cue key (If / Then) in the cue color.
export const formRow = (title, aside, body, { cue = false } = {}) => html`<section class="lp-row">
  <div class="lp-k"><h2${cue ? raw(' class="cue-k"') : ""}>${title}</h2>${aside ? html`<span class="aside">${aside}</span>` : ""}</div>
  <div class="lp-v">${body}</div>
</section>`;

// Optional credit for someone who isn't on Overlearn (goal and cue forms).
export const creditRow = (v) => formRow("Credit", "optional, shown as a tag", html`<div class="pair">
  <label class="fpick"><span class="fpick-k">Where it came from</span><input class="field" name="credit_text" maxlength="120" value="${v.credit_text ?? ""}" placeholder="From a coach's VOD review"></label>
  <label class="fpick"><span class="fpick-k">Link</span><input class="field" name="credit_url" maxlength="500" inputmode="url" value="${v.credit_url ?? ""}" placeholder="https://"></label></div>
  <p class="small faint u-mt8">Credits someone who isn't on Overlearn. It makes no account for them and sends them nothing.</p>`);

// Reads the credit fields: { credit_text, credit_url } (nulls when blank) and
// pushes a message onto errors for a link that isn't http(s) or has no text.
export function readCredit(f, errors) {
  const text = String(f.get("credit_text") ?? "").trim().slice(0, 120) || null;
  let url = String(f.get("credit_url") ?? "").trim().slice(0, 500) || null;
  if (url) {
    let ok;
    try { ok = /^https?:$/.test(new URL(url).protocol); } catch { ok = false; }
    if (!ok) { errors.push("The credit link has to be a web address starting with http:// or https://."); url = null; }
    else if (!text) errors.push("Say where it came from, or clear the link.");
  }
  return { credit_text: text, credit_url: url };
}

export function seg(name, items, value, { sub = false, label } = {}) {
  return html`<div class="seg${sub ? " sub-seg" : ""}" role="radiogroup" aria-label="${label ?? name}">${items.map(
    (o) => html`<label${o.hidden ? raw(" hidden") : ""}${o.title ? html` title="${o.title}"` : ""}><input type="radio" name="${name}" value="${o.value}"${String(o.value) === String(value ?? "") ? raw(" checked") : ""}${o.disabled ? raw(" disabled") : ""}${o.toggle ? raw(" data-toggleable") : ""}>${o.label}</label>`,
  )}</div>`;
}

// What a picker shows when nothing is picked: the goal's "Any hero" square,
// or an empty dashed tile.
const ANY = {
  goal: anyHeroFace(),
  none: html`<span class="portrait empty" aria-hidden="true"></span>`,
  map: html`<span class="mapthumb lg empty" aria-hidden="true"></span>`,
};

// Every picture a picker might show, once per page. Each entry is keyed by
// its id; "mode:<map id>" is the small mode square used inline in a cue.
export function faceTemplate(ref, { maps = false } = {}) {
  const ids = [...ref.heroes.map((h) => h.id), ...ref.groups.map((g) => g.id)];
  const mapIds = [...ref.maps, ...(ref.mapGroups ?? [])];
  const face = (id, body) => (body ? html`<span data-id="${id}">${body}</span>` : "");
  return html`<template data-faces>${Object.entries(ANY).map(([k, v]) => face(`any:${k}`, v))}${ids.map((id) => face(id, slotFace(ref, id, "", { tip: false })))}${maps
    ? mapIds.map((m) => html`${face(m.id, mapThumb(ref, m.id, "lg"))}${face(`mode:${m.id}`, mapFace(ref, m.id))}`)
    : ""}</template>`;
}

// Save and Cancel, the size of /log's buttons.
export const formActions = (saveLabel, cancelHref) => html`<div class="row u-gap14">
  <button class="btn big">${saveLabel}</button>
  <a class="btn big ghost" href="${cancelHref}">Cancel</a>
</div>`;

// The site's one searchable picker for heroes, groups and maps. The native
// <select> stays (it is what submits, and what a browser without JS shows);
// client.js setupPickers() hides it and offers a button + search box over
// the <template> below, whose rows carry the same pictures as the rest of
// the site. Changing the pick sets the select and fires its change event,
// so data-autosubmit and the cue preview keep working.
const row = (value, group, name, face, hint = "") => html`<span class="sp-o" data-v="${value}" data-g="${group}" data-s="${`${name} ${hint}`.toLowerCase()}">${face}<span class="sp-n">${name}</span>${hint ? html`<small>${hint}</small>` : ""}</span>`;
const pickWrap = (select, rows, { label, cls = "", multi = false, any = "" } = {}) => html`<span class="sp${cls ? ` ${cls}` : ""}" data-pick data-pick-label="${label ?? ""}"${multi ? raw(" data-multi") : ""} data-pick-any="${any}">${select}<template data-pick-rows>${rows}</template></span>`;

// Map group rows: the game modes first, then groups made by hand.
const mapGroupRows = (ref) => (ref.mapGroups ?? []).map((g) => row(g.id, "Map groups", g.name, mapFace(ref, g.id, "sm") || html`<span class="mapthumb empty" aria-hidden="true"></span>`, `${ref.mapGroupMaps.get(g.id)?.length ?? 0} maps`));
const heroRows = (ref) => html`${GROUP_KINDS.map(([kind, title]) => ref.groups.filter((g) => g.kind === kind).map((g) => row(g.id, title, g.name, slotFace(ref, g.id, "", { tip: false }), kind === "role" ? "role" : "group")))}${ref.heroes.map((h) => row(h.id, "Heroes", h.name, slotFace(ref, h.id, "", { tip: false }), ref.roleOf.get(h.id) ?? ""))}`;

// Any hero, a role, a hero group, or one hero. anyLabel names the "" row.
// multi: any number of them at once (a <select multiple>, joined by the
// server with readRefList); the picker then keeps its list open to tick more.
export function scopePicker(ref, { name, value = "", anyLabel = "Any hero", anyFace = null, label, autosubmit = false, cls = "field", multi = false }) {
  const picked = new Set(splitRefs(value));
  const opt = (x) => html`<option value="${x.id}"${picked.has(x.id) ? raw(" selected") : ""}>${x.name}</option>`;
  const sel = multi
    ? html`<select class="${cls}" name="${name}" multiple${label ? html` aria-label="${label}"` : ""}>${GROUP_KINDS.map(([kind, title]) => { const gs = ref.groups.filter((g) => g.kind === kind); return gs.length ? html`<optgroup label="${title}">${gs.map(opt)}</optgroup>` : ""; })}<optgroup label="Heroes">${ref.heroes.map(opt)}</optgroup></select>`
    : html`<select class="${cls}" name="${name}"${label ? html` aria-label="${label}"` : ""}${autosubmit ? raw(" data-autosubmit") : ""}>${scopeSelectOptions(ref, anyLabel, value)}</select>`;
  const rows = html`${multi ? "" : row("", "", anyLabel, anyFace ?? anyHeroFace())}${heroRows(ref)}`;
  return pickWrap(sel, rows, { label: label ?? anyLabel, multi, any: anyLabel });
}

// One map (or map group), or "" for any. multi: several at once, as above.
// groups:false leaves the map groups out (for filters on a single map).
export function mapPicker(ref, { name, value = "", anyLabel = "Any map", label, autosubmit = false, cls = "field", multi = false, groups = true }) {
  const picked = new Set(splitRefs(value));
  const opt = (x) => html`<option value="${x.id}"${picked.has(x.id) ? raw(" selected") : ""}>${x.name}</option>`;
  // Maps of a retired mode are hidden unless already picked.
  const live = ref.maps.filter((m) => !m.retired || picked.has(m.id));
  const sel = multi
    ? html`<select class="${cls}" name="${name}" multiple${label ? html` aria-label="${label}"` : ""}>${(ref.mapGroups ?? []).length ? html`<optgroup label="Map groups">${(ref.mapGroups ?? []).map(opt)}</optgroup>` : ""}<optgroup label="Maps">${live.map(opt)}</optgroup></select>`
    : html`<select class="${cls}" name="${name}"${label ? html` aria-label="${label}"` : ""}${autosubmit ? raw(" data-autosubmit") : ""}><option value="">${anyLabel}</option>${groups ? (ref.mapGroups ?? []).map((g) => html`<option value="${g.id}"${g.id === value ? raw(" selected") : ""}>${g.name} (maps)</option>`) : ""}${live.map((m) => html`<option value="${m.id}"${m.id === value ? raw(" selected") : ""}>${m.name}</option>`)}</select>`;
  const rows = html`${multi ? "" : row("", "", anyLabel, html`<span class="mapthumb empty" aria-hidden="true"></span>`)}${groups ? mapGroupRows(ref) : ""}${live.map((m) => row(m.id, "Maps", m.name, mapThumb(ref, m.id), ref.name(m.mode_id) ?? ""))}`;
  return pickWrap(sel, rows, { label: label ?? anyLabel, multi, any: anyLabel });
}

// Suggest-a-goal / suggest-a-cue forms end with an optional note to the recipient.
export const noteRow = (v) => formRow(html`<label for="s-note">Note</label>`, "optional, they see it with the suggestion", html`<textarea class="field" id="s-note" name="note" maxlength="300" placeholder="Why this one">${v.note ?? ""}</textarea>`);

// A searchable pick of one existing item (a goal, a cue, a starter goal):
// same component as the hero and map pickers. items are ordered by group:
// [{ value, group, name, hint, face }].
export function itemPicker({ name, items, anyLabel, label }) {
  const sel = html`<select class="field" name="${name}" aria-label="${label}"><option value="">${anyLabel}</option>${items.map((i) => html`<option value="${i.value}">${i.name}</option>`)}</select>`;
  const rows = html`${row("", "", anyLabel, html`<span class="mapthumb empty" aria-hidden="true"></span>`)}${items.map((i) => row(i.value, i.group, i.name, i.face, i.hint))}`;
  return pickWrap(sel, rows, { label });
}
