// What a signed-out visitor sees at /profile: a made-up player, so the
// page shows what Overlearn keeps without exposing anyone's real data.
// Rows aren't links: there's nothing behind them.
import { html } from "../lib/html.js";
import { cuesTable } from "./cues.js";
import { gamesTable } from "./games.js";
import { heroFace, heroName, mapImage, meter, modeIcon, page } from "./layout.js";
import { stackName } from "./log.js";
import { banner, tabNav } from "./profile.js";

const WHO = { display_name: "Kestrel", username: "kestrel", twitch: null, banner_goal: "Reach Master on support" };
const ACCOUNT = {
  name: "Kestrel",
  number: "2187",
  profile: { title: null, ranks: { tank: { division: "platinum", tier: 2 }, support: { division: "diamond", tier: 3 }, open: { division: "diamond", tier: 5 } } },
};

// [day, time, map, mode, [[hero, parts, counts]], status, [queue, format, stack]]
const GAMES = [
  ["5 Dec", "Fri 21:42", "Circuit Royal", "Escort", [["Ana", ["ATT"], "7/9"], ["Kiriko", ["DEF"], "5/8"]], "review", ["Competitive", "5v5 role queue", 2]],
  ["5 Dec", "Fri 21:10", "Lijiang Tower", "Control", [["Ana", ["NIGHT MARKET", "GARDEN"], "8/10"]], "reviewed", ["Competitive", "5v5 role queue", 2]],
  ["5 Dec", "Fri 20:31", "Midtown", "Hybrid", [["Lucio", ["ATT", "DEF"], "6/6"]], "reviewed", ["Quick Play", "5v5 role queue", 1]],
  ["4 Dec", "Thu 22:05", "Suravasa", "Flashpoint", [["Ana", [], "9/12"]], "reviewed", ["Competitive", "5v5 role queue", 1]],
  ["3 Dec", "Wed 23:48", "Ilios", "Control", [["Kiriko", ["RUINS", "WELL"], "4/7"]], "reviewed", ["Competitive", "6v6 open queue", 3]],
];
// [title, scope, status, games, correct, total, target]
const GOALS = [
  ["Sleep the dive target's first cooldown, not the tank", "Ana", "active", 31, 112, 151, 80],
  ["Path to high ground before each fight", "Support", "active", 18, 61, 94, 75],
  ["Swap song before the engage, not during", "Lucio", "queued", 4, 9, 14, 80],
];
const CUES = [
  { if: { scope: "As Ana, vs. Winston" }, then_text: "hold sleep until he commits bubble when he jumps the backline", missed: 3, late: 2, applied: 2, automatic: 2, next: "every game" },
  { if: { scope: "On Lijiang Tower (Night Market)" }, then_text: "push past the stall to the left high ground after first pick", missed: 1, late: 1, applied: 2, automatic: 0, next: "every game" },
  { if: { scope: "As Ana, vs. Sojourn" }, then_text: "break line of sight before peeking while her rail is charged", missed: 2, late: 1, applied: 5, automatic: 6, next: "8 Dec" },
];

const hero = (ref, name) => {
  const h = ref.heroes.find((x) => x.name === name);
  return h ? heroName(ref, h.id) : name;
};

const face = (ref, name) => {
  const h = ref.heroes.find((x) => x.name === name);
  return h ? heroFace(ref, h.id) : name;
};

function games(ref) {
  return gamesTable(GAMES.map(([day, time, map, mode, heroes, status, [queue, format, stack]]) => ({
    queue, format, stack: { n: stack, label: stackName(stack) },
    modeIcon: modeIcon(ref, ref.modes.find((x) => x.name === mode)?.id),
    played: { day, time },
    map,
    mapImg: mapImage(ref, ref.maps.find((x) => x.name === map)?.id),
    mode,
    heroes: heroes.map(([h, parts, counts]) => ({ face: face(ref, h), parts: parts.map((p) => html` <span class="ptag">${p}</span>`), counts })),
    tags: [status === "review" ? html`<span class="tag accent">to review</span>` : html`<span class="tag good">reviewed</span>`],
  })));
}

function goals(ref) {
  return html`<p class="sub">Process goals, counted correct out of total each game.</p>
<table><thead><tr><th>Goal</th><th>Scope</th><th>Status</th><th class="r">Games</th><th style="width:180px">All-time vs target</th></tr></thead><tbody>
${GOALS.map(([t, scope, status, n, c, tot, target]) => html`<tr><td>${t}</td><td>${ref.heroes.some((h) => h.name === scope) ? hero(ref, scope) : scope}</td>
<td><span class="tag ${status === "active" ? "accent" : ""}">${status}</span></td><td class="r num">${n}</td><td>${meter(c, tot, target)}</td></tr>`)}
</tbody></table>`;
}

function cues() {
  return html`<p class="sub">If-then checks that come up by hero, map and matchup.</p>${cuesTable(CUES)}`;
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
${banner(ctx, ACCOUNT, WHO, ["pilot"])}
${tabNav(tabs, tab)}
<section class="psec"><span class="statline">${tabs.find((t) => t[0] === tab)[4]}</span>${{ games, goals, cues }[tab](ref)}</section>`;
  return page(ctx, { title: "Example profile", body, share: { description: "What an Overlearn profile keeps, shown with a made-up player: logged games, the goals they practice, and the if-then cues saved from reviews." } });
}
