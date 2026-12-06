// What a signed-out visitor sees at /profile: a made-up player, so the
// page shows what Overlearn keeps without exposing anyone's real data.
// Rows aren't links: there's nothing behind them.
import { html } from "../lib/html.js";
import { cueSentence, stateTag } from "./cue-bits.js";
import { heroName, meter, page } from "./layout.js";
import { banner, tabNav } from "./profile.js";

const WHO = { display_name: "Kestrel", username: "kestrel", twitch: null, banner_goal: "Reach Master on support" };
const ACCOUNT = {
  name: "Kestrel",
  number: "2187",
  profile: { title: null, ranks: { tank: { division: "platinum", tier: 2 }, support: { division: "diamond", tier: 3 }, open: { division: "diamond", tier: 5 } } },
};

// [played, map, [[hero, parts, counts]], status]
const GAMES = [
  ["Dec 5, 9:42 PM", "Circuit Royal", [["Ana", ["ATT"], "7/9"], ["Kiriko", ["DEF"], "5/8"]], "review"],
  ["Dec 5, 9:10 PM", "Lijiang Tower", [["Ana", ["NIGHT MARKET", "GARDEN"], "8/10"]], "reviewed"],
  ["Dec 5, 8:31 PM", "Midtown", [["Lucio", ["ATT", "DEF"], "6/6"]], "reviewed"],
  ["Dec 4, 10:05 PM", "Suravasa", [["Ana", [], "9/12"]], "reviewed"],
  ["Dec 3, 11:48 PM", "Ilios", [["Kiriko", ["RUINS", "WELL"], "4/7"]], "reviewed"],
];
// [title, scope, status, games, correct, total, target]
const GOALS = [
  ["Sleep the dive target's first cooldown, not the tank", "Ana", "active", 31, 112, 151, 80],
  ["Path to high ground before each fight", "Support", "active", 18, 61, 94, 75],
  ["Swap song before the engage, not during", "Lucio", "queued", 4, 9, 14, 80],
];
// [if, then, scope, state, seen, auto, missed, due]
const CUES = [
  ["the enemy Winston jumps the backline", "hold sleep until he commits bubble", "as Ana · vs Winston", "learning", 9, 2, 3, "every game"],
  ["we take first pick on Night Market", "push past the stall to the left high ground", "on Lijiang Tower (Night Market)", "learning", 4, 0, 1, "every game"],
  ["Sojourn has rail charged", "break line of sight before peeking", "vs Sojourn", "learned", 14, 6, 2, "Dec 8"],
];

const hero = (ref, name) => {
  const h = ref.heroes.find((x) => x.name === name);
  return h ? heroName(ref, h.id) : name;
};
const map = (name) => html`<span style="font:600 15px var(--cond);letter-spacing:.05em;text-transform:uppercase">${name}</span>`;

function games(ref) {
  return html`<table><thead><tr><th>Played</th><th>Map</th><th>Heroes · goal counts</th><th>Status</th></tr></thead><tbody>
${GAMES.map(([at, m, heroes, status]) => html`<tr><td class="num">${at}</td><td>${map(m)}</td>
<td><div class="herolist">${heroes.map(([h, parts, counts], i) => html`<span>${i ? html`<span class="arrow">→</span>` : ""}${hero(ref, h)}${parts.map((p) => html` <span class="ptag">${p}</span>`)} <span class="num muted small">${counts}</span></span>`)}</div></td>
<td>${status === "review" ? html`<span class="tag accent">to review</span>` : html`<span class="tag good">reviewed</span>`}</td></tr>`)}
</tbody></table>`;
}

function goals(ref) {
  return html`<p class="sub">Process goals, counted correct out of total each game.</p>
<table><thead><tr><th>Goal</th><th>Scope</th><th>Status</th><th class="r">Games</th><th style="width:180px">All-time vs target</th></tr></thead><tbody>
${GOALS.map(([t, scope, status, n, c, tot, target]) => html`<tr><td>${t}</td><td>${ref.heroes.some((h) => h.name === scope) ? hero(ref, scope) : scope}</td>
<td><span class="tag ${status === "active" ? "accent" : ""}">${status}</span></td><td class="r num">${n}</td><td>${meter(c, tot, target)}</td></tr>`)}
</tbody></table>`;
}

function cues() {
  return html`<p class="sub">If-then checks that come up by hero, map and matchup.</p>
<table><thead><tr><th>Cue</th><th>When</th><th>State</th><th class="r">Seen</th><th class="r">Auto</th><th class="r">Missed</th><th>Due</th></tr></thead><tbody>
${CUES.map(([i, t, scope, state, seen, auto, missed, due]) => html`<tr><td><span class="cue-text">${cueSentence({ if_text: i, then_text: t })}</span></td><td class="muted">${scope}</td>
<td>${stateTag(state)}</td><td class="r num">${seen}</td><td class="r num">${auto}</td><td class="r num">${missed}</td><td class="num muted">${due}</td></tr>`)}
</tbody></table>`;
}

export async function example(ctx, tab) {
  const ref = await ctx.ref();
  const tabs = [
    ["games", "Games", 0, "", "86 games · newest first"],
    ["goals", "Goals", 0, "", "2 active · 1 queued"],
    ["cues", "Cues", 0, "", "3 cues · 2 learning · 1 learned"],
  ];
  const body = html`<div class="notice" role="note"><b>Example profile.</b> A made-up player, to show what Overlearn keeps.
  <a href="/login?next=${encodeURIComponent(ctx.url.pathname)}">Log in</a> to see yours, or read <a href="/methods">the method</a>.</div>
${banner(ctx, ACCOUNT, WHO)}
${tabNav(tabs, tab)}
<section class="psec"><span class="statline">${tabs.find((t) => t[0] === tab)[4]}</span>${{ games, goals, cues }[tab](ref)}</section>`;
  return page(ctx, { title: "Example profile", body });
}
