import { html } from "../lib/html.js";

// "as Ana · on Busan (ATT) · with Zarya · vs Orisa"; "any" slots are left out.
export function cueScope(ref, c) {
  const bits = [];
  if (c.me_ref) bits.push(`as ${ref.name(c.me_ref) ?? "?"}`);
  if (c.map_id) bits.push(`on ${ref.name(c.map_id) ?? "?"}${c.part_id ? ` (${ref.name(c.part_id)})` : ""}`);
  if (c.ally_ref) bits.push(`with ${ref.name(c.ally_ref) ?? "?"}`);
  if (c.enemy_ref) bits.push(`vs ${ref.name(c.enemy_ref) ?? "?"}`);
  return bits.length ? bits.join(" · ") : "any game";
}

export const cueText = (c) => html`<div class="cue"><div class="if">${c.if_text}</div><div class="then">${c.then_text}</div></div>`;

const GRADE_TAG = { missed: "bad", late: "info", applied: "", automatic: "good", not_seen: "" };
const GRADE_LABEL = { missed: "Missed", late: "Late", applied: "Applied", automatic: "Automatic", not_seen: "Didn't come up" };
export const gradeTag = (g) => html`<span class="tag ${GRADE_TAG[g] ?? ""}">${GRADE_LABEL[g] ?? g}</span>`;
export const stateTag = (s) => html`<span class="tag ${s === "learned" ? "good" : s === "suggested" ? "info" : ""}">${s}</span>`;
