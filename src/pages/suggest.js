// Player-to-player suggestions (Hayden, 2026-12-10): the sender's forms on
// /u/<name>/suggest, the recipient's list on the Practice plan, and the
// Settings choice of who may suggest. Data rules live in data/social/suggestions.js.
import { updateSettings } from "../data/social/user-settings.js";
import { html } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { mayView, playerByUsername } from "../data/social/players.js";
import { acceptSuggestion, createSuggestion, dismissSuggestion, limitBlock, SUGGEST_MODES, suggestBlock } from "../data/social/suggestions.js";
import { suggestedEmail } from "../lib/assigned-email.js";
import { saveCue } from "../data/practice/cues.js";
import { createGoalStmts } from "../data/practice/goals.js";
import { cueLine } from "./cue-bits.js";
import { readCueForm, readGoalForm, renderGive, resolvePick } from "./give.js";
import { page } from "./layout.js";

async function recipient(ctx) {
  const to = await playerByUsername(ctx.db, ctx.params.id);
  if (!to || !(await mayView(ctx.db, ctx.user.id, to, ctx.game.id))) throw new HttpError(404, "There's no public profile with that username.");
  return to;
}

// The sender's view: a button on their profile, or a one-line reason there
// isn't one (settings and limits, in plain words).
async function suggestBlockFor(ctx, to) {
  return (await suggestBlock(ctx.db, ctx.user.id, to.id)) || (await limitBlock(ctx.db, ctx.user.id, to.id));
}

// Goal or cue form, chosen by ?kind=. Blocked senders get the reason, not a form.
export async function form(ctx) {
  const to = await recipient(ctx);
  const kind = ctx.url.searchParams.get("kind") === "cue" ? "cue" : "goal";
  return render(ctx, to, kind, { why: await suggestBlockFor(ctx, to) });
}

async function render(ctx, to, kind, { v, errors, why } = {}) {
  const title = `Suggest to @${to.username}`;
  const back = `/u/${to.username}`;
  if (why) return page(ctx, { title, heading: title, crumb: [[back, `@${to.username}`]], body: html`<p class="sub lg">${why}</p>`, status: 403 });
  const intro = html`<p class="small muted">@${to.username} gets this as a suggestion tagged "From @${ctx.user.username}". Nothing changes in their plan unless they accept it.</p>`;
  return renderGive(ctx, { base: `${back}/suggest`, title, backHref: back, backName: `@${to.username}`, kind, intro, noun: "Suggest", starter: false, v, errors });
}

// goalId / cueId: the sender's own item the suggestion points at.
async function finish(ctx, to, { goalId = null, cueId = null }, note) {
  const kind = goalId ? "goal" : "cue";
  await createSuggestion(ctx.db, { fromId: ctx.user.id, toId: to.id, gameId: ctx.game.id, goalId, cueId, note });
  if (ctx.waitUntil) ctx.waitUntil(suggestedEmail(ctx, { toId: to.id, from: ctx.user, kind }));
  else await suggestedEmail(ctx, { toId: to.id, from: ctx.user, kind });
  return redirect(`/u/${to.username}?suggested=1`);
}

// A picked goal or cue you already have.
export async function sendPick(ctx) {
  const to = await recipient(ctx);
  const why = await suggestBlockFor(ctx, to);
  if (why) return render(ctx, to, "goal", { why });
  const ref = await ctx.ref();
  const picked = await resolvePick(ctx, ref, (await readForm(ctx.request)).get("pick"), { starter: false });
  if (!picked) return render(ctx, to, "goal", { errors: ["Search and pick one of yours first."] });
  return finish(ctx, to, picked.kind === "goal" ? { goalId: picked.item.id } : { cueId: picked.item.id }, "");
}

export async function send(ctx) {
  const to = await recipient(ctx);
  const kind = ctx.url.pathname.endsWith("/cue") ? "cue" : "goal";
  const why = await suggestBlockFor(ctx, to);
  if (why) return render(ctx, to, kind, { why });
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const note = String(f.get("note") ?? "").trim().slice(0, 300);
  let item, v, errors;
  if (kind === "goal") {
    ({ v, errors, goal: item } = readGoalForm(ref, f));
  } else {
    ({ v, errors } = readCueForm(ref, f, { isNew: true, suggest: true }));
    item = { if_text: v.if_text, then_text: v.then_text, part_id: v.part_id || null, state: "library", scope: v.scope };
  }
  v.note = note;
  if (errors.length) return render(ctx, to, kind, { v, errors });
  // A new one is saved as the sender's own goal or cue first, in their library
  // (not in their plan); the suggestion points at it.
  const own = { userId: ctx.user.id, gameId: ctx.game.id };
  if (kind === "goal") {
    const made = await createGoalStmts(ctx.db, { ...own, ...item }, { library: true });
    await ctx.db.batch(made.stmts);
    return finish(ctx, to, { goalId: made.id }, note);
  }
  return finish(ctx, to, { cueId: await saveCue(ctx.db, { ...own, cue: item }) }, note);
}

// ---- Recipient ----

export function suggestionsSection(ref, rows, tz) {
  if (!rows.length) return "";
  const scope = (s) => (s.scope_ref ? ref.name(s.scope_ref) : "Any hero");
  return html`<section class="pp-sec" id="suggestions">
  <h2>Suggestions <span class="count">${rows.length}</span></h2>
  <p class="lead">From players. They aren't part of your plan until you accept.</p>
  <div>${rows.map((s) => html`<div class="pp-cue sg">
    <span class="a"><span class="tag ${s.kind === "goal" ? "accent" : "info"}">${s.kind === "goal" ? "Goal" : "Cue"}</span></span>
    <span class="tx">${s.kind === "goal" ? html`<b>${s.title}</b> <span class="muted">· ${scope(s)} · ${s.target_pct}%</span>` : cueLine(ref, s)}
      <span class="small muted sg-from">from <a href="/u/${s.from_name}">@${s.from_name}</a> · ${fmtDate(s.created_at, tz)}</span>
      ${s.note ? html`<span class="small muted sg-note">${s.note}</span>` : ""}</span>
    <span class="act">
      <form method="post" action="/suggestions/${s.id}/accept"><button class="btn sm accent">${s.kind === "goal" ? "Add to queue" : "Add to library"}</button></form>
      <form method="post" action="/suggestions/${s.id}/dismiss"><button class="btn sm">Dismiss</button></form>
      <form method="post" action="/suggestions/${s.id}/mute"><button class="linkish" title="Dismiss and stop @${s.from_name} suggesting to you">Dismiss and mute</button></form>
    </span></div>`)}</div>
</section>`;
}

export async function accept(ctx) {
  const r = await acceptSuggestion(ctx.db, ctx.user.id, ctx.params.id);
  return redirect(r === "duplicate" ? "/plan?note=duplicate#suggestions" : "/plan");
}

export async function dismiss(ctx) {
  await dismissSuggestion(ctx.db, ctx.user.id, ctx.params.id);
  return redirect("/plan");
}

export async function mute(ctx) {
  await dismissSuggestion(ctx.db, ctx.user.id, ctx.params.id, { mute: true });
  return redirect("/plan");
}

// ---- Settings ----

const MODES = {
  following: ["Players I follow", "Default. Only players you follow can send you suggestions."],
  mutual: ["Mutual follows only", "You follow each other."],
  any: ["Any signed-in player", "Anyone who can open your profile can suggest. Not recommended."],
  nobody: ["Nobody", "Hides the Suggest button on your profile. A coach can still assign you goals and cues."],
};

export const settingsSection = (s) => html`<form class="panel" method="post" action="/settings/suggestions" id="suggestions">
  <div class="panel-h"><h2>Suggestions from players</h2><span class="aside">Goals and cues other players suggest wait on your Practice plan until you accept or dismiss them.</span></div>
  ${SUGGEST_MODES.map((m) => html`<label class="opt"><input type="radio" name="suggest_from" value="${m}"${(s.suggest_from ?? "following") === m ? html` checked` : ""}><span><b>${MODES[m][0]}</b><span class="small muted">${MODES[m][1]}</span></span></label>`)}
  <p class="small muted">Dismissing a suggestion is silent to the sender. "Dismiss and mute" also stops that player from suggesting again.</p>
  <div><button class="btn">Save</button></div>
</form>`;

export async function saveSettings(ctx) {
  const f = await readForm(ctx.request);
  const m = f.get("suggest_from");
  if (SUGGEST_MODES.includes(m)) await updateSettings(ctx.db, ctx.user.id, { suggest_from: m }).run();
  return redirect("/settings/privacy?saved=suggestions#suggestions");
}
