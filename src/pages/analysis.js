// Analysis (/analysis, Hayden 2026-12-14): per role, under which conditions
// cues and goals tend to go well. Starts minimal: four conditions, one
// table each. Process only; ground rules in src/data/progress.js.
import { html, raw } from "../lib/html.js";
import { loadProgress } from "../data/progress.js";
import { MIN_GAMES, bestConditions, conditionsForRole, rolesPlayed } from "../data/analysis.js";
import { gradeBar } from "./cue-bits.js";
import { page } from "./layout.js";

const pctOf = (a, b) => Math.round((100 * a) / b);

function table(c) {
  const rows = c.rows.filter((r) => r.games);
  if (!rows.length) return html`<p class="faint small">No games yet.</p>`;
  return html`<table class="sitting"><thead><tr><th>${c.label}</th><th style="width:220px">Cue grades</th><th class="r">Applied or better</th><th class="r">Goal counts at target</th><th class="r">Games</th></tr></thead>
<tbody>${rows.map((r) => {
    const ok = r.games >= MIN_GAMES;
    return html`<tr${ok ? "" : raw(' class="faint"')}>
  <td>${r.label}</td>
  <td>${ok && r.n ? gradeBar(r, { count: false }) : html`<span class="faint">–</span>`}</td>
  <td class="r num">${ok && r.n ? `${Math.round(100 * r.good)}%` : "–"}</td>
  <td class="r num">${ok && r.goalGames ? html`${pctOf(r.atTarget, r.goalGames)}% <span class="faint">(${r.atTarget}/${r.goalGames})</span>` : "–"}</td>
  <td class="r num">${r.games}</td>
</tr>`;
  })}</tbody></table>`;
}

// One line over the tables: where cues and goals go best, or that nothing
// stands out yet.
const banner = (b) =>
  b ? html`<div class="panel" style="padding:12px 16px"><b>${b.text}</b></div>` : html`<p class="small faint">No condition made a clear difference yet (needs ${MIN_GAMES}+ games per row).</p>`;

// The body of the Analysis view on the combined games page (/games?view=analysis).
export async function view(ctx, base = "/games?view=analysis") {
  const ref = await ctx.ref();
  const data = await loadProgress(ctx.db, ctx.user.id, ctx.game.id);
  const heroesOf = new Map();
  for (const h of data.heroes) {
    if (!heroesOf.has(h.match_id)) heroesOf.set(h.match_id, []);
    heroesOf.get(h.match_id).push(h.hero_id);
  }
  const roles = rolesPlayed(heroesOf, ref.roleOf);
  const asked = ctx.url.searchParams.get("role");
  const role = roles.includes(asked) ? asked : roles[0];
  const res = role ? conditionsForRole(data, ref.roleOf, role, ctx.user.tz) : null;
  const body = html`
${roles.length ? html`<div class="bar"><div class="tabs">${roles.map((r) => html`<a href="${base}&role=${encodeURIComponent(r)}"${r === role ? raw(' class="on" aria-current="true"') : ""}>${r}</a>`)}</div>
<span class="small faint">${res.games} ${res.games === 1 ? "game" : "games"} as ${role}</span></div>
${banner(bestConditions(res.conditions, role))}
<p class="small faint">When your cues and goals go better. A game counts toward every role you played in it; goal counts go to the role of the hero they were counted on. Rows under ${MIN_GAMES} games show a dash.</p>
${res.conditions.map((c) => html`<section class="pgroup"><h2>${c.label}${c.note ? html` <span class="aside">${c.note}</span>` : ""}</h2>${table(c)}</section>`)}`
    : html`<div class="empty">Log a few games and this page will start showing when your cues and goals go best, by role.</div>`}`;
  return body;
}
