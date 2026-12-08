// Every place a goal is shown renders it from here: the "Before you queue"
// panel on Next up, the same panel as the home page example and the first-run
// card, the Goals tab, the example profile and the goal page. Pages must
// not build their own goal markup; test/app.test.js fails if one does.
//
// The design is the home page example's (Hayden, 2026-12-06): a 40px
// picture for the scope, an amber "Current goal on <scope>" key, the title, the
// meter, then one faint note line.
import { html, raw } from "../lib/html.js";
import { GRADE_ICONS, ROLE_ICONS } from "../icons.js";
import { pickGoal } from "../data/matches.js";
import { refMatches } from "../data/ref.js";
import { fmtDate, nowIso } from "../lib/time.js";
import { heroName, meter, slotFace, tok } from "./layout.js";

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
export function goalItem(ref, g, { note, href } = {}) {
  return html`<div class="goal-item">
  ${goalFace(ref, g)}
  <div>
    <span class="gi-k">${goalKey(ref, g)}</span>
    ${href ? html`<a class="gi-t" href="${href}">${g.title}</a>` : html`<span class="gi-t">${g.title}</span>`}
    <div class="small">${g.total ? meter(g.correct, g.total, g.target_pct, { after: g.games ? html` <span class="muted">over ${g.games} game${g.games === 1 ? "" : "s"}</span>` : "" }) : ""}</div>
    ${note && html`<span class="tiny faint">${note}</span>`}
  </div>
</div>`;
}

const list = (names) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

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
export function goalPanel(ref, { goals, recentHeroes = [] }, { demo = false, emptyHref = "/goals/new" } = {}) {
  const heroes = demo ? [] : recentHeroes;
  const head = html`<div class="gp-h"><h2 class="eyebrow" id="pq-h">Before you queue</h2>${heroes.length ? html`<span class="small faint">your last ${heroes.length === 1 ? "hero" : `${heroes.length} heroes`} played</span>` : ""}</div>`;
  const foot = html`<div class="gp-foot"><p class="small muted">Your cues stay out of sight here. The game brings them up, and you grade them in the replay.</p></div>`;
  if (!goals.length) {
    return html`<section class="goal-panel" aria-labelledby="pq-h">${head}
  <p class="small muted gp-empty">No active goal. <a href="${emptyHref}">Pick one thing to practice</a>, something you could count in a replay.</p>
</section>`;
  }
  const at = nowIso();
  const members = (g) =>
    g.scope_kind === "all" ? heroes : g.scope_kind === "hero" ? heroes.filter((h) => h === g.scope_ref) : heroes.filter((h) => refMatches(ref, g.scope_ref, [h], at, { full: true }));
  const KIND = { all: 0, group: 1, hero: 2 };
  const shown = heroes.length
    ? goals
        .map((g, i) => ({ g, i, recent: Math.min(...members(g).map((h) => heroes.indexOf(h))) }))
        .filter((x) => x.g.scope_kind === "all" || Number.isFinite(x.recent))
        .sort((a, b) => KIND[a.g.scope_kind] - KIND[b.g.scope_kind] || a.recent - b.recent || a.i - b.i)
        .map((x) => x.g)
    : goals;
  const picked = new Map(heroes.map((h) => [h, pickGoal(goals, ref, h, at)]));
  const gaps = heroes.filter((h) => !picked.get(h) || picked.get(h).scope_kind === "all");
  const general = goals.find((g) => g.scope_kind === "all");
  const covers = (g) => (g.scope_kind === "group" ? heroes.filter((h) => picked.get(h)?.id === g.id).map((h) => ref.name(h)) : []);
  const note = (g) => {
    const bits = g.games ? [] : ["not counted yet"];
    if (covers(g).length) bits.push(`covers ${list(covers(g))}`);
    if (g.scope_kind !== "all" && general) bits.push(`prioritized when you play ${g.scope_kind === "hero" ? goalScopeName(ref, g) : `a ${goalScopeName(ref, g)} hero`}`);
    return bits.join(" · ");
  };
  return html`<section class="goal-panel" aria-labelledby="pq-h">
  ${head}
  <div class="pq-body" id="pq-body">
    <div class="gp-goals">${shown.map((g) => goalItem(ref, g, { note: note(g), href: demo ? null : `/goals/${g.id}` }))}</div>
    ${gaps.length ? html`<p class="small muted pq-gapline">No goal of ${gaps.length === 1 ? "its" : "their"} own yet: ${gaps.map((h, i) => html`${i ? (i === gaps.length - 1 ? " and " : ", ") : ""}<a href="/goals/new?scope=${h}">${ref.name(h)}</a>`)}.</p>` : ""}
  </div>
  ${foot}
</section>`;
}

// The Goals tab and the example profile. link: titles link to /goals/<id>.
export function goalsTable(ref, goals, { link = true } = {}) {
  return html`<table class="goals-table">
<thead><tr><th>Goal</th><th>Scope</th><th>Status</th><th class="r">Games</th><th style="width:180px">All-time vs target</th></tr></thead>
<tbody>${goals.map((g) => html`<tr>
  <td>${link ? html`<a href="/goals/${g.id}">${g.title}</a>` : g.title}${g.source === "owdb" ? html` <span class="tag">imported</span>` : ""}</td>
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

// Progress tab: each active goal's rolling rate against its target, and
// where it stands on the completion rule (src/data/progress.js goalPace).
// rows: [{ goal, rows, pace }].
export function goalPaceTable(ref, rows, { tz, rule }) {
  return html`<table class="goals-table pace-table">
<thead><tr><th>Goal</th><th>Scope</th><th style="width:150px">Last ${rule.window}</th><th style="width:220px">Rolling rate</th><th>Where it stands</th></tr></thead>
<tbody>${rows.map(({ goal: g, rows: rs, pace: p }) => {
    const w = rs.slice(-rule.window).reduce((a, r) => [a[0] + r.correct, a[1] + r.total], [0, 0]);
    return html`<tr>
  <td><a href="/goals/${g.id}">${g.title}</a></td>
  <td>${goalScopeCell(ref, g)}</td>
  <td>${w[1] ? meter(w[0], w[1], g.target_pct) : html`<span class="faint">no counts</span>`}</td>
  <td>${paceChart(rs, p, tz)}</td>
  <td><div class="pace-n">${paceNote(g, p, rule)}</div></td>
</tr>`;
  })}</tbody></table>`;
}

// The Goals tab: the same trend and pace as Progress, for every goal, with
// the scope first and the last-10 and all-time bars stacked.
// items: goalProgress() rows, already in order.
export function goalOverview(ref, items, { tz, rule }) {
  return html`<table class="goals-table pace-table overview">
<thead><tr><th>Scope</th><th>Goal</th><th style="width:230px">Progress</th><th style="width:220px">Trend</th><th>Where it stands</th></tr></thead>
<tbody>${items.map(({ goal: g, rows: rs, pace: p }) => {
    const w = rs.slice(-rule.window).reduce((a, r) => [a[0] + r.correct, a[1] + r.total], [0, 0]);
    const all = rs.reduce((a, r) => [a[0] + r.correct, a[1] + r.total], [0, 0]);
    return html`<tr>
  <td>${goalScopeCell(ref, g)}</td>
  <td><a href="/goals/${g.id}">${g.title}</a>${g.source === "owdb" ? html` <span class="tag">imported</span>` : ""}${g.status !== "active" ? html` <span class="tag">${g.status}</span>` : ""}</td>
  <td>${all[1] ? html`<div class="pbar"><span class="pb-l">Last ${rule.window}</span>${meter(w[0], w[1], g.target_pct)}</div><div class="pbar"><span class="pb-l">All time</span>${meter(all[0], all[1], g.target_pct)}</div>` : html`<span class="faint">no counts</span>`}</td>
  <td>${paceChart(rs, p, tz)}</td>
  <td><div class="pace-n">${g.status === "done" ? html`<span class="pace-k done">${raw(GRADE_ICONS.automatic)}Done${g.done_at ? ` ${fmtDate(g.done_at, tz)}` : ""}</span>` : g.status === "queued" ? html`<span class="faint">Queued behind the active goal</span>` : paceNote(g, p, rule)}</div></td>
</tr>`;
  })}</tbody></table>`;
}

// Marks a goal done (POST /goals/:id/done): it leaves Before you queue,
// spot checks start, and the next queued goal for its scope moves up.
export const markDoneButton = (g, label = "Mark done", cls = "linkish") =>
  html`<form method="post" action="/goals/${g.id}/done" class="inline-form"><button class="${cls}">${label}</button></form>`;

const games = (n) => `${n} more game${n === 1 ? "" : "s"}`;
function paceNote(g, p, rule) {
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
function paceChart(rs, p, tz) {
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
