import { html, raw } from "../lib/html.js";

export const VAL = ["very unpleasant", "unpleasant", "neutral", "pleasant", "very pleasant"];
export const ARO = ["very calm", "calm", "steady", "activated", "wired"];
export const moodText = (v, a) => `${VAL[v + 2]}, ${ARO[a + 2]}`;
export const CONTROL = [
  { value: "yes", label: "In my control" },
  { value: "partly", label: "Partly" },
  { value: "no", label: "Not in my control" },
];

// Tilt, per the sketch: feeling dropped two or more steps from coming in
// while energy held or rose.
export const isSpike = (from, to) => !!(from && to && from.valence - to.valence >= 2 && to.arousal >= from.arousal);

export function parseMood(s) {
  const m = /^(-?[0-2]),(-?[0-2])$/.exec(s || "");
  return m ? { valence: Number(m[1]), arousal: Number(m[2]) } : null;
}

// 5x5 affect grid as radios: pleasantness across, energy up and down.
// `was` outlines the coming-in cell for comparison.
export function moodGrid({ name, value, was, large = false, label, required = false }) {
  const cells = [];
  for (let a = 2; a >= -2; a--) {
    for (let v = -2; v <= 2; v++) {
      const on = value && value.valence === v && value.arousal === a;
      const isWas = was && was.valence === v && was.arousal === a;
      const cls = [v === 0 || a === 0 ? "mid" : "", isWas ? "was" : ""].filter(Boolean).join(" ");
      cells.push(html`<label class="${cls}" title="${moodText(v, a)}${isWas ? " (coming in)" : ""}"><input type="radio" name="${name}" value="${v},${a}" aria-label="${moodText(v, a)}"${on ? raw(" checked") : ""}${required ? raw(" required") : raw(" data-toggleable")} data-mood></label>`);
    }
  }
  return html`<div class="mood${large ? " lg" : ""}">
  <div class="yax"><span>wired</span><span>calm</span></div>
  <div class="cells" role="radiogroup" aria-label="${label}">${cells}</div>
  <span></span>
  <div class="xax"><span>unpleasant</span><span>pleasant</span></div>
</div>`;
}
