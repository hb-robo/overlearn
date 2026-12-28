// Queue break: interventions on Home that ask the player to stop before
// queueing again. One renderer for all of them (an `intervention` is a
// title, a line, an optional action and a tone), so a new case (aim
// training, ...) is one more entry in queueBreaks(), not new markup.
// Two exist: too many expected reviews waiting, and a session drifting
// toward tilt.
import { html } from "../lib/html.js";
import { fmtDateTime } from "../lib/time.js";
import { tiltDrift, BREAK_MIN } from "../data/log/checkins.js";
import { oldestToReviewId } from "../data/log/review-queue.js";

const DEFAULT_REVIEW_LIMIT = 5;

export async function queueBreaks(ctx, queue) {
  const out = [];
  const limit = ctx.settings.queue_break_reviews ?? DEFAULT_REVIEW_LIMIT;
  if (limit > 0 && queue.total >= limit) {
    const id = await oldestToReviewId(ctx.db, ctx.user.id, ctx.game.id);
    out.push({
      id: "reviews",
      title: `${queue.total} games are waiting for a review.`,
      line: "Reviews are expected for Competitive games. Review the oldest before you queue again.",
      action: id ? { href: `/games/${id}/review`, label: "Review oldest game →" } : null,
    });
  }
  if (ctx.settings.queue_break_tilt ?? 1) {
    const d = await tiltDrift(ctx.db, ctx.user.id, ctx.game.id);
    if (d) {
      out.push({
        id: "tilt",
        title: `Your last ${d.games} games have been trending down. Take a ${BREAK_MIN} minute break.`,
        line: `Step away until ${fmtDateTime(d.until, ctx.user.tz)}, then come back and queue.`,
        action: { href: "/settings/log#queue-break", label: "Queue break settings", quiet: true },
      });
    }
  }
  return out;
}

export function interventions(list) {
  return html`${list.map((it) => html`<div class="nudge" role="status" data-intervention="${it.id}">
  <div><b>${it.title}</b><div class="small muted">${it.line}</div></div>
  ${it.action ? html`<a class="${it.action.quiet ? "btn" : "btn solid"}" href="${it.action.href}">${it.action.label}</a>` : ""}
</div>`)}`;
}
