// The Progress tab: the math in src/data/progress.js on plain arrays, then
// the page end to end against migrated SQLite.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { startSession } from "../src/lib/auth.js";
import { cueFlags, cueLadder, goalPace, gradeMix, learnedAt, rankSeries, reviewHabit, sessionCurve, slipContexts, timeToAutomatic } from "../src/data/progress.js";
import ow2 from "../src/games/ow2.js";
import { d1, migratedDb } from "./helpers/d1.js";

const TZ = "America/New_York";
const day = (d, h = 20) => `2026-11-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00Z`;
const goal = { id: "G", target_pct: 80 };
const rows = (pcts, days) => pcts.map((p, i) => ({ correct: p, total: 100, played_at: day(days ? days[i] : i + 1) }));

test("goal pace: few games, completed, needs play days, on pace, flat", () => {
  assert.equal(goalPace(goal, rows([90, 90, 90]), TZ).state, "few");
  const done = goalPace(goal, rows(Array(10).fill(85)), TZ);
  assert.equal(done.state, "complete");
  // Ten games at target, all on two days: not completed yet.
  const twoDays = goalPace(goal, rows(Array(10).fill(85), [1, 1, 1, 1, 1, 2, 2, 2, 2, 2]), TZ);
  assert.equal(twoDays.state, "days");
  assert.equal(twoDays.need, 1);
  // Rising steadily toward the target: an estimate in games.
  const rising = goalPace(goal, rows([40, 45, 50, 55, 60, 62, 65, 68, 70, 72]), TZ);
  assert.equal(rising.state, "pace");
  assert.ok(rising.eta >= 1 && rising.eta <= 40, `eta ${rising.eta}`);
  const falling = goalPace(goal, rows([70, 68, 66, 64, 62, 60]), TZ);
  assert.equal(falling.state, "flat");
  assert.ok(falling.slope < 0);
});

test("learnedAt follows the scheduler: Automatic on 3 days, lapses on Missed", () => {
  const g = (grade, d) => ({ grade, graded_at: day(d), played_at: day(d) });
  assert.equal(learnedAt([g("automatic", 1), g("automatic", 2), g("automatic", 3)]), day(3));
  assert.equal(learnedAt([g("automatic", 1), g("automatic", 2), g("automatic", 3), g("missed", 4)]), null);
  assert.equal(learnedAt([g("automatic", 1), g("automatic", 1), g("automatic", 2)]), null);
});

test("grade mix groups games in order and leaves out Didn't come up", () => {
  const grades = [];
  for (let i = 1; i <= 20; i++) grades.push({ cue_id: "c", match_id: `m${i}`, grade: i > 10 ? "automatic" : "missed", played_at: day(i) }, { cue_id: "d", match_id: `m${i}`, grade: "not_seen", played_at: day(i) });
  const mix = gradeMix(grades, "", 4);
  assert.equal(mix.games, 20);
  assert.equal(mix.groups.length, 4);
  assert.deepEqual(mix.groups.map((b) => [b.missed, b.automatic, b.n]), [[5, 0, 5], [5, 0, 5], [0, 5, 5], [0, 5, 5]]);
});

const none = { me: [], ally: [], enemy: [], map: [] };

test("time to automatic groups learned cues by their most specific slot", () => {
  const cues = [
    { id: "a", state: "learned", created_at: day(1), scope: { ...none, me: ["y"], enemy: ["x"] } },
    { id: "b", state: "learned", created_at: day(1), scope: { ...none, me: ["y"] } },
    { id: "c", state: "learning", created_at: day(1), scope: none },
  ];
  const grades = ["a", "b"].flatMap((id) => [2, 4, 6].map((d) => ({ cue_id: id, grade: "automatic", graded_at: day(d), played_at: day(d), match_id: `${id}${d}` })));
  const t = timeToAutomatic(cueLadder(cues, grades));
  assert.equal(t.learned, 2);
  assert.deepEqual(t.rows.map((r) => [r.kind, r.games, r.days]), [["me", 3, 5], ["enemy", 3, 5]]);
});

test("review habit: in time before a wipe, undecided games left out", () => {
  const ms = [
    { played_at: day(1), reviewed_at: day(2) }, // before the wipe
    { played_at: day(1), reviewed_at: day(9) }, // after it
    { played_at: day(1), reviewed_at: null }, // wiped, never reviewed
    { played_at: day(8), reviewed_at: null }, // still live: undecided
  ];
  const h = reviewHabit(ms, (m) => (m.played_at < day(5) ? { state: "wiped", at: day(5) } : { state: "live", at: null }));
  assert.deepEqual([h.reviewed, h.inTime, h.decided], [2, 1, 3]);
});

test("rank series: one per queue, ordered by tier and division, starting point carried in", () => {
  const snaps = [
    { queue: "support", rank_tier: "gold", rank_division: 1, taken_at: day(1) },
    { queue: "support", rank_tier: "platinum", rank_division: 5, taken_at: day(10) },
    { queue: "support", rank_tier: "platinum", rank_division: 3, taken_at: day(20) },
    { queue: "tank", rank_tier: "gold", rank_division: 2, taken_at: day(20) },
  ];
  const s = rankSeries(snaps, ow2.ranks, day(5));
  assert.equal(s.length, 1); // tank has one point
  assert.deepEqual(s[0].points.map((p) => p.v), [14, 15, 17]);
  assert.equal(s[0].points[0].at, day(5));
});

test("the Progress page is gone: old URLs land on Games", async () => {
  const db = migratedDb();
  const uid = "01JZERO0000000000000000000";
  db.prepare("INSERT INTO users (id, email, display_name, tz, setup_at, start_seen_at, results_asked_at, log_hints_left, first_loop_at) VALUES (?, 'z@example.com', 'Zero', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 0, '2026-01-01T00:00:00Z')").run(uid, TZ);
  const env = { DB: d1(db) };
  const cookie = (await startSession(env, uid)).split(";")[0];
  for (const path of ["/progress", "/profile/progress"]) {
    const res = await worker.fetch(new Request("https://overlearn.test" + path, { headers: { cookie }, redirect: "manual" }), env);
    assert.equal(res.headers.get("location"), "/games", path);
  }
});

const G = (cue_id, grade, d, match_id = `m${d}`) => ({ cue_id, grade, played_at: day(d), graded_at: day(d), match_id });

test("cues to look at: slipped (with a recent patch), stuck, and rarely comes up from Didn't come up answers", () => {
  const cues = [
    { id: "slip", state: "learning", created_at: day(1), scope: none },
    { id: "stuck", state: "learning", created_at: day(1), scope: none },
    { id: "rare", state: "learning", created_at: day(1), scope: none },
    { id: "fine", state: "learning", created_at: day(1), scope: none },
    { id: "few", state: "learning", created_at: day(1), scope: none },
    { id: "done", state: "learned", created_at: day(1), scope: none },
  ];
  const grades = [
    G("slip", "automatic", 2), G("slip", "automatic", 3), G("slip", "automatic", 4), G("slip", "missed", 20),
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((d) => G("stuck", d % 2 ? "late" : "applied", d)),
    // Its If happened in 13 games, the Then in 1 of them.
    G("rare", "applied", 2), ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((d) => G("rare", "not_seen", d)),
    // Its If happened only twice: games where it wasn't asked never count.
    G("few", "not_seen", 2), G("few", "not_seen", 3),
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((d) => G("fine", d === 10 ? "automatic" : "applied", d)),
    ...[2, 3, 4].map((d) => G("done", "automatic", d)),
  ];
  const flags = cueFlags(cueLadder(cues, grades), grades, { since: day(1), patches: [{ released_at: day(18) }] });
  assert.deepEqual(flags.map((f) => [f.kind, f.row.cue.id]), [["slipped", "slip"], ["stuck", "stuck"], ["rare", "rare"]]);
  assert.deepEqual([flags[2].didnt, flags[2].asked], [12, 13]);
  assert.equal(flags[0].learnedAt, day(4));
  assert.equal(flags[0].patch.released_at, day(18));
  assert.equal(flags[1].seen, 10);
  // A slip before the period isn't news.
  assert.ok(!cueFlags(cueLadder(cues, grades), grades, { since: day(21) }).some((f) => f.kind === "slipped"));
});

test("where cues slip: Missed + Late share by map, enemy and own hero, 5+ games only", () => {
  const matches = Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, played_at: day(i + 1), map_id: i < 6 ? "busan" : "ilios" }));
  const grades = matches.map((m, i) => G("c", i < 6 ? (i % 2 ? "missed" : "late") : "automatic", i + 1, m.id));
  const enemiesOf = new Map(matches.map((m, i) => [m.id, i < 5 ? ["tracer"] : ["winston"]]));
  const heroesOf = new Map(matches.map((m) => [m.id, ["ana"]]));
  const s = slipContexts(grades, matches, { heroesOf, enemiesOf });
  assert.deepEqual(s.map.map((r) => [r.ref, r.slip]), [["busan", 1]]); // Ilios has 4 games
  assert.deepEqual(s.vs.map((r) => [r.ref, r.games]), [["tracer", 5], ["winston", 5]]);
  assert.equal(s.vs[1].slip, 0.2);
  assert.equal(s.overall, 0.6);
});

test("game of the sitting: games within 90 min chain, 5th and later pooled", () => {
  const at = (d, h, m = 0) => `2026-11-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;
  const times = [at(1, 18), at(1, 19), at(1, 20, 20), at(1, 23), at(2, 18), at(2, 19), at(2, 20), at(2, 21), at(2, 22), at(2, 23)];
  const matches = times.map((t, i) => ({ id: `m${i}`, played_at: t }));
  const grades = matches.map((m, i) => ({ cue_id: "c", match_id: m.id, grade: i === 0 ? "automatic" : "missed", played_at: m.played_at }));
  const results = [{ goal_id: "g", match_id: "m0", correct: 8, total: 10 }, { goal_id: "g", match_id: "m1", correct: 5, total: 10 }];
  const rows = sessionCurve(matches, grades, results, [{ id: "g", target_pct: 80 }]);
  assert.deepEqual(rows.map((r) => r.games), [3, 2, 2, 1, 2]); // day 1: 1,2,3 then a new sitting; day 2: 1..6
  assert.equal(rows[0].good, 1 / 3);
  assert.deepEqual([rows[0].atTarget, rows[0].goalGames, rows[1].atTarget], [1, 1, 0]);
});

test("analysis: conditions per role bucket by sitting, time, mode and group", async () => {
  const { conditionsForRole, conditionsOf, sittingPlaces } = await import("../src/data/analysis.js");
  const mk = (id, h, extra = {}) => ({ id, played_at: day(1, h), competitive: 1, stack_size: 1, ...extra });
  const matches = [mk("a", 20), mk("b", 21, { stack_size: 3 }), mk("c", 23, { competitive: 0 }), mk("d", 2)];
  const place = sittingPlaces(matches);
  assert.deepEqual(["d", "a", "b", "c"].map((id) => place.get(id)), [1, 1, 2, 1]);
  assert.equal(conditionsOf(matches[1], 2, "UTC").group, "stack");
  assert.equal(conditionsOf(matches[2], 3, "UTC").mode, "qp");
  const data = {
    matches,
    heroes: matches.map((m) => ({ match_id: m.id, hero_id: m.id === "d" ? "h2" : "h1" })),
    grades: [{ match_id: "a", grade: "automatic" }, { match_id: "b", grade: "missed" }, { match_id: "d", grade: "applied" }],
    goals: [{ id: "G", target_pct: 80 }],
    results: [{ goal_id: "G", match_id: "a", hero_id: "h1", correct: 9, total: 10 }, { goal_id: "G", match_id: "b", hero_id: "h1", correct: 2, total: 10 }],
  };
  const roleOf = new Map([["h1", "Tank"], ["h2", "Support"]]);
  const tank = conditionsForRole(data, roleOf, "Tank", "UTC");
  assert.equal(tank.games, 3);
  const sit = tank.conditions.find((c) => c.key === "sitting").rows;
  assert.equal(sit[0].games, 2);
  assert.equal(sit[0].good, 1);
  assert.equal(sit[1].good, 0);
  assert.equal(sit[0].atTarget, 1);
  assert.equal(sit[1].atTarget, 0);
  // The support game never counts toward Tank.
  assert.equal(conditionsForRole(data, roleOf, "Support", "UTC").games, 1);
});

test("Analysis lives on History (/games?view=analysis); /analysis redirects there", async () => {
  const db = migratedDb();
  const uid = "01JZERO0000000000000000000";
  db.prepare("INSERT INTO users (id, email, display_name, tz, setup_at, start_seen_at, results_asked_at, log_hints_left, first_loop_at) VALUES (?, 'z@example.com', 'Zero', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 0, '2026-01-01T00:00:00Z')").run(uid, TZ);
  const env = { DB: d1(db) };
  const cookie = (await startSession(env, uid)).split(";")[0];
  const get = (path) => worker.fetch(new Request("https://overlearn.test" + path, { headers: { cookie }, redirect: "manual" }), env);
  const old = await get("/analysis?role=Tank");
  assert.equal(old.status, 303);
  assert.equal(old.headers.get("location"), "/games?view=analysis&role=Tank");
  const res = await get("/games?view=analysis");
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.match(text, /<h1>History<\/h1>/);
  assert.match(text, /href="\/games\?view=analysis"/);
  assert.doesNotMatch(text, /href="\/analysis"/);
});

test("analysis banner: biggest gap first, ties named, equalish categories left out", async () => {
  const { bestConditions } = await import("../src/data/analysis.js");
  const row = (key, games, good) => ({ key, games, good, goalRate: null });
  const cat = (key, rows) => ({ key, rows });
  const c = [
    cat("sitting", [row("1", 20, 0.82), row("2", 16, 0.79), row("3", 12, 0.49)]),
    cat("time", [row("evening", 30, 0.7), row("night", 18, 0.52)]),
    cat("mode", [row("comp", 30, 0.7), row("qp", 18, 0.68)]),
    cat("group", [row("solo", 40, 0.7), row("stack", 3, 0.1)]), // stacked has under 5 games: ignored
  ];
  assert.equal(bestConditions(c, "Support").text, "Best conditions for Support: 1st or 2nd game of a sitting, in the evening.");
  assert.equal(bestConditions([c[2], c[3]], "Support"), null);
});

test("pace note states the rule, never a forecast of when a goal finishes", async () => {
  const { paceNote } = await import("../src/pages/goal-bits.js");
  const rule = { window: 10, days: 3 };
  const g = { id: "g" };
  for (const p of [
    { state: "pace", rate: 60, target: 80, eta: 4, games: 12 },
    { state: "pace", rate: 85, target: 80, eta: 2, games: 8 },
    { state: "flat", slope: 0.2, games: 12 },
    { state: "days", need: 1, moreGames: 0 },
  ]) assert.doesNotMatch(String(paceNote(g, p, rule)), /current rate|on pace|estimate|About \d+ more/i);
});
