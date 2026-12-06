// The panel at the top of /log: the goal (or goals) to carry into the next
// match. Cues are left out on purpose: showing a cue before the game primes
// it, and a cue has to be brought back by the game, not by this page.
//
// Without JavaScript every active goal is listed. /app.js adds the
// "Playing" picker, which narrows the list to the goal the log would attach
// for that hero (the same rule as pickGoal), and "Hide for this session".
import { html, raw } from "../lib/html.js";
import { nowIso } from "../lib/time.js";
import { pickGoal } from "../data/matches.js";
import { meter } from "./layout.js";

const scopeLabel = (ref, g) => (g.scope_kind === "all" ? "Any hero" : `On ${ref.name(g.scope_ref) ?? "?"}`);

export function preQueuePanel(ref, { goals, recentHeroes }) {
  if (!goals.length) {
    return html`<section class="pq" aria-labelledby="pq-h">
  <div class="pq-head"><h2 id="pq-h">Before you queue</h2></div>
  <p class="small muted" style="margin:0">No active goal. <a href="/goals/new">Pick one thing to practice</a>, something you could count in a replay.</p>
</section>`;
  }
  const at = nowIso();
  // Heroes for the picker: recently played ones, then any a hero goal names.
  const heroes = [...recentHeroes];
  for (const g of goals) if (g.scope_kind === "hero" && !heroes.includes(g.scope_ref)) heroes.push(g.scope_ref);
  const picked = new Map(heroes.map((h) => [h, pickGoal(goals, ref, h, at)?.id ?? null]));
  const general = goals.some((g) => g.scope_kind === "all");
  const forValues = (g) => ["any", ...heroes.filter((h) => picked.get(h) === g.id)].join(" ");
  const note = (g) => {
    const games = g.games ? `last ${g.games} game${g.games === 1 ? "" : "s"}` : "not counted yet";
    return g.scope_kind !== "all" && general ? `${games} · used instead of your Any hero goal` : games;
  };
  return html`<section class="pq" aria-labelledby="pq-h" data-pq>
  <div class="pq-head">
    <h2 id="pq-h">Before you queue</h2>
    ${heroes.length ? html`<div class="pq-heroes jsonly" role="radiogroup" aria-label="Hero you plan to play">
      <span class="small muted">Playing</span>
      ${[["any", "Any hero"], ...heroes.map((h) => [h, ref.name(h) ?? "?"])].map(
        ([v, l]) => html`<label${v === "any" ? raw(' class="on"') : ""}><input type="radio" name="pq_hero" value="${v}"${v === "any" ? raw(" checked") : ""}>${l}</label>`,
      )}
    </div>` : ""}
    <button type="button" class="pq-hide jsonly" data-pq-hide aria-expanded="true" aria-controls="pq-body">Hide for this session</button>
  </div>
  <div class="pq-body" id="pq-body">
    <span class="pq-k">Goal${goals.length > 1 ? "s" : ""}</span>
    <div class="pq-goals">${goals.map((g) => html`<div class="pq-goal" data-for="${forValues(g)}">
      <span class="small muted">${scopeLabel(ref, g)}</span>
      <a class="pq-gt" href="/goals/${g.id}">${g.title}</a>
      <div class="small">${meter(g.correct, g.total, g.target_pct)}</div>
      <span class="tiny faint">${note(g)}</span>
    </div>`)}</div>
    <p class="small muted pq-none" data-pq-none hidden>No active goal covers this hero. <a href="/goals/new">Add one</a>.</p>
  </div>
</section>`;
}
