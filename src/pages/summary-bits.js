// The profile's Summary (Hayden, 2026-12-11, after Tale's alpha spreadsheet):
// a filter (Competitive 5v5 by default), how much they play, what they
// play, and the last 10 games with the goal worked on. Pages render it from
// here. Goal notes and what a review changed are private: only the owner
// gets those columns (mine = true), everyone else sees Map, Hero and Goal.
import { html, raw } from "../lib/html.js";
import { fmtPlayed } from "../lib/time.js";
import { FORMATS, QUEUES, STACKS } from "../data/stats/profile-summary.js";
import { ROLE_ICONS } from "../icons.js";
import { cueLine } from "./cue-bits.js";
import { goalCount } from "./goal-bits.js";
import { mapBadge, mapImage, modeIcon, portrait } from "./layout.js";

const opts = (map, cur) => Object.entries(map).map(([k, v]) => html`<option value="${k}"${k === cur ? " selected" : ""}>${v}</option>`);

// Role icon only (tooltip has the name): the last-10 table drops hero names.
const heroMark = (ref, id) => {
  const role = (ref.roleOf.get(id) ?? "").toLowerCase();
  return html`<span class="hero-mark" title="${ref.name(id)}">${portrait(ref, id, "sm")}<span class="role ${role}">${raw(ROLE_ICONS[role] ?? "")}</span></span>`;
};

// Queue of a game for the colour band: Stadium is its own mode, otherwise the
// competitive flag (null = unknown, shown plain).
const queueKey = (ref, g) => (ref.byId.get(g.mode_id)?.slug === "stadium" ? ["stadium", "Stadium"] : g.competitive == null ? [null, ""] : g.competitive ? ["comp", "Comp"] : ["qp", "QP"]);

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
    const [qk, ql] = queueKey(ref, g);
    const sharp = g.lessons.map((l) => html`<div class="pd">${mine ? html`<a href="/cues/${l.cue_id}">${cueLine(ref, l)}</a>` : cueLine(ref, l)}${l.kind === "sharpen" ? html` <span class="faint small">rewritten</span>` : ""}</div>`);
    return html`<tbody>${hs.map((h, i) => html`<tr>
  ${i === 0 ? html`<td class="when${qk ? ` q-${qk}` : ""}" rowspan="${n}">${mine ? html`<a class="stretch" href="/games/${g.id}">${when.day}</a>` : when.day}<span>${when.time}</span>${ql ? html`<em class="qn">${ql}</em>` : ""}</td>
  <td class="map" rowspan="${n}"><div class="banner">${mapImage(ref, g.map_id)}${mapBadge(g.format_id ? ref.name(g.format_id) : null, g.stack_size)}<div><b>${ref.name(g.map_id)}</b><span>${modeIcon(ref, g.mode_id) ?? ""}${ref.name(g.mode_id)}</span></div></div></td>` : ""}
  <td class="lh">${h.hero_id ? heroMark(ref, h.hero_id) : ""}</td>
  <td class="lg">${h.goal_title ? html`<span class="gt">${h.goal_title}</span>${h.total != null ? goalCount({ correct: h.correct, total: h.total, target: h.target_pct }) : ""}` : html`<span class="faint">No goal</span>`}</td>
  ${mine ? html`<td class="ln">${h.note ?? html`<span class="faint">–</span>`}</td>${i === 0 ? html`<td class="lp" rowspan="${n}">${sharp.length ? sharp : g.legacy_note ? html`<div class="pd">${g.legacy_note}</div>` : html`<span class="faint">–</span>`}</td>` : ""}` : ""}
</tr>`)}</tbody>`;
  })}</table>`;
}

// EXPERIMENT: the whole summary as one card. A range picker replaces the
// range table, heroes are a row of chips, the mix is a few inline counts.
export function summaryStrip({ range, ranges, ref, last30, modes }) {
  const cur = ranges.find((r) => r.key === range) ?? ranges.find((r) => r.key === "30");
    const tile = (v, l, tip) => html`<div class="st" title="${tip}"><b>${v}</b><span>${l}</span></div>`;
  const roles = last30.roles.map((r) => ({ ...r, icon: html`<span class="role ${r.name.toLowerCase()}">${raw(ROLE_ICONS[r.name.toLowerCase()] ?? "")}</span>` }));
  return html`<div class="card sum-strip">
  <h3 class="strip-h">Summary <span class="faint small">· ${cur.label.toLowerCase()}</span></h3>
  <div class="st-row">${tile(`${cur.days}`, `days played · ${cur.pct}%`, "Days with at least one game")}${tile(cur.games, "games", "")}${tile(cur.median, "median per playday", "Median games on a day played")}${tile(cur.perWeek, "days per week", "Average days played per week")}</div>
  <div class="mixsec">
    <div class="mixc heroes"><span class="st-k">Heroes</span><div class="mixgrid">${last30.heroes.slice(0, 6).map((h) => html`<span class="mg" title="${ref.name(h.id)}: ${h.n} games, ${h.inRole}% of ${h.role}, ${h.all}% of all">${portrait(ref, h.id, "xs")}<em>${ref.name(h.id)}</em><b>${h.n}</b></span>`)}</div></div>
    ${[["Role", roles], ["Group", last30.group], ["Mode", modes]].map(([k, rows]) => html`<div class="mixc"><span class="st-k">${k}</span><div class="mixgrid">${rows.map((r) => html`<span class="mg alt" title="${r.n} ${r.n === 1 ? "game" : "games"}, ${r.pct}%">${r.icon ?? ""}<em>${r.name}</em><b>${r.n}</b></span>`)}</div></div>`)}
  </div>
  <p class="card-sub">Heroes, roles, group and mode: last 30 days, ${last30.games} ${last30.games === 1 ? "game" : "games"}</p>
</div>`;
}

// The one filter for the whole profile (Hayden, 2026-12-14): mode, format,
// group size and the summary's range. Every part below follows it.
export function profileFilter({ action, f, range, ranges }) {
  const cur = ranges.find((r) => r.key === range) ?? ranges.find((r) => r.key === "30");
  const sel = ranges.map((r) => html`<option value="${r.key}"${r.key === cur.key ? " selected" : ""}>${r.label}</option>`);
  return html`<form class="pf-bar" method="get" action="${action}" aria-label="Filter this profile">
  <span class="pf-t">Showing</span>
  <label>Mode <select data-autosubmit name="queue">${opts(QUEUES, f.q)}</select></label>
  <label>Format <select data-autosubmit name="fmt">${opts(FORMATS, f.f)}</select></label>
  <label>Group <select data-autosubmit name="stack">${opts(STACKS, f.s)}</select></label>
  <label>Range <select data-autosubmit name="range">${sel}</select></label>
  <button class="btn sm">Apply</button>
</form>`;
}
