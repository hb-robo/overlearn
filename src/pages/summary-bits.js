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
import { heroFace, mapImage, modeIcon, portrait } from "./layout.js";

const opts = (map, cur) => Object.entries(map).map(([k, v]) => html`<option value="${k}"${k === cur ? " selected" : ""}>${v}</option>`);
const num = (n) => (n ? String(n) : "0");

export const filterBar = (action, f) => html`<form class="sum-filter" method="get" action="${action}">
  <label>Queue <select name="queue">${opts(QUEUES, f.queue ?? f.q)}</select></label>
  <label>Format <select name="fmt">${opts(FORMATS, f.f)}</select></label>
  <button class="btn sm">Show</button>
</form>`;

// The cards share the calendar's look (.cal): a title, a small sub line,
// then compact rows.
const card = (cls, title, sub, body) => html`<div class="card ${cls}"><h3>${title}</h3>${sub ? html`<p class="card-sub">${sub}</p>` : ""}${body}</div>`;

const rangeCard = (rows) => card("c-range", "How often", "Median is games on a day played", html`<table class="sum-t">
<thead><tr><th></th><th class="r">Days</th><th class="r">Games</th><th class="r" title="Median games on a day played">Med</th><th class="r" title="Average days played per week">/wk</th></tr></thead>
<tbody>${rows.map((r) => html`<tr><th scope="row">${r.label}</th><td class="r">${num(r.days)}<span class="faint"> · ${r.pct}%</span></td><td class="r">${num(r.games)}</td><td class="r">${r.median}</td><td class="r">${r.perWeek}</td></tr>`)}</tbody></table>`);

const heroCard = (ref, heroes, games) => card("c-heroes", "Heroes", `Last 30 days · ${games} ${games === 1 ? "game" : "games"}`, html`<table class="sum-t">
<thead><tr><th></th><th class="r">Games</th><th class="r" title="Share of games in its role">Role</th><th class="r" title="Share of all games">All</th></tr></thead>
<tbody>${heroes.length ? heroes.slice(0, 6).map((h) => html`<tr><th scope="row">${heroFace(ref, h.id, "xs")}</th><td class="r">${h.n}</td><td class="r">${h.inRole}%</td><td class="r">${h.all}%</td></tr>`) : html`<tr><td colspan="4" class="faint">No games in this filter.</td></tr>`}</tbody></table>`);

const mixRows = (rows) => rows.map((r) => html`<div class="mix-r"><span>${r.icon ?? ""}${r.name}</span><span class="r">${num(r.n)}<span class="faint"> · ${r.n ? `${r.pct}%` : "–"}</span></span></div>`);
const mixCard = ({ roles, group, modes }) => card("c-mix", "Mix", "Last 30 days · games and share", html`<div class="mix">${mixRows(roles)}<hr>${mixRows(group)}<hr>${mixRows(modes)}</div>`);

// main: the two wide cards under the goal; side: the narrow one under the calendar.
export function summarySection({ ranges, ref, last30, modes }) {
  const roles = last30.roles.map((r) => ({ ...r, icon: html`<span class="role ${r.name.toLowerCase()}">${raw(ROLE_ICONS[r.name.toLowerCase()] ?? "")}</span>` }));
  return { main: html`<div class="sum-cards">${rangeCard(ranges)}${heroCard(ref, last30.heroes, last30.games)}</div>`, side: mixCard({ roles, group: last30.group, modes }) };
}

// Role icon only (tooltip has the name): the last-10 table drops hero names.
const heroMark = (ref, id) => {
  const role = (ref.roleOf.get(id) ?? "").toLowerCase();
  return html`<span class="hero-mark" title="${ref.name(id)}">${portrait(ref, id, "sm")}<span class="role ${role}">${raw(ROLE_ICONS[role] ?? "")}</span></span>`;
};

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
  <td class="lh">${h.hero_id ? heroMark(ref, h.hero_id) : ""}</td>
  <td class="lg">${h.goal_title ? html`<span class="gt">${h.goal_title}</span>${h.total != null ? goalCount({ correct: h.correct, total: h.total, target: h.target_pct }) : ""}` : html`<span class="faint">No goal</span>`}</td>
  ${mine ? html`<td class="ln">${h.note ?? html`<span class="faint">–</span>`}</td>${i === 0 ? html`<td class="lp" rowspan="${n}">${sharp.length ? sharp : g.legacy_note ? html`<div class="pd">${g.legacy_note}</div>` : html`<span class="faint">–</span>`}</td>` : ""}` : ""}
</tr>`)}</tbody>`;
  })}</table>`;
}

// EXPERIMENT: the whole summary as one card. A range picker replaces the
// range table, heroes are a row of chips, the mix is a few inline counts.
export function summaryStrip({ action, f, range, ranges, ref, last30, modes }) {
  const cur = ranges.find((r) => r.key === range) ?? ranges.find((r) => r.key === "30");
  const sel = ranges.map((r) => html`<option value="${r.key}"${r.key === cur.key ? " selected" : ""}>${r.label}</option>`);
  const tile = (v, l, tip) => html`<div class="st" title="${tip}"><b>${v}</b><span>${l}</span></div>`;
  const pill = (r) => html`<span class="pl" title="${r.n} ${r.n === 1 ? "game" : "games"}, ${r.pct}%">${r.icon ?? ""}${r.name} <b>${r.n}</b></span>`;
  const roles = last30.roles.map((r) => ({ ...r, icon: html`<span class="role ${r.name.toLowerCase()}">${raw(ROLE_ICONS[r.name.toLowerCase()] ?? "")}</span>` }));
  const sep = html`<span class="sep"></span>`;
  return html`<div class="card sum-strip">
  <form class="sum-filter strip-f" method="get" action="${action}">
    <h3>Summary</h3>
    <label>Queue <select name="queue">${opts(QUEUES, f.q)}</select></label>
    <label>Format <select name="fmt">${opts(FORMATS, f.f)}</select></label>
    <label>Range <select name="range">${sel}</select></label>
    <button class="btn sm">Show</button>
  </form>
  <div class="st-row">${tile(`${cur.days}`, `days played · ${cur.pct}%`, "Days with at least one game")}${tile(cur.games, "games", "")}${tile(cur.median, "median per playday", "Median games on a day played")}${tile(cur.perWeek, "days per week", "Average days played per week")}</div>
  <div class="mixsec">
    <div class="mixc heroes"><span class="st-k">Heroes</span><div class="mixgrid">${last30.heroes.slice(0, 6).map((h) => html`<span class="mg" title="${ref.name(h.id)}: ${h.n} games, ${h.inRole}% of ${h.role}, ${h.all}% of all">${portrait(ref, h.id, "xs")}<em>${ref.name(h.id)}</em><b>${h.n}</b></span>`)}</div></div>
    ${[["Role", roles], ["Group", last30.group], ["Mode", modes]].map(([k, rows]) => html`<div class="mixc"><span class="st-k">${k}</span><div class="mixgrid">${rows.map((r) => html`<span class="mg alt" title="${r.n} ${r.n === 1 ? "game" : "games"}, ${r.pct}%">${r.icon ?? ""}<em>${r.name}</em><b>${r.n}</b></span>`)}</div></div>`)}
  </div>
  <p class="card-sub">Heroes, roles, group and mode: last 30 days, ${last30.games} ${last30.games === 1 ? "game" : "games"}</p>
</div>`;
}
