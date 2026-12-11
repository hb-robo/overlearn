// The profile's Summary (Hayden, 2026-12-11, after Tale's alpha spreadsheet):
// a filter (Competitive 5v5 by default), how much they play, what they
// play, and the last 10 games with the goal worked on. Pages render it from
// here. Goal notes and what a review changed are private: only the owner
// gets those columns (mine = true), everyone else sees Map, Hero and Goal.
import { html, raw } from "../lib/html.js";
import { fmtPlayed } from "../lib/time.js";
import { FORMATS, QUEUES } from "../data/summary.js";
import { ROLE_ICONS } from "../icons.js";
import { cueLine } from "./cue-bits.js";
import { goalCount } from "./goal-bits.js";
import { heroFace, mapImage, modeIcon } from "./layout.js";

const opts = (map, cur) => Object.entries(map).map(([k, v]) => html`<option value="${k}"${k === cur ? " selected" : ""}>${v}</option>`);
const num = (n) => (n ? String(n) : "0");

export const filterBar = (action, f) => html`<form class="sum-filter" method="get" action="${action}">
  <label>Queue <select name="queue">${opts(QUEUES, f.q)}</select></label>
  <label>Format <select name="fmt">${opts(FORMATS, f.f)}</select></label>
  <button class="btn sm">Show</button>
</form>`;

const rangeTable = (rows) => html`<table class="sum-t range">
<thead><tr><th>Date range</th><th class="r">Days played</th><th class="r">Days %</th><th class="r">Games</th><th class="r" title="Median games on a day played">Median / day</th><th class="r" title="Average days played per week">Days / wk</th></tr></thead>
<tbody>${rows.map((r) => html`<tr><th scope="row">${r.label}</th><td class="r">${num(r.days)}</td><td class="r">${r.pct}%</td><td class="r">${num(r.games)}</td><td class="r">${r.median}</td><td class="r">${r.perWeek}</td></tr>`)}</tbody></table>`;

const share = (title, rows, first = "Games") => html`<table class="sum-t">
<thead><tr><th>${title}</th><th class="r">${first}</th><th class="r">Play %</th></tr></thead>
<tbody>${rows.map((r) => html`<tr><th scope="row">${r.icon ?? ""}${r.name}</th><td class="r">${num(r.n)}</td><td class="r">${r.n ? `${r.pct}%` : "–"}</td></tr>`)}</tbody></table>`;

const heroTable = (ref, heroes) => html`<table class="sum-t heroes">
<thead><tr><th>Hero</th><th class="r">Games</th><th class="r" title="Share of games in its role">In role</th><th class="r" title="Share of all games">All roles</th></tr></thead>
<tbody>${heroes.length ? heroes.slice(0, 8).map((h) => html`<tr><th scope="row">${heroFace(ref, h.id, "sm")}</th><td class="r">${h.n}</td><td class="r">${h.inRole}%</td><td class="r">${h.all}%</td></tr>`) : html`<tr><td colspan="4" class="faint">No games in this filter.</td></tr>`}</tbody></table>`;

// Last 30 days, plus the range table over all time.
export function summarySection({ ranges, ref, last30, modes }) {
  const roles = last30.roles.map((r) => ({ ...r, icon: html`<span class="ri-s" aria-hidden="true">${raw(ROLE_ICONS[r.name.toLowerCase()] ?? "")}</span>` }));
  return html`<div class="sum-grid">
  <div class="sum-col">${rangeTable(ranges)}
    <h3 class="sum-h">Last 30 days · ${last30.games} ${last30.games === 1 ? "game" : "games"}</h3>
    <div class="sum-pair">${share("Role", roles)}${share("Group", last30.group)}</div>
  </div>
  <div class="sum-col">${heroTable(ref, last30.heroes)}${share("Mode", modes)}</div>
</div>`;
}

// One game per block of rows: a row per hero (Hero, Goal, Goal notes), with
// the date, map and Play differently spanning them.
export function lastGamesTable(ref, games, { mine, tz }) {
  if (!games.length) return html`<div class="empty">No games in this filter yet.</div>`;
  return html`<table class="l10${mine ? " mine" : ""}">
<thead><tr><th>Played</th><th>Map</th><th>Hero</th><th class="lg">Goal</th>${mine ? html`<th>Goal notes</th><th>Play differently</th>` : ""}</tr></thead>
${games.map((g) => {
    const when = fmtPlayed(g.played_at, tz);
    const hs = g.heroes.length ? g.heroes : [{}];
    const n = hs.length;
    const sharp = g.lessons.map((l) => html`<div class="pd">${mine ? html`<a href="/cues/${l.cue_id}">${cueLine(ref, l)}</a>` : cueLine(ref, l)}${l.kind === "sharpen" ? html` <span class="faint small">sharpened</span>` : ""}</div>`);
    return html`<tbody>${hs.map((h, i) => html`<tr>
  ${i === 0 ? html`<td class="when" rowspan="${n}">${mine ? html`<a class="stretch" href="/games/${g.id}">${when.day}</a>` : when.day}<span>${when.time}</span></td>
  <td class="map" rowspan="${n}"><div class="banner">${mapImage(ref, g.map_id)}<div><b>${ref.name(g.map_id)}</b><span>${modeIcon(ref, g.mode_id) ?? ""}${ref.name(g.mode_id)}</span></div></div></td>` : ""}
  <td class="lh">${h.hero_id ? heroFace(ref, h.hero_id) : ""}</td>
  <td class="lg">${h.goal_title ? html`<span class="gt">${h.goal_title}</span>${h.total != null ? goalCount({ correct: h.correct, total: h.total, target: h.target_pct }) : ""}` : html`<span class="faint">No goal</span>`}</td>
  ${mine ? html`<td class="ln">${h.note ?? html`<span class="faint">–</span>`}</td>${i === 0 ? html`<td class="lp" rowspan="${n}">${sharp.length ? sharp : g.legacy_note ? html`<div class="pd">${g.legacy_note}</div>` : html`<span class="faint">–</span>`}</td>` : ""}` : ""}
</tr>`)}</tbody>`;
  })}</table>`;
}
