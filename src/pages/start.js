// The first run for a new player (accounts and first-run plan, screens 4
// and 8): /start is the first goal (the normal goal form plus examples at
// different scopes, skippable), /start/done is shown once after the first
// review. Home shows the "Your first game" steps in between (about.js).
import { html } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { nowIso } from "../lib/time.js";
import { saveGoal } from "../data/goals.js";
import { cueSentence } from "./cue-bits.js";
import { scopePicker } from "./form-bits.js";
import { errorBox, meter, page, slotFace } from "./layout.js";
import { scopeJson, withScope } from "../data/cue-scope.js";

// An example's scope as a goal scope id ("" = every hero), or null when
// this game has no such hero or group.
function exampleScope(ref, ex) {
  if (!ex.scope) return "";
  if (ex.scope.group) return ref.groups.find((g) => !g.owner_id && g.name === ex.scope.group)?.id ?? null;
  if (ex.scope.hero) return ref.heroes.find((h) => h.slug === ex.scope.hero)?.id ?? null;
  return null;
}

function examples(ctx, ref) {
  return (ctx.gameModule?.starterGoals ?? [])
    .map((ex, i) => ({ ...ex, i, scopeId: exampleScope(ref, ex) }))
    .filter((ex) => ex.scopeId !== null);
}

const scopeLabel = (ref, id) => (id ? `On ${ref.name(id)}` : "Any hero");

function render(ctx, { ref, v, errors = [], picked = null, status = 200 }) {
  const exs = examples(ctx, ref);
  const body = html`<div class="start">
  <p class="sub lg" style="margin:0">A goal is something you do every game and can count in the replay. Start with just one, since a single focus is what sticks. Write your own, or start from an example.</p>
  <div class="start-cols">
    <form class="panel box start-form" method="post" action="/start">
      ${errorBox(errors)}
      <label>Goal<input class="field" name="title" value="${v.title}" required maxlength="200" placeholder="What you'll do, every time it can happen"></label>
      <div class="row" style="align-items:flex-end;flex-wrap:nowrap">
        <div class="grow fpick"><span class="fpick-k">For</span>${scopePicker(ref, { name: "scope", value: v.scope, label: "For" })}</div>
        <label>Target %<input class="field" type="number" name="target_pct" min="1" max="100" value="${v.target_pct}" required style="width:110px"></label>
      </div>
      <span class="small faint">Any hero, a role, one of your hero groups, or one hero.</span>
      <label>Counts as correct when<textarea class="field" name="success_text" rows="2">${v.success_text}</textarea></label>
      <label>Counts as a miss when<textarea class="field" name="failure_text" rows="2">${v.failure_text}</textarea></label>
      <div class="row" style="gap:16px"><button class="btn big">Start with this goal</button></div>
    </form>
    <aside class="start-examples">
      <h2>Examples</h2>
      <span class="small muted">One per scope. Pick one to fill the form, then make it yours.</span>
      ${exs.map((ex) => html`<a class="start-ex${picked === ex.i ? " on" : ""}" href="/start?ex=${ex.i}">
        <span class="small" style="color:var(--accent)">${slotFace(ref, ex.scopeId)} ${scopeLabel(ref, ex.scopeId)}</span>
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
  const ex = examples(ctx, ref).find((e) => e.i === n) ?? null;
  const v = ex
    ? { title: ex.title, scope: ex.scopeId, target_pct: 80, success_text: ex.success, failure_text: ex.failure }
    : { title: "", scope: "", target_pct: 80, success_text: "", failure_text: "" };
  return render(ctx, { ref, v, picked: ex?.i ?? null });
}

export async function save(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const v = { title: String(f.get("title") ?? "").trim(), scope: f.get("scope") ?? "", target_pct: f.get("target_pct"), success_text: f.get("success_text") ?? "", failure_text: f.get("failure_text") ?? "" };
  const errors = [];
  if (!v.title) errors.push("The goal needs a title.");
  const pct = Number(v.target_pct);
  if (!Number.isInteger(pct) || pct < 1 || pct > 100) errors.push("Target is a whole number from 1 to 100.");
  let scope_kind = "all";
  if (v.scope) {
    if (ref.heroes.some((h) => h.id === v.scope)) scope_kind = "hero";
    else if (ref.groups.some((g) => g.id === v.scope)) scope_kind = "group";
    else errors.push("Unknown hero or group.");
  }
  if (errors.length) return render(ctx, { ref, v, errors, status: 400 });
  await saveGoal(ctx.db, {
    userId: ctx.user.id,
    gameId: ctx.game.id,
    goal: { title: v.title, status: "active", target_pct: pct, scope_kind, scope_ref: v.scope || null, success_text: v.success_text.trim() || null, failure_text: v.failure_text.trim() || null, archived: false },
  });
  await seen(ctx);
  return redirect("/");
}

export async function skip(ctx) {
  await seen(ctx);
  return redirect("/");
}

const seen = (ctx) => ctx.db.prepare("UPDATE users SET start_seen_at = COALESCE(start_seen_at, ?) WHERE id = ?").bind(nowIso(), ctx.user.id).run();

// Shown once, right after the first review is marked done.
export async function done(ctx) {
  const ref = await ctx.ref();
  const m = await ctx.db
    .prepare("SELECT id, map_id FROM matches WHERE user_id = ? AND game_id = ? AND reviewed_at IS NOT NULL ORDER BY reviewed_at DESC LIMIT 1")
    .bind(ctx.user.id, ctx.game.id)
    .first();
  if (!m) return redirect("/");
  const { results: goals } = await ctx.db
    .prepare(`SELECT g.title, g.target_pct, mh.hero_id, r.correct, r.total FROM match_heroes mh
      JOIN goals g ON g.id = mh.goal_id LEFT JOIN goal_results r ON r.match_hero_id = mh.id AND r.goal_id = g.id
      WHERE mh.match_id = ? ORDER BY mh.ordinal`)
    .bind(m.id)
    .all();
  const cue = withScope(
    await ctx.db
      .prepare(`SELECT c.*, ${scopeJson("c")} FROM cues c WHERE user_id = ? AND game_id = ? AND archived_at IS NULL ORDER BY created_at DESC LIMIT 1`)
      .bind(ctx.user.id, ctx.game.id)
      .first(),
  );
  if (!ctx.user.first_loop_at) await ctx.db.prepare("UPDATE users SET first_loop_at = ? WHERE id = ?").bind(nowIso(), ctx.user.id).run();
  const body = html`<div class="start-cols">
  <div class="loop">
    <p class="sub lg" style="margin:0">Nice work. From here every game follows the same three steps. Here's what you've set up:</p>
    <div class="loop-rows">
      ${goals.map((g) => html`<div class="loop-row"><span class="loop-k goal">Goal</span><span class="loop-v"><b>${g.title}</b><span class="small">${meter(g.correct ?? 0, g.total ?? 0, g.target_pct)}</span><span class="tiny faint">last 1 game · the average settles after about five</span></span></div>`)}
      ${cue && html`<div class="loop-row"><span class="loop-k cue">First cue</span><span class="loop-v"><b>${cueSentence(cue)}</b><span class="small muted">You won't see it before you queue. The next time a game you log matches it, the review asks how it went: Missed, Late, Applied or Automatic.</span></span></div>`}
    </div>
    <div class="row" style="gap:16px"><a class="btn big" href="/log">Log the next game</a><a class="small" href="/profile">See your profile</a></div>
  </div>
  <aside class="first-notes">
    <h2>Worth setting up later</h2>
    <p><b>BattleTag</b> for your banner and ranks. <a href="/settings#accounts">Settings</a></p>
    ${ctx.user.track_checkins ? html`<p><b>Check-ins.</b> Two taps a game to notice tilt. On now; off in <a href="/settings/log#tracking">Settings</a>.</p>` : ""}
  </aside>
</div>`;
  return page(ctx, { title: "That's one full loop", heading: "That's one full loop", eyebrow: `${ref.name(m.map_id)} reviewed`, body });
}
