// Shared pieces for the site's data-entry forms (/log, goal and cue forms):
// one panel with a label column, segmented radios, and pickers that show
// the picked hero, group or map as a picture beside the select.
import { html, raw } from "../lib/html.js";
import { mapThumb, slotFace } from "./layout.js";
import { ANY_HERO_FACE } from "./goal-bits.js";
import { mapFace } from "./cue-bits.js";

// One row of the panel: the label on the left, the fields on the right.
// cue: the label is a cue key (If / Then) in the cue color.
export const formRow = (title, aside, body, { cue = false } = {}) => html`<section class="lp-row">
  <div class="lp-k"><h2${cue ? raw(' class="cue-k"') : ""}>${title}</h2>${aside ? html`<span class="aside">${aside}</span>` : ""}</div>
  <div class="lp-v">${body}</div>
</section>`;

export function seg(name, items, value, { sub = false, label } = {}) {
  return html`<div class="seg${sub ? " sub-seg" : ""}" role="radiogroup" aria-label="${label ?? name}">${items.map(
    (o) => html`<label><input type="radio" name="${name}" value="${o.value}"${String(o.value) === String(value ?? "") ? raw(" checked") : ""}${o.disabled ? raw(" disabled") : ""}${o.toggle ? raw(" data-toggleable") : ""}>${o.label}</label>`,
  )}</div>`;
}

// What a picker shows when nothing is picked: the goal's "Any hero" square,
// or an empty dashed tile.
const ANY = {
  goal: ANY_HERO_FACE,
  none: html`<span class="portrait empty" aria-hidden="true"></span>`,
  map: html`<span class="mapthumb lg empty" aria-hidden="true"></span>`,
};
const faceFor = (ref, id, any) => (any === "map" ? mapThumb(ref, id, "lg") : slotFace(ref, id, "", { tip: false })) || ANY[any];

// A labeled select with the picked thing's picture beside it. The picture
// swaps in the browser from the faceTemplate below (client.js setupPickFaces).
export const facePick = (ref, { label = "", name, value, any = "none", select }) => html`<label class="fpick">
  ${label ? html`<span class="fpick-k">${label}</span>` : ""}
  <span class="fpick-v"><span class="fpick-face" data-face-for="${name}" data-any="${any}">${faceFor(ref, value, any)}</span>${select}</span>
</label>`;

// Every picture a picker might show, once per page. Each entry is keyed by
// its id; "mode:<map id>" is the small mode square used inline in a cue.
export function faceTemplate(ref, { maps = false } = {}) {
  const ids = [...ref.heroes.map((h) => h.id), ...ref.groups.map((g) => g.id)];
  const face = (id, body) => (body ? html`<span data-id="${id}">${body}</span>` : "");
  return html`<template data-faces>${Object.entries(ANY).map(([k, v]) => face(`any:${k}`, v))}${ids.map((id) => face(id, slotFace(ref, id, "", { tip: false })))}${maps
    ? ref.maps.map((m) => html`${face(m.id, mapThumb(ref, m.id, "lg"))}${face(`mode:${m.id}`, mapFace(ref, m.id))}`)
    : ""}</template>`;
}

// Save and Cancel, the size of /log's buttons.
export const formActions = (saveLabel, cancelHref) => html`<div class="row" style="gap:14px">
  <button class="btn big">${saveLabel}</button>
  <a class="btn big ghost" href="${cancelHref}">Cancel</a>
</div>`;

// Suggest-a-goal / suggest-a-cue forms end with an optional note to the recipient.
export const noteRow = (v) => formRow(html`<label for="s-note">Note</label>`, "optional, they see it with the suggestion", html`<textarea class="field" id="s-note" name="note" maxlength="300" placeholder="Why this one">${v.note ?? ""}</textarea>`);
