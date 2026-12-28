// The games waiting for a review, as one line each. Shown on the Next up
// home and beside the log, so both read the same way.
import { html, raw } from "../lib/html.js";
import { fmtDateTime } from "../lib/time.js";
import { FILTERS } from "../data/log/matches.js";
import { reviewQueue } from "../data/log/review-queue.js";
import { listPatches } from "../data/ow/patches.js";
import { liveToReviewCount, nextWipe, replayState } from "../data/log/replay.js";
import { replayTag, wipeNotice } from "./patches.js";

// The review queue plus each game's replay state and, when a wipe is
// coming, how many games to review can still be watched before it. Rows
// only tag a wiped replay: the coming wipe is one date for every live game,
// so the notice says it once.
export async function queueFor(ctx, ref) {
  const [queue, patches] = await Promise.all([reviewQueue(ctx.db, ref, ctx.user.id, ctx.game.id), listPatches(ctx.db)]);
  for (const it of queue.items) it.replay = replayState(ctx.game, patches, it.m);
  queue.next = nextWipe(patches);
  queue.live = queue.next ? await liveToReviewCount(ctx.db, ctx.game, ctx.user.id, patches, FILTERS.to_review) : 0;
  return queue;
}

// One word on how far a review got, instead of a row of checkboxes.
function progress({ goalsDone, cuesDone, lessonDone }) {
  const done = [goalsDone, cuesDone, lessonDone].filter(Boolean).length;
  return done ? html`<span class="q-state started">Started</span>` : html`<span class="q-state">Not started</span>`;
}

export function reviewList(ref, queue, tz, { title = "To review", id = "rq-h", key = "", empty = "Nothing waiting. Log a game and it will show up here, ready for when you want to review it.", footer = "" } = {}) {
  return html`<section class="rq" aria-labelledby="${id}"${key ? raw(` data-rq="${key}"`) : ""}>
  <div class="card-h"><h2 id="${id}">${title}</h2><span class="small muted">${queue.total} game${queue.total === 1 ? "" : "s"}</span></div>
  ${wipeNotice(queue.next, queue.live, tz)}
  ${queue.items.length ? html`<div class="q-list">${queue.items.map((it) => html`<a class="q-row" href="/games/${it.m.id}/review">
    <span class="q-top"><span><b>${ref.name(it.m.map_id)}</b>${it.replay?.state === "wiped" ? html` ${replayTag(it.replay, tz)}` : ""}</span><span class="num faint tiny">${fmtDateTime(it.m.played_at, tz)}</span></span>
    <span class="q-sub"><span class="muted">${it.m.heroes.map((h, i) => `${i ? " → " : ""}${ref.name(h.hero_id)}`).join("")}${it.m.source === "owdb" ? " · imported" : ""}</span>${progress(it)}</span>
    <span class="q-go">Review →</span>
  </a>`)}</div>` : html`<div class="empty">${empty}</div>`}
  ${footer}
  ${queue.total > queue.items.length && html`<a class="small" href="/games?f=to_review">All ${queue.total} →</a>`}
</section>`;
}
