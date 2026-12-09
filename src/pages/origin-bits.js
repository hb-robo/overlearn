// "How you got it" (Hayden, 2026-12-09): a goal or cue that isn't self-made
// carries a small tag saying where it came from, in every place it shows
// (tables, goal and cue pages, Before you queue, review). One renderer so
// the wording can't drift. It labels the source; it doesn't claim the idea.
// x: a goal or cue row with origin ('starter' | 'coach' | null) and, for a
// coach, coach_name (their @handle, null if they've left).
import { html } from "../lib/html.js";

export const originLabel = (x) => (x?.origin === "starter" ? "Starter pack" : x?.origin === "coach" ? (x.coach_name ? `From coach @${x.coach_name}` : "From a coach") : null);

export function originTag(x) {
  const label = originLabel(x);
  return label ? html`<span class="tag origin" title="How you got this">${label}</span>` : "";
}
