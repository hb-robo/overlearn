// Next up: the signed-in home once the first loop is done. Two moments in
// order: the goals to take into the next game, then the games waiting for
// a review. The pitch stays on the signed-out home and /methods.
import { html } from "../lib/html.js";
import { goalCounts, preQueue } from "../data/goals.js";
import { GOAL_DAYS, GOAL_WINDOW, goalProgress } from "../data/progress.js";
import { scopePicker } from "./form-bits.js";
import { homeBanner } from "./private-bits.js";
import { page } from "./layout.js";
import { goalPanel } from "./goal-bits.js";
import { reminderRow } from "./reminder-bits.js";
import { followingFeed, newPlayersFeed } from "./players.js";
import { queueFor, reviewList } from "./review-queue.js";
import { interventions, queueBreaks } from "./queue-break.js";

export async function nextUp(ctx) {
  const ref = await ctx.ref();
  const [prequeue, queue, feed] = await Promise.all([preQueue(ctx.db, ctx.user.id, ctx.game.id), queueFor(ctx, ref), Promise.all([followingFeed(ctx, 15), newPlayersFeed(ctx)])]);
  // "Who are you playing?" narrows the panel to one hero, role or group.
  // Blank = the heroes you played most recently.
  const pick = ctx.url.searchParams.get("playing") ?? "";
  const isGroup = ref.groups.some((g) => g.id === pick);
  if (pick && ref.byId.has(pick)) {
    const at = new Date().toISOString();
    prequeue.recentHeroes = isGroup
      ? [...new Set(ref.members.filter((m) => m.group_id === pick && !m.only_when && m.valid_from <= at).map((m) => m.hero_id))]
      : [pick];
  }
  const breaks = await queueBreaks(ctx, queue);
  const counts = await goalCounts(ctx.db, ctx.user.id, ctx.game.id, {});
  const progress = new Map(goalProgress(prequeue.goals, counts, ctx.user.tz).map((it) => [it.goal.id, it]));
  const filter = html`<form class="gp-who" method="get" action="/"><span class="small muted">Who are you playing?</span>${scopePicker(ref, { name: "playing", value: pick, anyLabel: "My recent heroes", autosubmit: true, label: "Who are you playing?" })}<noscript><button class="btn sm">Show</button></noscript></form>`;
  const body = html`${homeBanner(ctx.me)}${interventions(breaks)}<p class="notice ok ld-note" role="status" data-ld-note hidden></p><div class="cols next-up">
  <div class="main">
    ${goalPanel(ref, prequeue, { filter, progress, gapLine: !isGroup, tz: ctx.user.tz, rule: { window: GOAL_WINDOW, days: GOAL_DAYS }, extra: html`<p class="small muted gp-plan">Change what comes next in your <a href="/plan">practice plan</a>, or add from the <a href="/goals/library">starter goals</a>.</p>`, footer: html`<div class="gp-foot"><a class="btn solid" href="/log">Log a game</a></div>` })}
    ${feed[0]}
  </div>
  <aside>${prequeue.goals.length ? reminderRow() : ""}${reviewList(ref, queue, ctx.user.tz)}${feed[1]}</aside>
</div>
<dialog class="log-dlg" data-log-dlg aria-label="Log a game">
  <div class="ld-h"><h2>Log a game</h2><button type="button" class="btn" data-ld-close>Close</button></div>
  <div data-ld-body></div>
</dialog>`;
  const name = ctx.me?.name ?? ctx.user.display_name ?? ctx.user.username;
  return page(ctx, { title: "Home", heading: html`Welcome back, ${name}!`, body });
}
