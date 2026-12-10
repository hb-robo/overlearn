// Player-to-player suggestions (Hayden, 2026-12-10): the sender's forms on
// /u/<name>/suggest, the recipient's list on the Practice plan, and the
// Settings choice of who may suggest. Data rules live in data/suggestions.js.
import { html } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { mayView, playerByUsername } from "../data/profile.js";
import { acceptSuggestion, createSuggestion, dismissSuggestion, limitBlock, SUGGEST_MODES, suggestBlock } from "../data/suggestions.js";
import { suggestedEmail } from "../lib/assigned-email.js";
import { cueLine } from "./cue-bits.js";
import { cueForm, readCueForm } from "./cues.js";
import { goalForm, readGoalForm } from "./goals.js";
import { page } from "./layout.js";

async function recipient(ctx) {
  const to = await playerByUsername(ctx.db, ctx.params.id);
  if (!to || !(await mayView(ctx.db, ctx.user.id, to, ctx.game.id))) throw new HttpError(404, "There's no public profile with that username.");
  return to;
}

// The sender's view: a button on their profile, or a one-line reason there
// isn't one (settings and limits, in plain words).
export async function suggestBlockFor(ctx, to) {
  return (await suggestBlock(ctx.db, ctx.user.id, to.id)) || (await limitBlock(ctx.db, ctx.user.id, to.id));
}

const opts = (ctx, to) => ({ name: `@${to.username}`, back: `/u/${to.username}`, to });

// Goal or cue form, chosen by ?kind=. Blocked senders get the reason, not a form.
export async function form(ctx) {
  const to = await recipient(ctx);
  const why = await suggestBlockFor(ctx, to);
  const kind = ctx.url.searchParams.get("kind") === "cue" ? "cue" : "goal";
  return render(ctx, to, kind, { why });
}

async function render(ctx, to, kind, { v, errors, why }) {
  const ref = await ctx.ref();
  const base = `/u/${to.username}/suggest`;
  const title = `Suggest to @${to.username}`;
  const o = { ...opts(ctx, to) };
  if (why) {
    return page(ctx, { title, heading: title, crumb: [[o.back, o.name]], body: html`<p class="sub lg">${why}</p>`, status: 403 });
  }
  const tabs = html`<nav class="seg-tabs" aria-label="What to suggest"><a class="btn sm${kind === "goal" ? " accent" : ""}" href="${base}?kind=goal">Goal</a><a class="btn sm${kind === "cue" ? " accent" : ""}" href="${base}?kind=cue">Cue</a></nav>`;
  const hint = html`<p class="small muted">@${to.username} gets this as a suggestion tagged "From @${ctx.user.username}". Nothing changes in their plan unless they accept it.</p>`;
  const common = { ref, errors, title, suggest: o, action: `${base}/${kind}`, extra: html`${tabs}${hint}` };
  return kind === "cue"
    ? cueForm(ctx, { ...common, v: v ?? { if_text: "", then_text: "", me_ref: "", map_id: "", part_id: "", ally_ref: "", enemy_ref: "", state: "learning", note: "" } })
    : goalForm(ctx, { ...common, v: v ?? { title: "", scope: "", target_pct: 80, success_text: "", failure_text: "", note: "" } });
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
    item = Object.fromEntries(["if_text", "then_text", "me_ref", "map_id", "part_id", "ally_ref", "enemy_ref"].map((k) => [k, v[k] || null]));
  }
  v.note = note;
  if (errors.length) return render(ctx, to, kind, { v, errors });
  await createSuggestion(ctx.db, { fromId: ctx.user.id, toId: to.id, gameId: ctx.game.id, kind, item, note });
  if (ctx.waitUntil) ctx.waitUntil(suggestedEmail(ctx, { toId: to.id, from: ctx.user, kind }));
  else await suggestedEmail(ctx, { toId: to.id, from: ctx.user, kind });
  return redirect(`/u/${to.username}?suggested=1`);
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
      <form method="post" action="/suggestions/${s.id}/accept"><button class="btn sm accent">${s.kind === "goal" ? "Add to queue" : "Add to backlog"}</button></form>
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

export const settingsSection = (u) => html`<form class="panel" method="post" action="/settings/suggestions" id="suggestions">
  <div class="panel-h"><h2>Suggestions from players</h2><span class="aside">Goals and cues other players suggest wait on your Practice plan until you accept or dismiss them.</span></div>
  ${SUGGEST_MODES.map((m) => html`<label class="opt"><input type="radio" name="suggest_from" value="${m}"${(u.suggest_from ?? "following") === m ? html` checked` : ""}><span><b>${MODES[m][0]}</b><span class="small muted">${MODES[m][1]}</span></span></label>`)}
  <p class="small muted">Dismissing a suggestion is silent to the sender. "Dismiss and mute" also stops that player from suggesting again.</p>
  <div><button class="btn">Save</button></div>
</form>`;

export async function saveSettings(ctx) {
  const f = await readForm(ctx.request);
  const m = f.get("suggest_from");
  if (SUGGEST_MODES.includes(m)) await ctx.db.prepare("UPDATE users SET suggest_from = ? WHERE id = ?").bind(m, ctx.user.id).run();
  return redirect("/settings?saved=suggestions#suggestions");
}
