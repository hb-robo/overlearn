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

// One sentence, as the sketch writes cues: "If I'm Cassidy vs Tracer, then
// hold flashbang until she blinks in."
const lead = (s) => String(s).trim().replace(/^(On|Vs|Playing|With|When|Against)\b/, (w) => w.toLowerCase());
export function cueSentence(c) {
  const then = String(c.then_text).trim().replace(/[.\s]+$/, "");
  return `If ${lead(c.if_text)}, then ${then}.`;
}
export const cueText = (c) => html`<span class="cue-text">${cueSentence(c)}</span>`;

const SOURCE = { owdb: "imported", app: "self" };
export const cueSource = (c) => (c.author_id && c.author_id !== c.user_id ? "coach" : SOURCE[c.source] ?? "self");

const GRADE_TAG = { missed: "bad", late: "info", applied: "", automatic: "good", not_seen: "" };
const GRADE_LABEL = { missed: "Missed", late: "Late", applied: "Applied", automatic: "Automatic", not_seen: "Didn't come up" };
// How a cue has gone when it came up: one bar split Missed, Late, Applied,
// Automatic (left to right, worst to best). Didn't come up is left out.
const BAR = [["missed", "Missed"], ["late", "Late"], ["applied", "Applied"], ["automatic", "Automatic"]];
export function gradeBar(c, { legend = false } = {}) {
  const seen = BAR.reduce((n, [k]) => n + (c[k] ?? 0), 0);
  if (!seen) return html`<span class="faint small">not seen yet</span>`;
  const title = BAR.filter(([k]) => c[k]).map(([k, l]) => `${l} ${c[k]}`).join(" · ");
  return html`<div class="gbar-wrap"><div class="gbar" role="img" aria-label="${title}" title="${title}">${BAR.filter(([k]) => c[k]).map(([k]) => html`<i class="g-${k}" style="flex-grow:${c[k]}"></i>`)}</div>${
    legend
      ? html`<div class="glegend">${BAR.map(([k, l]) => html`<span><i class="g-${k}"></i>${l} <b class="num">${c[k] ?? 0}</b></span>`)}</div>`
      : html`<span class="num faint small">${seen} seen</span>`
  }</div>`;
}

export const gradeTag = (g) => html`<span class="tag ${GRADE_TAG[g] ?? ""}">${GRADE_LABEL[g] ?? g}</span>`;
export const stateTag = (s) => html`<span class="tag ${s === "learned" ? "good" : s === "suggested" ? "info" : ""}">${s}</span>`;

// The lesson a review left: a new cue, a sharpened cue (with its old
// wording), or a hero-only lesson saved as a goal.
export function lessonSummary(ref, l) {
  const tag = (t) => html`<span class="tiny mono" style="color:var(--accent)">${t}</span>`;
  if (l.kind === "goal") {
    return html`<div class="lesson-now"><div style="display:flex;flex-direction:column;gap:2px;min-width:0">
  ${tag(`new goal · ${l.goal_status === "queued" ? "queued" : l.goal_status}`)}
  <span>${ref.name(l.goal_hero) ?? "?"}: <a href="/goals/${l.goal_id}" style="color:var(--text)">${l.goal_title}</a></span>
  <a class="small" href="/goals/${l.goal_id}/edit">Add success and failure criteria →</a>
</div></div>`;
  }
  return html`<div class="lesson-now"><div style="display:flex;flex-direction:column;gap:2px;min-width:0">
  ${tag(l.kind === "new" ? "new cue" : "sharpened cue")}
  <span>${cueSentence(l)}</span>
  ${l.kind === "sharpen" && l.before_then ? html`<span class="was">${cueSentence({ if_text: l.before_if, then_text: l.before_then })}</span>` : ""}
</div></div>`;
}
