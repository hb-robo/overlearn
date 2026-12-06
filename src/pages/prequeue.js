// The panel at the top of /log: the goal (or goals) to carry into the next
// match. Cues are left out on purpose: showing a cue before the game primes
// it, and a cue has to be brought back by the game, not by this page.
//
// The "Playing" row lists every hero played in the last RECENT_DAYS days.
// A hero is covered when a goal for it or for one of its groups (Damage,
// Hitscan…) applies; an Any hero goal alone doesn't count, so uncovered
// heroes are marked and, when picked, offer to add a goal for them.
//
// Without JavaScript every active goal is listed. /app.js makes the row
// pick one hero, which narrows the panel to the goal the log would attach
// for that hero (the same rule as pickGoal), and adds "Hide for this
// session".
import { html, raw } from "../lib/html.js";
import { nowIso } from "../lib/time.js";
import { pickGoal } from "../data/matches.js";
import { heroName, meter } from "./layout.js";

const scopeLabel = (ref, g) => (g.scope_kind === "all" ? "Any hero" : `On ${ref.name(g.scope_ref) ?? "?"}`);
const list = (names) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export function preQueuePanel(ref, { goals, recentHeroes }) {
  if (!goals.length) {
    return html`<section class="pq" aria-labelledby="pq-h">
  <div class="pq-head"><h2 id="pq-h">Before you queue</h2></div>
  <p class="small muted" style="margin:0">No active goal. <a href="/goals/new">Pick one thing to practice</a>, something you could count in a replay.</p>
</section>`;
  }
  const at = nowIso();
  const heroes = recentHeroes;
  const picked = new Map(heroes.map((h) => [h, pickGoal(goals, ref, h, at)]));
  const gaps = heroes.filter((h) => !picked.get(h) || picked.get(h).scope_kind === "all");
  const general = goals.find((g) => g.scope_kind === "all");
  const forValues = (g) => ["any", ...heroes.filter((h) => picked.get(h)?.id === g.id)].join(" ");
  const covers = (g) => (g.scope_kind === "group" ? heroes.filter((h) => picked.get(h)?.id === g.id).map((h) => ref.name(h)) : []);
  const note = (g) => {
    const bits = [g.games ? `last ${g.games} game${g.games === 1 ? "" : "s"}` : "not counted yet"];
    if (covers(g).length) bits.push(`covers ${list(covers(g))}`);
    if (g.scope_kind !== "all" && general) bits.push("used instead of your Any hero goal");
    return bits.join(" · ");
  };
  const role = (h) => ref.groups.find((g) => g.kind === "role" && g.name === ref.roleOf.get(h));
  return html`<section class="pq" aria-labelledby="pq-h" data-pq>
  <div class="pq-head">
    <h2 id="pq-h">Before you queue</h2>
    <button type="button" class="pq-hide jsonly" data-pq-hide aria-expanded="true" aria-controls="pq-body">Hide for this session</button>
  </div>
  ${heroes.length ? html`<div class="pq-play jsonly">
    <div class="pq-playrow"><span class="pq-lbl" id="pq-playing">Playing</span><div class="seg pq-heroes" role="radiogroup" aria-labelledby="pq-playing">
      <label class="on"><input type="radio" name="pq_hero" value="any" checked>Any hero</label>
      ${heroes.map((h) => html`<label${gaps.includes(h) ? raw(' class="gap"') : ""}><input type="radio" name="pq_hero" value="${h}">${heroName(ref, h)}${gaps.includes(h) ? html`<i class="pq-dot" title="No goal of its own"></i><span class="vh">, no goal of its own</span>` : ""}</label>`)}
    </div></div>
    ${gaps.length ? html`<span class="small muted pq-gapline"><i class="pq-dot"></i>${list(gaps.map((h) => ref.name(h)))} ${gaps.length === 1 ? "has" : "have"} no goal of ${gaps.length === 1 ? "its" : "their"} own${general ? ", so only your Any hero goal applies" : ""}.</span>` : ""}
  </div>` : ""}
  <div class="pq-body" id="pq-body">
    ${gaps.map((h) => {
      const r = role(h);
      return html`<div class="pq-gap" data-gap="${h}" hidden>
      <div><b>Nothing to focus on as ${ref.name(h)} yet.</b> <span class="muted">${general ? "Your Any hero goal still applies, but it isn't about this hero." : "No goal covers this hero."}</span></div>
      <div class="row" style="gap:10px"><a class="btn sm solid" href="/goals/new?scope=${h}">Add a goal for ${ref.name(h)}</a>${r ? html`<a class="btn sm" href="/goals/new?scope=${r.id}">or one for all ${r.name}</a>` : ""}</div>
    </div>`;
    })}
    <span class="pq-k">Goal${goals.length > 1 ? "s" : ""}</span>
    <div class="pq-goals">${goals.map((g) => html`<div class="pq-goal" data-for="${forValues(g)}">
      <span class="small muted">${scopeLabel(ref, g)}</span>
      <a class="pq-gt" href="/goals/${g.id}">${g.title}</a>
      <div class="small">${meter(g.correct, g.total, g.target_pct)}</div>
      <span class="tiny faint">${note(g)}</span>
    </div>`)}</div>
  </div>
</section>`;
}
