// What a signed-out visitor sees at /profile: a made-up player, so the
// page shows what Overlearn keeps without exposing anyone's real data.
// Rows aren't links: there's nothing behind them.
import { html } from "../lib/html.js";
import { gamesTable } from "./games.js";
import { heroFace, mapImage, modeIcon, page, statusTag } from "./layout.js";
import { stackName } from "./log.js";
import { banner } from "./profile.js";
import { planActiveRow } from "./goal-bits.js";
import { calendarHeatmap } from "./calendar-bits.js";
import { CAL_DAYS } from "../data/calendar.js";
import { GOAL_DAYS, GOAL_WINDOW, goalPace } from "../data/progress.js";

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
// The focus goal, drawn by the same planActiveRow as a real profile.
// Rows are one made-up game each, rate climbing from ~62% to ~82%.
const GOAL = { id: "example", title: "Dodge roll towards cover, not to advance", scope_kind: "hero", status: "active", target_pct: 80 };
const RATES = [5, 6, 5, 7, 6, 8, 7, 8, 9, 8, 9, 10, 9, 11, 10, 12, 11, 12, 13, 12];
const DAY = 86400000;

export function focusGoal(ref, ana, rates = RATES) {
  const now = Date.now();
  const rows = rates.map((c, i) => ({ goal_id: "example", hero_id: ana, correct: c, total: 14, played_at: new Date(now - (rates.length - i) * 1.4 * DAY).toISOString() }));
  const goal = { ...GOAL, scope_ref: ana };
  const pace = goalPace(goal, rows, "UTC");
  return planActiveRow(ref, { goal, rows, pace }, { tz: "UTC", rule: { window: GOAL_WINDOW, days: GOAL_DAYS }, focus: true, link: false });
}

// Games per local day over the calendar's window: [logged, reviewed].
function calendar() {
  const now = Date.now();
  const counts = new Map();
  const pattern = [[0, 0], [2, 2], [1, 1], [0, 0], [3, 2], [2, 2], [0, 0], [1, 0], [2, 1]];
  for (let i = 0; i < CAL_DAYS; i++) {
    const [n, rev] = pattern[(i * 5) % pattern.length];
    if (n) counts.set(new Date(now - i * DAY).toISOString().slice(0, 10), { n, rev });
  }
  return calendarHeatmap(counts, { tz: "UTC", nowMs: now });
}

const face = (ref, name) => {
  const h = ref.heroes.find((x) => x.name === name);
  return h ? heroFace(ref, h.id) : name;
};

function games(ref) {
  return gamesTable(GAMES.slice(0, 5).map(([day, time, map, mode, heroes, status, [queue, format, stack], grades, lessons]) => ({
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

// Same layout as a real profile (profile.js overview): banner, Practicing
// now beside the 30-day calendar, then the five latest games.
export async function example(ctx) {
  const ref = await ctx.ref();
  const ana = ref.heroes.find((x) => x.name === "Cassidy")?.id;
  const body = html`<div class="notice" role="note"><b>Example profile.</b> A made-up player, to show what Overlearn keeps.
  <a href="/login?next=${encodeURIComponent(ctx.url.pathname)}">Log in</a> to see yours, or read <a href="/methods">the method</a>.</div>
${banner(ctx, ACCOUNT, WHO, ["pilot"])}
<section class="psec"><div class="panel-h"><h2>Practicing now</h2></div><div class="pn-row"><div class="pn-goal">${focusGoal(ref, ana)}</div>${calendar()}</div></section>
<section class="psec"><div class="panel-h"><h2>Recent games</h2></div>${games(ref)}</section>`;
  return page(ctx, { title: "Example profile", body, share: { description: "What an Overlearn profile keeps, shown with a made-up player: the goal they're practicing now, a calendar of logged and reviewed games, and recent games with the if-then cues graded in review." } });
}
