// Next up: the signed-in home once the first loop is done. Two moments in
// order: the goals to take into the next game, then the games waiting for
// a review. The pitch stays on the signed-out home and /methods.
import { html } from "../lib/html.js";
import { preQueue } from "../data/goals.js";
import { homeBanner } from "./private-bits.js";
import { page } from "./layout.js";
import { goalPanel } from "./goal-bits.js";
import { followingFeed, newPlayersFeed } from "./players.js";
import { queueFor, reviewList } from "./review-queue.js";

export async function nextUp(ctx) {
  const ref = await ctx.ref();
<<<<<<< HEAD
  const [prequeue, queue, feed] = await Promise.all([preQueue(ctx.db, ctx.user.id, ctx.game.id), queueFor(ctx, ref), newPlayersFeed(ctx)]);
  const body = html`${homeBanner(ctx.me)}<div class="cols next-up">
=======
  const [prequeue, queue, feed] = await Promise.all([preQueue(ctx.db, ctx.user.id, ctx.game.id), queueFor(ctx, ref), Promise.all([followingFeed(ctx), newPlayersFeed(ctx)])]);
  const body = html`<div class="cols next-up">
>>>>>>> origin/main
  <div class="main">
    ${goalPanel(ref, prequeue)}
    <div class="nu-after">
      <div><b>After the game</b><span class="small muted">Log the map and heroes now. Goal counts and cues wait for the replay.</span></div>
      <a class="btn" href="/log">Log a game</a>
    </div>
  </div>
  <aside>${reviewList(ref, queue, ctx.user.tz)}${feed[0]}${feed[1]}</aside>
</div>`;
  return page(ctx, { title: "Next up", heading: "Next up", body });
}
