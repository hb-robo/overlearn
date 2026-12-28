// The first run for a new player (accounts and first-run plan, screens 4
// and 8): /start is the first goal (the normal goal form plus examples at
// different scopes, skippable), /start/done is shown once after the first
// review. Home shows the "Your first game" steps in between (about.js).
import { setFlag } from "../data/people/user-settings.js";
import { html } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { saveGoal } from "../data/practice/goals.js";
import { listStarterGoals } from "../data/practice/starter-goals.js";
import { cueSentence } from "./cue-bits.js";
import { scopePicker } from "./form-bits.js";
import { errorBox, meter, page, slotFace } from "./layout.js";
import { scopeJson, withScope } from "../data/practice/scope.js";
import { MAP_ID } from "../data/log/match-sql.js";

// One example per scope, from the starter goals: the first goal for every
// hero, for a role and for one hero (oldest first). scopeId "" = every hero.
async function examples(ctx, ref) {
  const starters = await listStarterGoals(ctx.db, ctx.game.id);
  const isHero = (id) => ref.heroes.some((h) => h.id === id);
  const kinds = [(g) => !g.scope.length, (g) => g.scope.length === 1 && ref.roles.some((r) => r.id === g.scope[0]), (g) => g.scope.length === 1 && isHero(g.scope[0])];
  return kinds
    .map((fits) => starters.find(fits))
    .filter(Boolean)
    .map((g, i) => ({ i, title: g.title, success: g.success_text, failure: g.failure_text, scopeId: g.scope[0] ?? "" }));
}

const scopeLabel = (ref, id) => (id ? `On ${ref.name(id)}` : "Any hero");

function render(ctx, { ref, v, exs, errors = [], picked = null, status = 200 }) {
  const body = html`<div class="start">
  <p class="sub lg u-m0">A goal is something you do every game and can count in the replay. Start with just one, since a single focus is what sticks. Write your own, or start from an example.</p>
  <div class="start-cols">
    <form class="panel box start-form" method="post" action="/start">
      ${errorBox(errors)}
      <label>Goal<input class="field" name="title" value="${v.title}" required maxlength="200" placeholder="What you'll do, every time it can happen"></label>
      <div class="row u-end-nowrap">
        <div class="grow fpick"><span class="fpick-k">For</span>${scopePicker(ref, { name: "scope", value: v.scope, label: "For" })}</div>
        <label>Target %<input class="field u-w110" type="number" name="target_pct" min="1" max="100" value="${v.target_pct}" required ></label>
      </div>
      <span class="small faint">Any hero, a role, one of your hero groups, or one hero.</span>
      <label>Counts as correct when<textarea class="field" name="success_text" rows="2">${v.success_text}</textarea></label>
      <label>Counts as a miss when<textarea class="field" name="failure_text" rows="2">${v.failure_text}</textarea></label>
      <div class="row u-gap16"><button class="btn big">Start with this goal</button></div>
    </form>
    <aside class="start-examples">
      <h2>Examples</h2>
      <span class="small muted">One per scope. Pick one to fill the form, then make it yours.</span>
      ${exs.map((ex) => html`<a class="start-ex${picked === ex.i ? " on" : ""}" href="/start?ex=${ex.i}">
        <span class="small u-c-accent">${slotFace(ref, ex.scopeId)} ${scopeLabel(ref, ex.scopeId)}</span>
        <b>${ex.title}</b>
        <span class="small muted">Correct: ${ex.success}</span>
      </a>`)}
    </aside>
  </div>
  <form method="post" action="/start/skip"><button class="linkish small">Skip, I'll log a game first</button></form>
</div>`;
  return page(ctx, { title: "Pick one thing to practice", heading: "Pick one thing to practice", eyebrow: "Your first goal · you can change it any time", body, status });
}

export async function form(ctx) {
  const ref = await ctx.ref();
  const n = Number(ctx.url.searchParams.get("ex"));
  const exs = await examples(ctx, ref);
  const ex = exs.find((e) => e.i === n) ?? null;
  const v = ex
    ? { title: ex.title, scope: ex.scopeId, target_pct: 80, success_text: ex.success, failure_text: ex.failure }
    : { title: "", scope: "", target_pct: 80, success_text: "", failure_text: "" };
  return render(ctx, { ref, v, exs, picked: ex?.i ?? null });
}

export async function save(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const v = { title: String(f.get("title") ?? "").trim(), scope: f.get("scope") ?? "", target_pct: f.get("target_pct"), success_text: f.get("success_text") ?? "", failure_text: f.get("failure_text") ?? "" };
  const errors = [];
  if (!v.title) errors.push("The goal needs a title.");
  const pct = Number(v.target_pct);
  if (!Number.isInteger(pct) || pct < 1 || pct > 100) errors.push("Target is a whole number from 1 to 100.");
  if (v.scope && !ref.heroes.some((h) => h.id === v.scope) && !ref.groups.some((g) => g.id === v.scope)) errors.push("Unknown hero or group.");
  if (errors.length) return render(ctx, { ref, v, exs: await examples(ctx, ref), errors, status: 400 });
  await saveGoal(ctx.db, {
    userId: ctx.user.id,
    gameId: ctx.game.id,
    goal: { title: v.title, target_pct: pct, scope_ref: v.scope || null, success_text: v.success_text.trim() || null, failure_text: v.failure_text.trim() || null, archived: false },
  });
  await seen(ctx);
  return redirect("/");
}

export async function skip(ctx) {
  await seen(ctx);
  return redirect("/");
}

const seen = (ctx) => setFlag(ctx.db, ctx.user.id, "start_seen").run();

// Shown once, right after the first review is marked done.
export async function done(ctx) {
  const ref = await ctx.ref();
  const m = await ctx.db
    .prepare(`SELECT m.id, ${MAP_ID} AS map_id FROM matches m WHERE m.user_id = ? AND m.game_id = ? AND m.reviewed_at IS NOT NULL ORDER BY m.reviewed_at DESC LIMIT 1`)
    .bind(ctx.user.id, ctx.game.id)
    .first();
  if (!m) return redirect("/");
  const { results: goals } = await ctx.db
    .prepare(`SELECT g.title, g.target_pct, mh.entity_id AS hero_id, r.correct, r.total FROM match_picks mh
      JOIN goals g ON g.id = mh.goal_id LEFT JOIN goal_counts r ON r.pick_id = mh.id AND r.kind = 'focus' AND r.goal_id = g.id
      WHERE mh.slot = 'me' AND mh.match_id = ? ORDER BY mh.ordinal`)
    .bind(m.id)
    .all();
  const cue = withScope(
    await ctx.db
      .prepare(`SELECT c.*, ${scopeJson("c")} FROM cues c WHERE user_id = ? AND game_id = ? AND archived_at IS NULL ORDER BY created_at DESC LIMIT 1`)
      .bind(ctx.user.id, ctx.game.id)
      .first(),
  );
  if (!ctx.flags.first_loop) await setFlag(ctx.db, ctx.user.id, "first_loop").run();
  const body = html`<div class="start-cols">
  <div class="loop">
    <p class="sub lg u-m0">Nice work. From here every game follows the same three steps. Here's what you've set up:</p>
    <div class="loop-rows">
      ${goals.map((g) => html`<div class="loop-row"><span class="loop-k goal">Goal</span><span class="loop-v"><b>${g.title}</b><span class="small">${meter(g.correct ?? 0, g.total ?? 0, g.target_pct)}</span><span class="tiny faint">last 1 game · the average settles after about five</span></span></div>`)}
      ${cue && html`<div class="loop-row"><span class="loop-k cue">First cue</span><span class="loop-v"><b>${cueSentence(cue)}</b><span class="small muted">You won't see it before you queue. The next time a game you log matches it, the review asks how it went: Missed, Late, Applied or Automatic.</span></span></div>`}
    </div>
    <div class="row u-gap16"><a class="btn big" href="/log">Log the next game</a><a class="small" href="/profile">See your profile</a></div>
  </div>
  <aside class="first-notes">
    <h2>Worth setting up later</h2>
    <p><b>BattleTag</b> for your banner and ranks. <a href="/settings#accounts">Settings</a></p>
    ${ctx.settings.track_checkins ? html`<p><b>Check-ins.</b> Two taps a game to notice tilt. On now; off in <a href="/settings/log#tracking">Settings</a>.</p>` : ""}
  </aside>
</div>`;
  return page(ctx, { title: "That's one full loop", heading: "That's one full loop", eyebrow: `${ref.name(m.map_id)} reviewed`, body });
}
