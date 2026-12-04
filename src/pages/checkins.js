// Check-ins are owner-only, even when games are public, and this page shows
// self-reports alone: no counts, grades or results beside them.
import { html, options, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDateTime, fromLocalInput, nowIso, toLocalInput } from "../lib/time.js";
import { deleteCheckin, getCheckin, listCheckins, saveCheckin } from "../data/checkins.js";
import { recentMatches } from "../data/matches.js";
import { errorBox, page } from "./layout.js";

const PHASES = [{ value: "coming_in", label: "Coming in" }, { value: "now", label: "After the game" }];
const CONTROL = [{ value: "", label: "—" }, { value: "yes", label: "Yes" }, { value: "partly", label: "Partly" }, { value: "no", label: "No" }];
const VAL = ["very unpleasant", "unpleasant", "neutral", "pleasant", "very pleasant"];
const ARO = ["very calm", "calm", "neutral", "wired", "very wired"];
const sign = (n) => (n > 0 ? `+${n}` : String(n));

export async function list(ctx) {
  const rows = await listCheckins(ctx.db, ctx.user.id, ctx.game.id);
  const body = html`
<div class="bar">
  <div><h1>Check-ins</h1><p class="sub">How you felt coming in and after games.</p></div>
  <a class="btn primary" href="/checkins/new">New check-in</a>
</div>
${rows.length ? html`<table><thead><tr><th>When</th><th>Phase</th><th>Feeling</th><th>Energy</th><th>In control</th><th>Game</th><th></th></tr></thead><tbody>
${rows.map((c) => html`<tr>
  <td class="num">${fmtDateTime(c.created_at, ctx.user.tz)}</td>
  <td>${PHASES.find((p) => p.value === c.phase)?.label}</td>
  <td><span class="num">${sign(c.valence)}</span> <span class="faint">${VAL[c.valence + 2]}</span></td>
  <td><span class="num">${sign(c.arousal)}</span> <span class="faint">${ARO[c.arousal + 2]}</span></td>
  <td>${c.in_control ?? ""}</td>
  <td>${c.match_id ? html`<a href="/games/${c.match_id}">game</a>` : ""}</td>
  <td class="r"><a href="/checkins/${c.id}/edit">Edit</a></td>
</tr>`)}</tbody></table>` : html`<div class="card empty">No check-ins yet.</div>`}`;
  return page(ctx, { title: "Check-ins", body });
}

function affectGrid(v) {
  const cells = [];
  for (let a = 2; a >= -2; a--) {
    cells.push(html`<span class="ax">${a === 2 ? "wired" : a === -2 ? "calm" : ""}</span>`);
    for (let val = -2; val <= 2; val++) {
      const on = String(v.valence) === String(val) && String(v.arousal) === String(a);
      cells.push(html`<label title="${VAL[val + 2]}, ${ARO[a + 2]}"><input type="radio" name="affect" value="${val},${a}"${on ? raw(" checked") : ""} required></label>`);
    }
  }
  return html`<div class="affect">${cells}<span></span><span>unpleasant</span><span></span><span></span><span></span><span>pleasant</span></div>`;
}

async function checkinForm(ctx, { v, errors, action, title }) {
  const ref = await ctx.ref();
  const games = await recentMatches(ctx.db, ctx.user.id, ctx.game.id);
  const gameOpts = [{ value: "", label: "None" }, ...games.map((m) => ({ value: m.id, label: `${fmtDateTime(m.played_at, ctx.user.tz)} · ${ref.name(m.map_id)}` }))];
  const body = html`
<h1>${title}</h1>
${errorBox(errors)}
<form class="edit" method="post" action="${action}">
  <div class="row">
    <label>When<input type="datetime-local" name="created_at" value="${v.created_at}" required></label>
    <label>Phase<select name="phase">${options(PHASES, v.phase)}</select></label>
    <label>Game<select name="match_id">${options(gameOpts, v.match_id)}</select></label>
  </div>
  <fieldset><legend>Feeling and energy</legend>${affectGrid(v)}</fieldset>
  <label style="max-width:240px">Felt in control?<select name="in_control">${options(CONTROL, v.in_control)}</select></label>
  <div><button class="primary">Save</button> <a class="btn" href="/checkins">Cancel</a></div>
</form>
${ctx.params.id && html`<form method="post" action="/checkins/${ctx.params.id}/delete" class="more"><button class="danger">Delete check-in</button></form>`}`;
  return page(ctx, { title, body, status: errors?.length ? 400 : 200 });
}

async function load(ctx) {
  const c = await getCheckin(ctx.db, ctx.user.id, ctx.params.id);
  if (!c) throw new HttpError(404, "No such check-in.");
  return c;
}

export async function form(ctx) {
  if (ctx.params.id) {
    const c = await load(ctx);
    const v = { ...c, match_id: c.match_id ?? "", in_control: c.in_control ?? "", created_at: toLocalInput(c.created_at, ctx.user.tz) };
    return checkinForm(ctx, { v, action: `/checkins/${c.id}/edit`, title: "Edit check-in" });
  }
  const v = { phase: "coming_in", match_id: "", valence: "", arousal: "", in_control: "", created_at: toLocalInput(nowIso(), ctx.user.tz) };
  return checkinForm(ctx, { v, action: "/checkins/new", title: "New check-in" });
}

export async function save(ctx) {
  if (ctx.params.id) await load(ctx);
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
    return redirect("/checkins");
  }
  return checkinForm(ctx, { v, errors, action: ctx.params.id ? `/checkins/${ctx.params.id}/edit` : "/checkins/new", title: ctx.params.id ? "Edit check-in" : "New check-in" });
}

export async function remove(ctx) {
  await load(ctx);
  await deleteCheckin(ctx.db, ctx.user.id, ctx.params.id);
  return redirect("/checkins");
}
