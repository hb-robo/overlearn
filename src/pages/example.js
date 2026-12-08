// What a signed-out visitor sees at /profile: a made-up player, so the
// page shows what Overlearn keeps without exposing anyone's real data.
// Rows aren't links: there's nothing behind them.
import { html } from "../lib/html.js";
import { cuesTable } from "./cues.js";
import { ifParts } from "./cue-bits.js";
import { gamesTable } from "./games.js";
import { heroFace, mapImage, modeIcon, page, statusTag } from "./layout.js";
import { stackName } from "./log.js";
import { banner, tabNav } from "./profile.js";
import { goalsTable } from "./goal-bits.js";

const WHO = { display_name: "Kestrel", username: "kestrel", twitch: null, banner_goal: "Reach Master on support" };
const ACCOUNT = {
  name: "Kestrel",
  number: "2187",
  profile: { title: null, ranks: { tank: { division: "platinum", tier: 2 }, support: { division: "diamond", tier: 3 }, open: { division: "diamond", tier: 5 } } },
};

// [day, time, map, mode, [[hero, parts, [correct, total, target]]], status, [queue, format, stack], grades, lessons]
// grades: one letter per cue the review graded, M/L/A/U (automatic); - didn't come up.
const GAMES = [
  ["5 Dec", "Fri 21:42", "Circuit Royal", "Escort", [["Ana", ["ATT"], [7, 9, 80]], ["Kiriko", ["DEF"], [5, 8, 75]]], "review", ["Competitive", "5v5 role queue", 2]],
  ["5 Dec", "Fri 21:10", "Lijiang Tower", "Control", [["Ana", ["NIGHT MARKET", "GARDEN"], [17, 21, 80]]], "reviewed", ["Competitive", "5v5 role queue", 2], "AULA-U", { sharpened: 1 }],
  ["5 Dec", "Fri 20:31", "Midtown", "Hybrid", [["Lucio", ["ATT", "DEF"], [6, 6, 80]]], "reviewed", ["Quick Play", "5v5 role queue", 1], "UU-A", { added: 1 }],
  ["4 Dec", "Thu 22:05", "Suravasa", "Flashpoint", [["Ana", [], [9, 16, 80]]], "reviewed", ["Competitive", "5v5 role queue", 1], "MMLA-AM", { added: 1, sharpened: 1 }],
  ["3 Dec", "Wed 23:48", "Ilios", "Control", [["Kiriko", ["RUINS", "WELL"], [4, 7, 75]]], "reviewed", ["Competitive", "6v6 open queue", 3], "LA", { added: 1 }],
  ["3 Dec", "Wed 23:11", "Hollywood", "Hybrid", [["Kiriko", ["DEF"], [3, 5, 75]], ["Ana", ["DEF"], [8, 10, 80]]], "reviewed", ["Quick Play", "5v5 role queue", 2], "---", { added: 1 }],
];
const GRADES = { M: "missed", L: "late", A: "applied", U: "automatic", "-": "not_seen" };
const CUE_TEXT = ["As Ana, vs. Winston", "On Lijiang Tower (Night Market)", "As Ana, vs. Sojourn", "As Support, vs. Tracer", "As Ana, with Reinhardt", "As Kiriko, vs. Genji", "As Ana, vs. Doomfist"];
// [title, scope, status, games, correct, total, target]
const GOALS = [
  ["Sleep the dive target's first cooldown, not the tank", "Ana", "active", 31, 112, 151, 80],
  ["Path to high ground before each fight", "Support", "active", 18, 61, 94, 75],
  ["Swap song before the engage, not during", "Lucio", "queued", 4, 9, 14, 80],
];
// [me, map (part), ally, enemy] by name; built into real cue rows so the
// table renders them with the same If pictures as a signed-in profile.
const CUES = [
  { scope: ["Ana", null, null, "Winston"], then_text: "hold sleep until he commits bubble when he jumps the backline", missed: 3, late: 2, applied: 2, automatic: 2, state: "learning", automatic_streak: 1, next: "every game" },
  { scope: [null, ["Lijiang Tower", "Night Market"], null, null], then_text: "push past the stall to the left high ground after first pick", missed: 1, late: 1, applied: 2, automatic: 0, state: "learning", automatic_streak: 0, next: "every game" },
  { scope: ["Ana", null, "Reinhardt", null], then_text: "sleep what charges at him before he shatters", missed: 1, late: 2, applied: 3, automatic: 1, state: "learning", automatic_streak: 2, next: "every game" },
  { scope: ["Ana", null, null, "Sojourn"], then_text: "break line of sight before peeking while her rail is charged", missed: 2, late: 1, applied: 5, automatic: 6, state: "learned", automatic_streak: 3, next: "8 Dec" },
];

const face = (ref, name) => {
  const h = ref.heroes.find((x) => x.name === name);
  return h ? heroFace(ref, h.id) : name;
};

function games(ref) {
  return gamesTable(GAMES.map(([day, time, map, mode, heroes, status, [queue, format, stack], grades, lessons]) => ({
    queue, format, stack: { n: stack, label: stackName(stack) },
    modeIcon: modeIcon(ref, ref.modes.find((x) => x.name === mode)?.id),
    played: { day, time },
    map,
    mapImg: mapImage(ref, ref.maps.find((x) => x.name === map)?.id),
    mode,
    heroes: heroes.map(([h, parts, [correct, total, target]]) => ({ face: face(ref, h), parts: parts.map((p) => html` <span class="ptag">${p}</span>`), goal: { correct, total, target } })),
    tags: status === "review" ? [statusTag("to_review", "accent", "to review", { short: "review" })] : [],
    cues: grades ? [...grades].map((g, i) => ({ grade: GRADES[g], text: CUE_TEXT[i % CUE_TEXT.length] })) : null,
    lessons,
  })));
}

function goals(ref) {
  const scope = (name) => {
    const h = ref.heroes.find((x) => x.name === name);
    if (h) return { scope_kind: "hero", scope_ref: h.id };
    const g = ref.groups.find((x) => x.name === name);
    return g ? { scope_kind: "group", scope_ref: g.id } : { scope_kind: "all", scope_ref: null };
  };
  const rows = GOALS.map(([title, name, status, games, correct, total, target_pct]) => ({ title, status, games, correct, total, target_pct, ...scope(name) }));
  return html`<p class="sub">Process goals, counted correct out of total each game.</p>${goalsTable(ref, rows, { link: false })}`;
}

function cues(ref) {
  const hero = (n) => n && ref.heroes.find((x) => x.name === n)?.id;
  const rows = CUES.map(({ scope: [me, map, ally, enemy], ...c }) => {
    const m = map && ref.maps.find((x) => x.name === map[0]);
    const cue = { ...c, me_ref: hero(me), ally_ref: hero(ally), enemy_ref: hero(enemy), map_id: m?.id, part_id: m && ref.parts.find((p) => p.map_id === m.id && p.label === map[1])?.id };
    return { ...cue, if: ifParts(ref, cue) };
  });
  return html`<p class="sub">If-then checks that come up by hero, map and matchup.</p>${cuesTable(rows)}`;
}

export async function example(ctx, tab) {
  const ref = await ctx.ref();
  const tabs = [
    ["games", "Games", 0, "", "86 games · newest first"],
    ["goals", "Goals", 0, "", "2 active · 1 queued"],
    ["cues", "Cues", 0, "", "4 cues · 3 learning · 1 learned"],
  ];
  const body = html`<div class="notice" role="note"><b>Example profile.</b> A made-up player, to show what Overlearn keeps.
  <a href="/login?next=${encodeURIComponent(ctx.url.pathname)}">Log in</a> to see yours, or read <a href="/methods">the method</a>.</div>
${banner(ctx, ACCOUNT, WHO, ["pilot"])}
${tabNav(tabs, tab)}
<section class="psec"><span class="statline">${tabs.find((t) => t[0] === tab)[4]}</span>${{ games, goals, cues }[tab](ref)}</section>`;
  return page(ctx, { title: "Example profile", body, share: { description: "What an Overlearn profile keeps, shown with a made-up player: logged games, the goals they practice, and the if-then cues saved from reviews." } });
}
