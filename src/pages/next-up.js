// Next up: the signed-in home once the first loop is done. Two moments in
// order: the goals to take into the next game, then the games waiting for
// a review. The pitch stays on the signed-out home and /methods.
import { html } from "../lib/html.js";
import { preQueue } from "../data/goals.js";
import { homeBanner } from "./private-bits.js";
import { page } from "./layout.js";
import { goalPanel } from "./goal-bits.js";
import { reminderRow } from "./reminder-bits.js";
import { followingFeed, newPlayersFeed } from "./players.js";
import { queueFor, reviewList } from "./review-queue.js";

export async function nextUp(ctx) {
  const ref = await ctx.ref();
  const [prequeue, queue, feed] = await Promise.all([preQueue(ctx.db, ctx.user.id, ctx.game.id), queueFor(ctx, ref), Promise.all([followingFeed(ctx), newPlayersFeed(ctx)])]);
  const body = html`${homeBanner(ctx.me)}<p class="notice ok ld-note" role="status" data-ld-note hidden></p><div class="cols next-up">
  <div class="main">
    ${goalPanel(ref, prequeue, { extra: prequeue.goals.length ? reminderRow() : "" })}
    <p class="small muted">Change what comes next in your <a href="/plan">practice plan</a>, or add from the <a href="/goals/library">starter goals</a>.</p>
    <div class="nu-after">
      <div><b>After the game</b><span class="small muted">Log the map and heroes now. Goal counts and cues wait for the replay.</span></div>
      <a class="btn" href="/log">Log a game</a>
    </div>
  </div>
  <aside>${reviewList(ref, queue, ctx.user.tz)}${feed[0]}${feed[1]}</aside>
</div>
<dialog class="log-dlg" data-log-dlg aria-label="Log a game">
  <div class="ld-h"><h2>Log a game</h2><button type="button" class="btn" data-ld-close>Close</button></div>
  <div data-ld-body></div>
</dialog>`;
  return page(ctx, { title: "Next up", heading: "Next up", body });
}
