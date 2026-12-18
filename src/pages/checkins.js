// Check-ins are owner-only, even when games are public, and this page shows
// self-reports alone: no counts, grades or results beside them.
import { html, options, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDateTime, fmtPlayed, fromLocalInput, toLocalInput } from "../lib/time.js";
import { deleteCheckin, getCheckin, listCheckins, saveCheckin } from "../data/checkins.js";
import { recentMatches } from "../data/matches.js";
import { errorBox, mapThumb, page, tok } from "./layout.js";
import { ARO, moodGrid, VAL } from "./mood.js";

const PHASES = [{ value: "coming_in", label: "Coming in" }, { value: "now", label: "After the game" }];
const CONTROL = [{ value: "", label: "—" }, { value: "yes", label: "In my control" }, { value: "partly", label: "Partly" }, { value: "no", label: "Not in my control" }];
const TILT_CAUSE = { yes: "reasons in my control", partly: "reasons partly in my control", no: "reasons not in my control" };
const sign = (n) => (n > 0 ? `+${n}` : String(n));

// One mood as a small 5x5 grid with the picked square lit, and the two
// words under it. The whole cell links to the check-in's edit page.
function moodCell(c, label) {
  if (!c) return html`<div class="ck-cell none"><span class="ck-ph">${label}</span><span class="faint">—</span></div>`;
  const cells = [];
  for (let a = 2; a >= -2; a--) for (let v = -2; v <= 2; v++) cells.push(html`<i${c.valence === v && c.arousal === a ? raw(' class="on"') : ""}></i>`);
  return html`<a class="ck-cell" href="/checkins/${c.id}/edit" title="Edit this check-in">
  <span class="ck-ph">${label}</span>
  <span class="ck-body"><span class="mini" aria-hidden="true">${cells}</span>
  <span class="ck-txt"><span><span class="num">${sign(c.valence)}</span> ${VAL[c.valence + 2]}</span><span><span class="num">${sign(c.arousal)}</span> ${ARO[c.arousal + 2]}</span></span></span>
</a>`;
}

// The Check-ins tab of the profile: one row per game, coming in beside
// after the game. A check-in with no game (older ones) gets a row of its own.
export async function section(ctx) {
  const rows = await listCheckins(ctx.db, ctx.user.id, ctx.game.id);
  const ref = await ctx.ref();
  const groups = [];
  const byGame = new Map();
  for (const c of rows) {
    let g = c.match_id && byGame.get(c.match_id);
    if (!g) {
      g = { match_id: c.match_id, at: c.played_at ?? c.created_at, map_id: c.map_id, coming_in: null, now: null };
      groups.push(g);
      if (c.match_id) byGame.set(c.match_id, g);
    }
    g[c.phase] ??= c;
  }
  const body = html`
<p class="sub">How you felt coming in and after each game, so you can see what helps you play well. Only you see these. Check-ins are added from a game's page or when you log one. If a game leaves you feeling much worse than you started, we'll ask what happened, so you can see what was in your control.</p>
${groups.length ? html`<div class="ck-list">${groups.map((g) => html`<div class="ck-row${g.now?.tilt_flag ? " tilt" : ""}">
  <div class="ck-game">${g.now?.tilt_flag ? html`<span class="ck-tilt" title="Feeling dropped two or more steps from coming in">Tilt game${g.now.in_control ? html`: ${TILT_CAUSE[g.now.in_control]}` : ""}</span>` : ""}${g.match_id ? html`<a href="/games/${g.match_id}">${tok(mapThumb(ref, g.map_id), ref.name(g.map_id))}</a>` : html`<span class="faint">No game</span>`}<span class="ck-when"><b>${fmtPlayed(g.at, ctx.user.tz).day}</b><span>${fmtPlayed(g.at, ctx.user.tz).time}</span></span></div>
  ${moodCell(g.coming_in, "Coming in")}${moodCell(g.now, "After the game")}
</div>`)}</div>` : html`<div class="empty">No check-ins yet. They'll collect here as you log games.</div>`}`;
  return { body };
}

async function checkinForm(ctx, { v, errors, action, title }) {
  const ref = await ctx.ref();
  const games = await recentMatches(ctx.db, ctx.user.id, ctx.game.id);
  const gameOpts = [{ value: "", label: "None" }, ...games.map((m) => ({ value: m.id, label: `${fmtDateTime(m.played_at, ctx.user.tz)} · ${ref.name(m.map_id)}` }))];
  const body = html`
${errorBox(errors)}
<form class="stack panel" method="post" action="${action}">
  <div class="row">
    <label>When<input type="datetime-local" name="created_at" value="${v.created_at}" required></label>
    <label>Phase<select name="phase">${options(PHASES, v.phase)}</select></label>
    <label>Game<select name="match_id">${options(gameOpts, v.match_id)}</select></label>
  </div>
  <div class="lbl">Feeling and energy${moodGrid({ name: "affect", value: Number.isInteger(v.valence) ? { valence: Number(v.valence), arousal: Number(v.arousal) } : null, large: true, label: "Feeling and energy", required: true })}</div>
  ${v.tilt_flag ? html`<label style="max-width:240px">Was the cause in your control?<select name="in_control">${options(CONTROL, v.in_control)}</select></label>` : html`<input type="hidden" name="in_control" value="${v.in_control ?? ""}">`}
  <div><button class="primary">Save</button> <a class="btn" href="/profile/checkins">Cancel</a></div>
</form>
${ctx.params.id && html`<form method="post" action="/checkins/${ctx.params.id}/delete" class="more"><button class="danger">Delete check-in</button></form>`}`;
  return page(ctx, { title, heading: title, crumb: [["/profile", "Profile"], ["/profile/checkins", "Check-ins"]], body, status: errors?.length ? 400 : 200 });
}

async function load(ctx) {
  const c = await getCheckin(ctx.db, ctx.user.id, ctx.params.id);
  if (!c) throw new HttpError(404, "No such check-in.");
  return c;
}

// Check-ins are made while logging and reviewing a game; this page only
// edits them (there is no check-in without a game to anchor it).
export async function form(ctx) {
  const c = await load(ctx);
  const v = { ...c, match_id: c.match_id ?? "", in_control: c.in_control ?? "", created_at: toLocalInput(c.created_at, ctx.user.tz) };
  return checkinForm(ctx, { v, action: `/checkins/${c.id}/edit`, title: "Edit check-in" });
}

export async function save(ctx) {
  await load(ctx);
  const f = await readForm(ctx.request);
  const [valence, arousal] = f.get("affect").split(",").map(Number);
  const v = { phase: f.get("phase"), match_id: f.get("match_id"), in_control: f.get("in_control"), created_at: f.get("created_at"), valence, arousal };
  const errors = [];
  const ok = (n) => Number.isInteger(n) && n >= -2 && n <= 2;
  if (!ok(valence) || !ok(arousal)) errors.push("Pick a square on the grid.");
  if (!PHASES.some((p) => p.value === v.phase)) errors.push("Unknown phase.");
  if (!CONTROL.some((p) => p.value === v.in_control)) errors.push("Unknown answer for in control.");
  const at = fromLocalInput(v.created_at, ctx.user.tz);
  if (!at) errors.push("When needs a date and time.");
  if (v.match_id) {
    const m = await ctx.db.prepare("SELECT 1 FROM matches WHERE id = ? AND user_id = ? AND game_id = ?").bind(v.match_id, ctx.user.id, ctx.game.id).first();
    if (!m) errors.push("Unknown game.");
  }
  if (!errors.length) {
    await saveCheckin(ctx.db, {
      userId: ctx.user.id, gameId: ctx.game.id, id: ctx.params.id,
      c: { ...v, match_id: v.match_id || null, in_control: v.in_control || null, created_at: at },
    });
    return redirect("/profile/checkins");
  }
  return checkinForm(ctx, { v, errors, action: `/checkins/${ctx.params.id}/edit`, title: "Edit check-in" });
}

export async function remove(ctx) {
  await load(ctx);
  await deleteCheckin(ctx.db, ctx.user.id, ctx.params.id);
  return redirect("/profile/checkins");
}
