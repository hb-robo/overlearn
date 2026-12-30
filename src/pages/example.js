// What a signed-out visitor sees at /profile: a made-up player, so the
// page shows what Overlearn keeps without exposing anyone's real data.
// It is the page another player's profile is (players.js), drawn by the
// same banner, followBar and overviewBody, from made-up games shaped like
// what the database returns. Nothing here lays out markup of its own.
import { html, raw } from "../lib/html.js";
import { page } from "./layout.js";
import { banner } from "./profile.js";
import { overviewBody, ownLinksBar } from "./profile-view.js";
import { planActiveRow } from "./goal-bits.js";
import { DEFAULTS } from "../data/stats/profile-summary.js";
import { GOAL_DAYS, GOAL_WINDOW, goalPace } from "../data/stats/progress.js";
import { localDay } from "../lib/time.js";

// The two pictures behind /media/example/avatar and /media/example/namecard.
// Fixed URLs only, so this is not an open proxy.
const EXAMPLE_ART = {
  avatar: "https://d15f34w2p8l1cc.cloudfront.net/overwatch/00881f08632a5e94f2343ad02f35504a90421dc5c9470235ce06065c7d0ce2a7.png",
  namecard: "https://d15f34w2p8l1cc.cloudfront.net/overwatch/04a8f21d5928a8aa0b25b83edd64822aab280383fde0ef380dc033bfa4cf155f.png",
};
export async function exampleMedia(ctx) {
  const src = EXAMPLE_ART[ctx.url.pathname.split("/").pop()];
  let res;
  try {
    res = await (ctx.env.FETCH ?? fetch)(src, { cf: { cacheEverything: true, cacheTtl: 86400 }, signal: AbortSignal.timeout(8000) });
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return new Response("Not found", { status: 404 });
  return new Response(res.body, { headers: { "content-type": type, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } });
}

const WHO = { display_name: "Pachimari", username: "pachimari", twitch: null, banner_goal: "Reach Master on support" };
const ACCOUNT = {
  name: "Pachimari",
  number: "2187",
  // The example player borrows a real public career profile's avatar and
  // namecard (Hayden picked it), served by exampleMedia below.
  art: { avatar: "/media/example/avatar", namecard: "/media/example/namecard" },
  profile: { title: null, avatar: "x", namecard: "x", competitive: { pc: { season: null, tank: { division: "platinum", tier: 2 }, damage: null, support: { division: "diamond", tier: 3 }, open: { division: "diamond", tier: 5 } }, console: null } },
};

// The focus goal, drawn by the same planActiveRow as a real profile.
// Rows are one made-up game each, rate climbing from ~62% to ~82%.
const GOAL = { id: "example", title: "Dodge roll towards cover, not to advance", scope_kind: "hero", status: "live", target_pct: 80 };
const RATES = [5, 6, 5, 7, 6, 8, 7, 8, 9, 8, 9, 10, 9, 11, 10, 12, 11, 12, 13, 12];

export function focusGoal(ref, ana, rates = RATES) {
  const now = Date.now();
  const rows = rates.map((c, i) => ({ goal_id: "example", hero_id: ana, correct: c, total: 14, played_at: new Date(now - (rates.length - i) * 1.4 * DAY).toISOString() }));
  const goal = { ...GOAL, scope_ref: ana };
  const pace = goalPace(goal, rows, "UTC");
  return planActiveRow(ref, { goal, rows, pace }, { tz: "UTC", rule: { window: GOAL_WINDOW, days: GOAL_DAYS }, focus: true, link: false });
}

const DAY = 86400000;
const DEFAULTS_F = { ...DEFAULTS };

// Made-up games, newest first: [days ago, hour, hero, map, mode, queue, group size, reviewed].
const MAPS = { "Circuit Royal": "Escort", "Lijiang Tower": "Control", Midtown: "Hybrid", Suravasa: "Flashpoint", Ilios: "Control", Hollywood: "Hybrid" };
const PLAN = [
  [0, 21, "Cassidy", "Circuit Royal", 1, 2, 0], [0, 20, "Cassidy", "Lijiang Tower", 1, 2, 1], [1, 22, "Ana", "Midtown", 0, 1, 1],
  [2, 21, "Cassidy", "Suravasa", 1, 1, 1], [3, 23, "Cassidy", "Ilios", 1, 3, 1], [4, 20, "Kiriko", "Hollywood", 0, 2, 1],
  [5, 21, "Cassidy", "Circuit Royal", 1, 2, 1], [5, 19, "Cassidy", "Midtown", 1, 2, 0], [7, 22, "Ana", "Lijiang Tower", 1, 1, 1],
  [8, 21, "Cassidy", "Suravasa", 1, 2, 1], [9, 20, "Cassidy", "Hollywood", 1, 1, 1], [11, 22, "Kiriko", "Ilios", 1, 2, 1],
  [12, 21, "Cassidy", "Circuit Royal", 1, 2, 1], [13, 20, "Cassidy", "Midtown", 0, 1, 1], [15, 21, "Cassidy", "Lijiang Tower", 1, 2, 1],
  [16, 22, "Ana", "Suravasa", 1, 1, 1], [18, 21, "Cassidy", "Ilios", 1, 2, 1], [19, 20, "Cassidy", "Hollywood", 1, 3, 1],
  [21, 21, "Cassidy", "Circuit Royal", 1, 2, 1], [22, 22, "Kiriko", "Midtown", 1, 1, 1], [24, 21, "Cassidy", "Suravasa", 1, 2, 1],
  [26, 20, "Cassidy", "Lijiang Tower", 0, 1, 1], [27, 21, "Cassidy", "Ilios", 1, 2, 1], [29, 22, "Ana", "Hollywood", 1, 2, 1],
  [33, 21, "Cassidy", "Circuit Royal", 1, 2, 1], [41, 20, "Cassidy", "Midtown", 1, 1, 1], [55, 21, "Cassidy", "Lijiang Tower", 1, 2, 1],
];
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// What the player wrote in review: a note on the goal, and the cues the
// review made ("new") or sharpened, by index into the last 10 games.
const NOTES = { 0: "Rolled forward twice on the first push", 1: "Three misses were all on Point B", 2: "Held the roll until I saw the flash", 3: "Forgot after the second death", 5: "Better with a teammate close by", 8: "Rolls toward high ground worked" };
const LESSONS = { 0: ["new", "Tracer", "flashbang to prevent her from blinking away"], 1: ["sharpen", "Winston", "don't take Silver Bullet perk"], 3: ["new", "Genji", "save the flashbang for his dash"] };

// The same shapes data/stats/profile-summary.js and data/stats/calendar.js return.
function exampleData(ref, nowMs) {
  const id = (list, name) => list.find((x) => x.name === name)?.id;
  const fmt5 = ref.formats.find((x) => x.slug.startsWith("5v5"))?.id ?? null;
  const games = PLAN.map(([ago, hour, hero, map, comp, stack, rev], i) => {
    const d = new Date(nowMs - ago * DAY); d.setUTCHours(hour, (i * 7) % 60, 0, 0);
    return { id: `ex${i}`, played_at: d.toISOString(), hero, heroId: id(ref.heroes, hero), map_id: id(ref.maps, map), mode_id: id(ref.modes, MAPS[map]), competitive: comp, format_id: fmt5, stack_size: stack, rev };
  }).filter((g) => g.played_at <= new Date(nowMs).toISOString());
  const comp = games.filter((g) => g.competitive);
  const counts = new Map();
  for (const g of comp) { const k = localDay(g.played_at, "UTC"); const c = counts.get(k) ?? { n: 0, rev: 0 }; c.n++; c.rev += g.rev; counts.set(k, c); }
  const today = localDay(new Date(nowMs).toISOString(), "UTC");
  const dayMs = (d) => Date.parse(`${d}T12:00:00Z`);
  const row = (key, label, back) => {
    const from = localDay(new Date(nowMs - (back - 1) * DAY).toISOString(), "UTC");
    const per = [...counts].filter(([d]) => d >= from).map(([, c]) => c.n);
    const days = Math.max(1, Math.round((dayMs(today) - dayMs(from)) / DAY) + 1);
    return { key, label, days: per.length, pct: Math.round((100 * per.length) / days), games: per.reduce((a, b) => a + b, 0), median: median(per), perWeek: Math.round((10 * per.length) / (days / 7)) / 10 };
  };
  const first = Math.max(...comp.map((g) => Math.round((nowMs - Date.parse(g.played_at)) / DAY))) + 1;
  const ranges = [["7", "Last 7 days", 7], ["14", "Last 14 days", 14], ["30", "Last 30 days", 30], ["90", "Last 90 days", 90], ["all", "Since start", first]].map(([k, l, n]) => row(k, l, n));
  const g30 = comp.filter((g) => nowMs - Date.parse(g.played_at) < 30 * DAY);
  const byHero = new Map(); const byRole = new Map();
  for (const g of g30) { const r = ref.roleOf.get(g.heroId) ?? "Other"; byHero.set(g.heroId, (byHero.get(g.heroId) ?? 0) + 1); byRole.set(r, (byRole.get(r) ?? 0) + 1); }
  const heroes = [...byHero].map(([hid, n]) => { const r = ref.roleOf.get(hid) ?? "Other"; return { id: hid, n, role: r, inRole: Math.round((100 * n) / byRole.get(r)), all: Math.round((100 * n) / g30.length) }; }).sort((a, b) => b.n - a.n);
  const pct = (n, of) => (of ? Math.round((100 * n) / of) : 0);
  const roles = ["Damage", "Support", "Tank"].map((name) => ({ name, n: byRole.get(name) ?? 0, pct: pct(byRole.get(name) ?? 0, g30.length) }));
  const solo = g30.filter((g) => g.stack_size === 1).length;
  const group = [["Solo", solo], ["Stacked", g30.length - solo]].map(([name, n]) => ({ name, n, pct: pct(n, g30.length) }));
  const all30 = games.filter((g) => nowMs - Date.parse(g.played_at) < 30 * DAY);
  const qp = all30.filter((g) => !g.competitive).length;
  const modes = [["Comp 5v5", all30.length - qp], ["Comp 6v6", 0], ["Quick Play", qp]].map(([name, n]) => ({ name, n, pct: pct(n, all30.length) }));
  const last = comp.slice(0, 10).map((g, i) => ({
    ...g,
    legacy_note: null,
    lessons: LESSONS[i] ? [{ kind: LESSONS[i][0], cue_id: `ex${i}`, if_text: null, then_text: LESSONS[i][2], scope: { me: [g.heroId], enemy: [id(ref.heroes, LESSONS[i][1])] } }] : [],
    heroes: [g.hero === "Cassidy" ? { hero_id: g.heroId, goal_title: GOAL.title, target_pct: GOAL.target_pct, correct: RATES[RATES.length - 1 - i] ?? 11, total: 14, note: NOTES[i] ?? null } : { hero_id: g.heroId }],
  }));
  return { counts, ranges, last30: { games: g30.length, roles, heroes, group }, modes, last };
}

// Same page as another player's profile: banner, Follow bar, Practicing
// now with its Summary and calendar, then the last 10 games.
export async function example(ctx) {
  const ref = await ctx.ref();
  const nowMs = Date.now();
  const cass = ref.heroes.find((x) => x.name === "Cassidy")?.id;
  const data = exampleData(ref, nowMs);
  const login = `/login?next=${encodeURIComponent(ctx.url.pathname)}`;
  // The rows' game and cue links have nothing behind them: send them to log in.
  const fix = (m) => raw(String(m).replace(/ href="\/(games|cues)\/[^"]*"/g, ` href="${login}"`));
  const body = html`<div class="notice" role="note"><b>Example profile.</b> A made-up player, to show what Overlearn keeps.
  <a href="/login?next=${encodeURIComponent(ctx.url.pathname)}">Log in</a> to see yours, or read <a href="/methods">the method</a>.</div>
${banner(ctx, ACCOUNT, WHO, ["pilot"], ownLinksBar({ base: ctx.url.pathname, fc: { followers: 12, following: 8 }, withCheckins: true, hasCoaching: false, demo: true }))}
${overviewBody({ ref, base: ctx.url.pathname, mine: true, tz: "UTC", f: DEFAULTS_F, range: null, nowRow: focusGoal(ref, cass), ...data, allGames: login, planHref: login, fix, nowMs })}`;
  return page(ctx, { title: "Example profile", body, share: { description: "What an Overlearn profile keeps, shown with a made-up player: the goal they're practicing now, a summary and calendar of recent play, and the last 10 games with the goal worked on." } });
}
