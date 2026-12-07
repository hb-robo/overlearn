// Every place a goal is shown renders it from here: the "Before you queue"
// panel on /log, the same panel as the home page example and the first-run
// card, the Goals tab, the example profile and the goal page. Pages must
// not build their own goal markup; test/app.test.js fails if one does.
//
// The design is the home page example's (Hayden, 2026-12-06): a 40px
// picture for the scope, an amber "Goal on <scope>" key, the title, the
// meter, then one faint note line.
import { html, raw } from "../lib/html.js";
import { GRADE_ICONS, ROLE_ICONS } from "../icons.js";
import { pickGoal } from "../data/matches.js";
import { nowIso } from "../lib/time.js";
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
export const goalKey = (ref, g) => (g.scope_kind === "all" ? "Goal on any hero" : `Goal on ${goalScopeName(ref, g)}`);
// For tables and sentences: picture, then the scope's name.
export const goalScopeCell = (ref, g) => tok(goalFace(ref, g, "sm"), goalScopeName(ref, g));

// One goal. href links the title; for is the panel's data-for (which
// Playing picks show it).
export function goalItem(ref, g, { note, href, forValues } = {}) {
  return html`<div class="goal-item"${forValues ? html` data-for="${forValues}"` : ""}>
  ${goalFace(ref, g)}
  <div>
    <span class="gi-k">${goalKey(ref, g)}</span>
    ${href ? html`<a class="gi-t" href="${href}">${g.title}</a>` : html`<span class="gi-t">${g.title}</span>`}
    <div class="small">${g.total ? meter(g.correct, g.total, g.target_pct) : ""}</div>
    ${note && html`<span class="tiny faint">${note}</span>`}
  </div>
</div>`;
}

const list = (names) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// "Before you queue": the goal (or goals) to carry into the next match.
// Cues are left out on purpose: showing a cue before the game primes it,
// and a cue has to be brought back by the game, not by this page.
//
// The Playing row lists the last five heroes played (recentHeroes). A hero is
// covered when a goal for it or for one of its groups applies; an Any hero
// goal alone doesn't count, so uncovered heroes are marked and, when
// picked, offer to add a goal for them. Without JavaScript every active
// goal is listed; /app.js makes Playing pick one hero, which narrows the
// panel to the goal the log would attach for it (pickGoal), and adds Hide.
//
// demo: a static copy (home page, first run): no picker, no Hide, no links.
export function goalPanel(ref, { goals, recentHeroes = [] }, { demo = false, emptyHref = "/goals/new" } = {}) {
  const head = html`<div class="gp-h"><h2 class="eyebrow" id="pq-h">Before you queue</h2><span class="small faint" data-pq-who>Any hero</span></div>`;
  const foot = html`<div class="gp-foot"><p class="small muted">Your cues stay out of sight here. The game brings them up, and you grade them in the replay.</p>${!demo && html`<button type="button" class="pq-hide jsonly" data-pq-hide aria-expanded="true" aria-controls="pq-body">Hide for this session</button>`}</div>`;
  if (!goals.length) {
    return html`<section class="goal-panel" aria-labelledby="pq-h">${head}
  <p class="small muted gp-empty">No active goal. <a href="${emptyHref}">Pick one thing to practice</a>, something you could count in a replay.</p>
</section>`;
  }
  const at = nowIso();
  const heroes = demo ? [] : recentHeroes;
  const picked = new Map(heroes.map((h) => [h, pickGoal(goals, ref, h, at)]));
  const gaps = heroes.filter((h) => !picked.get(h) || picked.get(h).scope_kind === "all");
  const general = goals.find((g) => g.scope_kind === "all");
  const forValues = (g) => ["any", ...heroes.filter((h) => picked.get(h)?.id === g.id)].join(" ");
  const covers = (g) => (g.scope_kind === "group" ? heroes.filter((h) => picked.get(h)?.id === g.id).map((h) => ref.name(h)) : []);
  const note = (g) => {
    const bits = [g.games ? `last ${g.games} game${g.games === 1 ? "" : "s"}` : "not counted yet"];
    if (covers(g).length) bits.push(`covers ${list(covers(g))}`);
    if (g.scope_kind !== "all" && general) bits.push(`used instead of your Any hero goal when you play ${g.scope_kind === "hero" ? goalScopeName(ref, g) : `a ${goalScopeName(ref, g)} hero`}`);
    return bits.join(" · ");
  };
  const role = (h) => ref.groups.find((g) => g.kind === "role" && g.name === ref.roleOf.get(h));
  return html`<section class="goal-panel" aria-labelledby="pq-h"${demo ? "" : raw(" data-pq")}>
  ${head}
  ${heroes.length ? html`<div class="pq-play jsonly">
    <div class="pq-playrow"><span class="pq-lbl" id="pq-playing">Playing</span><div class="seg pq-heroes" role="radiogroup" aria-labelledby="pq-playing">
      <label class="on" data-name="Any hero"><input type="radio" name="pq_hero" value="any" checked>Any hero</label>
      ${heroes.map((h) => html`<label${gaps.includes(h) ? raw(' class="gap"') : ""} data-name="${ref.name(h)}"><input type="radio" name="pq_hero" value="${h}">${heroName(ref, h)}${gaps.includes(h) ? html`<i class="pq-dot" title="No goal of its own"></i><span class="vh">, no goal of its own</span>` : ""}</label>`)}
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
    <div class="gp-goals">${goals.map((g) => goalItem(ref, g, { note: note(g), href: demo ? null : `/goals/${g.id}`, forValues: demo ? null : forValues(g) }))}</div>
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
