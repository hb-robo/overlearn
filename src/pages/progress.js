// The Progress tab of the profile: growth in the practice itself. Cues
// first (the method's core), then goals, the review habit, and rank last
// as a faint backdrop. Ground rules in src/data/progress.js.
import { html, raw } from "../lib/html.js";
import { GRADE_ICONS } from "../icons.js";
import { fmtDate } from "../lib/time.js";
import { listPatches, replayState } from "../data/patches.js";
import {
  GOAL_DAYS, GOAL_WINDOW, MIN_GAMES, MIN_LEARNED, PERIODS,
  cueLadder, goalProgress, gradeMix, loadProgress, narrow, rankSeries, reviewHabit, timeToAutomatic,
} from "../data/progress.js";
import { LEARNED_STREAK } from "../data/schedule.js";
import { cueLine, isScopeRef, scopeSelectOptions, streakDots } from "./cue-bits.js";
import { refMatches } from "../data/ref.js";
import { goalPaceTable } from "./goal-bits.js";

const GRADES = [["automatic", "Automatic"], ["applied", "Applied"], ["late", "Late"], ["missed", "Missed"]];
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pctOf = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const few = (what) => html`<p class="faint small">${what}</p>`;
const stat = (value, label, note) => html`<div class="pstat"><span class="pstat-v num">${value}</span><span class="pstat-l">${label}</span>${note ? html`<span class="pstat-n">${note}</span>` : ""}</div>`;

export async function section(ctx) {
  const tz = ctx.user.tz;
  const q = ctx.url.searchParams;
  const period = PERIODS.some(([k]) => k === q.get("p")) ? q.get("p") : PERIODS[0][0];
  const [ref, all, patches] = await Promise.all([ctx.ref(), loadProgress(ctx.db, ctx.user.id, ctx.game.id), listPatches(ctx.db, ctx.game.id)]);
  // h: a hero or hero group (roles, curated, own) to narrow the tab to.
  const scope = q.get("h") && isScopeRef(ref, q.get("h")) ? q.get("h") : "";
  const data = narrow(all, { scope, period, fits: (s, heroIds, at) => refMatches(ref, s, heroIds, at) });
  const { since } = data;
  const everyCue = cueLadder(all.cues, all.grades, data.shownGrades);
  // Narrowed, cues count when they came up in a game on that hero or group.
  const ladder = scope ? everyCue.filter((r) => r.seen) : everyCue;
  const mix = gradeMix(data.shownGrades, since);
  const tta = timeToAutomatic(ladder);
  const goals = goalProgress(data.goals, data.results, tz);
  const habit = reviewHabit(data.matches, (m) => replayState(ctx.game, patches, m));
  // Rank is per role queue: shown unnarrowed, or for the matching role.
  const group = scope && ref.groups.find((g) => g.id === scope);
  const queues = !scope ? null : group?.kind === "role" ? [group.name.toLowerCase()] : [];
  const ranks = rankSeries(queues ? all.ranks.filter((r) => queues.includes(r.queue)) : all.ranks, ctx.gameModule?.ranks, since);
  const link = (p, h) => {
    const u = new URLSearchParams();
    if (p !== PERIODS[0][0]) u.set("p", p);
    if (h) u.set("h", h);
    return `/profile/progress${u.size ? `?${u}` : ""}`;
  };
  const scopeName = scope ? ref.name(scope) : null;

  const periodName = PERIODS.find(([k]) => k === period)[1].toLowerCase();
  const learnedNow = ladder.filter((r) => r.learnedAt).length;
  const learnedHere = ladder.filter((r) => r.learnedAt && r.learnedAt >= since).length;
  const seen = mix.groups.reduce((a, g) => a + g.n, 0);
  const auto = mix.groups.reduce((a, g) => a + g.automatic, 0);
  
  const body = html`
<div class="bar"><div class="tabs">${PERIODS.map(([k, label]) => html`<a href="${link(k, scope)}"${k === period ? raw(' class="on" aria-current="true"') : ""}>${label}</a>`)}</div>
<form class="pfilter" method="get" action="/profile/progress">${period !== PERIODS[0][0] ? html`<input type="hidden" name="p" value="${period}">` : ""}
<label><span class="vh">Hero or group</span><select name="h" data-autosubmit>${scopeSelectOptions(ref, "All heroes", scope)}</select></label><noscript><button>Show</button></noscript></form>
<span class="small faint">${plural(data.matches.length, "game")}${scopeName ? ` on ${scopeName}` : ""} in ${periodName}</span></div>

<section class="pgroup" aria-labelledby="pg-cues">
<h2 id="pg-cues">Cues <span class="aside">Learned = Automatic on ${LEARNED_STREAK} separate days</span></h2>
<div class="pstats">
  ${stat(learnedNow, "learned now", plural(ladder.length, "cue") + " in practice")}
  ${period === "all" ? "" : stat(learnedHere, `learned in ${periodName}`)}
  ${stat(mix.games >= MIN_GAMES ? `${pctOf(auto, seen)}%` : "–", "of grades Automatic", mix.games >= MIN_GAMES ? `${plural(seen, "grade")} over ${plural(mix.games, "game")}` : `needs ${MIN_GAMES} graded games`)}
</div>
${mix.games >= MIN_GAMES ? mixChart(mix, tz) : few(`Grade mix shows once ${MIN_GAMES} games in this view have cue grades (${mix.games} so far).`)}
${ladderTable(ref, ladder, since, tz)}
</section>

<section class="pgroup" aria-labelledby="pg-tta">
<h2 id="pg-tta">Time to automatic <span class="aside">All time, from a cue's first day to learned</span></h2>
${tta.learned >= MIN_LEARNED ? ttaTable(tta) : few(`Shows once ${MIN_LEARNED} cues are learned (${tta.learned} so far).`)}
</section>

<section class="pgroup" aria-labelledby="pg-goals">
<h2 id="pg-goals">Goals <span class="aside">Completed = last ${GOAL_WINDOW} counted games at target, over ${GOAL_DAYS}+ play days</span></h2>
${goals.length ? goalPaceTable(ref, goals, { tz, rule: { window: GOAL_WINDOW, days: GOAL_DAYS } }) : few(scope ? `No active goal has counts on ${scopeName}.` : html`No active goals. <a href="/profile/goals">Goals</a>`)}
</section>

<section class="pgroup" aria-labelledby="pg-review">
<h2 id="pg-review">Review habit</h2>
${habit.games >= MIN_GAMES ? html`<div class="pstats">
  ${stat(`${pctOf(habit.reviewed, habit.games)}%`, "of games reviewed", `${habit.reviewed} of ${habit.games}${habit.optional ? ` (${plural(habit.optional, "unreviewed Quick Play game")} left out: optional)` : ""}`)}
  ${habit.decided ? stat(`${pctOf(habit.inTime, habit.decided)}%`, "reviewed before the replay was gone", `${habit.inTime} of ${habit.decided} whose replay is reviewed or gone`) : ""}
  ${habit.lagDays != null ? stat(fmtLag(habit.lagDays), "typical wait from playing to reviewing", "median") : ""}
</div>` : few(`Shows once this view has ${MIN_GAMES} games (${habit.games} so far).`)}
</section>

${ranks.length ? html`<section class="pgroup prank" aria-labelledby="pg-rank">
<h2 id="pg-rank">Rank <span class="aside">From the public career profile. Context, not the measure.</span></h2>
<div class="rank-charts">${ranks.map((s) => rankChart(s, ladder, tz))}</div>
${ladder.some((r) => r.learnedAt) ? html`<p class="small faint"><span class="rk-key" aria-hidden="true"></span>Ticks under a chart mark the days cues were learned.</p>` : ""}
</section>` : ""}`;
  return { body, stat: `${plural(learnedNow, "cue")} learned · ${plural(goals.length, "active goal")}` };
}

function fmtLag(days) {
  if (days < 1) return `${Math.max(1, Math.round(days * 24))} h`;
  return `${Math.round(days * 10) / 10} d`;
}

// Grade mix: one 100% column per group of games, Automatic at the
// baseline so growth reads as green rising. Legend above; the same numbers
// as a table under it.
function mixChart(mix, tz) {
  const W = 640, H = 130, padB = 20, gap = 8;
  const n = mix.groups.length;
  const bw = (W - gap * (n - 1)) / n;
  const plotH = H - padB;
  const cols = mix.groups.map((g, i) => {
    let y = plotH;
    const segs = GRADES.filter(([k]) => g[k]).map(([k, label]) => {
      const h = (plotH * g[k]) / g.n;
      y -= h;
      return html`<rect class="mx-${k}" x="${(i * (bw + gap)).toFixed(1)}" y="${(y + 1).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, h - 2).toFixed(1)}" rx="2"><title>${label}: ${g[k]} of ${g.n} grades (${pctOf(g[k], g.n)}%)</title></rect>`;
    });
    return html`<g><title>${range(g, tz)}: ${plural(g.games, "game")}, ${plural(g.n, "grade")}</title>${segs}</g>`;
  });
  const first = mix.groups[0], last = mix.groups.at(-1);
  return html`<figure class="mix">
<div class="glegend">${[...GRADES].reverse().map(([k, l]) => html`<span><i class="g-${k}"></i>${l}</span>`)}</div>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cue grades by group of games, ${range(first, tz)} to ${range(last, tz)}">
${cols}
<line class="mx-base" x1="0" x2="${W}" y1="${plotH + 0.5}" y2="${plotH + 0.5}"/>
<text class="mx-ax" x="0" y="${H - 4}">${fmtDate(first.from, tz)}</text>
<text class="mx-ax" x="${W}" y="${H - 4}" text-anchor="end">${fmtDate(last.to, tz)}</text>
</svg>
<details class="small"><summary>As a table</summary>
<table class="mix-table"><thead><tr><th>Games</th>${[...GRADES].reverse().map(([, l]) => html`<th class="r">${l}</th>`)}<th class="r">Grades</th></tr></thead>
<tbody>${mix.groups.map((g) => html`<tr><td>${range(g, tz)} <span class="faint">(${g.games})</span></td>${[...GRADES].reverse().map(([k]) => html`<td class="r num">${g[k]}</td>`)}<td class="r num">${g.n}</td></tr>`)}</tbody></table>
</details>
</figure>`;
}
const range = (g, tz) => {
  const a = fmtDate(g.from, tz), b = fmtDate(g.to, tz);
  return a === b ? a : `${a} – ${b}`;
};

// The cue ladder: cues graded in the period (learning first, then ones
// learned in it), each with its last ten grades oldest to newest, its
// Automatic days and when it got there. At most LADDER_ROWS; the rest are counted
// and left to the Cues tab, so a big cue list doesn't flood the page.
const LADDER_ROWS = 10;
export function ladderRows(ladder, since) {
  const active = ladder.filter((r) => r.last && r.last >= since && (!r.learnedAt || r.learnedAt >= since));
  const sorted = active.sort((a, b) => (!!a.learnedAt - !!b.learnedAt) || String(b.last).localeCompare(String(a.last)));
  return { rows: sorted.slice(0, LADDER_ROWS), more: Math.max(0, sorted.length - LADDER_ROWS) };
}
function ladderTable(ref, ladder, since, tz) {
  const { rows, more } = ladderRows(ladder, since);
  if (!rows.length) return few("No cues were graded in this view.");
  return html`<table class="ladder"><thead><tr><th>Cue</th><th>Last 10 grades</th><th>Automatic days</th><th>Learned</th></tr></thead>
<tbody>${rows.map((r) => html`<tr>
  <td><a href="/cues/${r.cue.id}">${cueLine(ref, r.cue)}</a></td>
  <td class="lad-g">${r.recent.map((g) => html`<span class="gr-${g.grade}" title="${fmtDate(g.played_at, tz)}: ${g.grade}">${raw(GRADE_ICONS[g.grade])}</span>`)}</td>
  <td>${streakDots(Math.min(LEARNED_STREAK, r.cue.automatic_streak))}</td>
  <td class="small">${r.learnedAt ? html`${fmtDate(r.learnedAt, tz)} <span class="faint">· ${plural(r.gamesToLearn, "game")}</span>` : html`<span class="faint">learning</span>`}</td>
</tr>`)}</tbody></table>
${more ? html`<p class="small faint">+${more} more graded in this view on the <a href="/profile/cues">Cues tab</a>.</p>` : ""}`;
}

function ttaTable(tta) {
  const num = (v) => (v == null ? "–" : Math.round(v * 10) / 10);
  return html`<table class="tta"><thead><tr><th>Cue is about</th><th class="r">Learned cues</th><th class="r">Median games</th><th class="r">Median days</th></tr></thead>
<tbody>${tta.rows.map((r) => html`<tr><td>${r.label}</td><td class="r num">${r.cues}</td><td class="r num">${num(r.games)}</td><td class="r num">${num(r.days)}</td></tr>`)}
<tr class="tta-all"><td>All learned cues</td><td class="r num">${tta.learned}</td><td class="r num">${num(tta.all.games)}</td><td class="r num">${num(tta.all.days)}</td></tr></tbody></table>`;
}

// Rank per queue as a faint step line, one chart (one axis) per queue,
// with ticks under it for the days cues were learned.
function rankChart(s, ladder, tz) {
  const W = 300, H = 90, padB = 16, padT = 6;
  const t0 = Date.parse(s.points[0].at), t1 = Math.max(Date.parse(s.points.at(-1).at), t0 + 86400000);
  const vs = s.points.map((p) => p.v);
  const lo = Math.min(...vs) - 1, hi = Math.max(...vs) + 1;
  const x = (at) => ((Date.parse(at) - t0) * W) / (t1 - t0);
  const y = (v) => padT + ((hi - v) * (H - padB - padT)) / (hi - lo);
  const d = s.points.map((p, i) => (i ? `H${x(p.at).toFixed(1)}V${y(p.v).toFixed(1)}` : `M${x(p.at).toFixed(1)},${y(p.v).toFixed(1)}`)).join("");
  const name = (p) => `${p.tier[0].toUpperCase()}${p.tier.slice(1)} ${p.div ?? ""}`.trim();
  const learned = ladder.filter((r) => r.learnedAt && Date.parse(r.learnedAt) >= t0 && Date.parse(r.learnedAt) <= t1);
  const q = s.queue ? s.queue[0].toUpperCase() + s.queue.slice(1) : "Rank";
  return html`<figure class="rank-chart"><figcaption>${q} <span class="faint">${name(s.points[0])} → ${name(s.points.at(-1))}</span></figcaption>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${q} rank from ${name(s.points[0])} to ${name(s.points.at(-1))}">
<path class="rk-line" d="${d}"/>
${s.points.map((p) => html`<circle class="rk-pt" cx="${x(p.at).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3"><title>${fmtDate(p.at, tz)}: ${name(p)}</title></circle>`)}
<line class="mx-base" x1="0" x2="${W}" y1="${H - padB + 0.5}" y2="${H - padB + 0.5}"/>
${learned.map((r) => html`<line class="rk-cue" x1="${x(r.learnedAt).toFixed(1)}" x2="${x(r.learnedAt).toFixed(1)}" y1="${H - padB + 3}" y2="${H - 3}"><title>Cue learned ${fmtDate(r.learnedAt, tz)}</title></line>`)}
</svg></figure>`;
}
