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

test("time to automatic groups learned cues by their most specific slot", () => {
  const cues = [
    { id: "a", state: "learned", created_at: day(1), enemy_ref: "x", me_ref: "y" },
    { id: "b", state: "learned", created_at: day(1), me_ref: "y" },
    { id: "c", state: "learning", created_at: day(1) },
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

test("progress tab: signed in shows growth sections; signed out goes to the example", async () => {
  const db = migratedDb();
  const uid = "01JZERO0000000000000000000";
  db.prepare("INSERT INTO users (id, email, display_name, tz, track_results, setup_at, start_seen_at, results_asked_at, log_hints_left, first_loop_at) VALUES (?, 'z@example.com', 'Zero', ?, 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 0, '2026-01-01T00:00:00Z')").run(uid, TZ);
  const game = db.prepare("SELECT id FROM games WHERE slug = 'ow2'").get().id;
  const map = db.prepare("SELECT id, mode_id FROM maps WHERE slug = 'busan'").get();
  const ana = db.prepare("SELECT id FROM heroes WHERE slug = 'ana'").get().id;
  db.prepare("INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct) VALUES ('01JGOAL0000000000000000000', ?, ?, 'hero', ?, 'Sleep the dive', 80)").run(uid, game, ana);
  db.prepare("INSERT INTO cues (id, user_id, game_id, if_text, then_text, me_ref) VALUES ('01JCUE00000000000000000000', ?, ?, 'As Ana', 'hold sleep for the diver', ?)").run(uid, game, ana);
  for (let i = 1; i <= 8; i++) {
    const id = `01JMATCH00000000000000000${i}`;
    db.prepare("INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id, reviewed_at, result) VALUES (?, ?, ?, ?, ?, ?, ?, 'win')").run(id, uid, game, day(i), map.id, map.mode_id, day(i, 22));
    db.prepare("INSERT INTO match_heroes (id, match_id, hero_id, goal_id) VALUES (?, ?, ?, '01JGOAL0000000000000000000')").run(`MH${i}`, id, ana);
    db.prepare("INSERT INTO goal_results (id, match_hero_id, goal_id, correct, total) VALUES (?, ?, '01JGOAL0000000000000000000', ?, 10)").run(`R${i}`, `MH${i}`, 4 + Math.floor(i / 2));
    db.prepare("INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES (?, '01JCUE00000000000000000000', ?, ?, ?)").run(`CG${i}`, id, i > 4 ? "automatic" : "late", day(i, 22));
  }
  const env = { DB: d1(db) };
  const get = (path, cookie = "") => worker.fetch(new Request("https://overlearn.test" + path, { headers: { cookie }, redirect: "manual" }), env);
  const out = await get("/progress");
  assert.equal(out.status, 303);
  const cookie = (await startSession(env, uid)).split(";")[0];
  const res = await get("/progress", cookie);
  assert.equal(res.status, 200);
  const text = await res.text();
  for (const part of ["Cue grades over time", "Cues to look at", "Where cues slip", "By game of the sitting", "Time to automatic", "active goals completed", "Review habit", "Last 20 games"]) assert.ok(text.includes(part), part);
  // Per-cue and per-goal lists live on the Cues and Goals tabs, not here.
  assert.doesNotMatch(text, /class="ladder"|pace-table|Sleep the dive/);
  // Ground rules: no results, no mood here.
  assert.doesNotMatch(text, /\bwin\b|\bloss\b|Coming in|mood/i);
  assert.match(text, /<h1>Progress<\/h1>/, "its own page, not a profile tab"); assert.doesNotMatch(text, /class="ptabs"|class="ident"/);
  assert.equal((await get("/progress?p=all", cookie)).status, 200);
  // Narrowed to a hero or group: the picker keeps the choice, links keep it too.
  const support = db.prepare("SELECT id FROM hero_groups WHERE kind = 'role' AND name = 'Support'").get().id;
  const narrowed = await (await get(`/progress?h=${support}`, cookie)).text();
  assert.match(narrowed, new RegExp(`value="${support}" selected`));
  assert.match(narrowed, /8 games on Support/);
  assert.match(narrowed, new RegExp(`href="/progress\\?p=all&amp;h=${support}"`));
  const tank = await (await get(`/progress?h=${db.prepare("SELECT id FROM heroes WHERE slug = 'reinhardt'").get().id}`, cookie)).text();
  assert.match(tank, /0 games on Reinhardt/);
  assert.match(tank, /none with counts on Reinhardt/);
});

const G = (cue_id, grade, d, match_id = `m${d}`) => ({ cue_id, grade, played_at: day(d), graded_at: day(d), match_id });

test("cues to look at: slipped (with a recent patch), stuck, and rarely comes up from Didn't come up answers", () => {
  const cues = [
    { id: "slip", state: "learning", created_at: day(1) },
    { id: "stuck", state: "learning", created_at: day(1) },
    { id: "rare", state: "learning", created_at: day(1) },
    { id: "fine", state: "learning", created_at: day(1) },
    { id: "few", state: "learning", created_at: day(1) },
    { id: "done", state: "learned", created_at: day(1) },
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
