// Every place a goal is shown renders it from here: the "Before you queue"
// panel on Next up, the same panel as the home page example and the first-run
// card, the Goals tab, the example profile and the goal page. Pages must
// not build their own goal markup; test/app.test.js fails if one does.
//
// The design is the home page example's (Hayden, 2026-12-06): a 40px
// picture for the scope, an amber "Current goal on <scope>" key, the title, the
// meter, then one faint note line.
import { originTag } from "./origin-bits.js";
import { html, raw } from "../lib/html.js";
import { GRADE_ICONS, ROLE_ICONS } from "../icons.js";
import { pickGoal } from "../data/matches.js";
import { refMatches } from "../data/ref.js";
import { fmtDate, nowIso } from "../lib/time.js";
import { meter, slotFace, tok } from "./layout.js";
import { GOAL_DAYS, GOAL_WINDOW, goalPace } from "../data/progress.js";

// "Any hero": the three role icons in a portrait-sized square.
export const ANY_HERO_FACE = html`<span class="portrait any-sq" aria-hidden="true">${raw(ROLE_ICONS.tank + ROLE_ICONS.damage + ROLE_ICONS.support)}</span>`;

// The scope's name: "Any hero", a hero, a role or one of the player's groups.
export const goalScopeName = (ref, g) => (g.scope_kind === "all" ? "Any hero" : ref.name(g.scope_ref) ?? "?");
// Its picture: a portrait, a role icon, the any-hero trio, or a custom
// group's initial.
export function goalFace(ref, g, cls = "") {
  if (g.scope_kind === "all") return cls ? html`<span class="portrait any-sq ${cls}" aria-hidden="true">${raw(ROLE_ICONS.tank + ROLE_ICONS.damage + ROLE_ICONS.support)}</span>` : ANY_HERO_FACE;
  const face = slotFace(ref, g.scope_ref, cls);
  return face || html`<span class="${cls ? `portrait ${cls}` : "portrait"}" data-i="${goalScopeName(ref, g).slice(0, 1)}" aria-hidden="true"></span>`;
}
export const goalKey = (ref, g) => (g.scope_kind === "all" ? "Current goal on any hero" : `Current goal on ${goalScopeName(ref, g)}`);
// For tables and sentences: picture, then the scope's name.
export const goalScopeCell = (ref, g) => tok(goalFace(ref, g, "sm"), goalScopeName(ref, g));

// One goal. href links the title.
export function goalItem(ref, g, { note, href, pace = null, tz = "UTC", rule = null } = {}) {
  return html`<div class="goal-item">
  ${goalFace(ref, g)}
  <div>
    <span class="gi-k">${goalKey(ref, g)}</span>
    ${href ? html`<a class="gi-t" href="${href}">${g.title}</a>` : html`<span class="gi-t">${g.title}</span>`}${originTag(g)}
    <div class="small">${g.total ? meter(g.correct, g.total, g.target_pct, { after: g.games ? html` <span class="muted">over ${g.games} game${g.games === 1 ? "" : "s"}</span>` : "" }) : ""}</div>
    ${note && html`<span class="tiny faint">${note}</span>`}
    ${pace ? html`<div class="gi-chart">${paceChart(pace.rows, pace.pace, tz)}<div class="pgn">${paceNote(g, pace.pace, rule)}</div></div>` : ""}
  </div>
</div>`;
}

// "Before you queue": the goals to carry into the next match.
// Cues are left out on purpose: showing a cue before the game primes it,
// and a cue has to be brought back by the game, not by this page.
//
// Only goals for the last few heroes played (recentHeroes, most recent
// first) are shown (Hayden, 2026-12-08): Any hero, then group goals, then
// hero goals, each sorted by how recently one of its heroes was played.
// Recent heroes with no goal of their own are named under them with a link
// to add one. No recent heroes: every active goal, in the order given.
//
// demo: a static copy (home page, first run): no links.
// extra: markup between the goals and the footer line.
// filter: markup on the right of the header (Next up's hero selector).
// progress: Map of goal id to { rows, pace }; the focus goal shows its chart.
// footer: replaces the footer line (Next up puts the Log a game button there).
export function goalPanel(ref, { goals, recentHeroes = [] }, { demo = false, emptyHref = "/goals/new", extra = "", footer = null, filter = "", progress = null, tz = "UTC", rule = null, gapLine = true } = {}) {
  const heroes = demo ? [] : recentHeroes;
  const head = html`<div class="gp-h"><h2 id="pq-h">Before you queue</h2>${filter}</div>`;
  const foot = footer ?? html`<div class="gp-foot"><p class="small muted">Your cues stay out of sight here. The game brings them up, and you grade them in the replay.</p></div>`;
  if (!goals.length) {
    return html`<section class="goal-panel" aria-labelledby="pq-h">${head}
  <p class="small muted gp-empty">No active goal. <a href="${emptyHref}">Pick one thing to practice</a>, something you could count in a replay.</p>
</section>`;
  }
  const at = nowIso();
  const KIND = { all: 0, group: 1, hero: 2 };
  // One focus per game (Hayden, 2026-12-10): for each recent hero, the
  // widest unfinished goal that fits it (pickGoal), so the panel never
  // asks for several things at once. Heroes often share one focus (Any
  // hero), so it's usually a single goal. Other active goals for these
  // heroes wait below, muted, and take over as the focus finishes.
  const picked = new Map(heroes.map((h) => [h, pickGoal(goals, ref, h, at)]));
  let shown;
  if (heroes.length) {
    shown = [...new Set(heroes.map((h) => picked.get(h)).filter(Boolean))].sort((a, b) => KIND[a.scope_kind] - KIND[b.scope_kind]);
  } else if (demo) {
    shown = goals;
  } else {
    const general = goals.find((g) => g.scope_kind === "all");
    shown = general ? [general] : goals;
  }
  // A goal pinned by hand (Make focus) is the focus for every hero it fits;
  // when one is in play it is the only focus shown, and the goals the other
  // recent heroes would have used (an Any hero goal) drop to the next list.
  let demoted = [];
  if (heroes.length) {
    const pins = shown.filter((g) => g.pinned_at);
    if (pins.length) {
      demoted = shown.filter((g) => !g.pinned_at);
      shown = pins;
    }
  }
  const waitingAll = heroes.length ? goals.filter((g) => !shown.includes(g) && (g.scope_kind === "all" || heroes.some((h) => refMatches(ref, g.scope_ref, [h], at, { full: true }) || g.scope_ref === h))) : [];
  // Only the next one (Hayden, 2026-12-10): a longer list is a distraction.
  const waiting = [...demoted, ...waitingAll].slice(0, Math.max(1, demoted.length));
  const gaps = gapLine ? heroes.filter((h) => !picked.get(h)) : [];
  return html`<section class="goal-panel" aria-labelledby="pq-h">
  ${head}
  <div class="pq-body" id="pq-body">
    <div class="gp-goals">${shown.map((g) => planActiveRow(ref, progress?.get(g.id) ?? { goal: g, rows: [], pace: goalPace(g, [], tz) }, { tz, rule: rule ?? { window: GOAL_WINDOW, days: GOAL_DAYS }, focus: true, link: !demo }))}</div>
    ${waiting.length ? html`<div class="pq-wait"><span class="tiny faint">Next, once this one is done. Keep to one thing per game.</span><ul>${waiting.map((g) => html`<li>${goalScopeCell(ref, g)}${demo ? html`<span class="pq-wt">${g.title}</span>` : html`<a class="pq-wt" href="/goals/${g.id}">${g.title}</a>`}</li>`)}</ul></div>` : ""}
    ${gaps.length ? html`<p class="small muted pq-gapline">No goal of ${gaps.length === 1 ? "its" : "their"} own yet: ${gaps.map((h, i) => html`${i ? (i === gaps.length - 1 ? " and " : ", ") : ""}<a href="/goals/new?scope=${h}">${ref.name(h)}</a>`)}.</p>` : ""}
  </div>
  ${extra}
  ${foot}
</section>`;
}

// The Goals tab and the example profile. link: titles link to /goals/<id>.
export function goalsTable(ref, goals, { link = true } = {}) {
  return html`<table class="goals-table">
<thead><tr><th>Goal</th><th>Scope</th><th>Status</th><th class="r">Games</th><th style="width:180px">All-time vs target</th></tr></thead>
<tbody>${goals.map((g) => html`<tr>
  <td>${link ? html`<a href="/goals/${g.id}">${g.title}</a>` : g.title}${g.source === "owdb" ? html` <span class="tag">imported</span>` : ""} ${originTag(g)}</td>
  <td>${goalScopeCell(ref, g)}</td>
  <td><span class="tag ${g.status === "active" ? "accent" : ""}">${g.status}</span></td>
  <td class="r num">${g.games}</td>
  <td>${meter(g.correct, g.total, g.target_pct)}</td>
</tr>`)}</tbody></table>`;
}

// A hero's goal count against the goal's target: green with a check when
// the game reached it, plain when it didn't, and a thin meter with the
// target tick under the numbers.
export function goalCount({ correct, total, target }) {
  const p = total ? Math.round((100 * correct) / total) : 0;
  const hit = target != null && p >= target;
  return html`<span class="gcount${hit ? " hit" : ""}" title="${correct} of ${total} (${p}%)${target != null ? ` · target ${target}%` : ""}"><span class="num">${hit ? raw(GRADE_ICONS.applied) : ""}${correct}/${total}</span><span class="gmeter"><i style="width:${p}%"></i>${target != null ? html`<b style="left:${target}%"></b>` : ""}</span></span>`;
}

// The Goals tab: each goal's trend and pace (Progress links here), with
// the scope first and the last-10 and all-time bars stacked.
// items: goalProgress() rows, already in order.
export function goalOverview(ref, items, { tz, rule }) {
  return html`<table class="goals-table pace-table overview">
<thead><tr><th>Scope</th><th>Goal</th><th style="width:230px">Progress</th><th style="width:220px">Trend</th><th>Where it stands</th></tr></thead>
<tbody>${items.map(({ goal: g, rows: rs, pace: p }) => {
    return html`<tr>
  <td>${goalScopeCell(ref, g)}</td>
  <td><a href="/goals/${g.id}">${g.title}</a>${g.source === "owdb" ? html` <span class="tag">imported</span>` : ""} ${originTag(g)}${g.status !== "active" ? html` <span class="tag">${g.status}</span>` : ""}</td>
  <td>${progressBars(rs, g, rule)}</td>
  <td>${paceChart(rs, p, tz)}</td>
  <td>${whereItStands(g, p, rule, tz)}</td>
</tr>`;
  })}</tbody></table>`;
}

// Last-N and all-time bars for a goal's counted games (rs, oldest first).
function progressBars(rs, g, rule) {
  const w = rs.slice(-rule.window).reduce((a, r) => [a[0] + r.correct, a[1] + r.total], [0, 0]);
  const all = rs.reduce((a, r) => [a[0] + r.correct, a[1] + r.total], [0, 0]);
  return all[1] ? html`<div class="pbar"><span class="pb-l">Last ${rule.window}</span>${meter(w[0], w[1], g.target_pct)}</div><div class="pbar"><span class="pb-l">All time</span>${meter(all[0], all[1], g.target_pct)}</div>` : html`<span class="faint">no counts</span>`;
}
function whereItStands(g, p, rule, tz) {
  return html`<div class="pace-n">${g.status === "done" ? html`<span class="pace-k done">${raw(GRADE_ICONS.automatic)}Done${g.done_at ? ` ${fmtDate(g.done_at, tz)}` : ""}</span>` : g.status === "queued" ? html`<span class="faint">Queued behind the active goal</span>` : paceNote(g, p, rule)}</div>`;
}

// Practice plan rows (src/pages/plan.js). An active goal shows the Goals
// tab's bars, mini-plot and projection; a queued one says what it waits
// behind. controls: markup for the right-hand end (move arrows, Make active).
// Group goals: the heroes the counted games were played on, most used first
// (Hayden, 2026-12-10), under the scope icon with a down-then-right arrow.
function practicedOn(ref, g, rows) {
  if (g.scope_kind !== "group") return "";
  const n = new Map();
  for (const r of rows) if (r.hero_id && ref.byId.has(r.hero_id)) n.set(r.hero_id, (n.get(r.hero_id) ?? 0) + 1);
  const ids = [...n].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  if (!ids.length) return "";
  return html`<span class="pa-via"><span class="pa-arrow" aria-hidden="true">↳</span><span class="small muted">Practiced on</span><span class="pa-faces">${ids.map((id) => html`<span class="pa-hero" title="${ref.name(id)}" aria-label="${ref.name(id)}" role="img">${slotFace(ref, id, "sm")}</span>`)}</span></span>`;
}

// A goal with no counted games yet: one quiet line instead of empty bars,
// a blank plot and an estimate with nothing to estimate from.
const notCounted = () => html`<p class="pg-none small muted">Not counted yet. Your next reviewed game starts the count.</p>`;

export function planActiveRow(ref, { goal: g, rows, pace }, { tz, rule, controls = "", focus = false, link = true }) {
  // The focus goal is the one this game counts toward: a larger panel with
  // a big title, bars and plot. Goals waiting behind it are compact rows.
  if (focus) {
    return html`<div class="pa-focus">
  <div class="pa-top">
    <div class="sc">${goalScopeCell(ref, g)}</div>
    <div class="ti">${link ? html`<a href="/goals/${g.id}">${g.title}</a>` : html`<a>${g.title}</a>`}<div class="meta">${originTag(g)}</div></div>
    ${controls && html`<div class="rt">${controls}</div>`}
    ${practicedOn(ref, g, rows)}
  </div>
  ${rows.length ? html`<div class="pa-body">
    <div class="pgm">${progressBars(rows, g, rule)}</div>
    <div class="pgc">${paceChart(rows, pace, tz)}</div>
    <div class="pgn">${whereItStands(g, pace, rule, tz)}</div>
  </div>` : notCounted()}
</div>`;
  }
  return html`<div class="pg pa">
  <div class="sc">${goalScopeCell(ref, g)}<span class="tag">Waiting</span></div>
  <div class="ti"><a href="/goals/${g.id}">${g.title}</a><div class="meta">${originTag(g)}</div></div>
  ${rows.length ? html`<div class="pgm">${progressBars(rows, g, rule)}</div>
  <div class="pgc">${paceChart(rows, pace, tz)}</div>
  <div class="pgn">${whereItStands(g, pace, rule, tz)}</div>` : notCounted()}
  ${controls && html`<div class="rt">${controls}</div>`}
</div>`;
}
// A queued goal keeps its bars and plot when it has counts (one that was
// active before, or came back from a spot check).
export function planQueueRow(ref, g, { state, why, controls = "", item = null, tz, rule }) {
  const counted = item?.rows.length;
  return html`<div class="pg${counted ? " pq" : ""}">
  <div class="sc">${goalScopeCell(ref, g)}${state && html`<span class="tag">${state}</span>`}</div>
  <div class="ti"><a href="/goals/${g.id}">${g.title}</a><div class="meta">${originTag(g)}</div>${why && html`<div class="tiny faint">${why}</div>`}</div>
  ${counted ? html`<div class="pgm">${progressBars(item.rows, g, rule)}</div><div class="pgc">${paceChart(item.rows, item.pace, tz)}</div>` : ""}
  <div class="rt">${controls}</div>
</div>`;
}

// Marks a goal done (POST /goals/:id/done): it leaves Before you queue,
// spot checks start, and the next queued goal for its scope moves up.
export const markDoneButton = (g, label = "Mark done", cls = "linkish") =>
  html`<form method="post" action="/goals/${g.id}/done" class="inline-form"><button class="${cls}">${label}</button></form>`;

const games = (n) => `${n} more game${n === 1 ? "" : "s"}`;
export function paceNote(g, p, rule) {
  switch (p.state) {
    case "few":
      return html`<span class="faint">Counted in ${p.games} of the ${p.games + p.need} games an estimate needs</span>`;
    case "complete":
      return html`<span class="pace-k done">${raw(GRADE_ICONS.automatic)}Completed</span><span class="small faint">Last ${rule.window} at target over ${p.days} days. </span>${markDoneButton(g)}`;
    case "days":
      return html`<span class="pace-k on">At target</span><span class="small faint">Needs ${p.need} more play day${p.need === 1 ? "" : "s"}${p.moreGames ? ` and ${games(p.moreGames)}` : ""}</span>`;
    case "pace":
      return html`<span class="pace-k on">On pace</span><span class="small faint">About ${games(p.eta)} at the current rate</span>`;
    default:
      return html`<span class="pace-k">Not on pace yet</span><span class="small faint">${p.slope > 0 ? "Rising too slowly to estimate" : p.slope < 0 ? "Rate is falling" : "Rate is flat"} over the last ${Math.min(p.games, 20)} games</span>`;
  }
}

// Per-game rates as faint dots, the rolling rate as an amber line, the
// target as a hairline. Native tooltips on the dots.
export function paceChart(rs, p, tz) {
  if (rs.length < 2) return html`<span class="faint small">—</span>`;
  const shown = rs.slice(-30);
  const roll = p.rolling.slice(-30);
  const W = 220, H = 56, pad = 4;
  const x = (i) => pad + (i * (W - 2 * pad)) / Math.max(1, shown.length - 1);
  // Zoom to the data and the target so a few points of change show.
  const vals = [...shown.map((r) => (100 * r.correct) / r.total), ...roll, p.target];
  const lo = Math.max(0, Math.min(...vals) - 5), hi = Math.min(100, Math.max(...vals) + 5);
  const y = (v) => pad + ((hi - v) * (H - 2 * pad)) / Math.max(1, hi - lo);
  const line = roll.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const label = `Rolling rate ${Math.round(roll.at(-1))}% against a ${p.target}% target, ${rs.length} games`;
  return html`<svg class="pace-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
<line class="pc-target" x1="${pad}" x2="${W - pad}" y1="${y(p.target)}" y2="${y(p.target)}"/>
${shown.map((r, i) => html`<circle class="pc-dot" cx="${x(i).toFixed(1)}" cy="${y((100 * r.correct) / r.total).toFixed(1)}" r="2.5"><title>${fmtDate(r.played_at, tz)}: ${r.correct}/${r.total}</title></circle>`)}
<path class="pc-line" d="${line}"/>
</svg>`;
}
