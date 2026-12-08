// The Progress tab of the profile: what holds across cues and goals, not
// another list of them (the Cues and Goals tabs show each one's grades,
// Automatic days, trend and pace). A headline, the grade trend, cues that
// need a decision, where cues slip, the game of the sitting, how fast cues
// stick, the review habit, and rank last as a faint backdrop. Ground rules
// in src/data/progress.js.
import { html, raw } from "../lib/html.js";
import { GRADE_ICONS } from "../icons.js";
import { fmtDate } from "../lib/time.js";
import { listPatches, replayState } from "../data/patches.js";
import {
  MIN_GAMES, MIN_LEARNED, PERIODS, SESSION_GAP_MIN, SESSION_LAST,
  cueFlags, cueLadder, goalProgress, gradeMix, isCompleted, loadProgress, narrow, rankSeries, reviewHabit, sessionCurve, slipContexts, timeToAutomatic,
} from "../data/progress.js";
import { LEARNED_STREAK } from "../data/schedule.js";
import { cueLine, gradeBar, isScopeRef, scopeSelectOptions } from "./cue-bits.js";
import { refMatches } from "../data/ref.js";
import { mapThumb, slotFace, tok } from "./layout.js";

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
  const fits = (s, heroIds, at) => refMatches(ref, s, heroIds, at);
  const flags = cueFlags(ladder, all.grades, { since, matches: data.matches, heroesOf: data.heroesOf, fits, patches });
  const enemiesOf = new Map();
  for (const e of all.enemies) {
    if (!enemiesOf.has(e.match_id)) enemiesOf.set(e.match_id, []);
    enemiesOf.get(e.match_id).push(e.hero_id);
  }
  const slips = slipContexts(data.shownGrades, data.matches, { heroesOf: data.heroesOf, enemiesOf });
  const sitting = sessionCurve(data.matches, data.shownGrades, data.results, data.goals);
  const goalsDone = goals.filter(isCompleted).length;
  const goalsPace = goals.filter((g) => !isCompleted(g) && (g.pace.state === "pace" || g.pace.state === "days")).length;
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

<section class="pgroup" aria-labelledby="pg-head">
<h2 id="pg-head" class="vh">In ${periodName}</h2>
<div class="pstats">
  ${stat(period === "all" ? learnedNow : learnedHere, period === "all" ? "cues learned" : `cues learned in ${periodName}`, html`${period === "all" ? "" : `${learnedNow} learned now · `}${plural(ladder.length, "cue")} in practice · <a href="/profile/cues">Cues</a>`)}
  ${stat(mix.games >= MIN_GAMES ? `${pctOf(auto, seen)}%` : "–", "of cue grades Automatic", mix.games >= MIN_GAMES ? `${plural(seen, "grade")} over ${plural(mix.games, "game")}` : `needs ${MIN_GAMES} graded games`)}
  ${stat(goals.length ? `${goalsDone}/${goals.length}` : "–", "active goals completed", goals.length ? html`${goalsPace} more on pace · <a href="/profile/goals">Goals</a>` : scope ? `none with counts on ${scopeName}` : html`<a href="/profile/goals">Add a goal</a>`)}
</div>
</section>

<section class="pgroup" aria-labelledby="pg-mix">
<h2 id="pg-mix">Cue grades over time <span class="aside">Every cue that came up, by group of games. Learned = Automatic on ${LEARNED_STREAK} separate days.</span></h2>
${mix.games >= MIN_GAMES ? mixChart(mix, tz, patches) : few(`Shows once ${MIN_GAMES} games in this view have cue grades (${mix.games} so far).`)}
</section>

<section class="pgroup" aria-labelledby="pg-flags">
<h2 id="pg-flags">Cues to look at <span class="aside">Ones more games won't fix on their own</span></h2>
${flags.length ? flagTable(ref, flags, tz) : few("Nothing stuck, slipped or rarely coming up in this view.")}
</section>

<section class="pgroup" aria-labelledby="pg-slip">
<h2 id="pg-slip">Where cues slip <span class="aside">Share of cue grades Missed or Late, in contexts with ${MIN_GAMES}+ graded games${slips.overall != null ? html`. All games: <span class="num">${Math.round(100 * slips.overall)}%</span>` : ""}</span></h2>
${slips.games >= MIN_GAMES && (slips.map.length || slips.vs.length || slips.me.length) ? slipColumns(ref, slips) : few(`Shows once this view has ${MIN_GAMES} graded games in one map, matchup or hero (${slips.games} graded games so far).`)}
</section>

<section class="pgroup" aria-labelledby="pg-sit">
<h2 id="pg-sit">By game of the sitting <span class="aside">Games within ${SESSION_GAP_MIN} min of the one before are one sitting</span></h2>
${sitting.filter((r) => r.games >= MIN_GAMES).length >= 2 ? sittingTable(sitting) : few(`Shows once two places in a sitting each have ${MIN_GAMES} games.`)}
</section>

<section class="pgroup" aria-labelledby="pg-tta">
<h2 id="pg-tta">Time to automatic <span class="aside">All time, from a cue's first day to learned</span></h2>
${tta.learned >= MIN_LEARNED ? ttaTable(tta) : few(`Shows once ${MIN_LEARNED} cues are learned (${tta.learned} so far).`)}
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
// as a table under it. A dashed line before the first group played after
// each patch, since a balance change can move cues.
function mixChart(mix, tz, patches = []) {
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
  const marks = patches
    .filter((p) => p.released_at > first.from && p.released_at <= last.to)
    .map((p) => ({ p, i: mix.groups.findIndex((g) => g.from >= p.released_at) }))
    .filter(({ i }) => i > 0);
  return html`<figure class="mix">
<div class="glegend">${[...GRADES].reverse().map(([k, l]) => html`<span><i class="g-${k}"></i>${l}</span>`)}${marks.length ? html`<span><i class="mx-pkey"></i>Patch</span>` : ""}</div>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cue grades by group of games, ${range(first, tz)} to ${range(last, tz)}">
${cols}
${marks.map(({ p, i }) => {
    const x = (i * (bw + gap) - gap / 2).toFixed(1);
    return html`<line class="mx-patch" x1="${x}" x2="${x}" y1="0" y2="${plotH}"><title>Patch${p.version ? ` ${p.version}` : ""}, ${fmtDate(p.released_at, tz)}</title></line>`;
  })}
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

// Cues to look at: one row per flagged cue, with why and what to try.
const FLAG = {
  slipped: ["bad", "slipped"],
  stuck: ["late", "stuck"],
  rare: ["", "rarely comes up"],
};
const FLAG_ROWS = 6;
function flagWhy(ref, f, tz) {
  if (f.kind === "slipped") return html`Missed ${fmtDate(f.at, tz)}, after it was learned ${fmtDate(f.learnedAt, tz)}.${f.patch ? ` A patch came out ${fmtDate(f.patch.released_at, tz)}.` : ""} <span class="faint">Check whether the Then still holds.</span>`;
  if (f.kind === "stuck") return html`Learning for ${plural(f.days, "day")} over ${plural(f.games, "graded game")}, no Automatic in the last 5. <span class="faint">Sharpen the Then, or split it in two.</span>`;
  return html`Came up in ${f.came} of ${f.of} games${f.row.cue.me_ref ? ` on ${ref.name(f.row.cue.me_ref)}` : ""} since it was made. <span class="faint">Widen the If, or archive it.</span>`;
}
function flagTable(ref, flags, tz) {
  const rows = flags.slice(0, FLAG_ROWS);
  return html`<table class="flags"><thead><tr><th>Cue</th><th>Why</th><th>Last 5</th></tr></thead>
<tbody>${rows.map((f) => html`<tr>
  <td><span class="tag ${FLAG[f.kind][0]}">${FLAG[f.kind][1]}</span><a href="/cues/${f.row.cue.id}">${cueLine(ref, f.row.cue)}</a></td>
  <td class="small">${flagWhy(ref, f, tz)}</td>
  <td class="lad-g">${f.row.recent.slice(-5).map((g) => html`<span class="gr-${g.grade}" title="${fmtDate(g.played_at, tz)}: ${g.grade}">${raw(GRADE_ICONS[g.grade])}</span>`)}</td>
</tr>`)}</tbody></table>
${flags.length > FLAG_ROWS ? html`<p class="small faint">+${flags.length - FLAG_ROWS} more.</p>` : ""}`;
}

// Where cues slip: worst maps, enemy heroes and own heroes side by side.
function slipColumns(ref, slips) {
  const col = (title, rows, pic) => html`<div class="slip-col"><h3>${title}</h3>${rows.length ? html`<ol class="slip">${rows.map((r) => html`<li>
  <span class="slip-who">${tok(pic(r.ref), ref.name(r.ref))}</span>
  <span class="slip-bar">${gradeBar(r, { count: false })}</span>
  <span class="slip-p num">${Math.round(100 * r.slip)}%</span>
  <span class="slip-n small faint">${plural(r.games, "game")}</span>
</li>`)}</ol>` : few(`None with ${MIN_GAMES}+ graded games.`)}</div>`;
  return html`<div class="slip-cols">
${col("Map", slips.map, (id) => mapThumb(ref, id, "sm"))}
${col("Against", slips.vs, (id) => slotFace(ref, id, "sm"))}
${col("Playing", slips.me, (id) => slotFace(ref, id, "sm"))}
</div>`;
}

// By game of the sitting: cue grade mix and goal counts at target for the
// 1st, 2nd, ... game in a row. Places under MIN_GAMES show a dash.
function sittingTable(rows) {
  const name = (p) => (p === SESSION_LAST ? `${p}th or later` : ["1st", "2nd", "3rd", "4th"][p - 1]);
  return html`<table class="sitting"><thead><tr><th>Game</th><th style="width:220px">Cue grades</th><th class="r">Applied or better</th><th class="r">Goal counts at target</th><th class="r">Games</th></tr></thead>
<tbody>${rows.filter((r) => r.games).map((r) => {
    const ok = r.games >= MIN_GAMES;
    return html`<tr${ok ? "" : raw(' class="faint"')}>
  <td>${name(r.place)}</td>
  <td>${ok && r.n ? gradeBar(r, { count: false }) : html`<span class="faint">–</span>`}</td>
  <td class="r num">${ok && r.n ? `${Math.round(100 * r.good)}%` : "–"}</td>
  <td class="r num">${ok && r.goalGames ? html`${pctOf(r.atTarget, r.goalGames)}% <span class="faint">(${r.atTarget}/${r.goalGames})</span>` : "–"}</td>
  <td class="r num">${r.games}</td>
</tr>`;
  })}</tbody></table>`;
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
