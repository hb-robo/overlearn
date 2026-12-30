// The Worker end to end against migrated SQLite: login, browse, log a game,
// review it, check-ins, and the access rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { startSession } from "../src/lib/auth.js";
import { esc, html } from "../src/lib/html.js";
import { fromLocalInput, toLocalInput } from "../src/lib/time.js";
import { replayGoalChecks, replaySchedule } from "../src/data/practice/schedule.js";
import { syncHeroKits } from "../src/data/ow/overfast/sync-hero-kits.ts";
import { seasonStmts } from "../src/data/ow/patches.ts";
import { saveEmblems } from "../src/data/ow/rank-records.ts";
import { d1, migratedDb, onboard } from "./helpers/d1.js";
import { curatedGroupId, heroId, mapId, roleGroupId } from "../scripts/lib/ref.mjs";

// The starter goals live in the database, owned by a system account (migration 0090).
const STARTER = "0000000000000000000STARTER";
const starterId = (db, title) => db.prepare("SELECT id FROM goals WHERE user_id = ? AND title = ?").get(STARTER, title).id;

// A focus count for a hero row, the way a review saves it.
const addCount = (db, id, mh, goal, correct, total) =>
  db.prepare("INSERT INTO goal_counts (id, match_id, pick_id, goal_id, kind, correct, total) SELECT ?, match_id, id, ?, 'focus', ?, ? FROM match_picks WHERE id = ?").run(id, goal, correct, total, mh);


const ORIGIN = "https://overlearn.test";

// The migrations seed real Overwatch patches, including an expected one,
// so what counts as wiped moves with the clock. Tests that care start from
// an empty patch list.
function clearPatches(db) {
  db.prepare("UPDATE ow_matches SET patch_id = NULL").run();
  db.prepare("DELETE FROM ow_game_patches").run();
}
// A cue's picks, read back from item_scope as { me: [...], enemy: [...] }.
function scopeOfCue(db, id) {
  const out = { me: [], ally: [], enemy: [], map: [] };
  for (const r of db.prepare("SELECT slot, ref_id FROM item_scope WHERE cue_id = ? ORDER BY position").all(id)) out[r.slot].push(r.ref_id);
  return out;
}
function putScope(db, cueId, slot, ...refs) {
  const kinds = [["entity_id", "entities"], ["group_id", "entity_groups"]];
  refs.forEach((ref, i) =>
    db
      .prepare(`INSERT INTO item_scope (cue_id, slot, position, ${kinds.map(([c]) => c).join(", ")}) SELECT ?, ?, ?, ${kinds.map(([, t]) => `(SELECT id FROM ${t} WHERE id = ?)`).join(", ")}`)
      .run(cueId, slot, i, ...kinds.map(() => ref)),
  );
}
function setup(extraEnv = {}) {
  const db = migratedDb();
  db.prepare("INSERT INTO users (id, email, display_name, tz, is_admin, setup_at) VALUES (?, ?, ?, ?, 1, '2026-01-01T00:00:00Z')").run(
    "01JZERO0000000000000000000", "zero@example.com", "Zero", "America/New_York",
  );
  onboard(db, "01JZERO0000000000000000000");
  const env = { DB: d1(db), ...extraEnv };
  let cookie = "";
  const signIn = async (id) => (cookie = (await startSession(env, id)).split(";")[0]);
  async function req(path, { method = "GET", form, origin = ORIGIN, exec, raw = false } = {}) {
    const headers = { cookie };
    let body;
    if (form) {
      body = new URLSearchParams(form);
      headers["content-type"] = "application/x-www-form-urlencoded";
    }
    if (method === "POST" && origin) headers.origin = origin;
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers, body, redirect: "manual" }), env, exec);
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    // Signed in, /profile/... forwards to where each page lives now; most tests want the page.
    if (!raw && method === "GET" && path.startsWith("/profile") && res.status === 303 && /^\/(u\/|games|plan|progress)/.test(res.headers.get("location"))) {
      return req(res.headers.get("location"), { exec });
    }
    return { status: res.status, location: res.headers.get("location"), text: await res.text(), setCookie: set, headers: res.headers };
  }
  return { db, env, req, signIn };
}

async function signedIn(extra) {
  const s = setup(extra);
  await s.signIn("01JZERO0000000000000000000");
  return s;
}

test("html escapes interpolations but not nested templates", () => {
  assert.equal(esc(`<a href="x">'&`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
  assert.equal(String(html`<p>${"<b>"}${html`<i>ok</i>`}${null}${["a", "<"]}</p>`), "<p>&lt;b&gt;<i>ok</i>a&lt;</p>");
});

test("datetime-local round-trips through a zone, across DST", () => {
  assert.equal(fromLocalInput("2026-07-01T20:30", "America/New_York"), "2026-07-02T00:30:00Z");
  assert.equal(fromLocalInput("2026-12-01T20:30", "America/New_York"), "2026-12-02T01:30:00Z");
  assert.equal(toLocalInput("2026-12-02T01:30:00Z", "America/New_York"), "2026-12-01T20:30");
});

test("schedule interval is capped, and a bad timestamp can't throw", () => {
  const day = (n) => new Date(Date.UTC(2026, 0, 1) + n * 86400000).toISOString();
  for (const grade of ["applied", "automatic"]) {
    const s = replaySchedule(Array.from({ length: 40 }, (_, n) => ({ grade, graded_at: day(n) })));
    assert.equal(s.interval_days, 365);
    assert.match(s.due_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  }
  assert.equal(replaySchedule([{ grade: "applied", graded_at: "not a date" }]).due_at, null);
  const c = replayGoalChecks("2026-01-01T00:00:00Z", Array.from({ length: 40 }, (_, n) => ({ played_at: day(n + 1), correct: 10, total: 10 })), 70);
  assert.equal(c.interval_days, 365);
  assert.ok(c.due_at);
});

test("schedule replays grades per the data plan", () => {
  const d = (day) => `2026-12-0${day}T20:00:00Z`;
  assert.equal(replaySchedule([]).state, "learning");
  const learned = replaySchedule([1, 2, 3].map((n) => ({ grade: "automatic", graded_at: d(n) })));
  assert.equal(learned.state, "learned");
  assert.equal(learned.automatic_streak, 3);
  const sameDay = replaySchedule([{ grade: "automatic", graded_at: d(1) }, { grade: "automatic", graded_at: "2026-12-01T21:00:00Z" }]);
  assert.equal(sameDay.automatic_streak, 1);
  const back = replaySchedule([1, 2, 3].map((n) => ({ grade: "automatic", graded_at: d(n) })).concat({ grade: "missed", graded_at: d(4) }));
  assert.equal(back.state, "learning");
  assert.equal(back.interval_days, 1);
  assert.equal(back.ease, 2.75); // 2.5 + 3 * 0.15 - 0.2
  const unseen = replaySchedule([{ grade: "not_seen", graded_at: d(1) }]);
  assert.equal(unseen.due_at, null);
});

test("signed out: pages redirect to login, posts are refused", async () => {
  const { req } = setup();
  const r = await req("/log");
  assert.equal(r.status, 303);
  assert.equal(r.location, "/login?next=%2Flog");
  assert.equal((await req("/goals/new", { method: "POST", form: { title: "x" } })).status, 401);
  assert.equal((await req("/login")).status, 200);
});

test("an existing account signs in by email code; the old password page is gone", async () => {
  const box = mailbox();
  const { req, db } = setup({ ...box, APP_ORIGIN: ORIGIN });
  assert.equal((await req("/login/password")).status, 404);
  assert.equal((await req("/login/password", { method: "POST", form: { password: "x" } })).status, 404);
  assert.doesNotMatch((await req("/login")).text, /login\/password/);
  let r = await req("/login", { method: "POST", form: { email: "Zero@Example.com", next: "//evil.example" } });
  const id = r.location.match(/c=(\w+)/)[1];
  r = await req("/login/code", { method: "POST", form: { c: id, code: codeIn(box.sent[0]), next: "//evil.example" } });
  assert.equal(r.status, 303);
  assert.equal(r.location, "/");
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM users WHERE id <> '0000000000000000000STARTER'`).get().n, 1, "no second account");
  assert.match(r.setCookie, /^__Host-overlearn-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax/);
  // Only the hash of the token is stored.
  const row = db.prepare("SELECT token_hash FROM sessions").get();
  assert.notEqual(row.token_hash, r.setCookie.split(";")[0].split("=")[1]);
  assert.equal((await req("/profile")).status, 200);
  await req("/logout", { method: "POST" });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 0);
  assert.match((await req("/profile")).text, /Example profile/, "signed out again");
});

test("cross-site posts are refused even when signed in", async () => {
  const { req } = await signedIn();
  assert.equal((await req("/goals/new", { method: "POST", form: { title: "x" }, origin: "https://evil.example" })).status, 403);
  assert.equal((await req("/goals/new", { method: "POST", form: { title: "x" }, origin: null })).status, 403);
});

test("signed out: /profile is a made-up example; the owner's data needs a login", async () => {
  const { req, db } = await signedIn();
  const r0 = await req("/goals/new", { method: "POST", form: { title: "Owner secret goal", scope: "", target_pct: "80", status: "active" } });
  const goalId = r0.location.split("/").pop();
  db.prepare("UPDATE users SET banner_goal = 'Owner banner', username = 'owner' WHERE id <> '0000000000000000000STARTER'").run();
  await req("/logout", { method: "POST" });
  for (const path of ["/profile"]) {
    const r = await req(path);
    assert.equal(r.status, 200, path);
    assert.match(r.text, /Example profile/);
    assert.match(r.text, /<h1>Pachimari<span class="tagno">#2187/);
    assert.doesNotMatch(r.text, /Owner secret goal|Owner banner|@owner|Quick log|href="\/(games|goals|cues)\//);
  }
  assert.match((await req("/profile")).text, /Dodge roll towards cover, not to advance/);
  assert.equal((await req("/profile/goals")).location, "/profile", "the example is one page now");
  assert.equal((await req("/profile/checkins")).location, "/login?next=%2Fprofile%2Fcheckins");
  assert.equal((await req("/games")).location, "/profile");
  assert.equal((await req(`/goals/${goalId}`)).status, 303, "real pages need a login");
  assert.match((await req("/")).text, /href="\/profile"[^>]*>Profile</, "Profile is in the header signed out");
});

async function makeGoalAndCue(req) {
  let r = await req("/goals/new", { method: "POST", form: { title: "Path to high ground", scope: "", target_pct: "80", status: "active" } });
  assert.equal(r.status, 303, r.text);
  const goalId = r.location.split("/").pop();
  r = await req("/cues/new", {
    method: "POST",
    form: { then_text: "Wait it out", me_ref: heroId("Wuyang"), enemy_ref: heroId("Orisa"), map_id: "", ally_ref: "", part_id: "", state: "learning" },
  });
  assert.equal(r.status, 303, r.text);
  return { goalId, cueId: r.location.split("/").pop() };
}

// The quick log, as the browser sends it with JS off: shorthand names.
const logForm = (extra = {}) => ({
  queue: "competitive", format_id: "", map: "bus", hero: "wu", allies: "zar", enemies: "ori, kiri",
  played_at: "2026-12-03T21:15", result: "win", ...extra,
});

test("shorthand resolves heroes and maps", async () => {
  const { matchNames } = await import("../src/lib/match.js");
  const maps = [{ name: "King's Row", tag: "Hybrid", aliases: ["kr", "kings"] }, { name: "Kanezaka", tag: "", aliases: [] }];
  assert.equal(matchNames("kr", maps)[0].name, "King's Row");
  assert.equal(matchNames("kan", maps)[0].name, "Kanezaka");
  assert.deepEqual(matchNames("", maps), []);
});

test("quick log, review queue, self VOD review with a new cue as the lesson", async () => {
  const { req, db } = await signedIn();
  const { goalId, cueId } = await makeGoalAndCue(req);

  let r = await req("/log");
  assert.equal(r.status, 200);
  assert.match(r.text, /Log a match/);
  assert.match(r.text, /Nothing waiting/);

  r = await req("/log", { method: "POST", form: { ...logForm(), start: "0,1", now: "-2,2", ctrl: "partly" } });
  assert.equal(r.status, 303, r.text);
  const gameId = r.location.split("saved=")[1];
  const m = db.prepare("SELECT * FROM ow_match_log WHERE id = ?").get(gameId);
  assert.equal(m.played_at, "2026-12-04T02:15:00Z");
  assert.equal(m.map_id, mapId("Busan"));
  assert.equal(m.competitive, 1);
  assert.equal(m.result, null, "results are only stored when track_results is on");
  assert.equal(db.prepare("SELECT goal_id FROM match_heroes WHERE match_id = ?").get(gameId).goal_id, goalId, "the hero's current goal is attached");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM match_others WHERE match_id = ?").get(gameId).n, 3);
  const cks = db.prepare("SELECT phase, valence, arousal, in_control, tilt_flag FROM checkins WHERE match_id = ? ORDER BY phase").all(gameId).map((c) => ({ ...c }));
  assert.deepEqual(cks, [
    { phase: "coming_in", valence: 0, arousal: 1, in_control: null, tilt_flag: 0 },
    { phase: "now", valence: -2, arousal: 2, in_control: "partly", tilt_flag: 1 },
  ]);

  r = await req(`/log?saved=${gameId}`);
  assert.match(r.text, /Saved Busan/);
  assert.match(r.text, /Review →/);
  // Check-ins sit at the game's Played time (Dec 4), so a game logged long
  // afterwards does not carry them over.
  assert.doesNotMatch(r.text, /Carried over/, "a stale game's check-in is not carried into a game logged much later");

  r = await req("/games");
  assert.match(r.text, /Busan/);
  assert.match(r.text, /<a class="btn accent sm" href="\/games\/[^"]+\/review">Review<\/a>/, "an unreviewed game offers Review");
  assert.doesNotMatch(r.text, /title="to review"/, "no To review status tag in rows");
  assert.doesNotMatch(r.text, /Goal counts|<th>Status<\/th>/, "right-hand column headers are cut");
  assert.doesNotMatch(r.text, /\b(win|loss)\b/i);

  // Edit game from the review: it saves what's typed so far, opens the
  // edit form, and saving or cancelling there comes back to the review.
  r = await req(`/games/${gameId}/review`);
  assert.match(r.text, /<button class="btn" form="rv-form" name="action" value="edit">Edit game<\/button>/);
  r = await req(`/games/${gameId}/review`, { method: "POST", form: { action: "edit", replay_code: "ab12cd" } });
  assert.equal(r.status, 303, r.text);
  assert.equal(r.location, `/games/${gameId}/edit?back=review`);
  assert.equal(db.prepare("SELECT replay_code FROM matches WHERE id = ?").get(gameId).replay_code, "AB12CD", "the review's typing is kept");
  r = await req(`/games/${gameId}/edit?back=review`);
  assert.match(r.text, new RegExp(`action="/games/${gameId}/edit\\?back=review"`));
  assert.match(r.text, new RegExp(`<a class="btn" href="/games/${gameId}/review">Cancel</a>`));
  r = await req(`/games/${gameId}/edit?back=review`, { method: "POST", form: logForm() });
  assert.equal(r.status, 303, r.text);
  assert.equal(r.location, `/games/${gameId}/review?edited=1`);
  r = await req(`/games/${gameId}/review?edited=1`);
  assert.match(r.text, /Game updated\./);
  db.prepare("UPDATE matches SET replay_code = NULL WHERE id = ?").run(gameId);

  // Review: the Wuyang-vs-Orisa cue surfaces, the tilt shows, nothing is done yet.
  r = await req(`/games/${gameId}/review`);
  assert.match(r.text, /As Wuyang, vs\. Orisa, Wait it out\./);
  assert.match(r.text, /Tilt game/);
  assert.match(r.text, /Still needed: goal counts for Wuyang, 1 cue ungraded, a lesson, or tick Nothing new this game\./);

  // Mark reviewed with the cue ungraded: saved, not reviewed.
  const mh = db.prepare("SELECT id FROM match_heroes WHERE match_id = ?").get(gameId).id;
  const base = { [`goal_${mh}`]: goalId, [`c_${mh}`]: "7", [`t_${mh}`]: "9", [`note_${mh}`]: "Held the left side.", replay_code: "ab12cd", lesson_mode: "new" };
  r = await req(`/games/${gameId}/review`, { method: "POST", form: { ...base, action: "finish" } });
  assert.equal(r.location, `/games/${gameId}/review?saved=1`);
  assert.equal(db.prepare("SELECT reviewed_at FROM matches WHERE id = ?").get(gameId).reviewed_at, null);
  assert.equal(db.prepare("SELECT correct FROM goal_counts WHERE kind = 'focus'").get().correct, 7);

  // Correct can't exceed total.
  r = await req(`/games/${gameId}/review`, { method: "POST", form: { ...base, [`c_${mh}`]: "10", action: "save" } });
  assert.equal(r.status, 400);

  // Grade it and write a new cue from this game's lobby as the lesson.
  r = await req(`/games/${gameId}/review`, {
    method: "POST",
    form: { ...base, [`g_${cueId}`]: "automatic", if_me: heroId("Wuyang"), if_map: "1", if_enemy: heroId("Kiriko"), then: "Hold sleep for her TP.", action: "finish" },
  });
  assert.equal(r.location, `/games?f=to_review&reviewed=${gameId}`);
  const done = db.prepare("SELECT reviewed_at, replay_code FROM matches WHERE id = ?").get(gameId);
  assert.ok(done.reviewed_at);
  assert.equal(done.replay_code, "AB12CD");
  const lesson = db.prepare("SELECT 'new' AS kind, c.id AS cue_id, c.if_text, c.then_text, c.state FROM cues c WHERE c.made_in_match_id IS NOT NULL").get();
  const { cue_id: lessonCue, ...lessonRow } = lesson;
  assert.deepEqual({ ...lessonRow }, { kind: "new", if_text: "As Wuyang, on Busan, vs. Kiriko", then_text: "hold sleep for her TP", state: "learning" });
  assert.deepEqual(scopeOfCue(db, lessonCue), { me: [heroId("Wuyang")], ally: [], enemy: [heroId("Kiriko")], map: [mapId("Busan")] });
  const cue = db.prepare("SELECT * FROM cues WHERE id = ?").get(cueId);
  assert.equal(cue.automatic_streak, 1);

  // A second lesson: sharpen the graded cue. The old wording stays on the
  // lesson, and the first lesson is kept.
  r = await req(`/games/${gameId}/review`, {
    method: "POST",
    form: { ...base, [`g_${cueId}`]: "automatic", lesson_mode: "sharpen", sharpen_cue: cueId, then: "wait out javelin behind hard cover", action: "finish" },
  });
  assert.equal(r.status, 303);
  const sharp = db.prepare("SELECT 'sharpen' AS kind, before_then FROM cue_revisions").get();
  assert.deepEqual({ ...sharp }, { kind: "sharpen", before_then: "Wait it out" });
  assert.equal(db.prepare("SELECT then_text FROM cues WHERE id = ?").get(cueId).then_text, "wait out javelin behind hard cover");

  // The games list shows what the review found instead of a "reviewed"
  // tag: the grade icons of cues that came up, the lessons, and the goal
  // count against its target in its own column.
  r = await req("/games?f=reviewed");
  assert.doesNotMatch(r.text, /Goal counts/, "no column header over the free-form result");
  assert.match(r.text, /<span class="cg-automatic" title="Automatic"><svg class="gi"[^>]*>.*?<\/svg><\/span><span class="cq-t">/);
  assert.match(r.text, /<span class="lesson-note">\+1 cue · 1 rewritten<\/span>/);
  assert.match(r.text, /<td class="result"><div class="result-in"><div class="hero-lines goals"><div><span class="gcount[^"]*" title="7 of \d+/);
  assert.doesNotMatch(r.text, /class="st-l">reviewed</);

  // The review shows quick picks plus a select of every hero and group,
  // and each sharpen pick carries its cue's If for the builder to load.
  r = await req(`/games/${gameId}/review`);
  assert.match(r.text, /<select class="more" name="if_enemy_more"[^>]*>.*<optgroup label="Roles">.*Tank/s);
  assert.match(r.text, new RegExp(`data-scope="[^"]*${heroId("Orisa")}`));

  // Sharpening can change the If too: here "vs. Orisa" becomes "vs. Tank"
  // from the select. Without the builder loaded from the cue (no
  // sharpen_from), only the then changes.
  r = await req(`/games/${gameId}/review`, {
    method: "POST",
    form: { ...base, [`g_${cueId}`]: "automatic", lesson_mode: "sharpen", sharpen_cue: cueId, if_me: heroId("Wuyang"), if_enemy_more: roleGroupId("Tank"), then: "wait out the tank's cooldown", action: "lesson" },
  });
  assert.equal(r.status, 303);
  assert.deepEqual(scopeOfCue(db, cueId).enemy, [heroId("Orisa")]);
  r = await req(`/games/${gameId}/review`, {
    method: "POST",
    form: { ...base, [`g_${cueId}`]: "automatic", lesson_mode: "sharpen", sharpen_cue: cueId, sharpen_from: cueId, if_me: heroId("Wuyang"), if_enemy_more: roleGroupId("Tank"), then: "wait out the tank's cooldown", action: "lesson" },
  });
  assert.equal(r.status, 303);
  const widened = db.prepare("SELECT if_text, then_text FROM cues WHERE id = ?").get(cueId);
  assert.deepEqual({ ...widened }, { if_text: "As Wuyang, vs. Tank", then_text: "wait out the tank's cooldown" });
  assert.deepEqual(scopeOfCue(db, cueId), { me: [heroId("Wuyang")], ally: [], enemy: [roleGroupId("Tank")], map: [] });
  assert.equal(db.prepare("SELECT before_if FROM cue_revisions").get().before_if, "As Wuyang, vs. Orisa", "the first wording stays on the lesson");
  // Sharpening down to a hero alone is refused: that's a goal.
  r = await req(`/games/${gameId}/review`, {
    method: "POST",
    form: { ...base, [`g_${cueId}`]: "automatic", lesson_mode: "sharpen", sharpen_cue: cueId, sharpen_from: cueId, if_me: heroId("Wuyang"), then: "x", action: "lesson" },
  });
  assert.equal(r.status, 400);
  assert.match(r.text, /With only a hero it&#39;s a goal/);

  assert.equal(db.prepare("SELECT (SELECT COUNT(*) FROM cues WHERE made_in_match_id = ?1) + (SELECT COUNT(*) FROM cue_revisions WHERE match_id = ?1) AS n").get(gameId).n, 2);

  // The Kiriko cue this review wrote isn't asked for a grade on its own game.
  const kiriCue = db.prepare("SELECT cue_id AS id FROM item_scope WHERE slot = 'enemy' AND ref_id = ?").get(heroId("Kiriko")).id;
  r = await req(`/games/${gameId}/review`);
  assert.doesNotMatch(r.text, new RegExp(`name="g_${kiriCue}"`));
  assert.match(r.text, /Add another lesson/);

  // Save lesson with nothing written says so; a third lesson, a hero-only
  // one, has no trigger, so it becomes a goal for that hero, has no trigger, so it becomes a goal for that hero,
  // queued behind the all-heroes goal Wuyang plays under now. "Save lesson"
  // comes back to the review with the builder open for another.
  r = await req(`/games/${gameId}/review`, { method: "POST", form: { ...base, [`g_${cueId}`]: "automatic", action: "lesson" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /Write the lesson&#39;s then first/);
  r = await req(`/games/${gameId}/review`, {
    method: "POST",
    form: { ...base, [`g_${cueId}`]: "automatic", if_me: heroId("Wuyang"), then: "roll to cover, never into open ground.", action: "lesson" },
  });
  assert.equal(r.location, `/games/${gameId}/review?lesson=1#lessons`);
  r = await req(`/games/${gameId}/review?lesson=1`);
  assert.match(r.text, /<section class="rv-sec" id="lessons">/);
  assert.match(r.text, /<details open/);
  assert.equal((r.text.match(/class="lesson-now"/g) ?? []).length, 3);
  const asGoal = db.prepare("SELECT 'goal' AS kind, NULL AS cue_id, s.entity_id AS hero_id, g.title, g.status FROM goals g JOIN item_scope s ON s.goal_id = g.id WHERE g.made_in_match_id IS NOT NULL").get();
  assert.deepEqual({ ...asGoal }, { kind: "goal", cue_id: null, hero_id: heroId("Wuyang"), title: "Roll to cover, never into open ground", status: "live" });
  // A role picked from the select, alone, is a group goal.
  r = await req(`/games/${gameId}/review`, {
    method: "POST",
    form: { ...base, [`g_${cueId}`]: "automatic", if_me_more: roleGroupId("Support"), then: "call cooldowns", action: "lesson" },
  });
  assert.equal(r.status, 303, r.text);
  const groupGoal = db.prepare("SELECT s.group_id AS role_id FROM goals g JOIN item_scope s ON s.goal_id = g.id WHERE g.title = 'Call cooldowns'").get();
  assert.deepEqual({ ...groupGoal }, { role_id: roleGroupId("Support") });
  r = await req(`/games/${gameId}`);
  // Lessons sit in the cue list as new and sharpened cues. No separate
  // Lessons section.
  assert.match(r.text, /<li class="cl-row cl-new"><span class="cl-mark">.*?New<\/span>/);
  assert.match(r.text, /Rewritten<\/span>|rewritten in review/);
  assert.doesNotMatch(r.text, /<h2>Lessons<\/h2>/);
  // With / Against are portraits only, named in a tooltip.
  assert.match(r.text, /<div class="facelist"><span class="face" title="[^"]+" role="img"/);
  // A cue in the old tracker's wording ("Vs Tank", its enemy slot now the
  // Tank role) reads from its scope,
  // with pictures, like the builder's cues.
  db.prepare("UPDATE cues SET if_text = 'Vs Tank' WHERE id = ?").run(cueId);
  r = await req(`/games/${gameId}`);
  assert.match(r.text, new RegExp(`href="/cues/${cueId}">As <span class="tok"><span class="portrait xxs"`));
  // Tanks, then damage, then supports: Orisa before Kiriko.
  assert.match(r.text, /title="Orisa"[\s\S]*title="Kiriko"/);

  // Editing keeps goal counts with their hero.
  r = await req(`/games/${gameId}/edit`);
  assert.match(r.text, /Edit game/);
  r = await req(`/games/${gameId}/edit`, { method: "POST", form: logForm({ hero: "Wuyang", enemies: "Orisa" }) });
  assert.equal(r.status, 303, r.text);
  assert.equal(db.prepare("SELECT correct FROM goal_counts WHERE kind = 'focus'").get().correct, 7);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM match_others WHERE match_id = ?").get(gameId).n, 2);
  // Group (stack size) edits save too, on a reviewed game as well.
  r = await req(`/games/${gameId}/edit`, { method: "POST", form: logForm({ hero: "Wuyang", enemies: "Orisa", stack_size: "3" }) });
  assert.equal(r.status, 303, r.text);
  assert.equal(db.prepare("SELECT stack_size FROM ow_match_log WHERE id = ?").get(gameId).stack_size, 3);

  // Editing Played moves the game's check-ins with it (session continuity).
  const at = (id) => db.prepare("SELECT DISTINCT created_at FROM checkins WHERE match_id = ?").all(id).map((c) => c.created_at);
  assert.deepEqual(at(gameId), ["2026-12-04T02:15:00Z"]);
  r = await req(`/games/${gameId}/edit`, { method: "POST", form: logForm({ hero: "Wuyang", enemies: "Orisa", played_at: "2026-12-03T20:00" }) });
  assert.equal(r.status, 303, r.text);
  const moved = db.prepare("SELECT played_at FROM matches WHERE id = ?").get(gameId).played_at;
  assert.notEqual(moved, "2026-12-04T02:15:00Z");
  assert.deepEqual(at(gameId), [moved], "check-ins follow the edited Played time");

  r = await req(`/games/${gameId}`);
  assert.match(r.text, /Held the left side\./);
  clearPatches(db);
  r = await req(`/games/${gameId}`);
  assert.doesNotMatch(r.text, /class="rp-warn/, "a replay with no wipe ahead needs no warning");
  db.prepare("INSERT INTO ow_game_patches (id, released_at, version, title, wipes_replays, confirmed) VALUES ('P9', '2099-01-05T19:00:00Z', '2099-01-05', 'Season 99', 1, 0)").run();
  r = await req(`/games/${gameId}`);
  // The game page keeps it short (reviewed, so it's not a to-do); the full
  // sentence is the tooltip.
  assert.match(r.text, /<span class="rp-warn muted" title="Review by [^"]*5 Jan[^"]*, when Season 99 is expected to wipe replays\.">.*?Wipes 5 Jan[^<(]*<\/span>/);
  db.prepare("UPDATE ow_game_patches SET released_at = '2026-12-04T19:00:00Z', version = '2026-12-04', confirmed = 1 WHERE id = 'P9'").run();
  r = await req(`/games/${gameId}`);
  assert.match(r.text, /<span class="rp-warn bad" title="Wiped by Season 99 on 4 Dec( 2026)?\.">.*?Wiped 4 Dec( 2026)?<\/span>/);
  r = await req("/plan?h=*");
  assert.match(r.text, /7\/9/);

  r = await req(`/games/${gameId}/delete`, { method: "POST" });
  assert.equal(r.status, 303);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cue_grades").get().n, 0);
});

test("unknown names come back with errors and the typed values", async () => {
  const { req } = await signedIn();
  const r = await req("/log", { method: "POST", form: logForm({ map: "", enemies: "Qqqqzz, Orisa" }) });
  assert.equal(r.status, 400);
  assert.match(r.text, /Add a map\./);
  assert.match(r.text, /No hero matches &quot;Qqqqzz&quot;/);
  assert.match(r.text, /value="Qqqqzz, Orisa"/);
});

test("POST /log/parts draws the side toggles per hero row for the map and queue picked", async () => {
  const { req, db } = await signedIn();
  const post = (form) => req("/log/parts", { method: "POST", form });

  let r = await post({ queue: "competitive", map: "hollywood", rows: "3" });
  assert.match(r.text, /data-parts-key="1st,2nd,3rd,attack,defense,ot\|all"/, "three sections, then the sides and the clutch-time swap");
  // Every hero starts on the full game with the chips unticked.
  for (const i of [0, 1, 2]) assert.match(r.text, new RegExp(`data-row-parts="${i}".*name="pm_${i}" value="full" checked.*name="parts_${i}" value="attack">`, "s"));
  assert.doesNotMatch(r.text, /data-row-parts="3"/);
  assert.doesNotMatch(r.text, /name="side"/, "Competitive plays both sides: no side to pick");

  // Quick Play is one side all game: asked once, and the side chips are gone.
  r = await post({ queue: "quickplay", map: "hollywood", rows: "2" });
  assert.match(r.text, /data-parts-key="1st,2nd,3rd,ot\|qp"/);
  assert.match(r.text, /name="side" value="attack"/);
  assert.match(r.text, /name="side" value="defense"/);
  assert.doesNotMatch(r.text, /name="parts_0" value="(attack|defense)"/);

  r = await post({ queue: "stadium", map: "hollywood", rows: "1" });
  assert.match(r.text, /value="r1" checked/, "Stadium shows rounds, not sides");
  assert.doesNotMatch(r.text, /value="attack"/);

  r = await post({ queue: "competitive", map: "", rows: "2" });
  assert.match(r.text, /data-parts-key=""/, "no map, no choices");
  assert.doesNotMatch(r.text, /type="checkbox"/);

  r = await post({ queue: "competitive", map: "hollywood", rows: "999" });
  assert.equal((r.text.match(/data-row-parts=/g) || []).length, 8, "row count is capped");

  // The page's own first draw carries the same key the browser compares against.
  r = await req("/log");
  assert.match(r.text, /data-hero-rows data-parts-key=""/);

  // A save that couldn't refresh its toggles sends parts_all: the hero counts as on for the full game.
  const pairs = (o) => Object.entries(o).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]]));
  const base = logForm({ map: "hollywood", allies: "", enemies: "" });
  delete base.hero;
  r = await req("/log", { method: "POST", form: pairs({ ...base, hero_0: "cass", pv_0: "1", parts_0: ["stale-slug"], parts_all: "1" }) });
  assert.equal(r.status, 303, r.text);
  const id = r.location.split("saved=")[1];
  const n = db.prepare("SELECT COUNT(*) AS n FROM match_hero_parts hp JOIN match_heroes mh ON mh.id = hp.match_hero_id WHERE mh.match_id = ?").get(id).n;
  assert.equal(n, 0, "the full game saves no parts, not the stale slug");
});

test("heroes carry several parts; cues match any part played; Stadium uses rounds", async () => {
  const { req, db } = await signedIn();
  const pairs = (o) => Object.entries(o).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]]));
  const base = { ...logForm({ map: "hollywood", allies: "", enemies: "" }) };
  delete base.hero;

  // The form shows side chips once the map is known (here: after an error).
  let r = await req("/log", { method: "POST", form: pairs({ ...base, hero_0: "Qqqqzz" }) });
  assert.equal(r.status, 400);
  assert.match(r.text, /name="pm_0" value="full" checked/);
  assert.match(r.text, /name="parts_0" value="attack">/);
  assert.doesNotMatch(r.text, /value="r1"/, "rounds only show in Stadium");

  r = await req("/log", {
    method: "POST",
    form: pairs({ ...base, hero_0: "cass", pm_0: "full", parts_0: ["attack"], hero_1: "soj", pm_1: "some", parts_1: ["attack", "defense", "ot", "r3", "nope"], hero_2: "" }),
  });
  assert.equal(r.status, 303, r.text);
  const gameId = r.location.split("saved=")[1];
  const parts = db
    .prepare(
      `SELECT h.name AS hero, (SELECT group_concat(slug, ' ') FROM (SELECT COALESCE((SELECT slug FROM ow_map_parts WHERE id = hp.part_id), (SELECT slug FROM ow_situations WHERE id = hp.part_id)) AS slug
         FROM match_hero_parts hp WHERE hp.match_hero_id = mh.id ORDER BY COALESCE((SELECT ordinal FROM ow_map_parts WHERE id = hp.part_id), (SELECT ordinal + 100 FROM ow_situations WHERE id = hp.part_id)))) AS parts
       FROM match_heroes mh JOIN ow_heroes h ON h.id = mh.hero_id WHERE mh.match_id = ? ORDER BY mh.ordinal`,
    )
    .all(gameId)
    .map((x) => ({ ...x }));
  assert.deepEqual(parts, [{ hero: "Cassidy", parts: null }, { hero: "Sojourn", parts: "attack defense ot" }], "the full game saves no parts; unknown and round slugs are dropped");

  // A cue scoped to Hollywood defense surfaces because Sojourn played it.
  const defense = db.prepare("SELECT id FROM ow_situations WHERE slug = 'defense'").get().id;
  r = await req("/cues/new", {
    method: "POST",
    form: { then_text: "hold the hotel", me_ref: "", map_id: mapId("Hollywood"), part_id: defense, ally_ref: "", enemy_ref: "", state: "learning" },
  });
  assert.equal(r.status, 303, r.text);
  r = await req(`/games/${gameId}/review`);
  assert.match(r.text, /hold the hotel/);
  assert.match(r.text, /<b>Sojourn<\/b> <span class="ptag">ATT<\/span> <span class="ptag">DEF<\/span> <span class="ptag">OT<\/span>/);

  // Editing shows the saved picks and keeps them.
  r = await req(`/games/${gameId}/edit`);
  assert.match(r.text, /name="hero_0" value="Cassidy"/);
  assert.match(r.text, /name="pm_0" value="full" checked/);
  assert.match(r.text, /name="pm_1" value="some" checked/);
  assert.match(r.text, /name="parts_1" value="defense" checked>DEF/);

  // A database trigger refuses a part from another map.
  const busanPart = db.prepare("SELECT id FROM ow_map_parts WHERE map_id = ? AND slug = 'downtown'").get(mapId("Busan")).id;
  const mh = db.prepare("SELECT id FROM match_heroes WHERE match_id = ? LIMIT 1").get(gameId).id;
  assert.throws(() => db.prepare("INSERT INTO match_hero_parts (match_hero_id, part_id) VALUES (?, ?)").run(mh, busanPart), /not on the map/);

  // Stadium offers rounds instead of sides.
  r = await req("/log", { method: "POST", form: pairs({ ...base, queue: "stadium", hero_0: "Qqqqzz" }) });
  assert.match(r.text, /name="parts_0" value="r1" checked>R1/);
  assert.doesNotMatch(r.text, /value="attack"/);
});

test("Quick Play on an Escort map is one side for every hero; editing shows it as the side, not a chip", async () => {
  const { req, db } = await signedIn();
  const pairs = (o) => Object.entries(o).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]]));
  const base = { ...logForm({ map: "hollywood", queue: "quickplay", allies: "", enemies: "" }) };
  delete base.hero;
  // The side chips are refused server-side too, and "Some of game" keeps the sections ticked.
  let r = await req("/log", { method: "POST", form: pairs({ ...base, side: "defense", hero_0: "cass", pm_0: "some", parts_0: ["2nd", "attack"], hero_1: "soj", pm_1: "full" }) });
  assert.equal(r.status, 303, r.text);
  const id = r.location.split("saved=")[1];
  const slugs = (hero) =>
    db.prepare(`SELECT group_concat(COALESCE((SELECT slug FROM ow_map_parts WHERE id = hp.part_id), (SELECT slug FROM ow_situations WHERE id = hp.part_id)), ' ') AS s
       FROM match_hero_parts hp JOIN match_heroes mh ON mh.id = hp.match_hero_id JOIN ow_heroes h ON h.id = mh.hero_id WHERE mh.match_id = ? AND h.name = ?`).get(id, hero).s;
  assert.equal(slugs("Cassidy").split(" ").sort().join(" "), "2nd defense", "the picked section plus the match's side; the stale attack chip is dropped");
  assert.equal(slugs("Sojourn"), "defense", "a full-game hero still carries the side");
  r = await req(`/games/${id}/edit`);
  assert.match(r.text, /name="side" value="defense" required checked/);
  assert.match(r.text, /name="pm_0" value="some" checked/);
  assert.match(r.text, /name="parts_0" value="2nd" checked/);
  assert.match(r.text, /name="pm_1" value="full" checked/);
  assert.doesNotMatch(r.text, /name="parts_0" value="defense"/);
  // Saving the edit unchanged keeps everything.
  r = await req(`/games/${id}/edit`, { method: "POST", form: pairs({ ...base, side: "defense", hero_0: "cass", pm_0: "some", parts_0: ["2nd"], hero_1: "soj", pm_1: "full" }) });
  assert.equal(r.status, 303, r.text);
  assert.equal(slugs("Cassidy").split(" ").sort().join(" "), "2nd defense");
});

test("places played: a match records the sections, sub-maps or points it visited, and heroes only offer those", async () => {
  const { req, db } = await signedIn();
  const pairs = (o) => Object.entries(o).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]]));
  const base = { ...logForm({ map: "suravasa", queue: "competitive", allies: "", enemies: "" }) };
  delete base.hero;
  // The form asks for the places, with the five Flashpoint points by name.
  let r = await req("/log/parts", { method: "POST", form: { map: "suravasa", queue: "competitive", rows: "1" } });
  assert.match(r.text, /name="place" value="market"/);
  assert.match(r.text, /name="place" value="ruins"/);
  assert.match(r.text, /name="pm_0" value="full" checked/);
  // Push has no places and no toggle.
  r = await req("/log/parts", { method: "POST", form: { map: "colosseo", queue: "competitive", rows: "1" } });
  assert.doesNotMatch(r.text, /name="place"|name="pm_0"/);
  // Places and a hero on one of them; a chip for a place not visited is dropped.
  r = await req("/log", { method: "POST", form: pairs({ ...base, place: ["market", "temple"], hero_0: "cass", pm_0: "some", parts_0: ["temple", "ruins"], hero_1: "soj", pm_1: "full" }) });
  assert.equal(r.status, 303, r.text);
  const id = r.location.split("saved=")[1];
  const placesOf = () => db.prepare("SELECT group_concat(slug, ' ') AS s FROM (SELECT p.slug FROM ow_match_parts mp JOIN ow_map_parts p ON p.id = mp.part_id WHERE mp.match_id = ? ORDER BY p.ordinal)").get(id).s;
  assert.equal(placesOf(), "market temple");
  const cass = db.prepare("SELECT group_concat(p.slug, ' ') AS s FROM match_hero_parts hp JOIN match_heroes mh ON mh.id = hp.match_hero_id JOIN ow_map_parts p ON p.id = hp.part_id WHERE mh.match_id = ? AND mh.hero_id = (SELECT id FROM ow_heroes WHERE name = 'Cassidy')").get(id).s;
  assert.equal(cass, "temple");
  // Editing shows the places ticked and hides the chips for the others.
  r = await req(`/games/${id}/edit`);
  assert.match(r.text, /name="place" value="market" checked/);
  assert.match(r.text, /name="place" value="temple" checked/);
  assert.match(r.text, /data-place="ruins" hidden/);
  // Changing them on edit replaces the rows.
  r = await req(`/games/${id}/edit`, { method: "POST", form: pairs({ ...base, place: ["market"], hero_0: "cass", pm_0: "full", hero_1: "soj", pm_1: "full" }) });
  assert.equal(r.status, 303, r.text);
  assert.equal(placesOf(), "market");
  // Cues scoped to a place come up for a hero on the full game only through Places played.
  const temple = db.prepare("SELECT id FROM ow_map_parts WHERE slug = 'temple'").get().id;
  const market = db.prepare("SELECT id FROM ow_map_parts WHERE slug = 'market'").get().id;
  for (const [text, part] of [["take temple early", temple], ["market first", market]]) {
    r = await req("/cues/new", { method: "POST", form: { then_text: text, me_ref: "", map_id: mapId("Suravasa"), part_id: part, ally_ref: "", enemy_ref: "", state: "learning" } });
    assert.equal(r.status, 303, r.text);
  }
  r = await req("/log", { method: "POST", form: pairs({ ...base, place: ["market", "temple"], hero_0: "cass", pm_0: "full" }) });
  let review = await req(`/games/${r.location.split("saved=")[1]}/review`);
  assert.match(review.text, /take temple early/);
  assert.match(review.text, /market first/);
  r = await req("/log", { method: "POST", form: pairs({ ...base, place: ["market"], hero_0: "cass", pm_0: "full" }) });
  review = await req(`/games/${r.location.split("saved=")[1]}/review`);
  assert.match(review.text, /market first/);
  assert.doesNotMatch(review.text, /take temple early/, "a place the match did not visit");
  r = await req("/log", { method: "POST", form: pairs({ ...base, hero_0: "cass", pm_0: "full" }) });
  review = await req(`/games/${r.location.split("saved=")[1]}/review`);
  assert.doesNotMatch(review.text, /market first/, "without Places played the place can't be known");
  // Both sides come up on a full game in Competitive.
  const hol = { ...logForm({ map: "hollywood", queue: "competitive", allies: "", enemies: "" }) };
  delete hol.hero;
  const defense = db.prepare("SELECT id FROM ow_situations WHERE slug = 'defense'").get().id;
  r = await req("/cues/new", { method: "POST", form: { then_text: "hold the hotel", me_ref: "", map_id: mapId("Hollywood"), part_id: defense, ally_ref: "", enemy_ref: "", state: "learning" } });
  r = await req("/log", { method: "POST", form: pairs({ ...hol, hero_0: "cass", pm_0: "full" }) });
  review = await req(`/games/${r.location.split("saved=")[1]}/review`);
  assert.match(review.text, /hold the hotel/);

  // Quick Play on a map with sides cannot be saved without the side.
  const qp = { ...logForm({ map: "hollywood", queue: "quickplay", allies: "", enemies: "" }) };
  delete qp.hero;
  r = await req("/log", { method: "POST", form: pairs({ ...qp, hero_0: "cass" }) });
  assert.equal(r.status, 400);
  assert.match(r.text, /Pick your side/);
  assert.match(r.text, /name="side" value="attack" required/);
});

test("review hints: repeated note mentions, narrow cues; widening a cue reopens live-replay games", async () => {
  const { req, db } = await signedIn();
  let r = await req("/goals/new", { method: "POST", form: { title: "Track cooldowns", scope: "", target_pct: "80", status: "active" } });
  const goalId = r.location.split("/").pop();
  r = await req("/cues/new", {
    method: "POST",
    form: { then_text: "bait javelin first", me_ref: "", enemy_ref: heroId("Orisa"), map_id: "", ally_ref: "", part_id: "", state: "learning" },
  });
  const cueId = r.location.split("/").pop();

  // Five games vs Orisa and Winston. The first four: notes name Winston
  // twice, and the cue's situation never came up.
  const games = [];
  for (let i = 0; i < 5; i++) {
    r = await req("/log", { method: "POST", form: logForm({ map: "kr", hero: "tracer", allies: "", enemies: "orisa, winston", played_at: `2026-11-2${i + 1}T20:00` }) });
    assert.equal(r.status, 303, r.text);
    games.push(r.location.split("saved=")[1]);
  }
  const mhOf = (g) => db.prepare("SELECT id FROM match_heroes WHERE match_id = ?").get(g).id;
  const notes = ["Winston dove me every fight", "slow rotations", "monkey jumped me on first point", ""];
  for (let i = 0; i < 4; i++) {
    const mh = mhOf(games[i]);
    r = await req(`/games/${games[i]}/review`, {
      method: "POST",
      form: { [`goal_${mh}`]: goalId, [`c_${mh}`]: "3", [`t_${mh}`]: "5", [`note_${mh}`]: notes[i], [`g_${cueId}`]: "not_seen", action: "save" },
    });
    assert.equal(r.status, 303, r.text);
  }
  const mh = mhOf(games[4]);
  r = await req(`/games/${games[4]}/review`, {
    method: "POST",
    form: { [`goal_${mh}`]: goalId, [`c_${mh}`]: "2", [`t_${mh}`]: "5", [`note_${mh}`]: "Winston again on the high ground", [`g_${cueId}`]: "not_seen", action: "save" },
  });
  r = await req(`/games/${games[4]}/review`);
  assert.match(r.text, /<div class="dashed split" data-split data-terms="[^"]*">/, "the strip shows: the note names Winston, as 2 of the last notes did");
  assert.match(r.text, /Draft a cue: Tracer vs Winston/);
  assert.doesNotMatch(r.text, /Draft a cue: Tracer vs Orisa/, "Orisa was never in a note");
  assert.match(r.text, /<div class="dashed" data-narrow>/, "came up in 0 of 5 games: may be too narrow");
  assert.match(r.text, /data-narrow-text>0 of 5</);

  // Widen a cue from Orisa to every support: games with a live replay that
  // fit the new scope (and have no grade for it) now owe one.
  r = await req("/cues/new", {
    method: "POST",
    form: { then_text: "play around sleep", me_ref: "", enemy_ref: heroId("Ana"), map_id: "", ally_ref: "", part_id: "", state: "learning" },
  });
  const anaCue = r.location.split("/").pop();
  r = await req("/log", { method: "POST", form: logForm({ map: "kr", hero: "tracer", allies: "", enemies: "kiriko", played_at: "2026-12-04T22:00" }) });
  const kiriGame = r.location.split("saved=")[1];
  r = await req("/log", { method: "POST", form: logForm({ map: "kr", hero: "tracer", allies: "", enemies: "baptiste", played_at: "2026-12-04T23:00" }) });
  const deadGame = r.location.split("saved=")[1];
  db.prepare("UPDATE matches SET replay_code = 'LIVE01' WHERE id = ?").run(kiriGame);
  db.prepare("UPDATE matches SET replay_code = 'DEAD01' WHERE id = ?").run(deadGame);
  clearPatches(db);
  db.prepare("INSERT INTO ow_game_patches (id, released_at, version, wipes_replays) VALUES ('P1', '2026-12-05T05:00:00Z', 'x', 1)").run();
  db.prepare("UPDATE matches SET played_at = '2026-12-05T06:00:00Z' WHERE id = ?").run(kiriGame);
  r = await req(`/cues/${anaCue}/edit`, {
    method: "POST",
    form: { then_text: "play around their cooldowns", me_ref: "", enemy_ref: roleGroupId("Support"), map_id: "", ally_ref: "", part_id: "", state: "learning" },
  });
  assert.equal(r.location, `/cues/${anaCue}?owed=1`);
  const gaps = db.prepare("SELECT match_id, reason FROM cue_grade_gaps WHERE cue_id = ?").all(anaCue).map((g) => ({ ...g }));
  assert.deepEqual(gaps, [{ match_id: kiriGame, reason: "widened" }], "the Baptiste game's replay was wiped by a patch, so it doesn't reopen");
  r = await req(`/cues/${anaCue}?owed=1`);
  assert.match(r.text, /fits the widened scope/);
  r = await req(`/games/${kiriGame}/review`);
  assert.match(r.text, /owed: scope widened/);
});

test("the browser script parses, is strict and carries the matcher", async () => {
  const { req } = setup();
  const r = await req("/app.js");
  assert.equal(r.status, 200);
  assert.doesNotThrow(() => new Function(r.text));
  assert.match(r.text, /^"use strict";/);
  assert.match(r.text, /classList\.add\("js"\)/, "the entry point ran its setup");
});

test("pages link the stylesheet and script by content hash, so a deploy never mixes versions", async () => {
  const { req } = setup();
  const r = await req("/login");
  const css = r.text.match(/href="(\/app\.css\?v=[0-9a-z]+)"/)?.[1];
  const js = r.text.match(/src="(\/app\.js\?v=[0-9a-z]+)"/)?.[1];
  assert.ok(css && js, "versioned asset URLs in the page");
  const fresh = await req(css);
  assert.match(fresh.headers.get("cache-control"), /immutable/);
  assert.match(fresh.headers.get("content-type"), /text\/css/);
  assert.equal((await req("/app.css")).headers.get("cache-control"), "no-cache", "unversioned requests revalidate");
  assert.equal((await req("/app.js?v=old")).headers.get("cache-control"), "no-cache");
  assert.match((await req(js)).headers.get("cache-control"), /immutable/);
});

test("public reference pages, footer, and Methods in loop order", async () => {
  const { req } = setup();
  let r = await req("/reference/heroes");
  assert.equal(r.status, 200, "reference data is public");
  assert.match(r.text, /Widowmaker/);
  assert.match(r.text, /<h2 class="role damage"><span class="ri ri-damage" aria-hidden="true"><\/span>Damage/);
  r = await req("/reference/maps");
  assert.match(r.text, /<img src="\/media\/maps\/busan" alt="" loading="lazy" decoding="async"><\/span>Busan<\/span><\/td><td><span class="ptag">DOWNTOWN<\/span>/);
  assert.match(r.text, new RegExp(`© ${new Date().getUTCFullYear()} Hayden Brown`));
  assert.match(r.text, /href="https:\/\/github.com\/hb-robo"/);
  assert.match(r.text, /href="https:\/\/haydenbrown.dev"/);
  assert.match(r.text, />Ko-fi</);
  r = await req("/methods");
  const at = (id) => r.text.indexOf(`<section id="${id}"`);
  assert.ok(at("process-goals") < at("affect") && at("affect") < at("self-review") && at("self-review") < at("if-then-cues") && at("if-then-cues") < at("overlearning"));
});

test("check-ins can be left blank, cleared when carried, or turned off", async () => {
  const { req, db } = await signedIn();
  // Game one sets a feeling after the game; game two would carry it.
  let r = await req("/log", { method: "POST", form: logForm({ now: "1,0", played_at: "" }) });
  assert.equal(r.status, 303, r.text);
  r = await req("/log");
  assert.match(r.text, /Carried over/);
  assert.match(r.text, /name="start_skip"/);
  assert.match(r.text, /name="start" value="-2,2" aria-label="[^"]+" data-toggleable data-mood/, "grid cells can be tapped off");
  r = await req("/log", { method: "POST", form: logForm({ carried: "1,0", start_skip: "1", played_at: "" }) });
  const second = r.location.split("saved=")[1];
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM checkins WHERE match_id = ?").get(second).n, 0, "left blank: no coming-in check-in");

  // Off: no grids, no Check-ins in the nav, nothing saved.
  r = await req("/settings/tracking", { method: "POST", form: {} });
  assert.equal(r.status, 303);
  r = await req("/log");
  assert.doesNotMatch(r.text, /Coming in/);
  assert.doesNotMatch(r.text, /name="now"/);
  assert.doesNotMatch(r.text, /href="\/profile\/checkins"/);
  assert.doesNotMatch((await req("/profile")).text, /Check-ins/, "no Check-ins tab");
  assert.equal((await req("/profile/checkins")).location, "/profile");
  assert.match(r.text, /<div class="lp"><section class="lp-row">\s*<div class="lp-k"><h2>Queue/, "Queue is the first row");
  r = await req("/log", { method: "POST", form: logForm({ carried: "1,0", now: "-2,2", played_at: "" }) });
  const third = r.location.split("saved=")[1];
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM checkins WHERE match_id = ?").get(third).n, 0);
  r = await req("/settings/tracking", { method: "POST", form: { track_checkins: "1" } });
  assert.match((await req("/log")).text, /Coming in/);
});

test("imported games follow the same review rules", async () => {
  const { req, db } = await signedIn();
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const map = db.prepare("SELECT id, mode_id FROM ow_maps WHERE slug = 'busan'").get();
  db.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id, source) VALUES ('01JIMPORTED000000000000000', '01JZERO0000000000000000000', ?, '2025-06-01T20:00:00Z', ?, ?, 'owdb')").run(game, map.id, map.mode_id);
  let r = await req("/games?f=to_review");
  assert.match(r.text, /<div class="pending"><span class="rv-desk"><a class="btn accent sm" href="[^"]+">Review<\/a><\/span><span class="tag st" title="imported"><svg[^>]*>.*?<\/svg><span class="st-l">imported<\/span><span class="st-s" aria-hidden="true">imported<\/span><\/span><span class="tag st" title="A patch wiped this replay"><svg[^>]*>.*?<\/svg><span class="st-l">replay wiped<\/span><span class="st-s" aria-hidden="true">wiped<\/span><\/span><\/div>/, "seeded patches wiped its replay long ago");
  r = await req("/log");
  assert.match(r.text, /<b>Busan<\/b>[\s\S]*?· imported/, "incomplete imported games sit in the review queue too");
});

test("D.Va is spelled right, dva still resolves, and old wording is migrated", async () => {
  const { req, db } = await signedIn();
  assert.equal(db.prepare("SELECT name FROM ow_heroes WHERE id = ?").get(heroId("Dva")).name, "D.Va", "same id as before the rename");
  let r = await req("/log", { method: "POST", form: logForm({ hero: "dva", played_at: "" }) });
  assert.equal(r.status, 303, r.text);
  assert.equal(db.prepare("SELECT hero_id FROM match_heroes").get().hero_id, heroId("Dva"));
  // Re-running the rename migration on old wording fixes the text.
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  db.prepare("INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('C1', '01JZERO0000000000000000000', ?, 'I''m Dva on Busan', 'boost to high ground')").run(game);
  // 0014 predates the ow_* rename (0056) and goal_results (gone in 0071) and lessons (cue_revisions since 0072): its hero UPDATE now has to hit the table, its goal_results one is skipped, and its lessons ones hit cue_revisions.
  db.exec(readFileSync(new URL("../migrations/0014_dva_name.sql", import.meta.url), "utf8").replace("UPDATE heroes", "UPDATE ow_heroes").replace(/^UPDATE goal_results.*$/m, "").replace(/UPDATE lessons/g, "UPDATE cue_revisions"));
  assert.equal(db.prepare("SELECT if_text FROM cues WHERE id = 'C1'").get().if_text, "I'm D.Va on Busan");
});

test("check-ins list one row per game, edit in place, and can't be started on their own", async () => {
  const { req, db } = await signedIn();
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const user = "01JZERO0000000000000000000";
  const map = db.prepare("SELECT id, mode_id FROM ow_maps WHERE mode_id IS NOT NULL LIMIT 1").get();
  db.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id) VALUES ('M1', ?, ?, '2026-12-03T20:00:00Z', ?, ?)").run(user, game, map.id, map.mode_id);
  const ins = db.prepare("INSERT INTO checkins (id, user_id, game_id, match_id, phase, valence, arousal, in_control, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  ins.run("01JCHECKIN0000000000000001", user, game, "M1", "coming_in", -1, 2, null, "2026-12-03T19:50:00Z");
  ins.run("01JCHECKIN0000000000000002", user, game, "M1", "now", 1, 0, "partly", "2026-12-03T20:30:00Z");
  db.prepare("UPDATE checkins SET tilt_flag = 1 WHERE id = '01JCHECKIN0000000000000002'").run();
  db.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id) VALUES ('M2', ?, ?, '2026-12-04T20:00:00Z', ?, ?)").run(user, game, map.id, map.mode_id);
  ins.run("01JCHECKIN0000000000000004", user, game, "M2", "now", 0, 0, "no", "2026-12-04T20:30:00Z");
  ins.run("01JCHECKIN0000000000000003", user, game, null, "coming_in", 0, 0, null, "2026-12-02T20:00:00Z");
  let r = await req("/profile/checkins");
  assert.equal((r.text.match(/class="ck-row[ "]/g) ?? []).length, 3, "a game's two check-ins share a row; the older one with no game has its own");
  assert.match(r.text, /Coming in[\s\S]*wired</);
  assert.match(r.text, /href="\/checkins\/01JCHECKIN0000000000000002\/edit"/);
  assert.doesNotMatch(r.text, /New check-in/);
  assert.equal((r.text.match(/class="ck-tilt"/g) ?? []).length, 1, "only the game that dropped is flagged tilt");
  assert.match(r.text, /class="ck-tilt"[^>]*>Tilt game: reasons partly in my control</);
  assert.doesNotMatch(r.text, /Not in my control/);
  assert.equal((await req("/checkins/new")).status, 404, "no check-in without a game");
  assert.equal((await req("/checkins/new", { method: "POST", form: { phase: "now", affect: "0,0" } })).status, 404);
  r = await req("/checkins/01JCHECKIN0000000000000001/edit", { method: "POST", form: { created_at: "2026-12-03T14:50", phase: "coming_in", match_id: "M1", affect: "9,9", in_control: "" } });
  assert.equal(r.status, 400);
  r = await req("/checkins/01JCHECKIN0000000000000001/edit", { method: "POST", form: { created_at: "2026-12-03T14:50", phase: "coming_in", match_id: "M1", affect: "-2,1", in_control: "yes" } });
  assert.equal(r.status, 303);
  assert.equal(db.prepare("SELECT valence FROM checkins WHERE id = '01JCHECKIN0000000000000001'").get().valence, -2);
});

test("Home: 'Who are you playing?' narrows the goals to that hero; the focus goal shows its chart", async () => {
  const { req, db } = await signedIn();
  const goal = async (title, scope) => (await req("/goals/new", { method: "POST", form: { title, scope, target_pct: "70" } })).location.split("/").pop();
  const any = await goal("Check corners first", "");
  await goal("Mercy: damage boost on cooldown", heroId("Mercy"));
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const map = db.prepare("SELECT id, mode_id FROM ow_maps WHERE mode_id IS NOT NULL LIMIT 1").get();
  for (let i = 0; i < 4; i++) {
    const m = `01JHOMEGAME00000000000000${i}`, mh = `01JHOMEHERO00000000000000${i}`;
    db.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id) VALUES (?, '01JZERO0000000000000000000', ?, ?, ?, ?)").run(m, game, `2026-11-0${i + 1}T10:00:00Z`, map.id, map.mode_id);
    db.prepare("INSERT INTO match_heroes (id, match_id, hero_id, ordinal) VALUES (?, ?, ?, 0)").run(mh, m, heroId("Ana"));
    addCount(db, `GR${i}`.padEnd(26, "0"), mh, any, 5 + i, 10);
  }
  let r = await req(`/?playing=${heroId("Mercy")}`);
  assert.match(r.text, /Who are you playing\?/);
  assert.match(r.text, /class="pq-wait"[^]*Mercy: damage boost/, "the picked hero's goal waits behind the focus");
  r = await req(`/?playing=${heroId("Ana")}`);
  assert.doesNotMatch(r.text, /Mercy: damage boost/, "other heroes' goals are filtered out");
  assert.match(r.text, /class="pace-chart"/, "the focus goal carries its progress chart");
});

test("home and methods pages are public and cite their sources", async () => {
  const { req } = setup();
  const home = await req("/");
  assert.equal(home.status, 200);
  assert.match(home.text, /<span class="alt">over·learn<\/span>/);
  assert.match(home.text, /To keep practicing a skill after you can already do it correctly/);
  assert.match(home.text, /href="\/methods#if-then-cues"/);
  const m = await req("/methods");
  assert.equal(m.status, 200);
  for (const id of ["overlearning", "if-then-cues", "spacing", "process-goals", "automaticity", "self-review", "affect", "sources"]) {
    assert.match(m.text, new RegExp(`id="${id}"`));
  }
  // Every external link is https.
  const hrefs = [...m.text.matchAll(/href="(https?:[^"]+)"/g)].map((x) => x[1]);
  assert.ok(hrefs.length >= 17);
  for (const u of hrefs) assert.match(u, /^https:\/\//);
});

test("old profile tab URLs forward to the pages that replaced them, query kept", async () => {
  const { req, db } = await signedIn();
  db.prepare("UPDATE users SET username = 'zero' WHERE id <> '0000000000000000000STARTER'").run();
  assert.equal((await req("/profile?f=to_review", { raw: true })).location, "/games?f=to_review");
  assert.equal((await req("/profile/goals?archived=1", { raw: true })).location, "/plan?h=*#goals");
  assert.equal((await req("/profile/cues", { raw: true })).location, "/plan?h=*#cues");
  assert.equal((await req("/profile/progress?p=all", { raw: true })).location, "/games?p=all");
  assert.equal((await req("/profile", { raw: true })).location, "/u/zero");
  assert.equal((await req("/profile/checkins", { raw: true })).location, "/u/zero/checkins");
  // The profile has no tabs of its own for your own games, goals, cues or progress.
  for (const [tab, to] of [["goals", "/plan"], ["cues", "/plan"], ["games", "/games"], ["progress", "/games"]]) assert.equal((await req(`/u/zero/${tab}`, { raw: true })).location, to);
});

test("log form: time, lobby and check-in fold under Add detail, with Save in a sticky bar", async () => {
  const { req } = await signedIn();
  const r = await req("/log");
  assert.match(r.text, /<details class="lp-more">\s*<summary><b>Add detail<\/b>/, "closed on a fresh log");
  const fold = r.text.slice(r.text.indexOf('class="lp-more"'));
  assert.match(fold, /Time[\s\S]*Lobby/, "time and lobby sit inside the fold");
  const before = r.text.slice(0, r.text.indexOf('class="lp-more"'));
  assert.match(before, /Map[\s\S]*Played/, "map and hero stay above it");
  assert.doesNotMatch(before, /name="allies"/, "lobby is not above the fold");
  assert.match(r.text, /class="row u-gap14 savebar"/);
});

test("header: Play, History, Plan, Quick log and the account chip (Methods in its menu)", async () => {
  const { req, db } = await signedIn();
  let r = await req("/plan");
  assert.match(r.text, /<a href="\/"[^>]*>Play<\/a><a href="\/games"[^>]*>History<\/a><a href="\/plan" class="on" aria-current="page">Plan<\/a>\s*<a class="notif-link[^"]*"[^>]*>.*?<\/a><a class="btn solid qlog" href="\/log" aria-label="Log a game" title="Log a game"><span aria-hidden="true">\+<\/span><span class="q-l"> Quick log/s);
  assert.doesNotMatch(r.text, />Profile<\/a>\s*<a class="btn solid qlog"/, "no Profile tab when signed in");
  for (const path of ["/", "/games", "/log"]) assert.doesNotMatch((await req(path)).text, /class="btn solid qlog"/, `${path} has its own log button`);
  // No BattleTag yet: the chip falls back to the @handle and its initial.
  assert.match(r.text, /<div class="me-chip">\s*<a class="me-link" href="\/profile"><span class="me-pic"><span>Z<\/span><\/span><span class="me-name">zero<\/span><\/a>/);
  assert.match(r.text, /<details class="gear">[\s\S]*<b>zero<\/b><span>@zero<\/span>[\s\S]*href="\/profile">My profile[\s\S]*href="\/methods">Methods[\s\S]*href="\/settings">Settings[\s\S]*action="\/logout"/);
  const gid = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  db.prepare("INSERT INTO game_accounts (id, user_id, game_id, account_name, shown, profile_json, fetched_at) VALUES ('01JACC00000000000000000000', '01JZERO0000000000000000000', ?, 'ROBO#11428', 1, ?, '2026-12-06T00:00:00Z')").run(gid, JSON.stringify({ avatar: "https://cdn.example/a.png" }));
  r = await req("/methods");
  assert.match(r.text, /<div class="me-chip">\s*<a class="me-link" href="\/profile"><span class="me-pic"><img src="\/media\/accounts\/01JACC00000000000000000000\/avatar\?v=[^"]+" alt=""><\/span><span class="me-name">ROBO<\/span>/);
  assert.match(r.text, /<b>ROBO#11428<\/b><span>@zero<\/span>/);
  r = await req("/games");
  assert.match(r.text, /<h1>History<\/h1>/, "History: no banner, no page picker, no profile tab strip");
  assert.doesNotMatch(r.text, /class="ident"|class="ptabs"|class="badge"/);
  assert.doesNotMatch(r.text, /<nav class="topnav">[^]*?href="\/methods"[^]*?<a class="notif-link/, "Methods is in the account menu, not the bar");
  await req("/log", { method: "POST", form: logForm({ played_at: "" }) });
  r = await req("/plan?h=*");
  assert.match(r.text, /<a href="\/plan" class="on"/, "the full goal list sits under Plan");
  r = await req(`/games/${(await req("/profile")).text.match(/href="\/games\/([0-9A-Z]{26})"/)[1]}`);
  assert.match(r.text, /<nav class="crumb" aria-label="Back to"><a href="\/games">Games<\/a><\/nav>/);
});

test("settings: username, banner goal and Twitch are checked; tracking saves both toggles", async () => {
  const { req, db } = await signedIn();
  const user = () => db.prepare("SELECT u.username, u.banner_goal, u.twitch, s.track_checkins, s.track_results FROM users u JOIN user_settings s ON s.user_id = u.id WHERE u.id <> ?").get(STARTER);
  let r = await req("/settings");
  assert.equal(r.status, 200);
  assert.match(r.text, /name="bg_rank"/);
  assert.match(r.text, /<option value="Go pro">/);
  for (const [goal, why] of [["follow me at twitch.tv/x", /Links aren&#39;t allowed/], ["hit @everyone", /@handles/], ["no more sh1t teammates", /word we don&#39;t allow/], ["x".repeat(61), /60 characters/]]) {
    r = await req("/settings/profile", { method: "POST", form: { username: "", banner_goal: goal, twitch: "" } });
    assert.equal(r.status, 400, goal);
    assert.match(r.text, why);
  }
  r = await req("/settings/profile", { method: "POST", form: { username: "a b", banner_goal: "", twitch: "" } });
  assert.match(r.text, /3 to 20 lowercase/);
  r = await req("/settings/profile", { method: "POST", form: { username: "@Robo", banner_goal: "  Reach  Grandmaster on support ", twitch: "https://www.twitch.tv/HaydenPlays/videos" } });
  assert.equal(r.status, 303, r.text);
  assert.deepEqual({ ...user() }, { username: "robo", banner_goal: "Reach Grandmaster on support", twitch: "HaydenPlays", track_checkins: 1, track_results: 0 });
  r = await req("/profile");
  assert.match(r.text, /@robo · <a class="tw" href="https:\/\/www.twitch.tv\/HaydenPlays"/);
  assert.match(r.text, /<span class="aim-t">Reach Grandmaster on support<\/span>/);
  // The banner goal builder writes the same one line: hero/role/group and format are optional, Any hero is left out.
  const support = db.prepare("SELECT id FROM entity_groups WHERE name = 'Support' AND kind = 'role'").get().id;
  r = await req("/settings/profile", { method: "POST", form: { username: "robo", banner_goal: "", twitch: "", bg_rank: "Grandmaster", bg_scope: support, bg_format: "5v5 role queue" } });
  assert.equal(r.status, 303, r.text);
  assert.equal(user().banner_goal, "Reach Grandmaster with Support in 5v5 role queue");
  r = await req("/settings");
  assert.match(r.text, /<option selected>Grandmaster<\/option>/, "the builder is filled back in from the stored line");
  assert.match(r.text, /<option value="[^"]+" selected>Support<\/option>/);
  assert.match(r.text, /<option selected>5v5 role queue<\/option>/);
  r = await req("/settings/profile", { method: "POST", form: { username: "robo", banner_goal: "", twitch: "", bg_rank: "Grandmaster", bg_scope: "", bg_format: "" } });
  assert.equal(user().banner_goal, "Reach Grandmaster", "Any hero and Any format add nothing");
  r = await req("/settings/profile", { method: "POST", form: { username: "robo", banner_goal: "Go pro", twitch: "", bg_rank: "", bg_scope: support, bg_format: "" } });
  assert.equal(user().banner_goal, "Go pro", "no rank: the typed line is used");
  r = await req("/settings/tracking", { method: "POST", form: { track_results: "1" } });
  assert.deepEqual([user().track_checkins, user().track_results], [0, 1]);
});

// OverFast's player summary, trimmed to the fields we read.
const SUMMARY = {
  username: "ROBO",
  avatar: "https://cdn.example/avatar.png",
  namecard: "https://cdn.example/namecard.png",
  title: "Night Owl",
  competitive: {
    pc: { season: 20, tank: { division: "diamond", tier: 3, rank_icon: "https://cdn.example/Rank_DiamondTier.png", tier_icon: "https://cdn.example/TierDivision_3.png" }, damage: null, support: { division: "master", tier: 4 }, open: { division: "diamond", tier: 1, role_icon: "https://cdn.example/role/open.abc.svg#icon" } },
    console: null,
  },
};

function fakeFetch(calls) {
  return async (url) => {
    calls.push(String(url));
    if (String(url).endsWith("/players/ROBO-11428/summary")) return Response.json(SUMMARY);
    if (String(url).includes("/players/")) return new Response("{}", { status: 404 });
    if (String(url) === "https://cdn.example/role/open.abc.svg") return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><g id="icon" fill="#fff"><circle cx="32" cy="32" r="20"/></g></svg>', { headers: { "content-type": "image/svg+xml" } });
    if (String(url) === SUMMARY.avatar || /(Rank_DiamondTier|TierDivision_3)\.png$/.test(String(url))) return new Response("PNG", { headers: { "content-type": "image/png" } });
    return new Response("nope", { status: 404 });
  };
}

test("BattleTags: unverified, profile from OverFast, ranks by format, snapshots, show/remove, media pass-through", async () => {
  const calls = [];
  const { req, db } = await signedIn({ FETCH: fakeFetch(calls) });
  let r = await req("/settings/accounts", { method: "POST", form: { battletag: "not a tag" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /Name#1234/);
  r = await req("/settings/accounts", { method: "POST", form: { battletag: "ROBO#11428" } });
  assert.equal(r.status, 303, r.text);
  assert.equal(calls[0], "https://overfast-api.tekrop.fr/players/ROBO-11428/summary");
  const a = db.prepare("SELECT * FROM game_accounts").get();
  assert.deepEqual([a.account_name, a.shown, a.verified, a.fetch_status], ["ROBO#11428", 1, 0, "ok"]);
  assert.deepEqual(JSON.parse(a.profile_json), SUMMARY, "saved as OverFast sent it");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM rank_snapshots WHERE source = 'overfast'").get().n, 3);

  r = await req("/profile");
  assert.match(r.text, /<h1>ROBO<span class="tagno">#11428<\/span><\/h1>/);
  assert.match(r.text, /Overwatch 2 · Night Owl/);
  assert.match(r.text, /<span class="rkfmt">Role queue<\/span><span class="rk role tank">.*?Diamond <\/span><img[^>]*alt="3"><\/span><\/span><span class="rk role support">.*?Master 4<\/span><\/span><\/div><div class="rkrow"><span class="rkfmt">Open queue<\/span><span class="rk role open">.*?Diamond 1/s);
  assert.doesNotMatch(r.text, /Damage \d|Stadium \d/);
  assert.match(r.text, new RegExp(`<img src="/media/accounts/${a.id}/avatar\\?v=`));
  assert.match(r.text, new RegExp(`<span class="rk role tank"><span class="ri ri-tank" aria-hidden="true"></span><img class="rk-emblem" src="/media/ranks/diamond" alt=""><span class="rk-text"><span class="rk-div">Diamond </span><img class="rk-badge" src="/media/divisions/3" alt="3">`), "the rank emblem and division badge when OverFast gave them");
  assert.match(r.text, /<span class="rk role support"><span class="ri ri-support" aria-hidden="true"><\/span><span class="rk-text">Master 4/, "text only without one");
  assert.equal((await req("/media/ranks/diamond")).status, 200);
  assert.equal((await req("/media/divisions/3")).status, 200);
  assert.equal((await req("/media/divisions/4")).status, 404, "no badge seen for that number yet");
  assert.match(r.text, new RegExp(`<span class="rk role open"><span class="ri ri-open" style="--ri: url\\('/media/accounts/${a.id}/role/open\\?v=[^"]*'\\)" aria-hidden="true"></span><span class="rk-text">Diamond 1`), "open queue's flex icon");
  const flex = await req(`/media/accounts/${a.id}/role/open`);
  assert.equal(flex.status, 200, "fetched without the #icon fragment");
  assert.equal(flex.text, '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64"><g id="icon" fill="#fff"><circle cx="32" cy="32" r="20"/></g></svg>');
  assert.match(flex.headers.get("content-security-policy"), /sandbox/);

  r = await req(`/media/accounts/${a.id}/avatar`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/png");
  assert.equal((await req(`/media/accounts/${a.id}/namecard`)).status, 404, "a non-image answer is refused");

  // Refreshing with the same ranks adds no snapshots.
  await req(`/settings/accounts/${a.id}/refresh`, { method: "POST" });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM rank_snapshots").get().n, 3);

  r = await req("/settings/accounts", { method: "POST", form: { battletag: "Alt#2291" } });
  const alt = db.prepare("SELECT * FROM game_accounts WHERE account_name = 'Alt#2291'").get();
  assert.deepEqual([alt.shown, alt.fetch_status], [0, "not_found"]);
  await req(`/settings/accounts/${alt.id}/show`, { method: "POST" });
  r = await req("/profile");
  assert.match(r.text, /<h1>Alt<span class="tagno">#2291/);
  assert.match(r.text, /no public profile for Alt#2291/);
  await req(`/settings/accounts/${alt.id}/remove`, { method: "POST" });
  assert.equal(db.prepare("SELECT account_name FROM game_accounts WHERE shown = 1").get().account_name, "ROBO#11428", "removing the shown one shows the next");
});

test("a player ranked on PC and console chooses whose ranks show, and a refresh keeps the choice", async () => {
  const both = { ...SUMMARY, competitive: { ...SUMMARY.competitive, console: { season: 20, tank: { division: "ultimate", tier: 5 }, damage: null, support: null, open: null } } };
  let summary = SUMMARY;
  const { req, db } = await signedIn({ FETCH: async () => Response.json(summary) });
  await req("/settings/accounts", { method: "POST", form: { battletag: "ROBO#11428" } });
  const { id } = db.prepare("SELECT id FROM game_accounts").get();
  assert.doesNotMatch((await req("/settings")).text, /Show (console|PC) ranks/, "no choice with ranks on one platform");
  summary = both;
  await req(`/settings/accounts/${id}/refresh`, { method: "POST" });
  assert.match((await req("/settings")).text, /name="platform" value="console"><button class="btn sm">Show console ranks/);
  assert.match((await req("/profile")).text, /Diamond/);
  assert.equal((await req(`/settings/accounts/${id}/platform`, { method: "POST", form: { platform: "switch" } })).status, 400);
  const r = await req(`/settings/accounts/${id}/platform`, { method: "POST", form: { platform: "console" } });
  assert.equal(r.location, "/settings?saved=platform#accounts");
  await req(`/settings/accounts/${id}/refresh`, { method: "POST" });
  const profile = (await req("/profile")).text;
  assert.match(profile, /<span class="rk role tank">.*?Champion 5/);
  assert.doesNotMatch(profile, /Diamond/);
  assert.match((await req("/settings")).text, /Show PC ranks/);

  // The choice holds when its ranks are gone, and settings still offers the way back.
  summary = SUMMARY;
  await req(`/settings/accounts/${id}/refresh`, { method: "POST" });
  assert.doesNotMatch((await req("/profile")).text, /class="ranks"/);
  assert.match((await req("/settings")).text, /Show PC ranks/);
});

test("games and cues tables: heroes one per line, no Review link; If and Then columns with a grade bar", async () => {
  const { req, db } = await signedIn();
  const { cueId } = await makeGoalAndCue(req);
  const body = new URLSearchParams(logForm({ played_at: "2026-12-03T21:15" }));
  body.delete("hero");
  body.append("hero", "wu");
  body.append("hero", "kiri");
  let r = await req("/log", { method: "POST", form: body });
  const gameId = r.location.split("saved=")[1];
  r = await req("/games");
  assert.match(r.text, /<td class="when[^"]*"><a class="stretch" href="\/games\/[0-9A-Z]{26}">3 Dec<\/a><span>Thu 21:15<\/span>(<em class="qn">[^<]*<\/em>)?<\/td>/);
  assert.match(r.text, /<div class="hero-lines"><div>.*?Wuyang.*?<\/div><div>.*?Kiriko/s);
  assert.doesNotMatch(r.text, /Review →|class="arrow"/);
  const grade = (id, g) => db.prepare("INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES (?, ?, ?, ?, '2026-12-04T00:00:00Z')").run(id, cueId, gameId, g);
  grade("G1", "late");
  db.prepare("UPDATE cues SET if_text = 'Orisa has javelin up' WHERE id = ?").run(cueId);
  r = await req("/plan?h=*");
  assert.match(r.text, /<th>If<\/th><th>Then<\/th><th>Status<\/th><th>Automatic days<\/th><th[^>]*>Grades<\/th><th class="r">Seen<\/th>/);
  assert.match(r.text, /<a class="stretch" href="\/cues\/[0-9A-Z]{26}"><span class="if-icons"><span class="if-pic" title="Wuyang"><span class="portrait sm" data-i="W" aria-hidden="true"><img src="\/media\/heroes\/wuyang"[^>]*><\/span><span class="vh">Wuyang<\/span><\/span><span class="if-w">vs\.<\/span><span class="if-pic" title="Orisa">.*?<\/span><\/span><\/a><span class="if-extra">Orisa has javelin up<\/span><\/td>\s*<td class="then">Wait it out<\/td>/, "If is pictures: hero vs. hero; hand-typed if text shows under it");
  db.prepare("UPDATE cues SET if_text = 'Vs Orisa' WHERE id = ?").run(cueId);
  r = await req("/plan?h=*");
  assert.doesNotMatch(r.text, /class="if-extra"/, "the old tracker's imported 'Vs Orisa' isn't repeated under the pictures");
  db.prepare("UPDATE cues SET if_text = 'Orisa has javelin up' WHERE id = ?").run(cueId);
  assert.match(r.text, /<div class="gbar ic" role="img" aria-label="Late 1"/);
  assert.match(r.text, /<td class="r num muted">1<\/td>/);
  r = await req(`/cues/${cueId}`);
  assert.match(r.text, /<h2>When it came up<\/h2>/);
  assert.match(r.text, /Late <b class="num">1<\/b>/);
});

test("an older If folds into a pick when it only names one, else into the Then", async () => {
  const { foldOlderIf } = await import("../src/pages/cue-bits.js");
  const ref = { heroes: [{ id: "h-win", name: "Winston" }, { id: "h-ori", name: "Orisa" }], groups: [{ id: "g-dive", name: "Dive" }], maps: [{ id: "m-bus", name: "Busan" }] };
  assert.deepEqual(foldOlderIf(ref, { then_text: "x" }, "Vs Winston"), { picks: { enemy_ref: "h-win" } });
  assert.deepEqual(foldOlderIf(ref, { then_text: "x" }, "against dive."), { picks: { enemy_ref: "g-dive" } });
  assert.deepEqual(foldOlderIf(ref, { then_text: "x" }, "on Busan"), { picks: { map_id: "m-bus" } });
  // A slot already holding someone else isn't overwritten: the text goes to the Then.
  assert.deepEqual(foldOlderIf(ref, { scope: { enemy: ["h-ori"] }, then_text: "Hold sleep" }, "Vs Winston"), { then: "when vs Winston, hold sleep" });
  assert.deepEqual(foldOlderIf(ref, { then_text: "Wait it out behind cover" }, "Orisa has javelin up"), { then: "when Orisa has javelin up, wait it out behind cover" });
  assert.deepEqual(foldOlderIf(ref, { then_text: "Orisa: bait it" }, "When Enemy dives"), { then: "when enemy dives, Orisa: bait it" });
});

test("cue sentences read from the builder's If", async () => {
  const { cueSentence } = await import("../src/pages/cue-bits.js");
  assert.equal(cueSentence({ if_text: "As Ana, vs. Winston", then_text: "hold sleep until he commits bubble." }), "As Ana, vs. Winston, hold sleep until he commits bubble.");
  assert.equal(cueSentence({ if_text: "Orisa has javelin up", then_text: "Wait it out" }), "If Orisa has javelin up, then Wait it out.");
});

test("new cue: the If comes from the pickers; a hero alone is a goal; older if text is kept until cleared", async () => {
  const { req, db } = await signedIn();
  let r = await req("/cues/new");
  assert.doesNotMatch(r.text, /name="if_text"/);
  assert.match(r.text, /<h2 class="cue-k">If<\/h2>/);
  for (const n of ["me_ref", "map_id", "ally_ref", "enemy_ref"]) assert.match(r.text, new RegExp(`data-pick[^>]*>\\s*<select[^>]*name="${n}"`), `${n} is a searchable picker`);
  assert.match(r.text, /<template data-faces>/);
  const base = { then_text: "hold sleep", me_ref: "", map_id: "", part_id: "", ally_ref: "", enemy_ref: "", state: "learning" };
  r = await req("/cues/new", { method: "POST", form: { ...base, me_ref: heroId("Ana") } });
  assert.equal(r.status, 400);
  assert.match(r.text, /make it a goal instead/);
  r = await req("/cues/new", { method: "POST", form: base });
  assert.equal(r.status, 400);
  r = await req("/cues/new", { method: "POST", form: { ...base, me_ref: heroId("Ana"), enemy_ref: heroId("Winston") } });
  const id = r.location.split("/").pop();
  assert.equal(db.prepare("SELECT if_text FROM cues WHERE id = ?").get(id).if_text, "As Ana, vs. Winston");
  db.prepare("UPDATE cues SET if_text = 'Winston jumps the backline' WHERE id = ?").run(id);
  // Guided cleanup: the Cues tab points at it, Needs review links to its
  // edit form, which opens with the situation moved into the Then.
  r = await req("/plan?h=*");
  assert.match(r.text, /1 cue still has If text typed before the pickers/);
  assert.match(r.text, /Needs review <span class="faint">1</);
  r = await req("/plan?h=*&cues=review");
  assert.match(r.text, new RegExp(`href="/cues/${id}/edit">`));
  assert.match(r.text, /tag late[^>]*>older If/);
  assert.match((await req(`/cues/${id}`)).text, /Move it into the Then/);
  r = await req(`/cues/${id}/edit`);
  assert.doesNotMatch(r.text, /name="legacy_if"/);
  assert.match(r.text, /Typed before the pickers: <q>Winston jumps the backline<\/q>/);
  assert.match(r.text, /<textarea class="field" id="c-then" name="then_text"[^>]*>when Winston jumps the backline, hold sleep<\/textarea>/);
  await req(`/cues/${id}/edit`, { method: "POST", form: { ...base, then_text: "when Winston jumps the backline, hold sleep", me_ref: heroId("Ana"), enemy_ref: heroId("Winston"), was_if: "Winston jumps the backline" } });
  assert.deepEqual({ ...db.prepare("SELECT if_text, then_text FROM cues WHERE id = ?").get(id) }, { if_text: "As Ana, vs. Winston", then_text: "when Winston jumps the backline, hold sleep" });
  assert.doesNotMatch((await req("/plan?h=*")).text, /typed before the pickers/);
  // The edit kept the old wording as history, with no game: it is not a lesson.
  assert.deepEqual(db.prepare("SELECT match_id, before_then FROM cue_revisions WHERE cue_id = ?").all(id).map((x) => ({ ...x })).length, 1);
  assert.equal(db.prepare("SELECT match_id FROM cue_revisions WHERE cue_id = ?").get(id).match_id, null);
  assert.match((await req(`/cues/${id}`)).text, /Wording history[\s\S]*Edited/);
  r = await setup().req("/");
  const ifThen = [...r.text.matchAll(/<div class="cue-demo"><span class="k">(If|Then)<\/span><span>(.*?)<\/span><\/div>/g)].map((x) => `${x[1]}: ${x[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()}`);
  assert.deepEqual(ifThen, ["If: As Cassidy, vs. Tracer", "Then: flashbang to prevent her from blinking away"], "home example cue shows If and Then lines, the If built from pickers");
});

test("BattleTag Blizzard can't find by number: pick the profile from the name search, then fetch by Blizzard ID", async () => {
  const calls = [];
  const BID = "c0718ea5fe23c9f8b1a9%7C62c3242a6f2e388adf6df55a351acd37";
  const OTHER = "c0718ea5fe20c9fbb9a4%7C3cb8120353f58a848d5d2c452216b01b";
  const FETCH = async (url) => {
    url = String(url);
    calls.push(url);
    if (url.includes("/players?name=ROBO&")) return Response.json({ total: 2, results: [
      { player_id: BID, name: "ROBO", blizzard_id: BID, title: "6v6 Emerald", avatar: "https://cdn.example/a.png", last_updated_at: 1796431326, is_public: true },
      { player_id: OTHER, name: "ROBO", blizzard_id: OTHER, title: null, avatar: null, last_updated_at: 1796431128, is_public: true },
    ] });
    if (url.endsWith(`/players/${BID}/summary`)) return Response.json(SUMMARY);
    if (url === "https://cdn.example/a.png") return new Response("PNG", { headers: { "content-type": "image/png" } });
    return new Response("{}", { status: 404 });
  };
  const { req, db } = await signedIn({ FETCH });
  await req("/settings/accounts", { method: "POST", form: { battletag: "ROBO#11428" } });
  let a = db.prepare("SELECT * FROM game_accounts").get();
  assert.equal(a.fetch_status, "pick");
  assert.equal(JSON.parse(a.candidates_json).length, 2);
  let r = await req("/settings");
  assert.match(r.text, /6v6 Emerald/);
  assert.match(r.text, /This is me/);
  assert.equal((await req(`/media/accounts/${a.id}/candidate/0`)).status, 200);
  assert.equal((await req(`/media/accounts/${a.id}/candidate/1`)).status, 404);
  r = await req("/profile");
  assert.match(r.text, /Pick your profile/);
  r = await req(`/settings/accounts/${a.id}/pick`, { method: "POST", form: { blizzard_id: "deadbeefdeadbeef%7Cdeadbeefdeadbeef" } });
  assert.equal(r.status, 400, "only a listed profile can be picked");
  r = await req(`/settings/accounts/${a.id}/pick`, { method: "POST", form: { blizzard_id: BID } });
  assert.equal(r.location, "/settings?saved=picked#accounts");
  a = db.prepare("SELECT * FROM game_accounts").get();
  assert.deepEqual([a.blizzard_id, a.fetch_status, a.candidates_json], [BID, "ok", null]);
  assert.equal(calls.at(-1), `https://overfast-api.tekrop.fr/players/${BID}/summary`, "the ID goes in already encoded");
  r = await req("/profile");
  assert.match(r.text, /Diamond <\/span><img class="rk-badge" src="\/media\/divisions\/3" alt="3">/);
});

test("BattleTag lookup: a failed name search is an error, an empty one is not found", async () => {
  let search = () => new Response("down", { status: 503 });
  const FETCH = async (url) => (String(url).includes("/players?name=") ? search() : new Response("{}", { status: 404 }));
  const { req, db } = await signedIn({ FETCH });
  await req("/settings/accounts", { method: "POST", form: { battletag: "ROBO#11428" } });
  const account = () => db.prepare("SELECT * FROM game_accounts").get();
  assert.equal(account().fetch_status, "error", "OverFast being down doesn't mean the BattleTag is wrong");
  search = () => Response.json({ total: 0, results: [] });
  await req(`/settings/accounts/${account().id}/refresh`, { method: "POST" });
  assert.equal(account().fetch_status, "not_found");
});

test("pre-queue panel on Next up: goals for the last heroes played, groups first; heroes without a goal are named", async () => {
  const { req, db } = await signedIn();
  let r = await req("/");
  assert.match(r.text, /<h1[^>]*>Play<\/h1>/, "signed in after the first loop, the Play page");
  assert.doesNotMatch(r.text, /class="home-hero"/, "not the pitch");
  assert.match(r.text, /Before you queue/);
  assert.match(r.text, /No active goal/);

  const { goalId } = await makeGoalAndCue(req);
  r = await req("/goals/new", { method: "POST", form: { title: "Sleep only a dive", scope: heroId("Ana"), target_pct: "70", status: "active" } });
  assert.equal(r.status, 303, r.text);
  {
    const edit = (await req(`${r.location}/edit`)).text;
    assert.match(edit, /name="scope"[^]*?<template data-pick-rows>[^]*?<span class="sp-o" data-v="[^"]+" data-g="Heroes"[^>]*><span class="portrait" data-i="A"/, "goal form's For picker lists heroes with portraits");
    assert.doesNotMatch(edit, /<span class="tag">active<\/span>/, "a goal in the plan carries no status tag");
    assert.doesNotMatch(edit, /name="status"/, "no free Status picker");
  }
  await req("/goals/new", { method: "POST", form: { title: "Shoot from cover", scope: roleGroupId("Damage"), target_pct: "70", status: "active" } });
  await req("/goals/new", { method: "POST", form: { title: "Queued for later", scope: "", target_pct: "70", status: "queued" } });

  const recent = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 16);
  for (const hero of ["wu", "soj", "kiri"]) await req("/log", { method: "POST", form: logForm({ hero, played_at: recent }) });
  const old = await req("/log", { method: "POST", form: logForm({ hero: "rein", played_at: "2026-01-02T21:15" }) });
  const gameId = (await req("/log", { method: "POST", form: logForm({ hero: "wu", played_at: recent }) })).location.split("saved=")[1];
  const mh = db.prepare("SELECT id FROM match_heroes WHERE match_id = ?").get(gameId);
  addCount(db, "r1", mh.id, goalId, 7, 10);
  assert.ok(old.location);

  r = await req("/log");
  assert.doesNotMatch(r.text, /Before you queue/, "the log is for after the game");
  assert.doesNotMatch(r.text, /type="checkbox"[^>]*>counts|class="box/, "review progress is a word, not checkboxes");
  assert.match(r.text, /Not started/);
  r = await req("/");
  assert.match(r.text, /Not started/, "Next up lists the games to review");
  assert.match(r.text, /<dialog class="log-dlg" data-log-dlg/, "Quick log opens as a popup on Next up");
  assert.match(r.text, /data-reminder/, "the practice reminder sits in the sidebar when there is a goal");
  assert.match(r.text, /<option value="20" selected>20 seconds/, "20 seconds by default");
  assert.doesNotMatch((await req("/games")).text, /data-log-dlg/, "other pages keep the full-page log");
  const panelOf = (t) => t.slice(t.indexOf('class="goal-panel"'), t.indexOf("</section>", t.indexOf('class="goal-panel"')));
  let panel = panelOf(r.text);
  assert.match(panel, /Path to high ground/);
  assert.doesNotMatch(panel, /Wait it out/, "cues are never shown before a game");
  assert.doesNotMatch(panel, /Sleep only a dive/, "Ana wasn't played lately, so her goal stays out");
  assert.doesNotMatch(panel, /pq_hero|data-for/, "no per-hero picker");
  // One focus per game (Hayden, 2026-12-10): the Any hero goal is the only
  // "Current goal"; narrower goals wait below it, muted.
  assert.equal((panel.match(/class="pa-focus"/g) ?? []).length, 1, "a single focus goal");
  assert.match(panel, /class="pa-focus"[^]*Any hero/);
  assert.match(panel, /class="pq-wait"[^]*Queued for later/, "the next goal in the ranked list waits behind it: widest scope first");
  assert.doesNotMatch(panel, /your last \d heroes played/, "the label is gone; the last heroes still decide which goals show");
  assert.doesNotMatch(panel, /No goal of (its|their) own yet/, "the Any hero goal covers every recent hero");
  assert.match(panel, /7\/10/);

  // Played after the first batch, one hour apart: Sojourn last of all.
  for (const [i, hero] of ["ana", "lucio", "zen", "soj"].entries()) {
    await req("/log", { method: "POST", form: logForm({ hero, played_at: new Date(Date.now() - 86400000 + i * 3600000).toISOString().slice(0, 16) }) });
  }
  panel = panelOf((await req("/")).text);
  assert.doesNotMatch(panel, /your last/);
  assert.equal((panel.match(/class="pa-focus"/g) ?? []).length, 1, "still one focus");
  assert.match(panel, /class="pq-wait"[^]*Queued for later/, "waiting: the ranked list's next goal");
  assert.equal((panel.match(/class="pq-wt"/g) ?? []).length, 1, "only the next goal waits in view");
  assert.doesNotMatch(panel, /class="pq-wait"[^]*Sleep only a dive/, "later goals stay out of view");
  // A pinned goal is the only focus; the Any hero goal drops to the next list.
  const shoot = db.prepare("SELECT id FROM goals WHERE title = 'Shoot from cover'").get().id;
  await req("/plan/focus", { method: "POST", form: { g: shoot, h: "all" } });
  panel = panelOf((await req("/")).text);
  assert.equal((panel.match(/class="pa-focus"/g) ?? []).length, 1, "one focus with a pin");
  assert.match(panel, /class="pa-focus"[^]*Shoot from cover[^]*class="pq-wait"/, "the pinned goal is the focus");
  assert.match(panel, /class="pq-wait"[^]*Any hero/, "the Any hero goal waits in the next list");

  r = await req(`/goals/new?scope=${heroId("Kiriko")}`);
  assert.match(r.text, new RegExp(`value="${heroId("Kiriko")}" selected`), "the new-goal form takes the hero from the link");

  r = await req(`/games/${gameId}/edit`);
  assert.doesNotMatch(r.text, /Before you queue/, "not on the edit form");
});

// ---------- replay deadlines ----------

const NOTES = `<html><head><script>var x = "Overwatch Retail Patch Notes &ndash; January 1, 2020";</script></head><body>
<nav><a href="#patch-2026-11-16">Overwatch Retail Patch Notes &ndash; November 16, 2026</a></nav>
<div class="PatchNotes-patch PatchNotes-live"><div class="anchor" id="patch-2026-11-18"></div><div class="PatchNotes-date">November 18, 2026</div>
<h3 class="PatchNotes-patchTitle">Overwatch Retail Patch Notes &ndash; November 3, 2026 &ndash; Addendum</h3>
<h4>Addendum</h4><p>One change we missed.</p><blz-button href="#patch-2026-11-18">Top of post</blz-button></div>
<div class="PatchNotes-patch PatchNotes-live"><div class="anchor" id="patch-2026-11-17"></div><div class="PatchNotes-date">November 17, 2026</div>
<h3 class="PatchNotes-patchTitle">Technical Test Notes &ndash; November 17, 2026</h3>
<h4>About this Technical Test</h4><p>Hello, Heroes!</p><blz-button href="#patch-2026-11-17">Top of post</blz-button></div>
<div class="PatchNotes-patch PatchNotes-live"><div class="anchor" id="patch-2026-11-16"></div><div class="PatchNotes-date">November 16, 2026</div>
<h3 class="PatchNotes-patchTitle">Overwatch Retail Patch Notes &ndash; November 16, 2026</h3>
<h4>Hotfix Update</h4><p>Replay codes from the November 3 patch are still available.</p><blz-button href="#patch-2026-11-16">Top of post</blz-button></div>
<div class="PatchNotes-patch PatchNotes-live"><div class="anchor" id="patch-2026-11-10"></div><div class="PatchNotes-date">November 10, 2026</div>
<h3 class="PatchNotes-patchTitle">Overwatch Retail Patch Notes &#8211; November 10, 2026</h3>
<h4>Bug Fix Update</h4><p>Replay codes have been wiped.</p><p>Fixed a bug.</p><blz-button href="#patch-2026-11-10">Top of post</blz-button></div>
<div class="PatchNotes-patch PatchNotes-live"><div class="anchor" id="patch-2026-11-04"></div><div class="PatchNotes-date">November 4, 2026</div>
<h3 class="PatchNotes-patchTitle">Update on Unauthorized Peripheral Usage for Console Platforms</h3>
<p>Hello, Heroes!</p><blz-button href="#patch-2026-11-04">Top of post</blz-button></div>
<div class="PatchNotes-patch PatchNotes-live"><div class="anchor" id="patch-2026-11-03"></div><div class="PatchNotes-date">November 3, 2026</div>
<h3 class="PatchNotes-patchTitle">Overwatch 2 Retail Patch Notes - November 3, 2026</h3>
<h4>Reign of Talon - Season 5: A Grim Doctrine</h4><p>New hero balance.</p><blz-button href="#patch-2026-11-03">Top of post</blz-button></div>
<div class="PatchNotes-patch PatchNotes-live"><div class="anchor" id="patch-2026-10-27"></div><div class="PatchNotes-date">October 27, 2026</div>
<h3 class="PatchNotes-patchTitle">Overwatch Retail Patch Notes – October 28, 2026</h3>
<h4>Big Patch</h4><p>No word on replays here.</p><blz-button href="#patch-2026-10-27">Top of post</blz-button></div>
</body></html>`;

test("patch notes parse into wiped, kept and inferred patches", async () => {
  const { confirmEarlierPatches, parsePatchNotes } = await import("../src/data/ow/blizzard/patch-notes.ts");
  const found = parsePatchNotes(NOTES, "https://example.test/notes");
  confirmEarlierPatches(found);
  assert.deepEqual(found.map((p) => [p.version, p.title, p.wipes_replays, p.confirmed]), [
    ["2026-10-28", "Patch", 1, 0],
    ["2026-11-03", "Season 5", 1, 1],
    ["2026-11-10", "Bug fix update", 1, 1],
    ["2026-11-16", "Hotfix", 0, 1],
  ], "scripts, links, tests, announcements and addenda aren't patches; Oct 28 was posted a day early; Nov 3 is confirmed by the Nov 16 hotfix's wording");
  assert.equal(found[3].replay_note, "Replay codes from the November 3 patch are still available.");
  assert.equal(found[2].replay_note, "Replay codes have been wiped.");
  assert.match(found[1].replay_note, /the 2026-11-16 notes say: "Replay codes from the November 3 patch are still available\."/);
  assert.equal(found[3].released_at, "2026-11-16T19:00:00Z", "11:00 Pacific");
  const [coded] = parsePatchNotes('<div class="anchor" id="patch-2026-11-16"></div><h3 class="PatchNotes-patchTitle">Overwatch&nbsp;Retail Patch Notes &ndash; November&nbsp;16, 2026</h3><p>Replay&nbsp;codes from the November&#160;3, 2026 patch are still available.</p>', "https://example.test/notes");
  assert.deepEqual([coded.version, coded.wipes_replays, coded.replay_note], ["2026-11-16", 0, "Replay codes from the November 3, 2026 patch are still available."], "non-breaking spaces read as spaces");
});

// One post in Blizzard's markup, parsed.
const parsePost = async (body, date = "January 19, 2027") => {
  const { parsePatchNotes } = await import("../src/data/ow/blizzard/patch-notes.ts");
  return parsePatchNotes(`<div class="anchor" id="patch-2027-01-19"></div><h3 class="PatchNotes-patchTitle">Overwatch Retail Patch Notes – ${date}</h3>${body}`, "https://example.test/notes");
};

test("a patch is named by its heading, and only a launch is named for its season", async () => {
  for (const [heading, next, title] of [
    // Real openings, 2025 and 2026.
    ["Season 6: Chasing Shadows", "A mystery is unraveling in Overwatch Season 6.", "Season 6"],
    ["Season 19 – Haunted Masquerade", "Unmask Your Power.", "Season 19"],
    ["Season 16 - Stadium", "Enter the ultimate battleground.", "Season 16"],
    ["Reign of Talon: Season 3 - Into The Tiger's Den", "Reign of Talon - Season 3: Into the Tiger's Den takes Overwatch to a place.", "Season 3"],
    ["Season 18 continues - Blink, build, and flip the meta!", "Tracer is diving headfirst into Stadium midseason.", "Patch"],
    ["Stadium Continues!", "Midseason is bursting with style as Season 16 continues.", "Patch"],
    ["10th Anniversary", "The last 10 years, from Season 1 on.", "Patch"],
    ["6v6 Hero Updates", "Developer Comments: the Health pool changes in Season 6.", "Patch"],
    ["Hotfix Bug Fix Update", "This is a hotfix for bugs recently discovered.", "Hotfix"],
    ["Hero Balance Updates", "This hotfix includes small adjustments to the six newest heroes.", "Hotfix"],
    ["REPLAY CODES RESET", "This is a bug fix patch along with additional Stadium balance updates.", "Bug fix update"],
    ["Game Client Update", "This is a game client patch, alongside several bug fixes.", "Client update"],
    ["Hero Balance Changes", "Domina", "Patch"],
  ]) assert.equal((await parsePost(`<h4>${heading}</h4><p>${next}</p><p>Bug Fixes</p><p>Hotfix</p>`))[0].title, title, heading);
});

test("every replay wording Blizzard has used is read, and silence is left for an admin", async () => {
  for (const [line, wipes, confirmed] of [
    ["Replay codes have been wiped.", 1, 1],
    ["In-Game Replay Codes and Highlights from the previous patch are removed.", 1, 1],
    ["Replay codes are no longer available.", 1, 1],
    ["Replay codes have NOT been wiped.", 0, 1],
    ["Replay codes are still available.", 0, 1],
    ["Replay codes from the January 12 patch are still available.", 0, 1],
    ["Replay codes from January 12, 2027 patch are still available.", 0, 1],
    ["All replay codes from the January 12th patch are still available.", 0, 1],
    ["Replay codes from the January 12 patch and onwards are still available.", 0, 1],
    ["Replay codes from the January 12 update are still available.", 0, 1],
    ["In-game replay codes and highlights from the previous patch are still available.", 0, 1],
    ["Fixed a bug with replay codes.", 1, 0],
  ]) {
    const [p] = await parsePost(`<h4>Hotfix Update</h4><p>${line}</p>`);
    assert.deepEqual([p.wipes_replays, p.confirmed], [wipes, confirmed], line);
  }
  // Tags inside the sentence don't hide it, and the saved note reads as one line.
  const [bold] = await parsePost("<h4>Hotfix Update</h4><p>Replay codes from the <b>January <i>12</i></b> patch are <em>still</em> available.</p>");
  assert.deepEqual([bold.wipes_replays, bold.confirmed, bold.replay_note], [0, 1, "Replay codes from the January 12 patch are still available."]);
  const [not] = await parsePost("<h4>Hotfix Update</h4><p>Replay codes have <b>NOT</b> been wiped.</p>");
  assert.deepEqual([not.wipes_replays, not.confirmed], [0, 1]);
  const { confirmEarlierPatches, parsePatchNotes } = await import("../src/data/ow/blizzard/patch-notes.ts");
  const linked = parsePatchNotes(NOTES.replace("November 3 patch", "<b>November 3</b> patch"), "https://example.test/notes");
  confirmEarlierPatches(linked);
  assert.equal(linked.find((p) => p.version === "2026-11-03").confirmed, 1, "a date in bold still finds its patch");
});

test("a patch is confirmed by the next month's notes, across a new year too", async () => {
  const { fetchRecentPatches } = await import("../src/data/ow/blizzard/patch-notes.ts");
  const post = (date, line) => `<div class="anchor" id="patch-2026-01-01"></div><h3 class="PatchNotes-patchTitle">Overwatch Retail Patch Notes – ${date}</h3><h4>Update</h4><p>${line}</p>`;
  for (const [now, earlier, later, line, expected] of [
    ["2026-12-05", ["2026/11", "November 30, 2026"], ["2026/12", "December 2, 2026"], "Replay codes from the November 30 patch are still available.", [["2026-11-30", 1, 1], ["2026-12-02", 0, 1]]],
    ["2027-01-10", ["2026/12", "December 16, 2026"], ["2027/01", "January 6, 2027"], "Replay codes from the December 16 patch are still available.", [["2026-12-16", 1, 1], ["2027-01-06", 0, 1]]],
    // Notes that name no patch confirm only themselves.
    ["2026-12-05", ["2026/11", "November 30, 2026"], ["2026/12", "December 2, 2026"], "Replay codes are still available.", [["2026-11-30", 1, 0], ["2026-12-02", 0, 1]]],
  ]) {
    const pages = { [earlier[0]]: post(earlier[1], "Big patch."), [later[0]]: post(later[1], line) };
    const { found, errors } = await fetchRecentPatches(Date.parse(`${now}T00:00:00Z`), async (url) => new Response(pages[url.split("/live/")[1].slice(0, 7)]));
    assert.deepEqual(errors, []);
    assert.deepEqual(found.map((p) => [p.version, p.wipes_replays, p.confirmed]), expected, `${now}: ${line}`);
  }
});

test("a patch's date is read from its title, and a date that doesn't exist is skipped", async () => {
  for (const [date, version] of [
    ["January 1, 2027", "2027-01-01"], ["December 31, 2026", "2026-12-31"], ["Sept. 8, 2026", "2026-09-08"], ["February 29, 2028", "2028-02-29"],
    ["February 29, 2027", undefined], ["February 31, 2027", undefined], ["April 31, 2027", undefined], ["May 0, 2027", undefined], ["Smarch 3, 2027", undefined],
  ]) assert.equal((await parsePost("<h4>Hotfix Update</h4>", date))[0]?.version, version, date);
});

test("a post that mentions a coming season doesn't start it", async () => {
  const { db, env } = setup();
  const { recordDetected } = await import("../src/data/ow/patches.ts");
  const starts = () => db.prepare("SELECT starts_at FROM ow_seasons WHERE era = '2026' AND number = 7").get()?.starts_at;
  await recordDetected(env.DB, await parsePost("<h4>Winter Event</h4><p>Play now, before Season 7 begins on February 9.</p>"));
  assert.equal(starts(), undefined);
  await recordDetected(env.DB, await parsePost("<h4>Season 7: Thaw</h4><p>It begins.</p>", "February 9, 2027"));
  assert.equal(starts(), "2027-02-09T19:00:00Z");
});

test("the watcher records new patches, updates expected ones and leaves confirmed ones", async () => {
  const { db, env } = setup();
  clearPatches(db);
  db.prepare("INSERT INTO ow_game_patches (id, released_at, version, title, wipes_replays, confirmed) VALUES ('PEXPECT', '2026-11-16T18:00:00Z', '2026-11-16', 'Season 6', 1, 0)").run();
  db.prepare("INSERT INTO ow_game_patches (id, released_at, version, title, wipes_replays, confirmed, replay_note) VALUES ('PKEEP', '2026-11-10T19:00:00Z', '2026-11-10', 'Bug fix', 0, 1, 'hand-checked')").run();
  const urls = [];
  env.FETCH = async (url) => {
    urls.push(url);
    return new Response(url.includes("/2026/11/") ? NOTES : "<html>nothing</html>", { status: 200 });
  };
  const { syncOverwatchPatches } = await import("../src/data/ow/blizzard/sync-patches.ts");
  const report = await syncOverwatchPatches(env, { nowMs: Date.parse("2026-11-20T00:00:00Z") });
  assert.deepEqual(urls, ["https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/11/", "https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/10/"]);
  assert.deepEqual(report.errors, []);
  const rows = Object.fromEntries(db.prepare("SELECT version, title, wipes_replays, confirmed, released_at, replay_note FROM ow_game_patches").all().map((r) => [r.version, { ...r }]));
  assert.deepEqual(Object.keys(rows).sort(), ["2026-10-28", "2026-11-03", "2026-11-10", "2026-11-16"]);
  assert.equal(rows["2026-10-28"].confirmed, 0, "inferred from silence: an admin confirms it");
  assert.equal(rows["2026-11-03"].confirmed, 1);
  assert.deepEqual([rows["2026-11-16"].wipes_replays, rows["2026-11-16"].confirmed, rows["2026-11-16"].title, rows["2026-11-16"].released_at], [0, 1, "Season 6", "2026-11-16T18:00:00Z"],
    "the expected row takes the notes' word, keeps its title and time");
  assert.equal(rows["2026-11-10"].replay_note, "hand-checked", "confirmed rows are never touched");
  const again = await syncOverwatchPatches(env, { nowMs: Date.parse("2026-11-20T00:00:00Z") });
  assert.deepEqual(again.changes, [], "a second run changes nothing");

  env.FETCH = async () => new Response("down", { status: 503 });
  const down = await syncOverwatchPatches(env, { nowMs: Date.parse("2026-11-20T00:00:00Z") });
  assert.equal(down.errors.length, 2);
});

test("patch list: public to read; the owner adds, confirms, edits and deletes", async () => {
  const anon = setup();
  let r = await anon.req("/reference/patches");
  assert.equal(r.status, 200);
  assert.match(r.text, /Season 6/, "the seeded expected patch");
  assert.doesNotMatch(r.text, /Add a patch/);
  r = await anon.req("/reference/patches", { method: "POST", form: { released_at: "2027-01-01T11:00" } });
  assert.equal(r.status, 401);

  const { req, db } = await signedIn();
  clearPatches(db);
  r = await req("/reference/patches", { method: "POST", form: { released_at: "2099-03-02T14:00", title: "Season 99", wipes_replays: "1", replay_note: "", source_url: "" } });
  assert.equal(r.status, 303, r.text);
  const p = { ...db.prepare("SELECT * FROM ow_game_patches").get() };
  assert.deepEqual([p.released_at, p.version, p.wipes_replays, p.confirmed], ["2099-03-02T19:00:00Z", "2099-03-02", 1, 0], "New York 14:00 = 19:00Z; unchecked = expected");
  r = await req("/reference/patches");
  assert.match(r.text, /Season 99 \(expected\) wipes replays/);
  assert.match(r.text, /<span class="tag late">expected<\/span>/);
  r = await req("/reference/patches", { method: "POST", form: { released_at: "2099-03-02T09:00", title: "dup", source_url: "" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /already a patch on 2099-03-02/);
  r = await req("/reference/patches", { method: "POST", form: { released_at: "2099-03-05T09:00", source_url: "javascript:alert(1)" } });
  assert.match(r.text, /https link/);
  r = await req(`/reference/patches/${p.id}/confirm`, { method: "POST" });
  assert.equal(db.prepare("SELECT confirmed FROM ow_game_patches").get().confirmed, 1);
  r = await req(`/reference/patches/${p.id}/edit`);
  assert.match(r.text, /<h1>Edit Season 99<\/h1>/, "the edit form is its own page, headed by the patch");
  assert.doesNotMatch(r.text, /<table class="patches">/, "the list stays on its own page");
  assert.match((await req("/reference/patches/new")).text, /<h1>Add a patch<\/h1>/);
  assert.match((await req("/reference/patches")).text, /href="\/reference\/patches\/new"/);
  r = await req(`/reference/patches/${p.id}/edit`, { method: "POST", form: { released_at: "2026-12-01T14:00", title: "Old", wipes_replays: "1", confirmed: "1", source_url: "" } });
  assert.equal(r.status, 303);

  // A game played before it now points at nothing; one after points at it.
  r = await req("/log", { method: "POST", form: logForm({ played_at: "2026-12-02T20:00" }) });
  const after = r.location.split("saved=")[1];
  assert.equal(db.prepare("SELECT patch_id FROM ow_match_log WHERE id = ?").get(after).patch_id, p.id);
  r = await req(`/reference/patches/${p.id}/delete`, { method: "POST" });
  assert.equal(r.status, 303);
  assert.equal(db.prepare("SELECT patch_id FROM ow_match_log WHERE id = ?").get(after).patch_id, null);
});

test("a patch from the notes stays deleted, and moving its date doesn't add it twice", async () => {
  const { req, db, env } = await signedIn();
  clearPatches(db);
  const { recordDetected } = await import("../src/data/ow/patches.ts");
  const notes = { version: "2026-12-15", released_at: "2026-12-15T19:00:00Z", title: "Patch", wipes_replays: 1, confirmed: 0, replay_note: "n", source_url: "https://x" };
  const sync = () => recordDetected(env.DB, [notes]);
  const patches = () => db.prepare("SELECT id, version, released_at, from_notes FROM ow_game_patches").all().map((p) => ({ ...p }));
  const form = { released_at: "2026-12-16T14:00", title: "Patch", wipes_replays: "1", replay_note: "n", source_url: "https://x" };

  await sync();
  const [{ id }] = patches();
  assert.equal((await req(`/reference/patches/${id}/edit`, { method: "POST", form })).status, 303);
  const moved = [{ id, version: "2026-12-15", released_at: "2026-12-16T19:00:00Z", from_notes: 1 }];
  assert.deepEqual(patches(), moved);
  assert.deepEqual(await sync(), []);
  assert.deepEqual(patches(), moved, "the sync recognises it");
  notes.replay_note = "changed";
  assert.equal((await sync()).length, 1);
  assert.deepEqual(patches(), moved, "new text in the notes doesn't move the date back");

  assert.match((await req(`/reference/patches/${id}/edit`)).text, /won't add it back/);
  await req(`/reference/patches/${id}/delete`, { method: "POST" });
  assert.deepEqual(await sync(), []);
  assert.deepEqual(patches(), []);

  // Added again by hand: no longer ignored, and the sync finds it.
  await req("/reference/patches", { method: "POST", form: { ...form, released_at: "2026-12-15T14:00", confirmed: "1" } });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ow_ignored_patches").get().n, 0);
  assert.deepEqual(await sync(), []);
  assert.deepEqual(patches().map((p) => [p.version, p.from_notes]), [["2026-12-15", 1]]);
});

test("deleting an expected patch doesn't hide the real one", async () => {
  const { req, db, env } = await signedIn();
  clearPatches(db);
  const { recordDetected } = await import("../src/data/ow/patches.ts");
  await req("/reference/patches", { method: "POST", form: { released_at: "2027-03-02T14:00", title: "Rumor", source_url: "" } });
  await req(`/reference/patches/${db.prepare("SELECT id FROM ow_game_patches").get().id}/delete`, { method: "POST" });
  const added = await recordDetected(env.DB, [{ version: "2027-03-02", released_at: "2027-03-02T19:00:00Z", title: "Patch", wipes_replays: 0, confirmed: 1, replay_note: "n", source_url: "https://x" }]);
  assert.equal(added.length, 1);
});

test("only an admin can sync OverFast from the game data page", async () => {
  const answers = {
    "/roles": [{ key: "tank", name: "Tank", icon: "https://cdn.test/tank.svg", description: "Leads." }],
    "/heroes": [{ key: "ana", name: "Ana", portrait: "https://cdn.test/ana.png", role: "support", subrole: "", gamemodes: ["quickplay"] }],
    "/gamemodes": [{ key: "control", name: "Control" }],
    "/maps": [{ key: "busan", name: "Busan", gamemodes: ["control"], uses: ["standard"], screenshot: "https://cdn.test/busan.jpg" }],
  };
  let calls = 0;
  let down = false;
  const FETCH = async (url) => {
    calls++;
    const { host, pathname } = new URL(url);
    if (host === "cdn.test") return new Response("png", { headers: { "content-type": "image/png" } });
    if (down) return new Response("", { status: 503 });
    return answers[pathname] ? Response.json(answers[pathname]) : Response.json({ abilities: [{ name: "Roll", description: "Rolls." }], perks: { minor: [], major: [] } });
  };
  const s = await signedIn({ FETCH });
  const button = /action="\/reference\/facts\/sync"/;

  // Signed out, then signed in without admin.
  const anon = setup({ FETCH });
  assert.doesNotMatch((await anon.req("/reference/facts?synced=1.1.0")).text, /Sync OverFast now|hero page read/);
  assert.equal((await anon.req("/reference/facts/sync", { method: "POST", form: { x: "1" } })).status, 401);
  s.db.prepare("UPDATE users SET is_admin = 0").run();
  assert.doesNotMatch((await s.req("/reference/facts?synced=1.1.0")).text, /Sync OverFast now|hero page read/);
  assert.equal((await s.req("/reference/facts/sync", { method: "POST", form: { x: "1" } })).status, 404);
  assert.equal(calls, 0, "nothing was fetched");
  s.db.prepare("UPDATE users SET is_admin = 1").run();

  assert.match((await s.req("/reference/facts")).text, button);
  assert.equal((await s.req("/media/heroes/ana")).status, 404, "no address until a sync");
  let r = await s.req("/reference/facts/sync", { method: "POST", form: { x: "1" } });
  assert.equal(r.status, 303);
  assert.match(r.location, /^\/reference\/facts\?synced=[1-9]\d*\.20\.0$/);
  assert.match((await s.req(r.location)).text, /added or changed in OverFast&#39;s role, hero, map and mode lists\. 20 hero pages read\./);
  assert.equal((await s.req("/media/heroes/ana")).status, 200);
  assert.equal((await s.req("/media/maps/busan")).status, 200);

  down = true;
  r = await s.req("/reference/facts/sync", { method: "POST", form: { x: "1" } });
  assert.match(r.location, /synced=0\.0\.23$/, "three lists and 20 hero pages failed");
  assert.match((await s.req(r.location)).text, /23 errors, see the Worker logs/);
});

test("a coming wipe shows over the review queue and on games to review", async () => {
  const { req, db } = await signedIn();
  clearPatches(db);
  let r = await req("/log", { method: "POST", form: logForm({ played_at: "2026-12-02T20:00" }) });
  const old = r.location.split("saved=")[1];
  r = await req("/log", { method: "POST", form: logForm({ played_at: "2026-12-04T20:00" }) });
  const fresh = r.location.split("saved=")[1];
  db.prepare("INSERT INTO ow_game_patches (id, released_at, version, title, wipes_replays, confirmed) VALUES ('PPAST', '2026-12-03T19:00:00Z', '2026-12-03', 'Bug fix update', 1, 1)").run();
  const soon = new Date(Date.now() + 2 * 86400000).toISOString().replace(/\.\d+Z$/, "Z");
  db.prepare("INSERT INTO ow_game_patches (id, released_at, version, title, wipes_replays, confirmed) VALUES ('PSOON', ?, ?, 'Season 6', 1, 0)").run(soon, soon.slice(0, 10));
  r = await req("/log");
  assert.match(r.text, /<div class="notice due" role="status">Season 6 \(expected\) wipes replays [^<]+\. 1 game to review is still watchable until then\.<\/div>/);
  assert.match(r.text, /replay wiped/);
  assert.doesNotMatch(r.text, /review by /, "queue rows tag only wiped replays; the notice gives the date once");
  r = await req("/games?f=to_review");
  assert.match(r.text, /1 game to review is still watchable/);
  assert.match(r.text, /<span class="tag st late" title="[^"]+"><svg[^>]*>.*?<\/svg><span class="st-l">review by \d+ \w+<\/span><span class="st-s" aria-hidden="true">by \d+ \w+<\/span>/, "the games list tags each live game");
  r = await req(`/games/${fresh}/review`);
  assert.match(r.text, /Review by [^<]+, when Season 6 is expected to wipe replays\./);
  r = await req(`/games/${old}/review`);
  assert.match(r.text, /Wiped by the bug fix update on /);
});

test("ttl_days games expire a fixed time after they're played", async () => {
  const { replayState } = await import("../src/data/log/replay.js");
  const game = { replay_policy: "ttl_days", replay_ttl_days: 14 };
  const m = { played_at: "2026-12-01T00:00:00Z" };
  assert.deepEqual(replayState(game, [], m, Date.parse("2026-12-10T00:00:00Z")), { state: "due", at: "2026-12-15T00:00:00Z", patch: null });
  assert.equal(replayState(game, [], m, Date.parse("2026-12-16T00:00:00Z")).state, "wiped");
  assert.equal(replayState({ replay_policy: "none" }, [], m), null);
});

test("map banners and hero portraits: passed through for seeded slugs only", async () => {
  const calls = [];
  const FETCH = async (url) => {
    calls.push(url);
    return new Response("img", { headers: { "content-type": url.endsWith(".png") ? "image/png" : url.endsWith(".svg") ? "image/svg+xml" : "image/jpeg" } });
  };
  const { req, db } = setup({ FETCH });
  db.exec(`
    UPDATE ow_heroes SET portrait_url = 'https://cdn.test/ana.png' WHERE slug = 'ana';
    UPDATE ow_maps SET screenshot_url = 'https://cdn.test/busan.jpg' WHERE slug = 'busan';
    UPDATE ow_game_modes SET icon_url = 'https://cdn.test/control.svg' WHERE slug = 'control';
    INSERT INTO ow_role_facts (group_id, icon_url) SELECT id, 'https://cdn.test/tank.svg' FROM entity_groups WHERE kind = 'role' AND lower(name) = 'tank' AND owner_id IS NULL;
  `);
  let r = await req("/media/maps/busan");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.match(r.headers.get("cache-control"), /public/);
  r = await req("/media/heroes/ana");
  assert.equal(r.status, 200);
  assert.equal(r.text, "img");
  r = await req("/media/modes/control");
  assert.deepEqual([r.status, r.headers.get("content-type")], [200, "image/svg+xml"]);
  r = await req("/media/roles/tank");
  assert.deepEqual([r.status, r.headers.get("content-type")], [200, "image/svg+xml"]);
  assert.deepEqual(calls, ["https://cdn.test/busan.jpg", "https://cdn.test/ana.png", "https://cdn.test/control.svg", "https://cdn.test/tank.svg"], "only the saved addresses are fetched");
  assert.equal((await req("/media/heroes/mercy")).status, 404, "seeded but no address saved yet");
  assert.equal((await req("/media/heroes/not-a-hero")).status, 404);
  assert.equal((await req("/media/maps/evil")).status, 404);
  assert.equal((await req("/media/roles/healer")).status, 404, "only the game's roles");
  assert.equal(calls.length, 4, "nothing is fetched without a saved address");

  // The games table shows the banner and portraits.
  const s = await signedIn();
  const game = s.db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const map = s.db.prepare("SELECT id, mode_id FROM ow_maps WHERE slug = 'busan'").get();
  s.db.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id, source) VALUES ('01JIMPORTED000000000000000', '01JZERO0000000000000000000', ?, '2025-06-01T20:00:00Z', ?, ?, 'owdb')").run(game, map.id, map.mode_id);
  s.db.prepare("INSERT INTO match_heroes (id, match_id, hero_id) VALUES ('MH1', '01JIMPORTED000000000000000', (SELECT id FROM ow_heroes WHERE slug = 'ana'))").run();
  r = await s.req("/games");
  assert.match(r.text, /<div class="banner"><img src="\/media\/maps\/busan"[^>]*><div><b>Busan<\/b><span><span class="mi" style="--mi: url\('\/media\/modes\/control'\)" aria-hidden="true"><\/span>Control<\/span>/);
  assert.match(r.text, /<span class="portrait" data-i="A" aria-hidden="true"><img src="\/media\/heroes\/ana"/);
  r = await s.req("/games/01JIMPORTED000000000000000");
  assert.match(r.text, /<div class="map-banner"><img src="\/media\/maps\/busan"/);

  // Small art: the review's map tile, your hero by name, others as faces
  // named on hover; the log form's map tile and hero row portrait.
  s.db.prepare("INSERT INTO match_others (id, match_id, side, hero_id) VALUES ('MO1', '01JIMPORTED000000000000000', 'enemy', (SELECT id FROM ow_heroes WHERE slug = 'winston'))").run();
  r = await s.req("/games/01JIMPORTED000000000000000/review");
  assert.match(r.text, /<h1><span class="rv-map"><span class="mapthumb lg" aria-hidden="true"><img src="\/media\/maps\/busan"/);
  assert.match(r.text, /<span class="tok"><span class="portrait sm" data-i="A"[^>]*><img src="\/media\/heroes\/ana"[^>]*><\/span>Ana<\/span>/);
  assert.match(r.text, /<span class="rv-k">Against<\/span><div class="rv-line"><span class="faces"><span title="Winston" role="img" aria-label="Winston"><span class="portrait sm" data-i="W"/);
  assert.match(r.text, /<input type="radio" name="if_enemy" value="[^"]+"[^>]*><span class="portrait xs" data-i="W"/);
  r = await s.req("/games/01JIMPORTED000000000000000/edit");
  assert.match(r.text, /<span class="pic-slot" data-map-thumb><span class="mapthumb lg" aria-hidden="true"><img src="\/media\/maps\/busan"/);
  assert.match(r.text, /<span class="pic-slot" data-face><span class="portrait" data-i="A"/);
  assert.match(r.text, /<span class="pic-slot" data-face><span class="portrait empty"/, "spare rows start empty");
});

test("career-page sprite icons are cut out to scale", async () => {
  const { standaloneIcon } = await import("../src/lib/svg-icon.js");
  assert.equal(
    standaloneIcon('<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="a"/></defs><symbol id="icon" viewBox="0 0 30 20"><path d="M0 0h30v20z"/></symbol></svg>'),
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 30 20"><defs><linearGradient id="a"/></defs><path d="M0 0h30v20z"/></svg>',
  );
  assert.match(standaloneIcon('<svg width="40" height="40"><svg id="icon"><path d="M1 1"/></svg></svg>'), /viewBox="0 0 40 40"><path d="M1 1"\/><\/svg>$/, "falls back to the root's size");
  assert.doesNotMatch(standaloneIcon('<svg viewBox="0 0 8 8"><g id="icon" onclick="x()"><script>alert(1)</script><path d="M0 0"/></g></svg>'), /script|onclick/);
  assert.equal(standaloneIcon("not svg"), null);
});

test("group size: logged, carried to the next log, shown with queue and format", async () => {
  const { req, db } = await signedIn();
  let r = await req("/log");
  assert.match(r.text, /<input type="radio" name="stack_size" value="1" checked>Solo/, "solo by default");
  assert.match(r.text, /value="6"><span class="n-s">6<\/span><span class="n-l">6-stack<\/span>/);
  const fmt = db.prepare("SELECT id FROM ow_game_formats WHERE slug = '5v5_role'").get().id;
  r = await req("/log", { method: "POST", form: logForm({ stack_size: "3", format_id: fmt }) });
  assert.equal(r.status, 303, r.text);
  assert.equal(db.prepare("SELECT stack_size FROM ow_match_log").get().stack_size, 3);
  assert.match((await req("/log")).text, /name="stack_size" value="3" checked><span class="n-s">3<\/span><span class="n-l">Trio<\/span>/, "the last game's group carries over");
  r = await req("/games");
  assert.match(r.text, /<td class="when q-comp">.*?<em class="qn">Comp<\/em><\/td>/s, "queue colour and name on the Played cell");
  assert.match(r.text, /<i class="fmt">5v5 RQ<span class="fmt-n" title="Group of 3"><svg class="si"[\s\S]*?<\/svg>3<\/span><\/i>/, "format and group size badge on the map");
  r = await req("/log", { method: "POST", form: logForm({ stack_size: "9", played_at: "2026-12-03T22:15" }) });
  assert.equal(db.prepare("SELECT stack_size FROM ow_match_log ORDER BY played_at DESC").get().stack_size, null, "out of range is dropped");
});

// A second account, signed in straight through a session row.
async function asOther(s) {
  const { startSession } = await import("../src/lib/auth.js");
  s.db.prepare("INSERT INTO users (id, email, display_name, tz, setup_at) VALUES (?, ?, ?, ?, '2026-01-01T00:00:00Z')").run("01JOTHER000000000000000000", "other@example.com", "Other", "UTC");
  onboard(s.db, "01JOTHER000000000000000000", { flags: ["first_loop", "results_asked"] });
  const cookie = (await startSession(s.env, "01JOTHER000000000000000000")).split(";")[0];
  const send = async (path, { method = "GET", form } = {}) => {
    const headers = { cookie };
    let body;
    if (form) {
      body = new URLSearchParams(form);
      headers["content-type"] = "application/x-www-form-urlencoded";
      headers.origin = ORIGIN;
    }
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers, body, redirect: "manual" }), s.env);
    return { status: res.status, location: res.headers.get("location"), text: await res.text() };
  };
  // /profile/... forwards to /u/<you>/...; follow it like the main helper.
  return async (path, opts) => {
    const r = await send(path, opts);
    return !opts?.method && path.startsWith("/profile") && r.status === 303 && r.location.startsWith("/u/") ? send(r.location) : r;
  };
}

test("accounts only see their own games, goals, cues and check-ins", async () => {
  const s = await signedIn();
  let r = await s.req("/goals/new", { method: "POST", form: { title: "Team check before every engagement", scope: "", target_pct: "80", status: "active" } });
  const goalId = r.location.split("/goals/")[1];
  r = await s.req("/log", { method: "POST", form: logForm() });
  const gameId = r.location.split("saved=")[1];
  r = await s.req("/cues/new", { method: "POST", form: { me_ref: heroId("Wuyang"), enemy_ref: heroId("Orisa"), then_text: "stay behind cover", state: "learning" } });
  const cueId = (s.db.prepare("SELECT id FROM cues LIMIT 1").get() ?? {}).id;
  assert.match((await s.req(`/games/${gameId}/review`)).text, /data-tally="hit"[^>]*hidden>/, "tally buttons wait for /app.js");
  const other = await asOther(s);
  for (const path of [`/games/${gameId}`, `/games/${gameId}/edit`, `/games/${gameId}/review`, `/goals/${goalId}`, `/goals/${goalId}/edit`]) {
    assert.equal((await other(path)).status, 404, path);
  }
  assert.ok(cueId, "cue saved");
  assert.equal((await other(`/cues/${cueId}`)).status, 404);
  assert.equal((await other(`/cues/${cueId}/edit`)).status, 404);
  assert.equal((await other(`/games/${gameId}/delete`, { method: "POST", form: {} })).status, 404);
  assert.equal((await other(`/goals/${goalId}/edit`, { method: "POST", form: { title: "mine now", scope: "", target_pct: "80", status: "active" } })).status, 404);
  assert.ok(s.db.prepare("SELECT 1 FROM matches WHERE id = ?").get(gameId), "the other account can't delete it");
  assert.equal(s.db.prepare("SELECT title FROM goals WHERE id = ?").get(goalId).title, "Team check before every engagement");
  // Their own lists are empty, not the owner's.
  r = await other("/profile");
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.text, /Busan/);
  r = await other("/profile/goals");
  assert.doesNotMatch(r.text, /Team check before every engagement/);
});

test("only admins edit the patch list; custom hero groups stay with their owner", async () => {
  const s = await signedIn();
  const other = await asOther(s);
  assert.equal((await other("/reference/patches", { method: "POST", form: { version: "2030-01-01", title: "x" } })).status, 404);
  assert.doesNotMatch((await other("/reference/patches")).text, /action="\/reference\/patches"/);
  const gameId = s.db.prepare("SELECT id FROM games LIMIT 1").get().id;
  s.db.prepare("INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name) VALUES (?, ?, ?, 'custom', 'hero', ?)").run("01JGROUP000000000000000000", "01JZERO0000000000000000000", gameId, "Zero's dive picks");
  assert.match((await s.req("/goals/new")).text, /Zero&#39;s dive picks/);
  assert.doesNotMatch((await other("/goals/new")).text, /Zero&#39;s dive picks/);
});

test("curated hero groups: listed on the reference page; partial members surface cues but never look narrow or pick a group goal", async () => {
  const { req, db, env } = await signedIn();
  let r = await req("/reference/heroes");
  assert.match(r.text, /<th scope="row">Speed supports/);
  assert.match(r.text, /Kiriko <span class="muted">\(ult\)<\/span>/);
  assert.match((await req("/cues/new")).text, /<optgroup label="Hero groups">[^]*Speed supports/);

  const speed = curatedGroupId("Speed supports");
  r = await req("/cues/new", { method: "POST", form: { then_text: "fight while it's up", me_ref: "", ally_ref: speed, enemy_ref: "", map_id: "", part_id: "", state: "learning" } });
  const cueId = r.location.split("/").pop();
  // Five games with an ally Kiriko: the cue comes up each time, marked as
  // only counting if she ulted. Four "Didn't come up" don't make it narrow.
  const games = [];
  for (let i = 0; i < 5; i++) {
    r = await req("/log", { method: "POST", form: logForm({ map: "kr", hero: "tracer", allies: "kiriko", enemies: "", played_at: `2026-11-2${i + 1}T20:00` }) });
    games.push(r.location.split("saved=")[1]);
  }
  for (let i = 0; i < 4; i++) {
    r = await req(`/games/${games[i]}/review`, { method: "POST", form: { [`g_${cueId}`]: "not_seen", action: "save" } });
    assert.equal(r.status, 303, r.text);
  }
  r = await req(`/games/${games[4]}/review`);
  assert.match(r.text, /data-cue="[^"]+" data-shown="0" data-came-up="0" data-partial>/, "partial-only games don't count toward the rate");
  assert.match(r.text, /<span class="why"[^>]*>only if Kiriko \(ult\)<\/span>/);
  assert.match(r.text, /<div class="dashed" data-narrow hidden>/);
  // With Lúcio the group fits in full: no hint, and the rate counts.
  r = await req("/log", { method: "POST", form: logForm({ map: "kr", hero: "tracer", allies: "lucio, kiriko", enemies: "", played_at: "2026-11-27T20:00" }) });
  r = await req(`/games/${r.location.split("saved=")[1]}/review`);
  assert.doesNotMatch(r.text, /only if/);
  assert.doesNotMatch(r.text, /data-partial/);

  // A group goal is for its full members only.
  const { loadRef } = await import("../src/data/ow/ref.js");
  const { pickGoal } = await import("../src/data/practice/goal-rank.js");
  const ref = await loadRef(env.DB, db.prepare("SELECT id FROM games LIMIT 1").get().id);
  const goals = [{ status: "live", scope_kind: "group", scope_ref: speed }];
  assert.equal(pickGoal(goals, ref, heroId("Lucio"), "2026-12-01T00:00:00Z"), goals[0]);
  assert.equal(pickGoal(goals, ref, heroId("Kiriko"), "2026-12-01T00:00:00Z"), null);
});

// A stand-in for the Email Service binding that keeps what was sent.
function mailbox() {
  const sent = [];
  return { sent, EMAIL: { send: async (m) => (sent.push(m), { messageId: String(sent.length) }) }, EMAIL_FROM: "Overlearn <login@overlearn.test>" };
}
const codeIn = (m) => m.text.match(/code is (\d{3}) (\d{3})/).slice(1).join("");
const linkIn = (m) => m.text.match(/(https:\S+\/login\/verify\?\S+)/)[1];

test("email code: a new email signs up, picks a handle, then lands where it was going", async () => {
  const box = mailbox();
  const { req, db } = setup({ ...box, APP_ORIGIN: ORIGIN });
  assert.match((await req("/login")).text, /Email me a code/);
  assert.equal((await req("/login", { method: "POST", form: { email: "nope" } })).status, 400);
  let r = await req("/login", { method: "POST", form: { email: " New.Player@Example.com ", next: "/profile/goals" } });
  assert.equal(r.status, 303);
  assert.match(r.location, /^\/login\/code\?c=[0-9A-Z]{26}&next=%2Fprofile%2Fgoals$/);
  assert.equal(box.sent.length, 1);
  assert.equal(box.sent[0].to, "new.player@example.com");
  assert.deepEqual(box.sent[0].from, { name: "Overlearn", email: "login@overlearn.test" });
  const row = db.prepare("SELECT * FROM login_codes").get();
  assert.doesNotMatch(row.code_hash, new RegExp(codeIn(box.sent[0])), "only the hash is stored");
  const id = r.location.match(/c=(\w+)/)[1];
  assert.match((await req(r.location)).text, /new\.player@example\.com/);

  // Wrong code: counted, explained.
  r = await req("/login/code", { method: "POST", form: { c: id, code: codeIn(box.sent[0]) === "000000" ? "111111" : "000000" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /4 tries left/);
  // Another code within a minute is refused without sending.
  r = await req("/login", { method: "POST", form: { email: "new.player@example.com" } });
  assert.equal(r.status, 429);
  assert.equal(box.sent.length, 1);

  r = await req("/login/code", { method: "POST", form: { c: id, code: codeIn(box.sent[0]).replace(/(\d{3})/, "$1 "), next: "/profile/goals" } });
  assert.equal(r.status, 303);
  assert.equal(r.location, "/welcome?next=%2Fprofile%2Fgoals");
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get("new.player@example.com");
  assert.ok(user && !user.setup_at && !user.is_admin);
  // Used codes don't work twice.
  assert.equal((await req("/login/code", { method: "POST", form: { c: id, code: codeIn(box.sent[0]) } })).status, 400);

  // Until the handle is picked, signed-in pages wait.
  assert.match((await req("/log")).location, /^\/welcome\?next=%2Flog$/);
  assert.equal((await req("/goals/new", { method: "POST", form: { title: "x" } })).status, 403);
  r = await req("/welcome");
  assert.match(r.text, /data-tz/);
  r = await req("/welcome", { method: "POST", form: { username: "admin", tz: "America/Chicago", next: "/profile/goals" } });
  assert.match(r.text, /reserved/);
  r = await req("/welcome", { method: "POST", form: { username: "Kestrel_2", tz: "Not/AZone", battletag: "", next: "/profile/goals" } });
  assert.equal(r.status, 303);
  assert.equal(r.location, "/profile/goals");
  const done = db.prepare("SELECT * FROM users WHERE id = ?").get(user.id);
  assert.equal(done.username, "kestrel_2");
  assert.equal(done.tz, "UTC", "an unknown zone falls back");
  assert.ok(done.setup_at);
  assert.equal((await req("/log")).status, 200);
});

test("email link: shows a button, signs in on POST, and the owner keeps their account", async () => {
  const box = mailbox();
  const { req, db } = setup({ ...box, APP_ORIGIN: ORIGIN });
  await req("/login", { method: "POST", form: { email: "ZERO@example.com" } });
  const link = new URL(linkIn(box.sent[0]));
  let r = await req(link.pathname + link.search);
  assert.equal(r.status, 200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 0, "GET alone signs nobody in");
  r = await req("/login/verify", { method: "POST", form: { t: link.searchParams.get("t") } });
  assert.equal(r.status, 303);
  assert.equal(r.location, "/", "existing accounts skip the handle step");
  assert.equal(db.prepare("SELECT user_id FROM sessions").get().user_id, "01JZERO0000000000000000000");
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM users WHERE id <> '0000000000000000000STARTER'`).get().n, 1);
  r = await req("/login/verify", { method: "POST", form: { t: link.searchParams.get("t") } });
  assert.equal(r.status, 400, "single use");
});

test("email: no binding is a clear error and doesn't count against limits", async () => {
  const { req, db } = setup();
  const r = await req("/login", { method: "POST", form: { email: "a@example.com" } });
  assert.equal(r.status, 503);
  assert.match(r.text, /isn&#39;t set up/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM login_codes").get().n, 0);
});

test("email: five wrong codes use it up; Turnstile is checked when configured", async () => {
  const box = mailbox();
  const calls = [];
  const FETCH = async (url, init) => (calls.push(String(init.body)), new Response(JSON.stringify({ success: init.body.get("response") === "ok" })));
  const { req } = setup({ ...box, TURNSTILE_SECRET: "s", TURNSTILE_SITE_KEY: "k", FETCH });
  assert.match((await req("/login")).text, /data-sitekey="k"/);
  assert.equal((await req("/login", { method: "POST", form: { email: "b@example.com", "cf-turnstile-response": "bad" } })).status, 400);
  const r = await req("/login", { method: "POST", form: { email: "b@example.com", "cf-turnstile-response": "ok" } });
  assert.equal(r.status, 303);
  const id = r.location.match(/c=(\w+)/)[1];
  const right = codeIn(box.sent[0]);
  const wrong = right === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await req("/login/code", { method: "POST", form: { c: id, code: wrong } });
  const last = await req("/login/code", { method: "POST", form: { c: id, code: right } });
  assert.equal(last.status, 400);
  assert.match(last.text, /expired/);
});

test("first run: handle, first goal from an example, first log asks about win/loss, first review, the loop page once", async () => {
  const box = mailbox();
  const { req, db } = setup({ ...box, APP_ORIGIN: ORIGIN });
  let r = await req("/login", { method: "POST", form: { email: "new@example.com" } });
  const id = r.location.match(/c=(\w+)/)[1];
  r = await req("/login/code", { method: "POST", form: { c: id, code: codeIn(box.sent[0]) } });
  assert.equal(r.location, "/welcome");
  r = await req("/welcome", { method: "POST", form: { username: "newbie", tz: "Europe/Berlin", next: "/" } });
  assert.equal(r.location, "/start", "sign-up goes on to the first goal");
  const uid = db.prepare("SELECT id FROM users WHERE email = 'new@example.com'").get().id;

  // Home before a goal: the three steps, goal first.
  r = await req("/");
  assert.match(r.text, /Your first game/);
  assert.match(r.text, /href="\/start">Pick a goal/);

  // Examples at three scopes; picking one fills the normal goal form.
  r = await req("/start");
  assert.match(r.text, /Team check before every engagement/);
  assert.match(r.text, /Healbot during first peeks and power spikes/);
  assert.match(r.text, /Dodge roll towards cover, not to advance/);
  r = await req("/start?ex=1");
  assert.match(r.text, /value="Healbot during first peeks and power spikes"/);
  assert.match(r.text, new RegExp(`value="${roleGroupId("Support")}" selected`));
  r = await req("/start", { method: "POST", form: { title: "Healbot during first peeks and power spikes", scope: roleGroupId("Support"), target_pct: "80", success_text: "healing when it hit", failure_text: "" } });
  assert.equal(r.location, "/");
  const goal = db.prepare("SELECT * FROM goals WHERE user_id = ?").get(uid);
  assert.equal(db.prepare("SELECT group_id FROM item_scope WHERE goal_id = ?").get(goal.id).group_id, roleGroupId("Support"));
  assert.equal(goal.status, "live");
  r = await req("/");
  assert.match(r.text, /Healbot during first peeks and power spikes · on Support/);
  assert.match(r.text, /href="\/log">Log a game/);

  // First log: the side notes and the one-time win/loss question.
  r = await req("/log");
  assert.match(r.text, /First log/);
  assert.match(r.text, /name="track_results" value="1"/);
  r = await req("/log", { method: "POST", form: { ...logForm({ hero: "kiri", result: "win" }), track_results: "1" } });
  assert.equal(r.status, 303);
  const gameId = r.location.split("saved=")[1];
  let u = db.prepare("SELECT * FROM user_settings WHERE user_id = ?").get(uid);
  assert.equal(u.track_results, 1);
  assert.ok(db.prepare("SELECT at FROM user_flags WHERE user_id = ? AND key = 'results_asked'").get(uid));
  assert.equal(u.log_hints_left, 2);
  assert.equal(db.prepare("SELECT result FROM matches WHERE id = ?").get(gameId).result, "win");
  r = await req("/log");
  assert.doesNotMatch(r.text, /name="track_results"/, "asked once");
  assert.match(r.text, /name="result"/);

  // First review: guidance, then the loop page, shown once.
  r = await req(`/games/${gameId}/review`);
  assert.match(r.text, /Your first review/);
  assert.match(r.text, /None yet, which is expected/);
  const mh = db.prepare("SELECT id FROM match_heroes WHERE match_id = ?").get(gameId).id;
  r = await req(`/games/${gameId}/review`, { method: "POST", form: { [`goal_${mh}`]: goal.id, [`c_${mh}`]: "6", [`t_${mh}`]: "9", lesson_mode: "new", if_me: heroId("Kiriko"), if_enemy: heroId("Orisa"), then: "stand near a wall I can climb", action: "finish" } });
  assert.equal(r.location, "/start/done");
  r = await req("/start/done");
  assert.match(r.text, /That&#39;s one full loop/);
  assert.match(r.text, /6\/9/);
  assert.match(r.text, /As Kiriko, vs\. Orisa, stand near a wall I can climb\./);
  assert.ok(db.prepare("SELECT at FROM user_flags WHERE user_id = ? AND key = 'first_loop'").get(uid));
  r = await req("/");
  assert.doesNotMatch(r.text, /Your first game/);
  assert.match(r.text, /over·learn, verb/);
});

test("account: download everything as JSON; delete removes it all, and the only admin can't", async () => {
  const s = await signedIn();
  let r = await s.req("/goals/new", { method: "POST", form: { title: "Team check before every engagement", scope: "", target_pct: "80", status: "active" } });
  const goalId = r.location.split("/goals/")[1];
  r = await s.req("/log", { method: "POST", form: logForm() });
  const gameId = r.location.split("saved=")[1];
  const mh = s.db.prepare("SELECT id FROM match_heroes WHERE match_id = ?").get(gameId).id;
  await s.req(`/games/${gameId}/review`, { method: "POST", form: { [`goal_${mh}`]: goalId, [`c_${mh}`]: "6", [`t_${mh}`]: "9", lesson_mode: "new", if_me: heroId("Wuyang"), if_enemy: heroId("Orisa"), then: "stay behind cover", action: "finish" } });

  r = await s.req("/settings/export");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-disposition"), /attachment; filename="overlearn-export-\d{4}-\d\d-\d\d\.json"/);
  const data = JSON.parse(r.text);
  assert.equal(data.user.id, "01JZERO0000000000000000000");
  assert.equal(data.tables.matches.length, 1);
  assert.equal(data.tables.goal_counts[0].correct, 6);
  assert.equal(data.tables.cues.length, 1);
  assert.ok(!("sessions" in data.tables), "no session hashes");

  // The only admin is refused; a wrong confirmation is refused.
  assert.match((await s.req("/settings")).text, /Delete account/);
  r = await s.req("/settings/delete", { method: "POST", form: { confirm: "zero@example.com" } });
  assert.match(r.text, /only admin/);
  s.db.prepare("UPDATE users SET is_admin = 0 WHERE id <> '0000000000000000000STARTER'").run();
  r = await s.req("/settings/delete", { method: "POST", form: { confirm: "someone" } });
  assert.equal(r.status, 400);
  r = await s.req("/settings/delete", { method: "POST", form: { confirm: "ZERO@example.com" } });
  assert.equal(r.status, 303);
  assert.equal(r.location, "/?deleted=1");
  for (const t of ["users", "matches", "match_heroes", "goals", "goal_counts", "cues", "cue_revisions", "sessions"]) {
    // The starter-goals account and its goals are not anyone's data.
    const own = t === "users" ? `WHERE id <> '${STARTER}'` : t === "goals" ? `WHERE user_id <> '${STARTER}'` : "";
    assert.equal(s.db.prepare(`SELECT COUNT(*) AS n FROM ${t} ${own}`).get().n, 0, t);
  }
  assert.match((await s.req("/?deleted=1")).text, /were deleted/);
});

test("link previews: absolute OG tags per section, private links say so, staging stays out of search", async () => {
  const { req } = setup();
  const meta = (text, prop) => text.match(new RegExp(`<meta (?:property|name)="${prop}" content="([^"]*)"`))?.[1];
  const home = (await req("/")).text;
  assert.equal(meta(home, "og:title"), "Overlearn: a practice log for the coaching you already get");
  assert.match(meta(home, "og:image"), /^https:\/\/overlearn\.test\/og\/home\.png\?v=\w+$/);
  assert.equal(meta(home, "twitter:card"), "summary_large_image");
  assert.ok(!home.includes('name="robots"'));
  assert.match(home, /<link rel="icon" href="\/favicon\.svg\?v=\w+" type="image\/svg\+xml">/);

  const methods = (await req("/methods")).text;
  assert.equal(meta(methods, "og:title"), "Methods · Overlearn");
  assert.match(meta(methods, "og:image"), /\/og\/methods\.png/);
  assert.match(meta((await req("/reference/heroes")).text, "og:image"), /\/og\/reference\.png/);

  // A shared link to someone's page redirects a signed-out crawler to login.
  const login = (await req("/login?next=%2Fgames%2F01JZERO0000000000000000000")).text;
  assert.equal(meta(login, "og:title"), "A private page on Overlearn");
  assert.equal(meta(login, "robots"), "noindex");
  assert.equal(meta((await req("/login")).text, "og:title"), "Overlearn: Practice past correct.");

  assert.equal((await req("/robots.txt")).text, "User-agent: *\nAllow: /\n");
  const staging = setup({ APP_ORIGIN: "https://staging.overlearn.hayden.cool" });
  assert.equal((await staging.req("/robots.txt")).text, "User-agent: *\nDisallow: /\n");
  assert.equal(meta((await staging.req("/")).text, "robots"), "noindex");
});

test("profile badges: admin and coach follow the account; pilot and supporter are granted by an admin", async () => {
  const { req, db, signIn } = await signedIn();
  db.prepare("UPDATE users SET username = 'zero' WHERE id <> '0000000000000000000STARTER'").run();
  let r = await req("/profile");
  assert.match(r.text, /<ul class="badges" aria-label="Badges"><li class="bdg bdg-admin" title="Runs Overlearn/);
  assert.match(r.text, /href="\/admin\/users">Users</, "admins get the gear link");

  db.prepare("INSERT INTO users (id, email, display_name, username, setup_at) VALUES ('01JPLAYER00000000000000000', 'p@example.com', 'Pat', 'pat', '2026-01-01T00:00:00Z')").run();
  r = await req("/admin/users/badge", { method: "POST", form: { username: "@nobody", badge: "pilot", note: "" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /No player has the username @nobody/);
  r = await req("/admin/users/badge", { method: "POST", form: { username: "pat", badge: "admin", note: "" } });
  assert.equal(r.status, 400, "derived badges can't be granted");
  r = await req("/admin/users/badge", { method: "POST", form: { username: "@Pat", badge: "pilot", note: "first week" } });
  assert.equal(r.location, "/admin/users?saved=granted");
  await req("/admin/users/badge", { method: "POST", form: { username: "pat", badge: "supporter", note: "" } });
  r = await req("/admin/users");
  assert.match(r.text, /@pat <span class="faint">Pat<\/span>/);
  assert.match(r.text, /first week <span class="faint">\(by @zero\)/);
  assert.match(r.text, /Admin/);

  await signIn("01JPLAYER00000000000000000");
  db.prepare("INSERT INTO coach_profiles (id, user_id) VALUES ('c1', '01JPLAYER00000000000000000')").run();
  r = await req("/profile");
  const shown = [...r.text.matchAll(/class="bdg bdg-(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(shown, ["pilot", "supporter"], "coach is a status, not a badge; no admin");
  assert.doesNotMatch(r.text, /href="\/admin\/users"/);
  assert.equal((await req("/admin/users")).status, 404, "non-admins can't see the page");
  assert.equal((await req("/admin/users/badge", { method: "POST", form: { username: "pat", badge: "pilot" } })).status, 404);
  assert.deepEqual(JSON.parse((await req("/settings/export")).text).tables.user_badges.map((b) => b.badge).sort(), ["pilot", "supporter"]);

  await signIn("01JZERO0000000000000000000");
  r = await req("/admin/users/revoke", { method: "POST", form: { user_id: "01JPLAYER00000000000000000", badge: "pilot" } });
  assert.equal(r.location, "/admin/users?saved=revoked");
  assert.deepEqual(db.prepare("SELECT badge FROM user_badges").all().map((b) => b.badge), ["supporter"]);
});

test("pilot sign-ups: PILOT_SIGNUPS=1 gives new accounts the Pilot badge; off, nothing", async () => {
  for (const on of [true, false]) {
    const box = mailbox();
    const { req, db } = setup({ ...box, APP_ORIGIN: ORIGIN, ...(on ? { PILOT_SIGNUPS: "1" } : {}) });
    let r = await req("/login", { method: "POST", form: { email: "new@example.com", next: "/" } });
    const id = r.location.match(/c=(\w+)/)[1];
    r = await req("/login/code", { method: "POST", form: { c: id, code: codeIn(box.sent[0]), next: "/" } });
    assert.equal(r.status, 303);
    const rows = db.prepare("SELECT b.badge, b.note FROM user_badges b JOIN users u ON u.id = b.user_id WHERE u.email = 'new@example.com'").all();
    assert.deepEqual(rows.map((b) => ({ ...b })), on ? [{ badge: "pilot", note: "Signed up during the pilot" }] : []);
  }
});

// The reminder Hayden asked for: Pilot-for-everyone ends at the formal
// launch on overlearn.gg. Moving an env there with it still on fails CI.
test("PILOT_SIGNUPS is off in any env served from overlearn.gg", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  for (const line of toml.split("\n").filter((l) => /APP_ORIGIN\s*=\s*"https:\/\/([\w-]+\.)*overlearn\.gg"/.test(l))) {
    assert.doesNotMatch(line, /PILOT_SIGNUPS\s*=\s*"1"/, "Launching on overlearn.gg: set PILOT_SIGNUPS = \"0\" (new accounts stop getting the Pilot badge)");
  }
});

// ---------- one goal design everywhere ----------
// Hayden (2026-12-06): the home page example, the /log panel and the goals
// table drifted apart more than once. Goals render only from
// src/pages/goal-bits.js; these tests fail if a page builds its own.

test("goal markup lives only in goal-bits.js", async () => {
  const { readdirSync } = await import("node:fs");
  const dir = new URL("../src/pages/", import.meta.url);
  const own = [/class="goal-item/, /class="gi-[kt]/, /<th>Goal<\/th>/, /Goal on /, /Every hero/, /class="(?:hc|pq)-(?:item|goal|k|t|gt)\b/];
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "goal-bits.js")) {
    const src = readFileSync(new URL(f, dir), "utf8");
    for (const re of own) assert.doesNotMatch(src, re, `${f} builds goal markup itself (${re}); use goal-bits.js`);
  }
});

// Hayden (2026-12-10): any hero group (curated or role) shows the roles its
// full members cover, and hovering lists full members, then partial ones.
// "Any hero" has no tooltip. Groups are drawn only by layout.js groupFace.
test("hero group faces: roles icon + member tooltip, drawn only in layout.js", async () => {
  const { readdirSync } = await import("node:fs");
  const dir = new URL("../src/pages/", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "layout.js")) {
    assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8"), /grp-sq|grp-tip|has-tip/, `${f} draws a hero group itself; use slotFace in layout.js`);
  }
  const { req, db } = await signedIn();
  const gid = (name) => db.prepare("SELECT id FROM entity_groups WHERE name = ?").get(name).id;
  for (const [title, name] of [["Heal through the dive", "Speed supports"], ["Stay alive on the front line", "Tank"], ["Trade early", "Tank traders"]]) {
    await req("/goals/new", { method: "POST", form: { title, scope: gid(name), target_pct: "70", status: "active" } });
  }
  await req("/goals/new", { method: "POST", form: { title: "Cover before reload", scope: "", target_pct: "70", status: "queued" } });
  const t = (await req("/plan?h=*")).text;
  assert.match(t, /class="portrait grp-sq n1 has-tip[^>]*><span class="ri ri-support"/, "Speed supports (supports only) is one support icon");
  assert.match(t, /<span class="grp-tip" role="tooltip"><b>Speed supports<\/b><span class="gt-l">Full members<\/span>/);
  assert.match(t, /<span class="gt-l">Partial members <i>\(only part of a game\)<\/i><\/span>[^]*?<small>ult<\/small>/, "partial members listed with their note");
  assert.match(t, /<b>Tank<\/b><span class="gt-l">Full members<\/span>/, "role groups get the tooltip too");
  assert.doesNotMatch(t, /<b>Any hero<\/b>/, "Any hero has no tooltip");
});

test("the signed-out home's six-months card uses the app's own goal and cue renderers", async () => {
  const { text } = await setup().req("/");
  const card = text.slice(text.indexOf('class="goal-panel six-mo"'));
  assert.ok(card.includes('<div class="pa-focus"'), "the goal is the shared focus-goal row, with its plot");
  assert.match(card, /Dodge roll towards cover, not to advance/);
  assert.doesNotMatch(card, /Six months in/);
  assert.match(card, /class="if-icons|class="tok/, "cues read with pictures in their If");
  assert.match(card, /class="tag good">Automatic/);
  const { req } = await signedIn();
  await req("/goals/new", { method: "POST", form: { title: "Get to cover before every reload", scope: "", target_pct: "80", status: "active" } });
  const table = (await req("/plan?h=*")).text;
  assert.match(table, /class="goals-table pace-table overview"/);
  assert.match(table, /portrait any-sq sm[^]*?Any hero/, "the table names and pictures the scope the same way");
});

test("goal page: games at target stand out; Hero column only for multi-hero goals; one date format", async () => {
  const { req, db } = await signedIn();
  let r = await req("/goals/new", { method: "POST", form: { title: "Sleep only a dive", scope: heroId("Ana"), target_pct: "70", status: "active" } });
  const anaGoal = r.location.split("/").pop();
  r = await req("/goals/new", { method: "POST", form: { title: "Cover before reload", scope: "", target_pct: "70", status: "active" } });
  const anyGoal = r.location.split("/").pop();
  const ids = [];
  for (const hero of ["ana", "ana", "soj"]) ids.push((await req("/log", { method: "POST", form: logForm({ hero, played_at: "2026-12-03T21:15" }) })).location.split("saved=")[1]);
  const mh = ids.map((id) => db.prepare("SELECT id FROM match_heroes WHERE match_id = ?").get(id).id);
  addCount(db, "g1", mh[0], anaGoal, 9, 10);
  addCount(db, "g2", mh[1], anaGoal, 3, 10);
  addCount(db, "g3", mh[2], anyGoal, 5, 10);

  r = await req(`/goals/${anaGoal}`);
  assert.equal(r.status, 200, r.text);
  assert.equal((r.text.match(/<tr class="met">/g) ?? []).length, 1, "only the 9/10 game is at target");
  assert.doesNotMatch(r.text, /<th>Hero<\/th>/, "a one-hero goal has no Hero column");
  assert.match(r.text, /<td class="when"><a href="\/games\/[0-9A-Z]{26}">3 Dec<\/a><span>Thu 21:15<\/span><\/td>/, "same date cell as the game log");
  assert.match((await req(`/goals/${anyGoal}`)).text, /<th>Hero<\/th>/, "an Any hero goal keeps it");
});

test("a game with two heroes on one shared goal counts once", async () => {
  const { req, db } = await signedIn();
  let r = await req("/goals/new", { method: "POST", form: { title: "Cover before reload", scope: "", target_pct: "70", status: "active" } });
  const goal = r.location.split("/").pop();
  const id = (await req("/log", { method: "POST", form: logForm({ hero: "ana", played_at: "2026-12-03T21:15" }) })).location.split("saved=")[1];
  const first = db.prepare("SELECT * FROM match_heroes WHERE match_id = ?").get(id);
  const cols = Object.keys(first);
  const second = { ...first, id: "MH2".padEnd(26, "0"), hero_id: heroId("Kiriko"), ordinal: first.ordinal + 1 };
  db.prepare(`INSERT INTO match_heroes (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`).run(...cols.map((c) => second[c]));
  addCount(db, "s1", first.id, goal, 6, 10);
  addCount(db, "s2", second.id, goal, 8, 10);
  const { GOAL_GAMES } = await import("../src/data/practice/goals.js");
  const row = db.prepare(`SELECT COUNT(r.id) AS games, SUM(r.correct) AS correct, SUM(r.total) AS total FROM ${GOAL_GAMES} r WHERE r.goal_id = ?`).get(goal);
  assert.deepEqual({ ...row }, { games: 1, correct: 14, total: 20 }, "two heroes in one game pool into one counted game");
  assert.equal((await req(`/goals/${goal}`)).status, 200);
});

test("dates are formatted only by src/lib/time.js", async () => {
  const { readdirSync } = await import("node:fs");
  for (const dir of ["../src/pages/", "../src/data/", "../src/lib/"]) {
    const base = new URL(dir, import.meta.url);
    for (const f of readdirSync(base).filter((f) => f.endsWith(".js") && f !== "time.js")) {
      const src = readFileSync(new URL(f, base), "utf8");
      assert.doesNotMatch(src, /DateTimeFormat\([^;]*?\)\.format(?:ToParts)?\(|toLocale(?:Date|Time)?String/, `${f} formats a date itself; use fmtDate/fmtDateTime/whenCell`);
      assert.doesNotMatch(src, /<td class="num">\$\{fmtDate(?:Time)?\(/, `${f}: put dates in tables with whenCell`);
    }
  }
});

test("coaching: admin grants coach, invite link, consent, settings, ending", async () => {
  const s = await signedIn();
  s.db.prepare("UPDATE users SET username = 'zero' WHERE id = ?").run("01JZERO0000000000000000000");
  const other = await asOther(s);
  s.db.prepare("UPDATE users SET username = 'kes' WHERE id = ?").run("01JOTHER000000000000000000");

  // Not a coach yet: no Students page, no nav link.
  let r = await s.req("/coach");
  assert.equal(r.status, 404);
  assert.doesNotMatch((await s.req("/settings")).text, /href="\/coach"/);

  // Admin turns coaching on from the badges page.
  r = await s.req("/admin/users/coach", { method: "POST", form: { user_id: "01JZERO0000000000000000000", on: "1" } });
  assert.equal(r.status, 303);
  r = await s.req("/coach");
  assert.equal(r.status, 200);
  assert.match(r.text, /href="\/coach"[^>]*>Students<\/a>/);
  assert.match(r.text, /Make an invite link/);

  // A non-admin can't grant coaching.
  r = await other("/admin/users/coach", { method: "POST", form: { user_id: "01JOTHER000000000000000000", on: "1" } });
  assert.equal(r.status, 404);
  assert.equal((await other("/coach")).status, 404);

  r = await s.req("/coach/invites", { method: "POST" });
  assert.equal(r.location, "/coach?saved=invite");
  const code = s.db.prepare("SELECT invite_code FROM coach_students WHERE status = 'invited'").get().invite_code;
  assert.match(code, /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  r = await s.req("/coach");
  assert.match(r.text, new RegExp(`/join/${code}`));

  // Signed out, the link shows who's asking and a sign-in form that comes back here.
  r = await worker.fetch(new Request(`${ORIGIN}/join/${code}`), s.env);
  let text = await r.text();
  assert.equal(r.status, 200);
  assert.match(text, /Zero wants to coach you/);
  assert.match(text, new RegExp(`name="next" value="/join/${code}"`));

  // The coach's own link says so instead of offering to accept.
  assert.match((await s.req(`/join/${code}`)).text, /This is your own invite/);

  // The student sees what the coach will see, then accepts with check-ins shared.
  r = await other(`/join/${code.toLowerCase()}`);
  assert.match(r.text, /Zero will see/);
  assert.match(r.text, /Check-in summary/);
  r = await other(`/join/${code}`, { method: "POST", form: { share_checkins: "1" } });
  assert.equal(r.location, "/settings/coaching?saved=coach_added#coaching");
  const link = s.db.prepare("SELECT * FROM coach_students WHERE status = 'active'").get();
  assert.equal(link.student_id, "01JOTHER000000000000000000");
  assert.equal(link.share_checkins, 1);
  assert.equal(link.share_results, 0);
  assert.equal(link.invite_code, null, "the code is used up");
  assert.deepEqual(s.db.prepare("SELECT follower_id, followee_id, source FROM follows").all().map((f) => ({ ...f })), [{ follower_id: "01JOTHER000000000000000000", followee_id: "01JZERO0000000000000000000", source: "coach" }], "accepting makes the student follow the coach");

  // The code is used up.
  r = await other(`/join/${code}`);
  assert.equal(r.status, 404);
  assert.match(r.text, /doesn&#39;t work|doesn't work/);

  // Both sides see the link.
  assert.match((await s.req("/coach")).text, /@kes · since/);
  r = await other("/settings/coaching");
  assert.match(r.text, /id="coaching"/);
  assert.match(r.text, /@zero · coaching you since/);

  // A second invite to the same student: already coached.
  await s.req("/coach/invites", { method: "POST" });
  const code2 = s.db.prepare("SELECT invite_code FROM coach_students WHERE status = 'invited'").get().invite_code;
  assert.match((await other(`/join/${code2}`)).text, /already coaches you/);
  r = await other(`/join/${code2}`, { method: "POST", form: {} });
  assert.equal(r.location, "/settings/coaching#coaching");
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM coach_students WHERE status = 'active'").get().n, 1);

  // Cancel an invite; expired invites stop working.
  const inv2 = s.db.prepare("SELECT id FROM coach_students WHERE status = 'invited'").get().id;
  r = await s.req(`/coach/invites/${inv2}/cancel`, { method: "POST" });
  assert.equal(r.location, "/coach?saved=cancelled");
  await s.req("/coach/invites", { method: "POST" });
  s.db.prepare("UPDATE coach_students SET expires_at = '2020-01-01T00:00:00Z' WHERE status = 'invited'").run();
  const code3 = s.db.prepare("SELECT invite_code FROM coach_students WHERE status = 'invited'").get().invite_code;
  assert.equal((await other(`/join/${code3}`)).status, 404);

  // Sharing is the student's to change; the coach can't flip it.
  r = await s.req(`/settings/coaching/${link.id}`, { method: "POST", form: { share_results: "1" } });
  assert.equal(s.db.prepare("SELECT share_results FROM coach_students WHERE id = ?").get(link.id).share_results, 0);
  r = await other(`/settings/coaching/${link.id}`, { method: "POST", form: { share_results: "1" } });
  assert.equal(r.location, "/settings/coaching?saved=sharing#coaching");
  assert.deepEqual({ ...s.db.prepare("SELECT share_checkins, share_results FROM coach_students WHERE id = ?").get(link.id) }, { share_checkins: 0, share_results: 1 });

  // The student ends it; the row is kept as ended.
  r = await other(`/coaching/${link.id}/end`, { method: "POST", form: {} });
  assert.equal(r.location, "/settings/coaching?saved=coach_ended#coaching");
  assert.equal(s.db.prepare("SELECT status FROM coach_students WHERE id = ?").get(link.id).status, "ended");
  assert.doesNotMatch((await other("/settings/coaching")).text, /id="coaching"/);
  assert.doesNotMatch((await s.req("/coach")).text, /@kes · since/);

  // Removing the Coach badge takes coaching away and voids invites.
  r = await s.req("/admin/users/coach", { method: "POST", form: { user_id: "01JZERO0000000000000000000", on: "0" } });
  assert.equal((await s.req("/coach")).status, 404);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM coach_students WHERE status = 'invited'").get().n, 0);
});

test("coaching: assign goals and cues without a review, tagged from the coach", async () => {
  const s = await signedIn();
  s.db.prepare("UPDATE users SET username = 'zero' WHERE id = ?").run("01JZERO0000000000000000000");
  const other = await asOther(s);
  s.db.prepare("UPDATE users SET username = 'kes' WHERE id = ?").run("01JOTHER000000000000000000");
  await s.req("/admin/users/coach", { method: "POST", form: { user_id: "01JZERO0000000000000000000", on: "1" } });
  const gid = s.db.prepare("SELECT id FROM games LIMIT 1").get().id;
  s.db.prepare("INSERT INTO coach_students (id, coach_id, student_id, game_id, status, started_at) VALUES ('01JLINK0000000000000000001', '01JZERO0000000000000000000', '01JOTHER000000000000000000', ?, 'active', '2026-12-01T00:00:00Z')").run(gid);
  // The coach has a goal and a cue of their own; the student has an active any-hero goal and a queued one.
  await s.req("/goals/new", { method: "POST", form: { title: "Trade ults with the enemy tank", scope: "", target_pct: "70", status: "active" } });
  await s.req("/cues/new", { method: "POST", form: { then_text: "hold sleep for the dive", me_ref: heroId("Ana"), enemy_ref: heroId("Genji"), map_id: "", ally_ref: "", part_id: "", state: "learning" } });
  const myGoal = s.db.prepare("SELECT id FROM goals WHERE user_id = '01JZERO0000000000000000000'").get().id;
  const myCue = s.db.prepare("SELECT id FROM cues WHERE user_id = '01JZERO0000000000000000000'").get().id;
  const ins = s.db.prepare("INSERT INTO goals (id, user_id, game_id, title, target_pct, status, position) VALUES (?, '01JOTHER000000000000000000', ?, ?, 80, ?, ?)");
  ins.run("01JGOAL0000000000000000001", gid, "Mine active", "live", 1);
  ins.run("01JGOAL0000000000000000002", gid, "Team check before every engagement", "live", 2);

  let r = await s.req("/coach/assign/01JLINK0000000000000000001");
  assert.equal(r.status, 200);
  assert.match(r.text, /Find one you already have/);
  assert.match(r.text, /Trade ults with the enemy tank/);
  assert.match(r.text, /Starter goals: Support/);
  assert.match(r.text, /Or write a new goal/);
  assert.match((await s.req("/coach/assign/01JLINK0000000000000000001?kind=cue")).text, /hold sleep for the dive/);
  // Only that link's coach may open or post it.
  assert.equal((await other("/coach/assign/01JLINK0000000000000000001")).status, 404);
  const L = "/coach/assign/01JLINK0000000000000000001";
  assert.equal((await other(`${L}/pick`, { method: "POST", form: { pick: `g:${myGoal}` } })).status, 404);
  assert.equal((await s.req(`${L}/pick`, { method: "POST", form: {} })).status, 400, "nothing picked");
  assert.equal((await s.req(`${L}/pick`, { method: "POST", form: { pick: "g:01JNOTMINE00000000000000000" } })).status, 400, "only what the search offers");

  const teamCheck = `s:${starterId(s.db, "Team check before every engagement")}`;
  for (const pick of [`g:${myGoal}`, `c:${myCue}`, teamCheck, `s:${starterId(s.db, "Check the enemy ult count at every fight")}`]) {
    r = await s.req(`${L}/pick`, { method: "POST", form: { pick } });
    assert.equal(r.location, pick === teamCheck ? "/coach?saved=already" : "/coach?saved=assigned");
  }
  const rows = s.db.prepare("SELECT g.title, g.status, p.kind AS origin, p.from_user_id, g.author_id, g.position FROM goals g LEFT JOIN item_provenance p ON p.goal_id = g.id WHERE g.user_id = '01JOTHER000000000000000000' ORDER BY g.position").all();
  // "Team check..." is the student's already (skipped). The coach's goals
  // come first, in the order assigned, ahead of the student's own.
  assert.deepEqual(rows.map((x) => [x.title, x.status, x.origin]), [
    ["Trade ults with the enemy tank", "live", "coach"],
    ["Check the enemy ult count at every fight", "live", "coach"],
    ["Mine active", "live", null],
    ["Team check before every engagement", "live", null],
  ]);
  assert.equal(new Set(rows.map((x) => x.position)).size, 4);
  assert.deepEqual([rows[0].from_user_id, rows[0].author_id], ["01JZERO0000000000000000000", "01JZERO0000000000000000000"]);
  const cue = s.db.prepare("SELECT c.*, p.kind AS origin, p.from_user_id FROM cues c JOIN item_provenance p ON p.cue_id = c.id WHERE c.user_id = '01JOTHER000000000000000000'").get();
  assert.deepEqual([cue.origin, cue.from_user_id, cue.author_id, cue.state, cue.then_text], ["coach", "01JZERO0000000000000000000", "01JZERO0000000000000000000", "learning", "hold sleep for the dive"]);
  // Again: nothing doubled.
  for (const pick of [`g:${myGoal}`, `c:${myCue}`]) assert.equal((await s.req(`${L}/pick`, { method: "POST", form: { pick } })).location, "/coach?saved=already");
  // Or write a new goal right there: assigned, not added to the coach's own list.
  r = await s.req(`${L}/goal`, { method: "POST", form: { title: "", scope: "", target_pct: "70" } });
  assert.equal(r.status, 400);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM goals WHERE user_id = '01JOTHER000000000000000000'").get().n, 4);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM cues WHERE user_id = '01JOTHER000000000000000000'").get().n, 1);
  // The student sees where they came from, everywhere.
  assert.match((await other("/plan")).text, /From coach @zero/);
  assert.match((await other("/plan")).text, /From coach @zero/);
  // One notice for the whole assign (2 goals + 1 cue), none for the all-skipped repeat.
  const notes = s.db.prepare("SELECT * FROM notifications WHERE user_id = '01JOTHER000000000000000000'").all();
  assert.equal(notes.length, 1);
  assert.deepEqual([notes[0].kind, notes[0].goals_n, notes[0].cues_n, notes[0].read_at], ["assigned", 2, 1, null]);
  assert.match((await other("/")).text, /class="notif-link[^"]*"[^>]*aria-label="1 new notification"[^>]*><svg[^>]*>.*<\/svg><b>1<\/b>/);
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = '01JZERO0000000000000000000'").get().n, 0, "the coach isn't notified");
  r = await other("/notifications");
  assert.match(r.text, /Coach @zero<\/b> assigned you 2 goals and 1 cue/);
  assert.doesNotMatch((await other("/")).text, /notif-link[^>]*>[^]*?<\/svg><b>/, "reading clears the count");
  // Email: sent by default, not when the student opted out.
  const sent = [];
  s.env.EMAIL = { send: async (m) => sent.push(m) };
  s.env.EMAIL_FROM = "Overlearn <x@example.com>";
  const g2 = s.db.prepare("SELECT id FROM goals WHERE user_id = '01JZERO0000000000000000000'").get().id;
  s.db.prepare("INSERT INTO goals (id, user_id, game_id, title, target_pct, status, position) VALUES ('01JGOAL0000000000000000009', '01JZERO0000000000000000000', ?, 'Another goal', 80, 'live', 9)").run(gid);
  r = await s.req(`${L}/pick`, { method: "POST", form: { pick: "g:01JGOAL0000000000000000009" } });
  assert.equal(r.location, "/coach?saved=assigned");
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /Coach @zero assigned you 1 goal/);
  assert.equal(sent[0].to, s.db.prepare("SELECT email FROM users WHERE id = '01JOTHER000000000000000000'").get().email);
  assert.equal((await other("/settings/notifications", { method: "POST", form: {} })).location, "/settings/privacy?saved=notifications#notifications");
  s.db.prepare("INSERT INTO goals (id, user_id, game_id, title, target_pct, status, position) VALUES ('01JGOAL000000000000000000A', '01JZERO0000000000000000000', ?, 'Yet another', 80, 'live', 10)").run(gid);
  s.db.prepare("UPDATE notifications SET read_at = '2026-12-10T00:00:00Z'").run();
  await s.req(`${L}/pick`, { method: "POST", form: { pick: "g:01JGOAL000000000000000000A" } });
  assert.equal(sent.length, 1, "opted out: no email");
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = '01JOTHER000000000000000000'").get().n, 3, "still on-site");
  void g2;
});

test("coaching: a stranger can't end someone else's link", async () => {
  const s = await signedIn();
  s.db.prepare("INSERT INTO users (id, email, display_name, tz) VALUES ('01JTHIRD000000000000000000', 't@example.com', 'T', 'UTC')").run();
  s.db.prepare("INSERT INTO coach_profiles (id, user_id) VALUES ('01JCP00000000000000000000A', '01JTHIRD000000000000000000')").run();
  const other = await asOther(s);
  s.db.prepare("INSERT INTO coach_students (id, coach_id, student_id, game_id, status, started_at) SELECT '01JLINK0000000000000000000', '01JTHIRD000000000000000000', '01JOTHER000000000000000000', id, 'active', '2026-12-01T00:00:00Z' FROM games LIMIT 1").run();
  const r = await s.req("/coaching/01JLINK0000000000000000000/end", { method: "POST" });
  assert.equal(r.status, 404);
  assert.equal(s.db.prepare("SELECT status FROM coach_students").get().status, "active");
  assert.ok(other);
});

test("coaching: coach profile in Settings, on the profile and the invite page", async () => {
  const s = await signedIn();
  s.db.prepare("UPDATE users SET username = 'zero' WHERE id = ?").run("01JZERO0000000000000000000");
  const other = await asOther(s);

  // Not a coach: no Coaching tab, no Settings form, saving is refused.
  assert.equal((await s.req("/u/zero/coaching")).location, "/u/zero");
  assert.doesNotMatch((await s.req("/settings/coaching")).text, /id="coach-profile"/);
  assert.equal((await s.req("/settings/coach-profile", { method: "POST", form: { bio: "x" } })).status, 404);

  await s.req("/admin/users/coach", { method: "POST", form: { user_id: "01JZERO0000000000000000000", on: "1" } });
  let r = await s.req("/profile/coaching");
  assert.equal(r.status, 200);
  assert.match(r.text, /Nothing here yet/);
  assert.match(r.text, /class="coachline"/);
  assert.match((await s.req("/settings/coaching")).text, /id="coach-profile"/);

  // A bad link is refused and the form keeps what was typed.
  const ana = heroId("Ana"), kiriko = heroId("Kiriko");
  r = await s.req("/settings/coach-profile", { method: "POST", form: { bio: "Support main.", link0: "not a link at all" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /isn(&#39;|')t a link/);
  assert.match(r.text, /Support main\./);

  const form = new URLSearchParams({ bio: "Support main since 2019.", accepting_students: "1", rank_low: "master", rank_high: "gold", languages: "English, Spanish",
    link0: "twitch.tv/wrencoaches", how_title0: "Replay codes", how_detail0: "Send the code, not a recording." });
  const tank = roleGroupId("Tank"), support = roleGroupId("Support");
  for (const id of [tank, support, kiriko, ana]) form.append("pick", id);
  r = await s.req("/settings/coach-profile", { method: "POST", form });
  assert.equal(r.location, "/settings/coaching?saved=coach_profile#coach-profile");
  const cp = s.db.prepare("SELECT * FROM coach_profiles").get();
  assert.equal(cp.rank_low, "gold", "a reversed range is put in order");
  assert.equal(cp.rank_high, "master");
  assert.equal(cp.links, "https://twitch.tv/wrencoaches");
  assert.deepEqual(s.db.prepare("SELECT pick_id AS scope_ref FROM coach_profile_picks ORDER BY position").all().map((x) => x.scope_ref), [tank, support, kiriko, ana]);

  r = await s.req("/profile/coaching");
  assert.match(r.text, /Support main since 2019\./);
  assert.match(r.text, /Gold to Master/);
  assert.match(r.text, /<dt>Roles<\/dt>[\s\S]*Tank[\s\S]*Support[\s\S]*<dt>Specializes in<\/dt>[\s\S]*Kiriko[\s\S]*Ana/);
  assert.match(r.text, /href="https:\/\/twitch\.tv\/wrencoaches"/);
  assert.match(r.text, /Replay codes/);
  // The banner line shows on every tab, with the role from the heroes.
  r = await s.req("/profile");
  assert.match(r.text, /class="coachline"[\s\S]*Tank[\s\S]*Support[\s\S]*Gold to Master[\s\S]*Taking students[\s\S]*English, Spanish/);
  assert.match(r.text, /href="\/u\/zero\/coaching"/);

  // "All roles" picks every role and says so.
  const all = new URLSearchParams(form);
  all.set("all_roles", "1");
  await s.req("/settings/coach-profile", { method: "POST", form: all });
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM coach_profile_picks").get().n, 5);
  assert.match((await s.req("/profile/coaching")).text, /<dt>Roles<\/dt><dd>All roles<\/dd>/);

  // The invite page shows the bio and facts, not the links.
  await s.req("/coach/invites", { method: "POST" });
  const code = s.db.prepare("SELECT invite_code FROM coach_students WHERE status = 'invited'").get().invite_code;
  r = await other(`/join/${code}`);
  assert.match(r.text, /Support main since 2019\./);
  assert.match(r.text, /Gold to Master/);
  assert.doesNotMatch(r.text, /twitch\.tv\/wrencoaches/);

  // One renderer: pages don't build the coach facts themselves.
  for (const f of ["src/pages/profile.js", "src/pages/coach.js", "src/pages/settings.js"]) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /class="(facts|coachline|how)"/, `${f} builds coach profile markup; use coach-bits.js`);
  }
});

test("log: Save and review now goes straight to the review; Enter keeps the review-later default first", async () => {
  const { req } = await signedIn();
  const page = (await req("/log")).text;
  assert.ok(page.indexOf("Save, review later") < page.indexOf('name="next" value="review"'), "review later stays the default submit");
  let r = await req("/log", { method: "POST", form: { ...logForm({ hero: "ana", played_at: "2026-12-03T21:15" }), next: "review" } });
  assert.equal(r.status, 303);
  assert.match(r.location, /^\/games\/\w+\/review$/);
  r = await req("/log", { method: "POST", form: logForm({ hero: "ana", played_at: "2026-12-03T21:20" }) });
  assert.match(r.location, /^\/log\?saved=/);
});

test("log: check-ins off in Settings hides the Check-in row entirely", async () => {
  const { req, db } = await signedIn();
  assert.match((await req("/log")).text, /<details class="lp-more lp-ci">\s*<summary><b>Check-in<\/b>/, "the check-in is its own fold, apart from Add detail");
  db.prepare("UPDATE user_settings SET track_checkins = 0").run();
  const page = (await req("/log")).text;
  assert.doesNotMatch(page, /Check-in|name="start"|name="now"|Coming in/);
});

test("log: Coming in carries over from the check-in before the Played time, not just before now", async () => {
  const { req, db } = await signedIn();
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  // 21:15 New York on 3 Dec is 02:15Z on 4 Dec; this check-in is 15 minutes before it.
  db.prepare("INSERT INTO checkins (id, user_id, game_id, phase, valence, arousal, created_at) VALUES ('c1', '01JZERO0000000000000000000', ?, 'now', -1, 1, '2026-12-04T02:00:00Z')").run(game);
  let r = await req("/log/carried?at=2026-12-03T21:15");
  assert.deepEqual(JSON.parse(r.text), { mood: "-1,1", text: "unpleasant, activated", note: "Carried over from your last game, 15 min before this one (outlined)" });
  r = await req("/log/carried?at=2026-12-03T23:15");
  assert.deepEqual(JSON.parse(r.text), { mood: null }, "outside the 30-minute window");
  assert.doesNotMatch((await req("/log")).text, /data-carried-note>Carried/, "nothing carries into a game played now");

  const comingIn = (id) => db.prepare("SELECT valence, arousal FROM checkins WHERE match_id = ? AND phase = 'coming_in'").get(id);
  let id = (await req("/log", { method: "POST", form: logForm({ hero: "ana", played_at: "2026-12-03T21:15" }) })).location.split("saved=")[1];
  assert.deepEqual({ ...comingIn(id) }, { valence: -1, arousal: 1 }, "saved from the check-in before the Played time");
  id = (await req("/log", { method: "POST", form: { ...logForm({ hero: "ana", played_at: "2026-12-03T21:16" }), start_skip: "1" } })).location.split("saved=")[1];
  assert.equal(comingIn(id), undefined, "left blank");
  id = (await req("/log", { method: "POST", form: { ...logForm({ hero: "ana", played_at: "2026-12-03T21:17" }), start: "2,0" } })).location.split("saved=")[1];
  assert.deepEqual({ ...comingIn(id) }, { valence: 2, arousal: 0 }, "a picked square wins");
  id = (await req("/log", { method: "POST", form: logForm({ hero: "ana", played_at: "2026-12-01T21:15" }) })).location.split("saved=")[1];
  assert.equal(comingIn(id), undefined, "no check-in near that time");
});

test("saved games: an empty Coming in takes the carry-over when the Played time is edited, unless left blank", async () => {
  const { req, db } = await signedIn();
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const comingIn = (id) => db.prepare("SELECT valence, arousal, created_at FROM checkins WHERE match_id = ? AND phase = 'coming_in'").get(id);
  const log = async (form) => (await req("/log", { method: "POST", form: { ...logForm({ hero: "ana", played_at: "2026-12-03T21:15" }), ...form } })).location.split("saved=")[1];
  const blank = await log({});
  const skipped = await log({ start_skip: "1" });
  assert.equal(comingIn(blank), undefined);
  assert.equal(db.prepare("SELECT coming_in_skipped FROM matches WHERE id = ?").get(skipped).coming_in_skipped, 1);
  // Both games' own After check-ins are at the same time; they must not count.
  db.prepare("INSERT INTO checkins (id, user_id, match_id, game_id, phase, valence, arousal, created_at) VALUES ('own', '01JZERO0000000000000000000', ?, ?, 'now', 2, 2, '2026-12-04T05:14:00Z')").run(blank, game);
  db.prepare("INSERT INTO checkins (id, user_id, game_id, phase, valence, arousal, created_at) VALUES ('c1', '01JZERO0000000000000000000', ?, 'now', -1, 1, '2026-12-04T05:00:00Z')").run(game);
  for (const id of [blank, skipped]) await req(`/games/${id}/edit`, { method: "POST", form: logForm({ hero: "ana", played_at: "2026-12-04T00:15" }) });
  assert.deepEqual({ ...comingIn(blank) }, { valence: -1, arousal: 1, created_at: "2026-12-04T05:15:00Z" }, "filled from the check-in before the new time");
  assert.equal(comingIn(skipped), undefined, "left blank stays blank");
});

test("migration 0028 backfills an empty Coming in from the check-in before each saved game", async () => {
  const { req, db } = await signedIn();
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const log = async (at) => (await req("/log", { method: "POST", form: logForm({ hero: "ana", played_at: at }) })).location.split("saved=")[1];
  const near = await log("2026-12-03T21:15");
  const far = await log("2026-12-01T21:15");
  const had = await log("2026-12-03T21:20");
  db.prepare("INSERT INTO checkins (id, user_id, match_id, game_id, phase, valence, arousal, created_at) VALUES ('x', '01JZERO0000000000000000000', ?, ?, 'coming_in', 0, 0, '2026-12-04T02:20:00Z')").run(had, game);
  db.prepare("INSERT INTO checkins (id, user_id, game_id, phase, valence, arousal, created_at) VALUES ('c1', '01JZERO0000000000000000000', ?, 'now', -1, 1, '2026-12-04T02:00:00Z')").run(game);
  const sql = readFileSync(new URL("../migrations/0028_coming_in_backfill.sql", import.meta.url), "utf8");
  // 0028 reads users.track_checkins, which moved to user_settings in 0065/0066.
  db.exec(sql.slice(sql.indexOf("INSERT INTO checkins")).replace("JOIN users u ON u.id = m.user_id", "JOIN user_settings u ON u.user_id = m.user_id"));
  const rows = (id) => db.prepare("SELECT valence, arousal, created_at FROM checkins WHERE match_id = ? AND phase = 'coming_in'").all(id).map((r) => ({ ...r }));
  assert.deepEqual(rows(near), [{ valence: -1, arousal: 1, created_at: "2026-12-04T02:15:00Z" }]);
  assert.deepEqual(rows(far), [], "nothing within 30 minutes");
  assert.deepEqual(rows(had), [{ valence: 0, arousal: 0, created_at: "2026-12-04T02:20:00Z" }], "an existing Coming in is kept");
});

test("Quick Play reviews are optional: never counted as owing a review, still reviewable", async () => {
  const { req, db } = await signedIn();
  clearPatches(db);
  const qp = (await req("/log", { method: "POST", form: logForm({ queue: "quickplay", played_at: "2026-12-03T20:15" }) })).location.split("saved=")[1];
  const comp = (await req("/log", { method: "POST", form: logForm({ played_at: "2026-12-03T21:15" }) })).location.split("saved=")[1];
  const list = (await req("/games?f=to_review")).text;
  assert.match(list, new RegExp(`/games/${comp}`));
  assert.doesNotMatch(list, new RegExp(`/games/${qp}`), "Quick Play isn't in To review");
  const all = (await req("/games?f=all")).text;
  assert.match(all, /<a class="btn quiet sm" href="[^"]+">Optional review<\/a>/);
  const nextUp = (await req("/")).text;
  assert.match(nextUp, new RegExp(`/games/${comp}/review`));
  assert.doesNotMatch(nextUp, new RegExp(`/games/${qp}/review`), "not in the review queue");
  assert.equal((await req(`/games/${qp}/review`)).status, 200, "still reviewable");
  db.prepare("UPDATE matches SET reviewed_at = '2026-12-04T03:00:00Z' WHERE id = ?").run(qp);
  assert.match((await req("/games?f=reviewed")).text, new RegExp(`/games/${qp}`));
});

test("Optional review leaves out Quick Play games whose replay has been wiped", async () => {
  const { req, db } = await signedIn();
  clearPatches(db);
  const old = (await req("/log", { method: "POST", form: logForm({ queue: "quickplay", played_at: "2026-12-03T20:15" }) })).location.split("saved=")[1];
  const fresh = (await req("/log", { method: "POST", form: logForm({ queue: "quickplay", played_at: "2026-12-06T20:15" }) })).location.split("saved=")[1];
  assert.match((await req("/games?f=optional")).text, new RegExp(`/games/${old}`), "before a wipe both are listed");
  db.prepare("INSERT INTO ow_game_patches (id, released_at, version, wipes_replays, confirmed) VALUES ('PW', '2026-12-05T05:00:00Z', 'x', 1, 1)").run();
  const list = (await req("/games?f=optional")).text;
  assert.doesNotMatch(list, new RegExp(`/games/${old}`), "the wiped game can't be reviewed any more");
  assert.match(list, new RegExp(`/games/${fresh}`));
  const all = (await req("/games?f=all")).text;
  const rowOf = (id) => all.slice(all.indexOf(`/games/${id}"`)).split("</tr>")[0];
  assert.doesNotMatch(rowOf(old), /Optional review/, "no Optional tag once the replay is gone");
  assert.match(rowOf(fresh), /Optional review/);
});

test("review habit leaves out unreviewed Quick Play games", async () => {
  const { reviewHabit } = await import("../src/data/stats/progress.js");
  const h = reviewHabit(
    [
      { played_at: "2026-12-01T00:00:00Z", reviewed_at: null, competitive: 0 },
      { played_at: "2026-12-01T00:00:00Z", reviewed_at: "2026-12-02T00:00:00Z", competitive: 0 },
      { played_at: "2026-12-01T00:00:00Z", reviewed_at: null, competitive: 1 },
    ],
    () => null,
  );
  assert.deepEqual([h.games, h.reviewed, h.optional], [2, 1, 1]);
});

test("review: the lesson is optional but expected (Nothing new this game is never ticked for you)", async () => {
  const { req, db } = await signedIn();
  const id = (await req("/log", { method: "POST", form: logForm() })).location.split("saved=")[1];
  let r = await req(`/games/${id}/review`);
  assert.match(r.text, /name="no_lesson" value="1" data-no-lesson>Nothing new this game/, "offered, not ticked");
  r = await req(`/games/${id}/review`, { method: "POST", form: { lesson_mode: "new", replay_code: "", action: "finish" } });
  assert.equal(r.location, `/games/${id}/review?saved=1`, "no lesson and no tick: not reviewed");
  r = await req(`/games/${id}/review`, { method: "POST", form: { lesson_mode: "new", replay_code: "", no_lesson: "1", action: "finish" } });
  assert.match(r.location, /reviewed=/);
  assert.deepEqual({ ...db.prepare("SELECT reviewed_at IS NOT NULL AS done, no_lesson FROM matches WHERE id = ?").get(id) }, { done: 1, no_lesson: 1 });
  assert.match((await req(`/games/${id}/review`)).text, /✓ nothing new this game/);

  const id2 = (await req("/log", { method: "POST", form: logForm({ played_at: "2026-12-03T22:15" }) })).location.split("saved=")[1];
  r = await req(`/games/${id2}/review`, { method: "POST", form: { lesson_mode: "new", replay_code: "", no_lesson: "1", if_me: heroId("Wuyang"), if_map: "1", then: "Hold the high ground.", action: "finish" } });
  assert.match(r.location, /reviewed=/);
  assert.equal(db.prepare("SELECT no_lesson FROM matches WHERE id = ?").get(id2).no_lesson, 0, "a typed lesson wins");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cues WHERE made_in_match_id = ?").get(id2).n, 1);
  assert.doesNotMatch((await req(`/games/${id2}/review`)).text, /data-no-lesson/, "not offered once a lesson exists");
});

test("cue pages say Automatic days, not streak", async () => {
  const { req } = await signedIn();
  const r = await req("/cues/new", { method: "POST", form: { then_text: "sleep the dive", me_ref: heroId("Ana"), enemy_ref: heroId("Winston"), map_id: "", ally_ref: "", part_id: "", state: "learning" } });
  const page = (await req(r.location)).text;
  assert.match(page, /<dt>Automatic days<\/dt>/);
  assert.doesNotMatch(page, /[Ss]treak</);
});

test("Next up shows one focus per hero, and the log counts that one", async () => {
  const { req, db } = await signedIn();
  const mk = async (title) => (await req("/goals/new", { method: "POST", form: { title, scope: heroId("Kiriko"), target_pct: "50", status: "active" } })).location.split("/").pop();
  const a = await mk("Suzu the Dragonblade");
  const b = await mk("Rush with the tank");
  const pos = (id) => db.prepare("SELECT position FROM goals WHERE id = ?").get(id).position;
  assert.ok(pos(a) < pos(b), "a second goal for the scope goes behind the first");
  const g1 = (await req("/log", { method: "POST", form: logForm({ hero: "kiri", played_at: "2026-12-03T20:15" }) })).location.split("saved=")[1];
  const mh = (id) => db.prepare("SELECT id, goal_id FROM match_heroes WHERE match_id = ?").get(id);
  assert.equal(mh(g1).goal_id, a, "unpinned: the line's order, the active goal first");
  await req("/plan/focus", { method: "POST", form: { g: b, h: heroId("Kiriko") } });
  const home = (await req("/")).text;
  assert.match(home, /class="pa-focus"[^]*Rush with the tank/, "the pinned goal is the focus");
  assert.doesNotMatch(home.slice(home.indexOf('class="pa-focus"'), home.indexOf("pq-wait")), /Suzu the Dragonblade/, "one focus only");
  const g2 = (await req("/log", { method: "POST", form: logForm({ hero: "kiri", played_at: "2026-12-03T22:15" }) })).location.split("saved=")[1];
  assert.equal(mh(g2).goal_id, b, "the next game counts the goal Next up showed");
});

test("a game's focus is the widest active goal that fits the hero, and narrower goals take over when it's done", async () => {
  const { req, db } = await signedIn();
  const mk = async (title, scope) => (await req("/goals/new", { method: "POST", form: { title, scope, target_pct: "50", status: "active" } })).location.split("/").pop();
  const hero = await mk("Hero goal", heroId("Kiriko"));
  const group = await mk("Group goal", roleGroupId("Support"));
  const any = await mk("Any goal", "");
  const logged = async (at) => db.prepare("SELECT goal_id FROM match_heroes WHERE match_id = ?").get((await req("/log", { method: "POST", form: logForm({ hero: "kiri", played_at: at }) })).location.split("saved=")[1]).goal_id;
  assert.equal(await logged("2026-12-03T20:15"), any, "Any hero first");
  db.prepare("UPDATE goals SET status = 'done' WHERE id = ?").run(any);
  assert.equal(await logged("2026-12-03T21:15"), group, "then the group");
  db.prepare("UPDATE goals SET status = 'done' WHERE id = ?").run(group);
  assert.equal(await logged("2026-12-03T22:15"), hero, "then the hero");
});

// ---------- done goals: spot checks (Hayden, 2026-12-08) ----------

test("goal spot checks replay like cue schedules: held stretches, didn't come up waits, below target lapses", () => {
  const done = "2026-11-01T00:00:00Z";
  let s = replayGoalChecks(done, [], 80);
  assert.equal(s.due_at, "2026-11-04T00:00:00Z", "first check 3 days after done");
  s = replayGoalChecks(done, [{ played_at: "2026-11-05T00:00:00Z", correct: 4, total: 5 }], 80);
  assert.equal(s.interval_days, 7.5);
  assert.equal(s.due_at, "2026-11-12T12:00:00Z");
  const same = replayGoalChecks(done, [{ played_at: "2026-11-05T00:00:00Z", correct: 4, total: 5 }, { played_at: "2026-11-06T00:00:00Z", correct: 0, total: 0 }], 80);
  assert.equal(same.due_at, s.due_at, "didn't come up never moves it");
  s = replayGoalChecks(done, [{ played_at: "2026-11-05T00:00:00Z", correct: 2, total: 5 }], 80);
  assert.equal(s.lapsed_at, "2026-11-05T00:00:00Z");
  assert.equal(replayGoalChecks(done, [{ played_at: "2026-10-01T00:00:00Z", correct: 0, total: 5 }], 80).lapsed_at, null, "checks from before it was done don't count");
});

test("marking a goal done takes it out of the order, and reviews spot-check it unannounced", async () => {
  const { req, db } = await signedIn();
  const mk = async (title, status) => (await req("/goals/new", { method: "POST", form: { title, scope: "", target_pct: "80", status } })).location.split("/").pop();
  const cover = await mk("Cover before reload", "active");
  const next = await mk("Track the enemy support", "queued");
  let r = await req(`/goals/${cover}/done`, { method: "POST" });
  assert.equal(r.location, `/goals/${cover}?done=1`);
  assert.equal(db.prepare("SELECT status, position FROM goals WHERE id = ?").get(cover).position, null, "a done goal leaves the order");
  assert.match((await req(r.location)).text, /Marked done/);
  assert.equal(db.prepare("SELECT status FROM goals WHERE id = ?").get(next).status, "live", "the goal behind it is untouched");
  // Pretend it was done a while ago, so games after it are due a check.
  db.prepare("UPDATE goals SET done_at = '2026-11-01T00:00:00Z', check_due_at = '2026-11-04T00:00:00Z' WHERE id = ?").run(cover);

  const log = async (at) => (await req("/log", { method: "POST", form: logForm({ played_at: at }) })).location.split("saved=")[1];
  const g1 = await log("2026-11-20T21:15");
  r = await req(`/games/${g1}/review`);
  assert.match(r.text, /<h2>Spot check<\/h2>[^]*Cover before reload[^]*name="ck_t_/);
  assert.doesNotMatch((await req("/log")).text, /Cover before reload/, "not shown before you queue");

  const base = { lesson_mode: "new", replay_code: "", no_lesson: "1", action: "finish" };
  const { id: carried, hero_id: played } = db.prepare("SELECT id, hero_id FROM match_heroes WHERE match_id = ?").get(g1);
  const ck = `${cover}_${played}`; // a spot check is asked once per hero that fits
  const goalCounts = { [`c_${carried}`]: "3", [`t_${carried}`]: "4" };
  r = await req(`/games/${g1}/review`, { method: "POST", form: { ...base, ...goalCounts } });
  assert.equal(r.location, `/games/${g1}/review?saved=1`, "the spot check is required");
  assert.match((await req(r.location)).text, /Still needed: the spot check/);
  r = await req(`/games/${g1}/review`, { method: "POST", form: { ...base, ...goalCounts, [`ck_c_${ck}`]: "5", [`ck_t_${ck}`]: "6" } });
  assert.match(r.location, /reviewed=/);
  assert.deepEqual(db.prepare("SELECT kind, entity_id AS hero_id, pick_id AS match_hero_id, correct, total FROM goal_counts WHERE goal_id = ?").all(cover).map((x) => ({ ...x })), [{ kind: "check", hero_id: played, match_hero_id: null, correct: 5, total: 6 }]);
  let g = db.prepare("SELECT status, check_interval_days, check_due_at FROM goals WHERE id = ?").get(cover);
  assert.deepEqual({ ...g }, { status: "done", check_interval_days: 7.5, check_due_at: "2026-11-28T14:15:00Z" });

  // The next day's game isn't due; a week and a half later is, and missing
  // the target there puts the goal back first in line (another goal is active).
  const g2 = await log("2026-11-21T21:15");
  assert.doesNotMatch((await req(`/games/${g2}/review`)).text, /Spot check/);
  const g3 = await log("2026-12-01T21:15");
  const mh3 = db.prepare("SELECT id FROM match_heroes WHERE match_id = ?").get(g3).id;
  r = await req(`/games/${g3}/review`, { method: "POST", form: { ...base, [`c_${mh3}`]: "1", [`t_${mh3}`]: "1", [`ck_c_${cover}_${played}`]: "1", [`ck_t_${cover}_${played}`]: "4" } });
  assert.match(r.location, /reviewed=/);
  g = db.prepare("SELECT status, done_at, position, (SELECT MIN(position) FROM goals) AS front FROM goals WHERE id = ?").get(cover);
  assert.equal(g.status, "live", "back in the plan");
  assert.equal(g.done_at, null);
  assert.equal(g.position, g.front, "front of the goals as wide as it is");
  const page = (await req(`/goals/${cover}`)).text;
  assert.match(page, /<h2>Spot checks<\/h2>[^]*1\/4/);
  assert.match((await req(`/games/${g3}/review`)).text, /Spot check[^]*value="4"/, "a saved check stays on its review");
});

test("didn't come up answers a spot check without moving it", async () => {
  const { req, db } = await signedIn();
  const cover = (await req("/goals/new", { method: "POST", form: { title: "Cover before reload", scope: heroId("Ana"), target_pct: "80" } })).location.split("/").pop();
  await req(`/goals/${cover}/done`, { method: "POST", form: {} });
  assert.ok(db.prepare("SELECT done_at FROM goals WHERE id = ?").get(cover).done_at, "marking done starts the schedule");
  db.prepare("UPDATE goals SET done_at = '2026-11-01T00:00:00Z', check_due_at = '2026-11-04T00:00:00Z' WHERE id = ?").run(cover);
  const wu = (await req("/log", { method: "POST", form: logForm() })).location.split("saved=")[1];
  assert.doesNotMatch((await req(`/games/${wu}/review`)).text, /Spot check/, "only games on the goal's hero");
  const ana = (await req("/log", { method: "POST", form: logForm({ hero: "ana", played_at: "2026-12-03T22:15" }) })).location.split("saved=")[1];
  const r = await req(`/games/${ana}/review`, { method: "POST", form: { lesson_mode: "new", replay_code: "", no_lesson: "1", action: "finish", [`ck_none_${cover}_${heroId("Ana")}`]: "1", [`ck_c_${cover}_${heroId("Ana")}`]: "0", [`ck_t_${cover}_${heroId("Ana")}`]: "0" } });
  assert.match(r.location, /reviewed=/);
  assert.deepEqual({ ...db.prepare("SELECT status, check_due_at FROM goals WHERE id = ?").get(cover) }, { status: "done", check_due_at: "2026-11-04T00:00:00Z" });
  assert.equal(db.prepare("SELECT total FROM goal_counts WHERE kind = 'check' AND goal_id = ?").get(cover).total, 0);
});

test("a spot check is asked once for each fitting hero, each can be skipped, and editing the game keeps them", async () => {
  const { req, db } = await signedIn();
  const shield = (await req("/goals/new", { method: "POST", form: { title: "Use shield on cooldown", scope: heroId("Ana"), target_pct: "80" } })).location.split("/").pop();
  const any = (await req("/goals/new", { method: "POST", form: { title: "Hold your cooldowns", scope: "", target_pct: "80" } })).location.split("/").pop();
  await req(`/goals/${any}/done`, { method: "POST", form: {} });
  db.prepare("UPDATE goals SET done_at = '2026-11-01T00:00:00Z', check_due_at = '2026-11-04T00:00:00Z' WHERE id = ?").run(any);
  await req(`/goals/${shield}/done`, { method: "POST", form: {} });
  db.prepare("UPDATE goals SET done_at = '2026-11-01T00:00:00Z', check_due_at = '2026-11-05T00:00:00Z' WHERE id = ?").run(shield);
  const ana = heroId("Ana");
  const kiri = heroId("Kiriko");
  // Kiriko only: the shield goal is Ana's, so only the any-hero goal is asked.
  const solo = (await req("/log", { method: "POST", form: logForm({ hero: "kiri", played_at: "2026-12-03T22:15" }) })).location.split("saved=")[1];
  let t = (await req(`/games/${solo}/review`)).text;
  assert.ok(t.includes(`name="ck_t_${any}_${kiri}"`));
  assert.ok(!t.includes(`name="ck_t_${shield}`), "a goal for another hero is never asked");
  // Ana and Kiriko: the most overdue goal that fits is asked for each hero.
  const both = (await req("/log", { method: "POST", form: logForm({ hero: "", hero_0: "ana", hero_1: "kiri", played_at: "2026-12-04T22:15" }) })).location.split("saved=")[1];
  t = (await req(`/games/${both}/review`)).text;
  assert.equal([...t.matchAll(/name="ck_t_/g)].length, 2, "one count for each fitting hero");
  assert.ok(t.includes(`name="ck_t_${any}_${ana}"`) && t.includes(`name="ck_t_${any}_${kiri}"`));
  // Skip Kiriko ("didn't come up" for her), count Ana.
  const base = { lesson_mode: "new", replay_code: "", no_lesson: "1", action: "finish" };
  const heroes = db.prepare("SELECT id, hero_id FROM match_heroes WHERE match_id = ?").all(both);
  const form = { ...base, [`ck_c_${any}_${ana}`]: "2", [`ck_t_${any}_${ana}`]: "4", [`ck_none_${any}_${kiri}`]: "1", [`ck_c_${any}_${kiri}`]: "0", [`ck_t_${any}_${kiri}`]: "0" };
  for (const h of heroes) Object.assign(form, { [`c_${h.id}`]: "1", [`t_${h.id}`]: "1" });
  await req(`/games/${both}/review`, { method: "POST", form });
  const rows = () => db.prepare("SELECT entity_id AS hero_id, correct, total, pick_id AS match_hero_id FROM goal_counts WHERE kind = 'check' AND match_id = ? ORDER BY hero_id").all(both).map((r) => ({ ...r }));
  assert.deepEqual(rows(), [ana, kiri].sort().map((h) => ({ hero_id: h, correct: h === ana ? 2 : 0, total: h === ana ? 4 : 0, match_hero_id: null })));
  // Ana's count was below target, the skipped hero's wasn't counted: the goal lapses on Ana's alone.
  assert.equal(db.prepare("SELECT status FROM goals WHERE id = ?").get(any).status, "live");
  // Editing the game rewrites its hero rows; the spot checks name the hero, so they stay.
  const r = await req(`/games/${both}/edit`, { method: "POST", form: logForm({ hero: "", hero_0: "ana", hero_1: "kiri", played_at: "2026-12-04T22:15" }) });
  assert.equal(r.status, 303);
  assert.equal(rows().length, 2, "both spot checks survived the edit");
  t = (await req(`/games/${both}/review`)).text;
  assert.ok(!t.includes('name="ck_t_') || t.includes(`name="ck_t_${any}_${ana}"`), "saved checks show on the review");
});

test("a game's spot checks on several heroes are pooled: one step on the schedule, one verdict", async () => {
  const { req, db } = await signedIn();
  const any = (await req("/goals/new", { method: "POST", form: { title: "Hold your cooldowns", scope: "", target_pct: "80" } })).location.split("/").pop();
  await req(`/goals/${any}/done`, { method: "POST", form: {} });
  db.prepare("UPDATE goals SET done_at = '2026-11-01T00:00:00Z', check_due_at = '2026-11-04T00:00:00Z' WHERE id = ?").run(any);
  const ana = heroId("Ana");
  const kiri = heroId("Kiriko");
  const both = (await req("/log", { method: "POST", form: logForm({ hero: "", hero_0: "ana", hero_1: "kiri", played_at: "2026-12-04T22:15" }) })).location.split("saved=")[1];
  const base = { lesson_mode: "new", replay_code: "", no_lesson: "1", action: "finish" };
  const form = { ...base };
  for (const h of db.prepare("SELECT id FROM match_heroes WHERE match_id = ?").all(both)) Object.assign(form, { [`c_${h.id}`]: "1", [`t_${h.id}`]: "1" });
  // Ana 1/2 alone would miss the target; Kiriko 4/4 alongside makes the game 5/6, which holds.
  Object.assign(form, { [`ck_c_${any}_${ana}`]: "1", [`ck_t_${any}_${ana}`]: "2", [`ck_c_${any}_${kiri}`]: "4", [`ck_t_${any}_${kiri}`]: "4" });
  await req(`/games/${both}/review`, { method: "POST", form });
  const g = db.prepare("SELECT status, check_interval_days FROM goals WHERE id = ?").get(any);
  assert.deepEqual({ ...g }, { status: "done", check_interval_days: 7.5 }, "held once: one step, not two");
  // Both rows are kept; only the schedule pools them.
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goal_counts WHERE kind = 'check'").get().n, 2);
});

test("Goals tab: hero filter, hide completed, soonest-to-complete first, done last", async () => {
  const { req, db } = await signedIn();
  const mk = async (title, scope, status = "active") => {
    await req("/goals/new", { method: "POST", form: { title, scope, target_pct: "70", status } });
    return db.prepare("SELECT id FROM goals WHERE title = ?").get(title).id;
  };
  await mk("Any goal", "");
  await mk("Ana goal", heroId("Ana"));
  const done = await mk("Finished goal", heroId("Ana"));
  db.prepare("UPDATE goals SET status = 'done', done_at = '2026-01-01T00:00:00Z' WHERE id = ?").run(done);
  let t = (await req("/plan?h=*")).text;
  assert.match(t, /Any goal/); assert.match(t, /Ana goal/); assert.doesNotMatch(t, /Finished goal/, "Current leaves done goals out");
  t = (await req("/plan?h=*")).text;
  t = (await req("/plan?h=*&goals=done")).text;
  assert.match(t, /Finished goal/, "the Done lens");
  assert.doesNotMatch(t, /Any goal/);
  t = (await req(`/plan?h=${heroId("Mercy")}`)).text;
  assert.match(t, /Any goal/, "an any-hero goal fits every filter");
  assert.doesNotMatch(t, /Ana goal/, "a goal on another hero is filtered out");
  t = (await req(`/plan?h=${heroId("Ana")}`)).text;
  assert.match(t, /Ana goal/);
});

test("goal order: soonest first, no projection, completed, then uncounted", async () => {
  const { sortByProjection } = await import("../src/data/stats/progress.js");
  const it = (name, state, games, extra = {}) => ({ goal: { name, status: "active" }, pace: { state, games, ...extra } });
  const out = sortByProjection([
    it("uncounted", "few", 0), it("complete", "complete", 12), it("slow", "pace", 12, { eta: 9 }),
    it("flat", "flat", 12), it("fast", "pace", 12, { eta: 2 }),
  ]).map((x) => x.goal.name);
  assert.deepEqual(out, ["fast", "slow", "flat", "complete", "uncounted"]);
});

test("cue order: closest to learned first, then learned, then never seen", async () => {
  const { sortByProgress } = await import("../src/pages/cues.js");
  const c = (n, state, seen, streak = 0, automatic = 0) => ({ n, state, seen, automatic_streak: streak, automatic });
  const out = sortByProgress([c("new", "learning", 0), c("done", "learned", 9, 3, 6), c("far", "learning", 4, 0, 0), c("sugg", "library", 0), c("near", "learning", 6, 2, 3)]).map((x) => x.n);
  assert.deepEqual(out, ["near", "far", "done", "new", "sugg"]);
});

test("Cues tab filters: collapsed until used, by slot, map, wording and owed grades", async () => {
  const { req } = await signedIn();
  const mk = async (then_text, me, enemy) => req("/cues/new", { method: "POST", form: { then_text, me_ref: me, enemy_ref: enemy, map_id: "", ally_ref: "", part_id: "", state: "learning" } });
  await mk("hold sleep for the dive", heroId("Ana"), heroId("Winston"));
  await mk("shield the flank", heroId("Mercy"), heroId("Genji"));
  let t = (await req("/plan?h=*")).text;
  assert.match(t, /id="cf-toggle" class="vh">/, "closed with no filter");
  assert.match(t, /hold sleep/); assert.match(t, /shield the flank/);
  t = (await req(`/plan?h=${heroId("Ana")}`)).text;
  assert.match(t, /id="cf-toggle" class="vh">/, "the hero tab is a scope, not a filter");
  assert.match(t, /hold sleep/); assert.doesNotMatch(t, /shield the flank/);
  t = (await req(`/plan?h=*&vs=${heroId("Genji")}`)).text;
  assert.match(t, /id="cf-toggle" class="vh" checked>/, "open once a filter is on");
  assert.match(t, /shield the flank/); assert.doesNotMatch(t, /hold sleep/);
  t = (await req("/plan?h=*&q=FLANK")).text;
  assert.match(t, /shield the flank/); assert.doesNotMatch(t, /hold sleep/);
  t = (await req("/plan?h=*&owes=1")).text;
  assert.match(t, /No live cues match these filters/);
  t = (await req("/plan?h=*&vs=nonsense")).text;
  assert.match(t, /hold sleep/, "unknown values are ignored");
});

test("Cues tab: Suggested and Needs review tabs show only when something is in them", async () => {
  const { req, db } = await signedIn();
  await req("/cues/new", { method: "POST", form: { then_text: "hold sleep", me_ref: heroId("Ana"), enemy_ref: heroId("Winston"), map_id: "", ally_ref: "", part_id: "", state: "learning" } });
  let t = (await req("/plan?h=*")).text;
  assert.doesNotMatch(t, /Needs review <span/); assert.match(t, /<h2>Library <span class="count">0</);
  const id = db.prepare("SELECT id FROM cues").get().id;
  // Hero-only cues come from imports; the form refuses them.
  db.prepare("UPDATE cues SET state = 'library' WHERE id = ?").run(id);
  t = (await req("/plan?h=*")).text;
  assert.match(t, /<h2>Library <span class="count">1</, "library cues wait in the Library");
  db.prepare("UPDATE cues SET state = 'learning' WHERE id = ?").run(id);
  db.prepare("DELETE FROM item_scope WHERE cue_id = ? AND slot = 'enemy'").run(id);
  t = (await req("/plan?h=*")).text;
  assert.match(t, /Needs review <span class="faint">1</); assert.match(t, /tag late[^>]*>needs review/);
  t = (await req("/plan?h=*&cues=review")).text;
  assert.match(t, /hold sleep/);
  putScope(db, id, "enemy", heroId("Winston"));
  t = (await req("/plan?h=*&cues=review")).text;
  assert.doesNotMatch(t, /hold sleep/);
});

test("rank emblems: saved per tier from any refresh, served publicly, used in the coach line", async () => {
  const { emblemTiers } = await import("../src/data/ow/rank-records.ts");
  const { syncOverwatchPlayer } = await import("../src/data/ow/overfast/sync-player.ts");
  const { db, env } = setup();
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  db.prepare("INSERT INTO game_accounts (id, user_id, game_id, account_name, shown) VALUES ('ACC1', '01JZERO0000000000000000000', ?, 'Zero#1234', 1)").run(game);
  const summary = { avatar: "https://cdn.test/a.png", competitive: { pc: { season: 1, tank: { division: "Gold", tier: 4, rank_icon: "https://cdn.test/gold4.png", tier_icon: "https://cdn.test/div4.png" }, damage: { division: "Gold", tier: 2, rank_icon: "https://cdn.test/gold2.png" }, support: { division: "Bronze", tier: 3, rank_icon: "https://cdn.test/bronze3.png" } } } };
  const acc = db.prepare("SELECT * FROM game_accounts WHERE id = 'ACC1'").get();
  await syncOverwatchPlayer({ DB: env.DB, FETCH: async () => new Response(JSON.stringify(summary), { status: 200 }) }, acc, game);
  const tiers = await emblemTiers(env.DB);
  assert.deepEqual(tiers.map((t) => [t.rank_tier, t.icon_url]).sort(), [["bronze", "https://cdn.test/bronze3.png"], ["gold", "https://cdn.test/gold2.png"]], "one image per rank");
  assert.deepEqual(db.prepare("SELECT division, icon_url FROM ow_rank_divisions WHERE icon_url IS NOT NULL").all().map((r) => [r.division, r.icon_url]), [[4, "https://cdn.test/div4.png"]], "division image stored once per number");
  env.FETCH = async (url) => (url === "https://cdn.test/gold2.png" ? new Response("png", { status: 200, headers: { "content-type": "image/png" } }) : new Response("no", { status: 404 }));
  const anon = (path) => worker.fetch(new Request(ORIGIN + path), env);
  assert.equal((await anon("/media/ranks/gold")).status, 200);
  assert.equal((await anon("/media/ranks/platinum")).status, 404, "no emblem seen for that tier yet");
  const { coachLine } = await import("../src/pages/coach-bits.js");
  const cp = { students: 0, accepting_students: 1, rank_low: "bronze", rank_high: "platinum", languages: "", picks: [] };
  const line = String(coachLine({ game: { name: "Overwatch 2" }, }, { roleOf: new Map(), heroes: [], groups: [], roles: [] }, cp, new Set(["bronze"])));
  assert.match(line, /<img src="\/media\/ranks\/bronze"/);
  assert.match(line, /<svg/, "a tier with no emblem yet keeps the coloured badge");
});

test("other players' profiles: public by default, opt out, search, coach link, no check-ins", async () => {
  const { req, db, signIn } = await signedIn();
  // Zero is the viewer; Ana is the player being looked at.
  db.prepare("UPDATE users SET username = 'zero' WHERE id = '01JZERO0000000000000000000'").run();
  db.prepare("INSERT INTO users (id, email, display_name, username, tz, setup_at) VALUES ('01JANA00000000000000000000', 'ana@example.com', 'Ana', 'anaplays', 'UTC', '2026-01-01T00:00:00Z')").run();
  await signIn("01JANA00000000000000000000");
  await req("/goals/new", { method: "POST", form: { title: "Ana secret-ish goal", scope: "", target_pct: "80", status: "active" } });
  await signIn("01JZERO0000000000000000000");

  // One page, no tabs: banner, Follow, what she's practicing now, recent games.
  const page = await req("/u/anaplays");
  assert.equal(page.status, 200);
  assert.match(page.text, /Ana secret-ish goal/);
  assert.match(page.text, /@anaplays/);
  assert.match(page.text, /Practicing now/);
  assert.doesNotMatch(page.text, /class="ptabs"|\+ New goal|href="\/goals\/[0-9A-Z]{26}|href="\/profile\/(goals|cues|progress)|href="\/profile\?f=/);
  assert.match(page.text, /href="\/u\/anaplays\/games"/, "the full games list stays one link away, on her profile");
  assert.match((await req("/u/AnaPlays")).text, /href="\/u\/anaplays\/games"/, "links stay on her profile, any letter case");
  assert.doesNotMatch(page.text, /href="[^"]*\/progress/, "no Progress page or link");
  assert.equal((await req("/u/anaplays/goals", { raw: true })).location, "/u/anaplays", "her old goals and cues tabs forward to her page");
  assert.equal((await req("/u/anaplays/cues", { raw: true })).location, "/u/anaplays");
  assert.equal((await req("/u/anaplays/games")).status, 200);
  assert.equal((await req("/u/anaplays/progress", { raw: true })).location, "/u/anaplays");
  const own = await req("/u/zero");
  assert.equal(own.status, 200, "your own is the full profile, at /u/<you>");
  assert.match(own.text, /href="\/u\/zero\/followers"[^>]*>0 followers/, "your own page links your followers");
  assert.match(own.text, /href="\/u\/zero\/following"/);
  assert.doesNotMatch(own.text, /Follow<\/button>/, "no Follow button on yourself");
  assert.equal((await req("/profile/goals?archived=1", { raw: true })).location, "/plan?h=*#goals", "/profile forwards, keeping the query");
  assert.equal((await req("/u/anaplays/checkins")).status, 404);
  // Links are built on the right base the first time, not rewritten after: no
  // signed-in page with a username points at the old /profile paths.
  const games = await req("/u/anaplays/games");
  assert.match(games.text, /href="\/u\/anaplays\/games\?f=/, "her games filters stay on her page");
  assert.doesNotMatch(games.text, /href="\/games\/[0-9A-Z]{26}/, "no links to her individual games");
  for (const path of ["/u/zero", "/u/anaplays", "/u/anaplays/games", "/games", "/games?t=study", "/plan"]) {
    assert.doesNotMatch((await req(path)).text, /\s(?:href|action|formaction)="\/profile/, `${path} has no /profile link`);
  }

  const found = await req("/players?q=ana");
  assert.match(found.text, /href="\/u\/anaplays"/);
  assert.match((await req("/players?q=zer")).text, /No public profiles/, "you don't find yourself");

  // Opt out: hidden and unsearchable, but a linked coach still sees it.
  await signIn("01JANA00000000000000000000");
  assert.equal((await req("/settings/visibility", { method: "POST", form: {} })).location, "/settings/privacy?saved=visibility#visibility");
  await signIn("01JZERO0000000000000000000");
  assert.equal((await req("/u/anaplays")).status, 404);
  assert.match((await req("/players?q=ana")).text, /No public profiles/);
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  db.prepare("INSERT INTO coach_profiles (id, user_id) VALUES ('c1', '01JZERO0000000000000000000')").run();
  db.prepare("INSERT INTO coach_students (id, coach_id, student_id, game_id, status, started_at) VALUES ('l1', '01JZERO0000000000000000000', '01JANA00000000000000000000', ?, 'active', '2026-12-01T00:00:00Z')").run(game);
  assert.equal((await req("/u/anaplays")).status, 200, "a linked coach can open a private profile");
  assert.match((await req("/coach")).text, /href="\/u\/anaplays"/);
});

test("signed out, other players' profiles ask for a login", async () => {
  const { req } = setup();
  assert.equal((await req("/u/anyone")).location, "/login?next=%2Fu%2Fanyone");
  assert.equal((await req("/players")).location, "/login?next=%2Fplayers");
});

test("starter library: add goals tagged 'Starter pack', skip ones you have, show the tag everywhere", async () => {
  const s = await signedIn();
  let r = await s.req("/goals/library");
  assert.equal(r.status, 200);
  for (const h of ["Every hero", "Tank", "Damage", "Support"]) assert.match(r.text, new RegExp(`<h2>${h}</h2>`));
  for (const [, k] of r.text.matchAll(/name="g" value="([^"]+)"/g)) assert.notEqual(k, starterId(s.db, "Dodge roll towards cover, not to advance"), "no single-hero goals");
  assert.doesNotMatch(r.text, /type="checkbox"/, "one Add button per goal, no tick boxes");
  assert.equal((await s.req("/goals/library", { method: "POST", form: {} })).status, 400);
  // The student already has one of them by hand, active on any hero.
  await s.req("/goals/new", { method: "POST", form: { title: "Mine", scope: "", target_pct: "80", status: "active" } });
  r = await s.req("/goals/library", { method: "POST", form: [["g", starterId(s.db, "Team check before every engagement")], ["g", starterId(s.db, "Healbot during first peeks and power spikes")], ["g", starterId(s.db, "Use your defensive cooldown on the first big threat")]] });
  assert.match(r.location, /^\/goals\/library\?added=/);
  const rows = s.db.prepare("SELECT g.title, g.status, p.kind AS origin FROM goals g LEFT JOIN item_provenance p ON p.goal_id = g.id WHERE g.user_id <> ? ORDER BY g.position").all(STARTER);
  assert.equal(rows.length, 4);
  const by = Object.fromEntries(rows.map((x) => [x.title, x]));
  assert.equal(by["Team check before every engagement"].origin, "starter");
  assert.deepEqual(rows.map((x) => x.title), ["Mine", "Team check before every engagement", "Healbot during first peeks and power spikes", "Use your defensive cooldown on the first big threat"], "added goals go behind ones as wide or wider");
  assert.ok(rows.every((x) => x.status === "live"), "every goal in the plan is simply live");
  assert.equal(by.Mine.origin, null);
  // Again: nothing doubled, and ticked-already goals show as on the list.
  await s.req("/goals/library", { method: "POST", form: [["g", starterId(s.db, "Team check before every engagement")]] });
  assert.equal(s.db.prepare("SELECT COUNT(*) AS n FROM goals WHERE user_id <> ?").get(STARTER).n, 4);
  assert.match((await s.req("/goals/library")).text, /On your list/);
  // The tag shows in the Goals tab and on the goal page, not on the hand-made one.
  r = await s.req("/plan?h=*");
  assert.equal((r.text.match(/class="tag origin"/g) ?? []).length, 3);
  const id = s.db.prepare("SELECT goal_id AS id FROM item_provenance WHERE kind = 'starter' LIMIT 1").get().id;
  assert.match((await s.req(`/goals/${id}`)).text, /Starter pack/);
  // A coach-assigned goal names the coach.
  s.db.prepare("INSERT INTO users (id, email, display_name, username, tz) VALUES ('01JCOACH0000000000000000000', 'c@e.com', 'C', 'tale', 'UTC')").run();
  s.db.prepare("UPDATE item_provenance SET kind = 'coach', from_user_id = '01JCOACH0000000000000000000' WHERE goal_id = ?").run(id);
  assert.match((await s.req(`/goals/${id}`)).text, /From coach @tale/);
  // And a cue does too.
  await s.req("/cues/new", { method: "POST", form: { then_text: "hold sleep", me_ref: heroId("Ana"), enemy_ref: heroId("Genji"), map_id: "", ally_ref: "", part_id: "", state: "learning" } });
  const cid = s.db.prepare("SELECT id FROM cues LIMIT 1").get().id;
  s.db.prepare("INSERT INTO item_provenance (cue_id, kind, from_user_id) VALUES (?, 'coach', '01JCOACH0000000000000000000')").run(cid);
  assert.match((await s.req(`/cues/${cid}`)).text, /From coach @tale/);
  assert.match((await s.req("/plan?h=*")).text, /From coach @tale/);
});

test("New players feed on Next up: newest first, finished setup and public only, never yourself", async () => {
  const { req, db } = await signedIn();
  assert.doesNotMatch((await req("/")).text, /New players/, "no feed while nobody else qualifies");
  const add = (id, name, username, at, extra = "") => db.prepare(`INSERT INTO users (id, email, display_name, tz, username, setup_at, created_at ${extra ? ", profile_public" : ""}) VALUES (?, ?, ?, 'UTC', ?, ?, ? ${extra ? ", 0" : ""})`).run(id, `${id}@example.com`, name, username, at, at);
  add("01JNEW0000000000000000001A", "Older", "older_one", "2026-12-01T10:00:00Z");
  add("01JNEW0000000000000000002A", "Newer", "newer_one", "2026-12-05T10:00:00Z");
  add("01JNEW0000000000000000003A", "Hidden", "hidden_one", "2026-12-06T10:00:00Z", "hide");
  db.prepare("INSERT INTO users (id, email, display_name, tz, created_at) VALUES ('01JNEW0000000000000000004A', 'x@example.com', 'NoHandle', 'UTC', '2026-12-07T10:00:00Z')").run();
  const t = (await req("/")).text;
  assert.match(t, /New players/);
  assert.ok(t.indexOf("newer_one") > 0 && t.indexOf("newer_one") < t.indexOf("older_one"), "newest first");
  assert.match(t, /href="\/u\/newer_one"/, "card links to the profile");
  assert.doesNotMatch(t, /hidden_one|NoHandle/, "hidden and unfinished accounts stay out");
  assert.doesNotMatch(t, /href="\/u\/zero/, "not yourself");
  assert.doesNotMatch((await setup().req("/")).text, /New players/, "signed-out home has no feed");
});

test("private BattleTag: settings steps + Check again, home banner, closable profile notice, auto re-check", async () => {
  let privacy = "private";
  const calls = [];
  const FETCH = async (url) => (calls.push(String(url)), Response.json({ username: "Robo", privacy, ...(privacy === "public" ? { avatar: "https://cdn.example/a.png" } : {}) }));
  const { req, db } = await signedIn({ FETCH });
  await req("/settings/accounts", { method: "POST", form: { battletag: "ROBO#11428" } });
  const a = db.prepare("SELECT * FROM game_accounts").get();
  assert.equal(a.fetch_status, "private");

  let r = await req("/settings");
  assert.match(r.text, /ROBO#11428 looks private/);
  assert.match(r.text, /Career Profile Visibility/);
  assert.match(r.text, new RegExp(`action="/settings/accounts/${a.id}/refresh"[^]*Check again`));
  assert.match((await req("/")).text, /Your Overwatch profile is private/, "home banner");
  r = await req("/profile");
  assert.match(r.text, /Look a little barren\?/);
  assert.match(r.text, /href="\/settings#accounts"/);

  // The X closes the profile notice for good; the home banner stays.
  assert.equal((await req("/settings/private-notice/dismiss", { method: "POST" })).status, 303);
  assert.doesNotMatch((await req("/profile")).text, /Look a little barren/);
  assert.match((await req("/")).text, /Your Overwatch profile is private/);

  // Re-checked on its own after 15 minutes of browsing, not before.
  const n = calls.length;
  await req("/");
  assert.equal(calls.length, n, "fresh: no re-check");
  db.prepare("UPDATE game_accounts SET fetched_at = ?").run(new Date(Date.now() - 20 * 60 * 1000).toISOString());
  privacy = "public";
  const pending = [];
  await req("/", { exec: { waitUntil: (p) => pending.push(p) } });
  await Promise.all(pending);
  assert.ok(calls.length > n, "stale private profile is looked up again");
  assert.equal(db.prepare("SELECT fetch_status FROM game_accounts").get().fetch_status, "ok");
  assert.doesNotMatch((await req("/")).text, /Your Overwatch profile is private/);
});

test("Following: button on a profile, recent games on Next up, hidden profiles and results stay out", async () => {
  const { req, db } = await signedIn();
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const map = db.prepare("SELECT id, mode_id FROM ow_maps LIMIT 1").get();
  db.prepare("INSERT INTO users (id, email, display_name, tz, username, setup_at) VALUES ('01JFOLLOW000000000000000A', 'f@example.com', 'Fol', 'UTC', 'fol_low', '2026-01-01T00:00:00Z')").run();
  db.prepare("UPDATE user_settings SET track_results = 1 WHERE user_id = '01JFOLLOW000000000000000A'").run();
  db.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id, result) VALUES ('FM1', '01JFOLLOW000000000000000A', ?, '2026-12-05T20:00:00Z', ?, ?, 'win')").run(game, map.id, map.mode_id);
  db.prepare("INSERT INTO match_heroes (id, match_id, hero_id) VALUES ('FMH1', 'FM1', (SELECT id FROM ow_heroes WHERE slug = 'ana'))").run();
  assert.doesNotMatch((await req("/")).text, /players you follow/, "nothing until you follow someone");
  let r = await req("/u/fol_low");
  assert.match(r.text, /action="\/u\/fol_low\/follow"/);
  r = await req("/u/fol_low/follow", { method: "POST" });
  assert.equal(r.location, "/u/fol_low");
  assert.match((await req("/u/fol_low")).text, /action="\/u\/fol_low\/unfollow"/);
  let t = (await req("/")).text;
  assert.match(t, /players you follow/);
  assert.match(t, /href="\/u\/fol_low"/);
  assert.doesNotMatch(t.slice(t.indexOf("players you follow")), /\bwin\b|Victory/i, "no results in the feed");
  // Hidden profile: drops out of the feed and can't be followed.
  db.prepare("UPDATE users SET profile_public = 0 WHERE id = '01JFOLLOW000000000000000A'").run();
  assert.doesNotMatch((await req("/")).text, /players you follow/);
  assert.equal((await req("/u/fol_low/follow", { method: "POST" })).status, 404);
  db.prepare("UPDATE users SET profile_public = 1 WHERE id = '01JFOLLOW000000000000000A'").run();
  await req("/u/fol_low/unfollow", { method: "POST" });
  assert.doesNotMatch((await req("/")).text, /players you follow/);
});

test("Followers and Following lists, People you may know, hidden profiles left out", async () => {
  const { req, db } = await signedIn();
  const add = (id, un, pub = 1) => db.prepare("INSERT INTO users (id, email, display_name, tz, username, setup_at, profile_public) VALUES (?, ?, ?, 'UTC', ?, '2026-01-01T00:00:00Z', ?)").run(id, `${un}@example.com`, un, un, pub);
  add("01JLIST00000000000000000A1", "amy"); add("01JLIST00000000000000000B1", "bob"); add("01JLIST00000000000000000C1", "hid", 0);
  const f = (a, b) => db.prepare("INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)").run(a, b);
  const Z = "01JZERO0000000000000000000", A = "01JLIST00000000000000000A1", B = "01JLIST00000000000000000B1", H = "01JLIST00000000000000000C1";
  f(Z, A); f(A, B); f(A, H); f(B, A);
  let t = (await req("/u/amy/followers")).text;
  assert.match(t, /href="\/u\/bob"/, "bob follows amy");
  t = (await req("/u/amy/following")).text;
  assert.match(t, /href="\/u\/bob"/);
  assert.doesNotMatch(t, /\/u\/hid/, "hidden profile not listed");
  t = (await req("/players")).text;
  assert.match(t, /People you may know/);
  assert.match(t, /action="\/u\/bob\/follow"/);
  assert.doesNotMatch(t, /\/u\/hid|\/u\/amy\/follow/, "hidden and already-followed stay out");
  const r = await req("/u/bob/follow", { method: "POST", form: { back: "/players" } });
  assert.equal(r.location, "/players");
  assert.equal((await req("/u/bob/follow", { method: "POST", form: { back: "https://evil.example" } })).location, "/u/bob", "back is whitelisted");
});

test("BattleTag Overwatch has no profile for: its own warning, not the private one", async () => {
  const { req, db } = await signedIn({ FETCH: async () => new Response("{}", { status: 404 }) });
  await req("/settings/accounts", { method: "POST", form: { battletag: "Nobody#1234" } });
  assert.equal(db.prepare("SELECT fetch_status FROM game_accounts").get().fetch_status, "not_found");
  let r = await req("/settings");
  assert.match(r.text, /Overwatch has no profile for Nobody#1234/);
  assert.doesNotMatch(r.text, /looks private|Career Profile Visibility/);
  r = await req("/");
  assert.match(r.text, /Overwatch has no profile for Nobody#1234/);
  assert.doesNotMatch(r.text, /profile is private/);
  assert.doesNotMatch((await req("/profile")).text, /Look a little barren/);
});

// ---------- queue rules and the Practice plan (Hayden, 2026-12-10) ----------

test("goals go in one order: widest first by default, Put this first, done and archived leave it", async () => {
  const { req, db } = await signedIn();
  const mk = async (title, scope, extra = {}) => (await req("/goals/new", { method: "POST", form: { title, scope, target_pct: "80", ...extra } })).location.split("/").pop();
  const order = () => db.prepare("SELECT title FROM goals WHERE position IS NOT NULL ORDER BY position").all().map((x) => x.title);
  const pos = (id) => db.prepare("SELECT position FROM goals WHERE id = ?").get(id).position;
  const a = await mk("Rush with the tank", heroId("Kiriko"));
  await mk("Suzu the dive", heroId("Kiriko"));
  const c = await mk("Swift Step first", heroId("Kiriko"));
  await mk("Cover before reload", heroId("Ana"));
  assert.deepEqual(order(), ["Rush with the tank", "Suzu the dive", "Swift Step first", "Cover before reload"], "a new goal goes to the back of the goals as narrow as it is");
  await mk("Call cooldowns", roleGroupId("Support"));
  await mk("Say it out loud", "");
  assert.deepEqual(order(), ["Say it out loud", "Call cooldowns", "Rush with the tank", "Suzu the dive", "Swift Step first", "Cover before reload"], "wider goals go in front");
  // A status in the form is ignored; every goal in the plan is live.
  const d = await mk("Forced", heroId("Kiriko"), { status: "queued" });
  assert.equal(db.prepare("SELECT status FROM goals WHERE id = ?").get(d).status, "live");
  // Put this first: first of your own goals.
  const e = await mk("Take over", heroId("Kiriko"), { make_active: "1" });
  assert.equal(order()[0], "Take over");
  // Done leaves the order; the others keep theirs.
  await req(`/goals/${e}/done`, { method: "POST", form: {} });
  assert.equal(pos(e), null);
  assert.deepEqual(order().slice(0, 3), ["Say it out loud", "Call cooldowns", "Rush with the tank"]);
  // Archiving leaves the order; bringing it back puts it in its default place.
  await req(`/goals/${c}/edit`, { method: "POST", form: { title: "Swift Step first", scope: heroId("Kiriko"), target_pct: "80", archived: "1" } });
  assert.equal(pos(c), null);
  await req(`/goals/${c}/edit`, { method: "POST", form: { title: "Swift Step first", scope: heroId("Kiriko"), target_pct: "80" } });
  assert.ok(pos(c) > pos(a), "back among the hero goals");
  // Moving a goal to a scope some other goal has is fine: nothing is unique.
  await req(`/goals/${a}/edit`, { method: "POST", form: { title: "Moved", scope: heroId("Ana"), target_pct: "80" } });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goals g JOIN item_scope s ON s.goal_id = g.id WHERE s.ref_id = ? AND g.archived_at IS NULL").get(heroId("Ana")).n, 2);
});

test("a goal can be for several heroes and groups at once, and fits a hero when any of them does", async () => {
  const { req, db } = await signedIn();
  const both = [heroId("Kiriko"), heroId("Ana")];
  let r = await req("/goals/new", { method: "POST", form: [["title", "Heal the dive"], ["scope", both[0]], ["scope", both[1]], ["target_pct", "70"]] });
  assert.equal(r.status, 303, r.text);
  const id = r.location.split("/").pop();
  assert.deepEqual(db.prepare("SELECT ref_id FROM item_scope WHERE goal_id = ? ORDER BY position").all(id).map((x) => x.ref_id), both);
  const plan = async (hero) => (await req(`/plan?h=${hero}`)).text;
  for (const hero of [...both, ]) assert.match(await plan(hero), /Heal the dive/, "a pick fits");
  assert.doesNotMatch(await plan(heroId("Mercy")), /Heal the dive/, "another hero doesn't");
  assert.match((await req(`/goals/${id}`)).text, /Kiriko or Ana|Ana or Kiriko/);
  // A hero and a group together, then edit to one pick.
  r = await req(`/goals/${id}/edit`, { method: "POST", form: [["title", "Heal the dive"], ["scope", both[0]], ["scope", roleGroupId("Damage")], ["target_pct", "70"]] });
  assert.equal(r.status, 303, r.text);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_scope WHERE goal_id = ?").get(id).n, 2);
  await req(`/goals/${id}/edit`, { method: "POST", form: [["title", "Heal the dive"], ["scope", both[1]], ["target_pct", "70"]] });
  assert.deepEqual(db.prepare("SELECT ref_id FROM item_scope WHERE goal_id = ?").all(id).map((x) => x.ref_id), [both[1]]);
  assert.equal((await req("/goals/new", { method: "POST", form: [["title", "Bad"], ["scope", "nobody"], ["target_pct", "70"]] })).status, 400);
});

test("Practice plan: goals in order, live cues, backlog, cues 10 at a time, reorder", async () => {
  const { req, db } = await signedIn();
  const mk = async (title, scope) => (await req("/goals/new", { method: "POST", form: { title, scope, target_pct: "80" } })).location.split("/").pop();
  const a = await mk("Rush with the tank", heroId("Kiriko"));
  await mk("Suzu the dive", heroId("Kiriko"));
  const c = await mk("Swift Step first", heroId("Kiriko"));
  await mk("Say the ult out loud", "");
  let r = await req(`/plan?h=${heroId("Kiriko")}`);
  assert.equal(r.status, 200);
  assert.match((await req("/goals", { raw: true })).location, /^\/plan\?h=\*/, "/goals lands on the plan's Everything view");
  assert.match(r.text, /class="pa-focus"[^]*Say the ult out loud[^]*Up next[^]*Rush with the tank[^]*Suzu the dive[^]*Swift Step first/, "the widest goal is the one active goal; the rest are up next, in order");
  assert.doesNotMatch(r.text, /Active now|Waiting/);
  // Rearrange the rest: Swift Step above Suzu, then above Rush. Arrows only trade places within a kind.
  await req("/plan/move", { method: "POST", form: { g: c, dir: "up", h: heroId("Kiriko") } });
  r = await req(`/plan?h=${heroId("Kiriko")}`);
  assert.match(r.text, /Rush with the tank[^]*Swift Step first[^]*Suzu the dive/);
  await req("/plan/move", { method: "POST", form: { g: c, dir: "up", h: heroId("Kiriko") } });
  r = await req(`/plan?h=${heroId("Kiriko")}&all=1`);
  assert.match(r.text, /Swift Step first[^]*Rush with the tank[^]*Suzu the dive/, "your order beats the line");
  // Make focus pins: above the rest, newest first; several allowed; Unpin releases.
  await req("/plan/focus", { method: "POST", form: { g: a, h: heroId("Kiriko") } });
  r = await req(`/plan?h=${heroId("Kiriko")}`);
  assert.match(r.text, /class="pa-focus"[^]*Rush with the tank[^]*Up next[^]*Say the ult out loud/, "the pinned hero goal is the focus over the Any hero goal");
  await req("/plan/focus", { method: "POST", form: { g: c, h: heroId("Kiriko") } });
  r = await req(`/plan?h=${heroId("Kiriko")}`);
  assert.match(r.text, /class="pa-focus"[^]*Swift Step first[^]*Up next[^]*Rush with the tank[^]*Say the ult out loud/, "the newest pin leads, the older pin follows");
  await req("/plan/move", { method: "POST", form: { g: a, dir: "up", h: heroId("Kiriko") } });
  r = await req(`/plan?h=${heroId("Kiriko")}`);
  assert.match(r.text, /class="pa-focus"[^]*Rush with the tank[^]*Up next[^]*Swift Step first/, "pinned goals rearrange within their kind");
  await req("/plan/focus", { method: "POST", form: { g: a, unpin: "1", h: heroId("Kiriko") } });
  await req("/plan/focus", { method: "POST", form: { g: c, unpin: "1", h: heroId("Kiriko") } });
  r = await req(`/plan?h=${heroId("Kiriko")}`);
  assert.match(r.text, /class="pa-focus"[^]*Say the ult out loud/, "unpinned, the widest goal is the focus again");
  // 13 live cues for Kiriko and one suggested: 10 per page.
  const ins = db.prepare("INSERT INTO cues (id, user_id, game_id, if_text, then_text, state) VALUES (?, ?, ?, 'As Kiriko', ?, ?)");
  const gid = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const uid = db.prepare("SELECT user_id FROM goals WHERE user_id <> ? LIMIT 1").get(STARTER).user_id;
  for (let i = 1; i <= 13; i++) {
    const id = `01JCUE${String(i).padStart(21, "0")}`;
    ins.run(id, uid, gid, `then number ${String(i).padStart(2, "0")}`, "learning");
    putScope(db, id, "me", heroId("Kiriko"));
  }
  ins.run("01JCUESUG0000000000000000A", uid, gid, "suggested one", "library");
  putScope(db, "01JCUESUG0000000000000000A", "me", heroId("Kiriko"));
  r = await req(`/plan?h=${heroId("Kiriko")}`);
  assert.match(r.text, /Showing 1–10 of 13/);
  assert.equal((r.text.match(/then number/g) ?? []).length, 10);
  assert.match(r.text, /suggested one/);
  assert.doesNotMatch(r.text, /then number 11/);
  r = await req(`/plan?h=${heroId("Kiriko")}&cp=2`);
  assert.match(r.text, /Showing 11–13 of 13/);
  assert.match(r.text, /then number 13/);
  // Library: Add to plan makes it live.
  await req("/plan/cue", { method: "POST", form: { c: "01JCUESUG0000000000000000A", do: "start", h: heroId("Kiriko") } });
  assert.equal(db.prepare("SELECT state FROM cues WHERE id = '01JCUESUG0000000000000000A'").get().state, "learning");
  // The Any hero tab shows only Any hero goals.
  r = await req("/plan?h=all");
  assert.match(r.text, /Say the ult out loud/);
  assert.doesNotMatch(r.text, /Suzu the dive/);
});

test("Practice plan for a student: the coach edits it, the student can't move coach goals", async () => {
  const s = await signedIn();
  s.db.prepare("UPDATE users SET username = 'zero' WHERE id = ?").run("01JZERO0000000000000000000");
  const other = await asOther(s);
  s.db.prepare("UPDATE users SET username = 'kes' WHERE id = ?").run("01JOTHER000000000000000000");
  await s.req("/admin/users/coach", { method: "POST", form: { user_id: "01JZERO0000000000000000000", on: "1" } });
  const gid = s.db.prepare("SELECT id FROM games LIMIT 1").get().id;
  s.db.prepare("INSERT INTO coach_students (id, coach_id, student_id, game_id, status, started_at) VALUES ('01JLINK0000000000000000001', '01JZERO0000000000000000000', '01JOTHER000000000000000000', ?, 'active', '2026-12-01T00:00:00Z')").run(gid);
  const ins = s.db.prepare("INSERT INTO goals (id, user_id, game_id, title, target_pct, status, position) VALUES (?, '01JOTHER000000000000000000', ?, ?, 80, ?, ?)");
  const byCoach = s.db.prepare("INSERT INTO item_provenance (goal_id, kind, from_user_id) VALUES (?, 'coach', ?)");
  ins.run("01JGOAL0000000000000000001", gid, "Coach active", "live", 1);
  ins.run("01JGOAL0000000000000000002", gid, "Coach next", "live", 2);
  byCoach.run("01JGOAL0000000000000000001", "01JZERO0000000000000000000");
  byCoach.run("01JGOAL0000000000000000002", "01JZERO0000000000000000000");
  ins.run("01JGOAL0000000000000000003", gid, "Own queued", "live", 3);
  ins.run("01JGOAL0000000000000000004", gid, "Own queued two", "live", 4);
  const C = (n) => `01JGOAL000000000000000000${n}`;
  const order = async (get, q = "/plan?h=all&all=1") => {
    const t = (await get(q)).text;
    return ["Coach active", "Coach next", "Own queued two", "Own queued"].map((x) => [t.search(new RegExp(`>${x}<`)), x]).filter(([i]) => i >= 0).sort((p, q) => p[0] - q[0]).map(([, x]) => x);
  };
  // The coach sees and edits the student's plan; strangers get nothing.
  let r = await s.req("/coach/plan/01JLINK0000000000000000001?h=all");
  assert.equal(r.status, 200);
  assert.match(r.text, /You're editing/);
  assert.match(r.text, /Own queued two/);
  assert.equal((await other("/coach/plan/01JLINK0000000000000000001?h=all")).status, 404);
  assert.equal((await other("/coach/plan/01JLINK0000000000000000001/move", { method: "POST", form: { g: C(4), dir: "up", h: "all" } })).status, 404);
  assert.deepEqual(await order(other), ["Coach active", "Coach next", "Own queued", "Own queued two"], "coach goals first, then the student's, widest first, then the line");
  // The coach orders their own goals, and can't put a student goal above them.
  await s.req("/coach/plan/01JLINK0000000000000000001/move", { method: "POST", form: { g: C(2), dir: "up", h: "all" } });
  assert.deepEqual(await order(other), ["Coach next", "Coach active", "Own queued", "Own queued two"], "coach goals reorder among themselves");
  await s.req("/coach/plan/01JLINK0000000000000000001/move", { method: "POST", form: { g: C(3), dir: "up", h: "all" } });
  assert.deepEqual(await order(other), ["Coach next", "Coach active", "Own queued", "Own queued two"], "a student goal never goes above a coach's");
  // The student: own goals only; pins stay below the coach's goals.
  const mine = async (id, dir) => other("/plan/move", { method: "POST", form: { g: id, dir, h: "all" } });
  await mine(C(1), "down");
  assert.deepEqual(await order(other), ["Coach next", "Coach active", "Own queued", "Own queued two"], "can't move a coach goal");
  await mine(C(4), "up");
  assert.deepEqual(await order(other), ["Coach next", "Coach active", "Own queued two", "Own queued"], "own goals reorder freely");
  await other("/plan/focus", { method: "POST", form: { g: C(3), h: "all" } });
  assert.deepEqual(await order(other), ["Coach next", "Coach active", "Own queued", "Own queued two"], "a pin leads the student's goals but stays under the coach's");
  await other("/plan/focus", { method: "POST", form: { g: C(1), h: "all" } });
  assert.equal(s.db.prepare("SELECT pinned_at FROM goals WHERE id = ?").get(C(1)).pinned_at, null, "a coach goal can't be pinned");
  r = await other("/plan?h=all");
  assert.match(r.text, /from your coach/);
});

test("signed-in nav never links to a profile tab; the profile is identity plus what you're practicing now", async () => {
  const { req, db } = await signedIn();
  db.prepare("UPDATE users SET username = 'zero' WHERE id <> '0000000000000000000STARTER'").run();
  await req("/goals/new", { method: "POST", form: { title: "Count the first fight", scope: "", target_pct: "80", status: "active" } });
  await req("/cues/new", { method: "POST", form: { then_text: "Cue text stays off the profile", me_ref: "", enemy_ref: "", map_id: "", ally_ref: "", part_id: "", state: "learning" } });
  const r = await req("/u/zero");
  assert.doesNotMatch(r.text, /Cue text stays off the profile/, "cues aren't listed on the profile");
  const bar = r.text.match(/<nav class="topnav">([\s\S]*?)<a class="notif-link/)[1];
  assert.deepEqual([...bar.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), ["/", "/games", "/plan"]);
  assert.match(r.text, /Practicing now/);
  assert.match(r.text, /Count the first fight/);
  assert.doesNotMatch(r.text, /class="ptabs"|href="\/u\/zero\/(goals|cues|games|progress)"/, "no own-profile tabs");
  assert.match(r.text, /href="\/games">All games/);
  for (const path of ["/games", "/plan"]) {
    const t = (await req(path)).text;
    assert.doesNotMatch(t, /<nav class="topnav">[^]*?href="\/(?:profile|u\/)[^"]*"[^>]*>(?:Games|Goals|Cues)<[^]*?notif-link/, `${path}: bar has no profile tab`);
  }
});

test("coaches get Students in the bar, but Players (find a player) lives in the account menu", async () => {
  const { req, db } = await signedIn();
  db.prepare("INSERT INTO coach_profiles (id, user_id) VALUES ('c9', '01JZERO0000000000000000000')").run();
  const r = await req("/games");
  const bar = r.text.match(/<nav class="topnav">([\s\S]*?)<a class="notif-link/)[1];
  assert.match(bar, /href="\/coach">Students</);
  assert.doesNotMatch(bar, /href="\/players"/);
  const menu = r.text.match(/<div class="menu">([\s\S]*?)<\/details>/)[1];
  assert.doesNotMatch(menu, /Find a player|href="\/notifications"/, "account menu keeps Methods, Settings, Log out");
  assert.match((await req("/profile")).text, /href="\/players">Find a player/, "own profile links to Find a player");
});

test("hero credit: a game splits across its segments, then evenly among the heroes in each", async () => {
  const { heroCredit } = await import("../src/data/practice/plan.js");
  const r = (match_id, hero_id, part_id = null, mh_id = `${match_id}${hero_id}${part_id}`) => ({ match_id, hero_id, part_id, mh_id });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
  // Two segments; A plays both, B only the second: A .5 + .25, B .25.
  let c = heroCredit([r("g1", "A", "p1"), r("g1", "A", "p2"), r("g1", "B", "p2")]);
  assert.equal(c.games, 1);
  near(c.credit.get("A"), 0.75); near(c.credit.get("B"), 0.25);
  // No segments logged: the whole game, split evenly.
  c = heroCredit([r("g2", "A"), r("g2", "B")]);
  near(c.credit.get("A"), 0.5); near(c.credit.get("B"), 0.5);
  // A hero logged twice is one hero; the game's credit is 1.
  c = heroCredit([r("g3", "A", null, "x"), r("g3", "A", null, "y")]);
  near(c.credit.get("A"), 1);
  // A hero with no segment played every segment of the game.
  c = heroCredit([r("g4", "A", "p1"), r("g4", "B")]);
  near(c.credit.get("A"), 0.5); near(c.credit.get("B"), 0.5);
  // Credit across games sums; each game is worth 1 in all.
  c = heroCredit([r("g5", "A"), r("g6", "B")]);
  assert.equal(c.games, 2);
  near([...c.credit.values()].reduce((a, b) => a + b, 0), 2);
});

test("Practice plan: tabs follow what you play, the selector lists every hero, cues show grades and Automatic days", async () => {
  const { req, db } = await signedIn();
  const past = (h) => new Date(Date.now() - h * 3600e3).toISOString().slice(0, 16);
  for (const [hero, h] of [["wu", 50], ["wu", 40], ["wu", 30], ["soj", 20], ["kiri", 10]]) await req("/log", { method: "POST", form: logForm({ hero, played_at: past(h) }) });
  let r = await req("/plan");
  assert.equal(r.status, 200);
  const tabs = r.text.slice(r.text.indexOf('aria-label="Quick picks"'), r.text.indexOf("</nav>", r.text.indexOf('aria-label="Quick picks"')));
  assert.ok(tabs.indexOf("Wuyang") < tabs.indexOf("Sojourn"), "most played first");
  assert.match(tabs, /Any hero/);
  assert.match(r.text, /<optgroup label="Played lately">[^]*Wuyang · 60%[^]*Sojourn · 20%/);
  assert.match(r.text, /<optgroup label="All heroes">[^]*Zarya/, "any hero can be opened");
  assert.match(r.text, /aria-current="page"[^>]*>[^]*Wuyang/, "opens on the most played hero");
  // A hero outside the quick tabs, picked from the selector, gets its own tab.
  r = await req(`/plan?h=${heroId("Zarya")}`);
  assert.match(r.text.slice(r.text.indexOf('aria-label="Quick picks"')), /aria-current="page"[^>]*>[^]*Zarya/);
  // Cues use the Cues tab's table: Automatic days and the grade bar.
  const gid = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const uid = db.prepare("SELECT id FROM users WHERE id <> '0000000000000000000STARTER' LIMIT 1").get().id;
  db.prepare("INSERT INTO cues (id, user_id, game_id, if_text, then_text, state, automatic_streak) VALUES ('01JCUEGR000000000000000001', ?, ?, 'x', 'wait for the dive', 'learning', 2)").run(uid, gid);
  putScope(db, "01JCUEGR000000000000000001", "me", heroId("Wuyang"));
  putScope(db, "01JCUEGR000000000000000001", "enemy", heroId("Genji"));
  r = await req(`/plan?h=${heroId("Wuyang")}`);
  assert.match(r.text, /<th>Automatic days<\/th>[^]*<th[^>]*>Grades<\/th>/);
  assert.match(r.text, /2 of 3 days/);
});

test("hero group builder: admins create, edit and archive curated groups; others get 404", async () => {
  const s = await signedIn();
  const other = await asOther(s);
  assert.equal((await other("/reference/heroes/groups/new")).status, 404);
  assert.equal((await other("/reference/heroes/groups/new", { method: "POST", form: { name: "x" } })).status, 404);
  assert.doesNotMatch((await other("/reference/heroes")).text, /New group/);
  assert.match((await s.req("/reference/heroes")).text, /href="\/reference\/heroes\/groups\/new"/);
  assert.match((await s.req("/reference/heroes/groups/new?start=all")).text, /name="h_[0-9A-Z]{26}" value="1" checked/);
  const heroes = s.db.prepare("SELECT id, slug FROM ow_heroes ORDER BY slug LIMIT 3").all();
  const form = (extra = {}) => ({ name: "Builder test", [`h_${heroes[0].id}`]: "1", [`h_${heroes[1].id}`]: "1", [`w_${heroes[1].id}`]: "ult", ...extra });
  let r = await s.req("/reference/heroes/groups/new", { method: "POST", form: { name: "Empty" } });
  assert.equal(r.status, 400);
  r = await s.req("/reference/heroes/groups/new", { method: "POST", form: form() });
  assert.equal(r.status, 303, r.text);
  const g = s.db.prepare("SELECT id, kind, owner_id FROM entity_groups WHERE name = 'Builder test'").get();
  assert.equal(g.kind, "curated");
  assert.equal(g.owner_id, null);
  assert.deepEqual(s.db.prepare("SELECT entity_id AS hero_id, only_when FROM entity_group_members WHERE group_id = ? ORDER BY hero_id").all(g.id).map((m) => m.only_when).sort(), [null, "ult"]);
  assert.equal((await s.req("/reference/heroes/groups/new", { method: "POST", form: form() })).status, 400, "duplicate name");
  assert.match((await s.req("/reference/heroes")).text, /<th scope="row">Builder test/);
  assert.match((await s.req("/cues/new")).text, /<optgroup label="Hero groups">[^]*Builder test/);
  r = await s.req(`/reference/heroes/groups/${g.id}/edit`, { method: "POST", form: { name: "Builder test", [`h_${heroes[2].id}`]: "1" } });
  assert.equal(r.status, 303);
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM entity_group_members WHERE group_id = ?").get(g.id).n, 1);
  r = await s.req(`/reference/heroes/groups/${g.id}/archive`, { method: "POST" });
  assert.equal(r.status, 303);
  assert.doesNotMatch((await s.req("/reference/heroes")).text, /<th scope="row">Builder test/);
});

test("hero group builder can edit the seeded Squishies group", async () => {
  const s = await signedIn();
  const id = s.db.prepare("SELECT id FROM entity_groups WHERE name = 'Squishies'").get().id;
  assert.match((await s.req(`/reference/heroes/groups/${id}/edit`)).text, /value="Squishies"/);
});

test("Practice plan: live cues in the Cues tab's order; the focus goal is the large one; queued goals with counts keep their plot", async () => {
  const { req, db } = await signedIn();
  const uid = db.prepare("SELECT id FROM users WHERE id <> '0000000000000000000STARTER' LIMIT 1").get().id;
  const gid = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const game = (await req("/log", { method: "POST", form: logForm({ hero: "wu", played_at: "2026-12-03T21:15" }) })).location.split("saved=")[1];
  const cue = (id, then, streak, state = "learning") => {
    db.prepare("INSERT INTO cues (id, user_id, game_id, if_text, then_text, state, automatic_streak) VALUES (?, ?, ?, 'x', ?, ?, ?)").run(id, uid, gid, then, state, streak);
    putScope(db, id, "me", heroId("Wuyang"));
    putScope(db, id, "enemy", heroId("Genji"));
  };
  cue("01JCUE0000000000000000000A", "never seen cue", 0);
  cue("01JCUE0000000000000000000B", "furthest along cue", 2);
  cue("01JCUE0000000000000000000C", "learned cue", 3, "learned");
  const grade = (cueId, g, n) => db.prepare("INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES (?, ?, ?, ?, '2026-12-03T22:00:00Z')").run(`01JGR${String(n).padStart(21, "0")}`, cueId, game, g);
  grade("01JCUE0000000000000000000B", "automatic", 1);
  grade("01JCUE0000000000000000000C", "automatic", 2);
  const text = (await req(`/plan?h=${heroId("Wuyang")}`)).text;
  const at = (s) => text.indexOf(s);
  assert.ok(at("furthest along cue") < at("learned cue") && at("learned cue") < at("never seen cue"), "learning with progress, then learned, then unseen");
  // The focus goal gets the large panel; a goal waiting behind it stays a row.
  const mk = async (title, scope) => (await req("/goals/new", { method: "POST", form: { title, scope, target_pct: "80" } })).location.split("/").pop();
  await mk("Everywhere goal", "");
  const hero = await mk("Hero goal", heroId("Wuyang"));
  const page = (await req(`/plan?h=${heroId("Wuyang")}`)).text;
  assert.match(page, /class="pa-focus"[^]*Everywhere goal/);
  assert.equal((page.match(/class="pa-focus"/g) ?? []).length, 1, "one large panel");
  assert.match(page, /Up next[^]*Hero goal/, "a narrower goal that is still active is up next, not a second active goal");
  assert.doesNotMatch(page, /class="pg pa"/);
  // A queued goal with counts shows its bars and plot.
  const q = await mk("Queued with counts", heroId("Wuyang"));
  const mh = db.prepare("SELECT id FROM match_heroes WHERE match_id = ?").get(game).id;
  addCount(db, "01JRQ00000000000000000000A", mh, q, 3, 5);
  assert.match((await req(`/plan?h=${heroId("Wuyang")}`)).text, /class="pg pq"[^]*Queued with counts[^]*(?:Last 10|So far)/);
  assert.ok(hero);
});

test("Practice plan: one active goal, then the next three in general", async () => {
  const { req } = await signedIn();
  const mk = async (title, scope) => (await req("/goals/new", { method: "POST", form: { title, scope, target_pct: "80" } })).location.split("/").pop();
  await mk("Focus goal", "");
  for (const n of [1, 2, 3, 4, 5]) await mk(`Kiriko goal ${n}`, heroId("Kiriko"));
  const r = (await req(`/plan?h=${heroId("Kiriko")}`)).text;
  assert.equal((r.match(/class="pa-focus"/g) ?? []).length, 1);
  assert.match(r, /Up next[^]*3 of 5/);
  assert.equal((r.match(/<a href="\/goals\/[^"]+">Kiriko goal \d/g) ?? []).length, 3, "three rows, whatever their scope");
  assert.match(r, /2 more in line/);
});

test("Player suggestions: who may send, accept lands in plan tagged, dismiss and mute, limits", async () => {
  const s = await signedIn();
  const { req, db } = s;
  const other = await asOther(s);
  const Z = "01JZERO0000000000000000000", O = "01JOTHER000000000000000000";
  db.prepare("UPDATE users SET username = 'oth_er' WHERE id = ?").run(O);
  db.prepare("UPDATE users SET username = 'zero' WHERE id = ?").run(Z);
  const mapId = db.prepare("SELECT id FROM ow_maps LIMIT 1").get().id;
  // Default: only players zero follows may suggest, so no button and no form yet.
  assert.doesNotMatch((await other("/u/zero")).text, /Suggest a goal or cue/);
  assert.equal((await other("/u/zero/suggest")).status, 403);
  db.prepare("INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)").run(Z, O);
  assert.match((await other("/u/zero")).text, /href="\/u\/zero\/suggest">Suggest a goal or cue/);
  assert.match((await other("/u/zero/suggest")).text, /Send suggestion/);
  // A goal: validated like the goal form, then waits; nothing in the plan yet.
  let r = await other("/u/zero/suggest/goal", { method: "POST", form: { title: "", scope: "", target_pct: "70" } });
  assert.equal(r.status, 400);
  r = await other("/u/zero/suggest/goal", { method: "POST", form: { title: "Call ult economy", scope: "", target_pct: "70", note: "You already do this" } });
  assert.equal(r.location, "/u/zero?suggested=1");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goals WHERE user_id = ?").get(Z).n, 0, "pending suggestions don't touch the plan");
  assert.equal(db.prepare("SELECT kind, goals_n FROM notifications WHERE user_id = ?").get(Z).kind, "suggested");
  let t = (await req("/plan")).text;
  assert.match(t, /Suggestions[^]*Call ult economy[^]*from <a href="\/u\/oth_er">@oth_er/);
  assert.match(t, /You already do this/);
  assert.match((await req("/notifications")).text, /@oth_er<\/b> suggested a goal/);
  // A cue needs a context, like any new cue.
  assert.equal((await other("/u/zero/suggest/cue", { method: "POST", form: { me_ref: "", then_text: "x" } })).status, 400);
  assert.equal((await other("/u/zero/suggest/cue", { method: "POST", form: { map_id: mapId, then_text: "check high ground" } })).location, "/u/zero?suggested=1");
  const [g, c] = db.prepare("SELECT id FROM suggestions ORDER BY created_at, id").all().map((x) => x.id);
  // The suggestion holds no copy: it points at the sender's own goal and cue.
  assert.deepEqual(db.prepare("SELECT g.user_id AS goal_owner, c.user_id AS cue_owner, c.state FROM suggestions s LEFT JOIN goals g ON g.id = s.goal_id LEFT JOIN cues c ON c.id = s.cue_id ORDER BY s.created_at, s.id").all().map((x) => ({ ...x })), [{ goal_owner: O, cue_owner: null, state: null }, { goal_owner: null, cue_owner: O, state: "library" }]);
  // Written for a suggestion, it sits in the sender's library, not in their plan.
  assert.equal(db.prepare("SELECT g.status, g.position FROM goals g JOIN suggestions s ON s.goal_id = g.id ORDER BY s.created_at LIMIT 1").get().status, "library");
  // The recipient sees the live version: an edit by the sender shows up before accepting.
  db.prepare("UPDATE goals SET title = 'Call ult economy early' WHERE id = (SELECT goal_id FROM suggestions WHERE id = ?)").run(g);
  assert.match((await req("/plan")).text, /Call ult economy early/);
  // Accept the goal: a tagged goal in the queue; accept the cue: Library, not live.
  assert.equal((await req(`/suggestions/${g}/accept`, { method: "POST" })).location, "/plan");
  const goal = db.prepare("SELECT g.status, p.from_user_id, p.kind, g.author_id FROM goals g JOIN item_provenance p ON p.goal_id = g.id WHERE g.user_id = ?").get(Z);
  assert.deepEqual({ ...goal }, { status: "live", from_user_id: O, kind: "player", author_id: O }, "free scope: it is that scope's goal, from a player; never a coach goal");
  await req(`/suggestions/${c}/accept`, { method: "POST" });
  assert.equal(db.prepare("SELECT state FROM cues WHERE user_id = ?").get(Z).state, "library");
  t = (await req("/plan")).text;
  assert.match(t, /From @oth_er/);
  assert.doesNotMatch(t, /id="suggestions"/, "answered suggestions leave the list");
  assert.equal((await req(`/suggestions/${g}/accept`, { method: "POST" })).status, 303, "a second accept is a no-op");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goals WHERE user_id = ?").get(Z).n, 1);
  assert.equal(db.prepare("SELECT title FROM goals WHERE user_id = ?").get(Z).title, "Call ult economy early", "accepting copies the live version");
  // Limits: five a day per sender; three waiting per recipient.
  db.prepare("UPDATE suggestions SET created_at = '2026-01-01T00:00:00Z'").run();
  for (const n of [1, 2, 3]) await other("/u/zero/suggest/goal", { method: "POST", form: { title: `Goal ${n}`, scope: "", target_pct: "70" } });
  assert.match((await other("/u/zero/suggest/goal", { method: "POST", form: { title: "Goal 4", scope: "", target_pct: "70" } })).text, /3 suggestions waiting/);
  db.prepare("UPDATE suggestions SET status = 'dismissed'").run();
  for (const n of [5, 6]) await other("/u/zero/suggest/goal", { method: "POST", form: { title: `Goal ${n}`, scope: "", target_pct: "70" } });
  assert.match((await other("/u/zero/suggest/goal", { method: "POST", form: { title: "Goal 7", scope: "", target_pct: "70" } })).text, /5 suggestions in the last day/);
  db.prepare("UPDATE suggestions SET status = 'pending' WHERE status = 'dismissed'").run();
  // Dismiss and mute: silent to the sender, clears theirs, and blocks more.
  const first = db.prepare("SELECT id FROM suggestions WHERE status = 'pending' LIMIT 1").get().id;
  await req(`/suggestions/${first}/mute`, { method: "POST" });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM suggestions WHERE status = 'pending'").get().n, 0);
  assert.equal((await other("/u/zero/suggest")).status, 403);
  assert.doesNotMatch((await other("/u/zero")).text, /Suggest a goal or cue/);
  // Settings: nobody / any.
  db.prepare("DELETE FROM suggestion_mutes").run();
  await req("/settings/suggestions", { method: "POST", form: { suggest_from: "nobody" } });
  assert.equal((await other("/u/zero/suggest")).status, 403);
  await req("/settings/suggestions", { method: "POST", form: { suggest_from: "any" } });
  db.prepare("DELETE FROM follows").run();
  db.prepare("UPDATE suggestions SET created_at = '2026-01-01T00:00:00Z', status = 'dismissed'").run();
  assert.equal((await other("/u/zero/suggest")).status, 200);
  // Find one you already have: searchable, only your own, sent as a suggestion.
  db.prepare("INSERT INTO goals (id, user_id, game_id, title, target_pct, status, position) SELECT '01JPICK00000000000000000A1', ?, id, 'Peel for the tank', 75, 'live', 1 FROM games LIMIT 1").run(O);
  assert.match((await other("/u/zero/suggest")).text, /Find one you already have[^]*Peel for the tank[^]*Or write a new goal/);
  assert.equal((await other("/u/zero/suggest/pick", { method: "POST", form: { pick: "g:01JNOTMINE00000000000000000" } })).status, 400);
  assert.equal((await other("/u/zero/suggest/pick", { method: "POST", form: { pick: "s:all:0" } })).status, 400, "starter goals are for coaches");
  assert.equal((await other("/u/zero/suggest/pick", { method: "POST", form: { pick: "g:01JPICK00000000000000000A1" } })).location, "/u/zero?suggested=1");
  assert.deepEqual({ ...db.prepare("SELECT goal_id, cue_id, status FROM suggestions WHERE status = 'pending'").get() }, { goal_id: "01JPICK00000000000000000A1", cue_id: null, status: "pending" });
  // If the sender archives it before the recipient answers, it is no longer offered.
  assert.match((await req("/plan")).text, /Peel for the tank/);
  db.prepare("UPDATE goals SET archived_at = '2026-12-01T00:00:00Z' WHERE id = '01JPICK00000000000000000A1'").run();
  assert.doesNotMatch((await req("/plan")).text, /Peel for the tank/);
});

test("goal library: Move to library frees the scope, Add to plan queues or takes it, library goals never count", async () => {
  const s = await signedIn();
  const { req, db } = s;
  const Z = "01JZERO0000000000000000000";
  const gid = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const ins = db.prepare("INSERT INTO goals (id, user_id, game_id, title, target_pct, status, position) VALUES (?, ?, ?, ?, 80, 'live', ?)");
  ins.run("01JLIB0000000000000000000A", Z, gid, "First goal", 1);
  ins.run("01JLIB0000000000000000000B", Z, gid, "Second goal", 2);
  const status = (id) => db.prepare("SELECT status, position, pinned_at FROM goals WHERE id = ?").get(id);
  // Taking a goal out of the plan leaves the order; the other goals keep theirs.
  let r = await req("/goals/01JLIB0000000000000000000A/library", { method: "POST" });
  assert.equal(r.status, 303);
  assert.equal(status("01JLIB0000000000000000000A").status, "library");
  assert.equal(status("01JLIB0000000000000000000A").position, null);
  assert.equal(status("01JLIB0000000000000000000B").position, 2);
  // It shows in the Library and nowhere in the plan's goals, and a review can't pick it.
  let t = (await req("/plan?h=all")).text;
  assert.match(t, /<h2>Library <span class="count">1</);
  assert.match(t, /First goal/);
  const { goalsForPicking, listGoals } = await import("../src/data/practice/goals.js");
  assert.deepEqual((await goalsForPicking(s.env.DB, Z, gid)).map((g) => g.id), ["01JLIB0000000000000000000B"]);
  assert.deepEqual((await listGoals(s.env.DB, Z, gid)).map((g) => g.id), ["01JLIB0000000000000000000B"]);
  // Adding it back puts it where its scope calls for: behind goals as wide.
  await req("/plan/goal", { method: "POST", form: { g: "01JLIB0000000000000000000A", do: "add", h: "all" } });
  assert.deepEqual({ ...status("01JLIB0000000000000000000A") }, { status: "live", position: 3, pinned_at: null });
  // A coach's goal can't be put away by the player.
  db.prepare("INSERT INTO item_provenance (goal_id, kind, from_user_id) VALUES ('01JLIB0000000000000000000A', 'coach', ?)").run(Z);
  await req("/goals/01JLIB0000000000000000000A/library", { method: "POST" });
  assert.equal(status("01JLIB0000000000000000000A").status, "live");
});

// Hero, group and map pickers are one component (form-bits.js scopePicker /
// mapPicker): searchable, with pictures. A page that builds its own <select>
// of heroes or maps would bring back the plain dropdown.
test("hero, group and map selects go through the shared picker", async () => {
  const { readdirSync } = await import("node:fs");
  const dir = new URL("../src/pages/", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".js") && !["form-bits.js", "cue-bits.js", "review.js"].includes(f))) {
    // review.js keeps one: the "other…" select beside its quick-pick hero chips.
    const src = readFileSync(new URL(f, dir), "utf8");
    assert.doesNotMatch(src, /scopeSelectOptions\(/, `${f} builds a scope select; use scopePicker in form-bits.js`);
    assert.doesNotMatch(src, /ref\.maps\.map\(\(m\) => html`<option/, `${f} builds a map select; use mapPicker in form-bits.js`);
  }
});

test("Profile 'Practicing now' is the focus goal only: the Plan page's focus row", async () => {
  const { req, db } = await signedIn();
  db.prepare("UPDATE users SET username = 'zero' WHERE id = '01JZERO0000000000000000000'").run();
  const goal = async (title, scope) => (await req("/goals/new", { method: "POST", form: { title, scope, target_pct: "70" } })).location.split("/").pop();
  const any = await goal("Check corners first", "");
  await goal("Mercy: damage boost on cooldown", heroId("Mercy"));
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const map = db.prepare("SELECT id, mode_id FROM ow_maps WHERE mode_id IS NOT NULL LIMIT 1").get();
  for (let i = 0; i < 4; i++) {
    const m = `01JPROFGAME00000000000000${i}`, mh = `01JPROFHERO00000000000000${i}`;
    db.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id) VALUES (?, '01JZERO0000000000000000000', ?, ?, ?, ?)").run(m, game, `2026-11-0${i + 1}T10:00:00Z`, map.id, map.mode_id);
    db.prepare("INSERT INTO match_heroes (id, match_id, hero_id, ordinal) VALUES (?, ?, ?, 0)").run(mh, m, heroId("Ana"));
    addCount(db, `PR${i}`.padEnd(26, "0"), mh, any, 5 + i, 10);
  }
  const r = await req("/u/zero");
  const sec = r.text.split("Practicing now")[1].split("Recent games")[0];
  assert.match(sec, /class="pa-focus"[^]*Check corners first/, "the Plan page's focus row");
  assert.match(sec, /pace-chart/, "with its bars and pace chart");
  assert.doesNotMatch(sec, /Mercy: damage boost|pn-totals|pnow/, "one goal; the rest is on the plan");
  if (process.env.DUMP_PROFILE) (await import("node:fs")).writeFileSync(process.env.DUMP_PROFILE, r.text);
});

test("A group goal's focus row names the heroes it was practiced on, on the profile and Home", async () => {
  const { req, db } = await signedIn();
  db.prepare("UPDATE users SET username = 'zero' WHERE id = '01JZERO0000000000000000000'").run();
  const grp = roleGroupId("support");
  const goal = (await req("/goals/new", { method: "POST", form: { title: "Keep the dive heroes in sight", scope: grp, target_pct: "70" } })).location.split("/").pop();
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const map = db.prepare("SELECT id, mode_id FROM ow_maps WHERE mode_id IS NOT NULL LIMIT 1").get();
  ["Ana", "Mercy", "Ana"].forEach((h, i) => {
    const m = `01JVIAGAME000000000000000${i}`, mh = `01JVIAHERO000000000000000${i}`;
    db.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id) VALUES (?, '01JZERO0000000000000000000', ?, ?, ?, ?)").run(m, game, `2026-11-0${i + 1}T10:00:00Z`, map.id, map.mode_id);
    db.prepare("INSERT INTO match_heroes (id, match_id, hero_id, ordinal) VALUES (?, ?, ?, 0)").run(mh, m, heroId(h));
    addCount(db, `VI${i}`.padEnd(26, "0"), mh, goal, 7, 10);
  });
  for (const path of ["/u/zero", "/"]) {
    const t = (await req(path)).text;
    if (process.env.DUMP_GROUP) (await import("node:fs")).writeFileSync(`${process.env.DUMP_GROUP}${path === "/" ? "home" : "profile"}.html`, t);
    assert.match(t, /class="pa-focus"/, `${path}: the Plan-style focus row`);
    assert.match(t, /Practiced on[^]*?title="Ana"[^]*?title="Mercy"[^]*?class="pa-body"/, `${path}: names the heroes, most used first`);
  }
});

test("no-email sign-up: handle + password, no mail, login, throttle, settings", async () => {
  const box = mailbox();
  const { req, db } = setup({ ...box, APP_ORIGIN: ORIGIN, PILOT_SIGNUPS: "1" });
  const lg = (await req("/login")).text;
  assert.match(lg, /action="\/login\/handle"/);
  assert.match(lg, /Email me a code/);
  const su = (await req("/signup")).text;
  assert.match(su, /action="\/signup"/);
  assert.match(su, /Email me a code/);
  assert.equal((await req("/login/handle")).status, 303);
  const form = { username: "Quiet_One", password: "correct horse battery", password2: "correct horse battery" };
  assert.equal((await req("/signup", { method: "POST", form: { ...form, password2: "nope nope nope" } })).status, 400);
  assert.equal((await req("/signup", { method: "POST", form: { ...form, password: "short", password2: "short" } })).status, 400);
  assert.equal((await req("/signup", { method: "POST", form: { ...form, username: "admin" } })).status, 400);
  const r = await req("/signup", { method: "POST", form });
  assert.equal(r.status, 303);
  assert.match(r.location, /^\/welcome/);
  const u = db.prepare("SELECT * FROM users WHERE username = 'quiet_one'").get();
  assert.equal(u.email, null);
  assert.match(u.password_hash, /^pbkdf2\$100000\$/);
  assert.equal(db.prepare("SELECT badge FROM user_badges WHERE user_id = ?").get(u.id).badge, "pilot");
  assert.deepEqual({ ...db.prepare("SELECT notify_email, track_checkins, log_hints_left FROM user_settings WHERE user_id = ?").get(u.id) }, { notify_email: 0, track_checkins: 1, log_hints_left: 3 }, "a new user gets a settings row with defaults; no email to send to");
  assert.equal(box.sent.length, 0);
  assert.equal((await req("/signup", { method: "POST", form: { ...form, username: "QUIET_one" } })).status, 400, "handle taken");
  // Welcome is prefilled and finishes the account.
  const wl = (await req("/welcome")).text;
  assert.match(wl, /type="hidden" name="username" value="quiet_one"/);
  assert.doesNotMatch(wl, /<label class="lbl">Handle/);
  assert.equal((await req("/welcome", { method: "POST", form: { username: "quiet_one", tz: "UTC" } })).status, 303);
  // Settings: no email shown, password form present, export hides the hash.
  const st = (await req("/settings")).text;
  assert.match(st, /No email on this account/);
  assert.match(st, /Change password/);
  assert.doesNotMatch((await req("/settings/export")).text, /pbkdf2/);
});

test("no-email login: right password signs in, wrong ones don't and get throttled", async () => {
  const { req, db } = setup({ PILOT_SIGNUPS: "0" });
  await req("/signup", { method: "POST", form: { username: "quiet_two", password: "correct horse battery", password2: "correct horse battery" } });
  const bad = { username: "quiet_two", password: "wrong wrong wrong" };
  assert.equal((await req("/login/handle", { method: "POST", form: { username: "nobody_here", password: "x" } })).status, 400);
  assert.match((await req("/login/handle", { method: "POST", form: bad })).text, /don&#39;t match|don't match/);
  // An email-code account can't be entered this way.
  assert.equal((await req("/login/handle", { method: "POST", form: { username: "zero", password: "anything at all" } })).status, 400);
  const ok = await req("/login/handle", { method: "POST", form: { username: "@Quiet_Two", password: "correct horse battery", next: "/log" } });
  assert.equal(ok.status, 303);
  for (let i = 0; i < 8; i++) await req("/login/handle", { method: "POST", form: bad });
  assert.equal((await req("/login/handle", { method: "POST", form: { username: "quiet_two", password: "correct horse battery" } })).status, 429);
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM auth_attempts WHERE kind='password_fail'").get().n >= 8);
});

test("credit for someone with no account shows as a tag, with a safe link", async () => {
  const { req, db } = await signedIn();
  const url = "https://publish.obsidian.md/oncetoldtale/notes";
  const base = { title: "Avoid doubling up", scope: "", target_pct: "70" };
  let r = await req("/goals/new", { method: "POST", form: { ...base, credit_text: "From Tale's VOD review", credit_url: url } });
  assert.equal(r.status, 303, r.text);
  const page = await req(r.location);
  assert.match(page.text, /From Tale&#39;s VOD review ↗/);
  assert.ok(page.text.includes(`href="${url}"`));
  assert.match(page.text, /rel="noopener noreferrer"/);
  // A javascript: link, or a link with no text, is refused with the typed values back.
  r = await req("/goals/new", { method: "POST", form: { ...base, credit_text: "x", credit_url: "javascript:alert(1)" } });
  assert.equal(r.status, 400);
  r = await req("/goals/new", { method: "POST", form: { ...base, credit_url: url } });
  assert.equal(r.status, 400);
  // Cues take it too.
  r = await req("/cues/new", { method: "POST", form: { then_text: "Overclock", me_ref: heroId("Wuyang"), enemy_ref: heroId("Orisa"), map_id: "", ally_ref: "", part_id: "", state: "learning", credit_text: "From Tale's VOD review" } });
  assert.equal(r.status, 303, r.text);
  assert.match((await req(r.location)).text, /From Tale&#39;s VOD review/);
  // A credit is a source with no page: one shared by both items, listed nowhere, never a feed event.
  const credits = db.prepare("SELECT id, listed FROM sources WHERE title = 'From Tale''s VOD review'").all();
  assert.equal(credits.length, 2, "one per distinct text + link: the first has a link, the cue does not");
  assert.deepEqual(credits.map((c) => c.listed), [0, 0]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM source_events").get().n, 0);
  assert.equal((await req(`/sources/${credits[0].id}`)).status, 404, "a credit has no page");
  assert.doesNotMatch((await req("/games")).text, /From Tale/, "and no row in the History feed");
  // Retyping the credit on one item swaps its source; the unused one is pruned.
  const gid = db.prepare("SELECT goal_id AS id FROM item_provenance p JOIN sources s ON s.id = p.source_id WHERE s.url IS NOT NULL").get().id;
  await req(`/goals/${gid}/edit`, { method: "POST", form: { ...base, credit_text: "From a stream review" } });
  assert.deepEqual(db.prepare("SELECT title FROM sources WHERE listed = 0 ORDER BY title").all().map((r) => r.title), ["From Tale's VOD review", "From a stream review"].sort());
  await req(`/goals/${gid}/edit`, { method: "POST", form: { ...base } });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_provenance WHERE goal_id = ?").get(gid).n, 0, "clearing the credit clears the tag");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sources WHERE title = 'From a stream review'").get().n, 0, "nobody uses it, so it is removed");
});

test("queue break: review banner at the limit (default 5, adjustable, 0 off); tilt-drift break banner for 30 minutes", async () => {
  const { req, db } = await signedIn();
  const recent = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 16);
  for (let i = 0; i < 4; i++) await req("/log", { method: "POST", form: logForm({ hero: "wu", played_at: recent }) });
  let r = await req("/");
  assert.doesNotMatch(r.text, /data-intervention="reviews"/, "4 waiting is under the default 5");
  await req("/log", { method: "POST", form: logForm({ hero: "wu", played_at: recent }) });
  r = await req("/");
  assert.match(r.text, /data-intervention="reviews"[^]*?5 games are waiting for a review[^]*?Review oldest game/, "5 waiting shows the banner");
  assert.match(r.text, /Before you queue/, "the goals stay visible under it");

  r = await req("/settings/queue-break", { method: "POST", form: { queue_break_reviews: "8", queue_break_tilt: "1" } });
  assert.equal(r.location, "/settings/log?saved=queue-break#queue-break");
  assert.doesNotMatch((await req("/")).text, /data-intervention="reviews"/, "raised limit");
  await req("/settings/queue-break", { method: "POST", form: { queue_break_reviews: "0", queue_break_tilt: "1" } });
  await req("/settings/queue-break", { method: "POST", form: { queue_break_reviews: "2", queue_break_tilt: "1" } });
  assert.match((await req("/")).text, /data-intervention="reviews"/, "lowered limit");
  await req("/settings/queue-break", { method: "POST", form: { queue_break_reviews: "99", queue_break_tilt: "" } });
  assert.equal(db.prepare("SELECT queue_break_reviews AS n, queue_break_tilt AS t FROM user_settings WHERE user_id <> ?").get(STARTER).n, 50, "clamped to 50");
  await req("/settings/queue-break", { method: "POST", form: { queue_break_reviews: "0", queue_break_tilt: "1" } });
  assert.doesNotMatch((await req("/")).text, /data-intervention="reviews"/, "0 turns it off");

  // Tilt: two games with after check-ins, feeling 2 steps below the first coming-in reading.
  const u = db.prepare("SELECT id FROM users WHERE id <> '0000000000000000000STARTER'").get().id;
  const gid = db.prepare("SELECT game_id FROM matches LIMIT 1").get().game_id;
  const at = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
  const ins = (phase, v, a, minAgo, tilt = 0) => db.prepare("INSERT INTO checkins (id, user_id, match_id, game_id, phase, valence, arousal, in_control, tilt_flag, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, NULL, ?, ?)").run(`ck${phase}${minAgo}`, u, gid, phase, v, a, tilt, at(minAgo));
  ins("coming_in", 1, 0, 80); ins("now", 0, 0, 55); ins("now", -1, 1, 10);
  r = await req("/");
  assert.match(r.text, /data-intervention="tilt"[^]*?Take a 30 minute break/, "feeling 2 below where the session began");
  await req("/settings/queue-break", { method: "POST", form: { queue_break_reviews: "0", queue_break_tilt: "" } });
  assert.doesNotMatch((await req("/")).text, /data-intervention="tilt"/, "off in settings");
  await req("/settings/queue-break", { method: "POST", form: { queue_break_reviews: "0", queue_break_tilt: "1" } });
  db.prepare("DELETE FROM checkins").run();
  ins("coming_in", 1, 0, 120); ins("now", 0, 0, 95); ins("now", 0, 0, 40);
  assert.doesNotMatch((await req("/")).text, /data-intervention="tilt"/, "only 1 step down: no break");
  db.prepare("DELETE FROM checkins").run();
  ins("coming_in", 1, 0, 150); ins("now", -1, 1, 140, 1); ins("now", -1, 1, 40, 1);
  assert.doesNotMatch((await req("/")).text, /data-intervention="tilt"/, "the 30 minutes have passed");
});

// The example profile must be the page another player's profile is: same
// banner, follow bar, Practicing now (focus goal, Summary, calendar) and
// Last 10 games, drawn by the shared pieces in profile-view.js, with no
// markup of its own (Hayden, 2026-12-15: "these things should never drift").
test("the example profile is drawn by the same pieces as a real profile", async () => {
  const { text } = await setup().req("/profile");
  for (const marker of ['class="ident"', 'class="own-links"', 'class="pf-bar"', "Practicing now", 'class="card sum-strip"', 'class="cal cal-long', 'class="l10 mine"', "Last 10 games"]) {
    assert.ok(text.includes(marker), `example profile has ${marker}`);
  }
  assert.ok(text.indexOf("own-links") < text.indexOf("Practicing now") && text.indexOf("Practicing now") < text.indexOf("Last 10 games"), "same order as a real profile");
  assert.match(text, /<div class="pic"><img src="\/media\/example\/avatar"/, "the example player has an avatar from the game art");
  assert.match(text, /<div class="namecard"><img src="\/media\/example\/namecard"/, "and a banner");
  const src = readFileSync(new URL("../src/pages/example.js", import.meta.url), "utf8");
  assert.match(src, /overviewBody\(/);
  assert.match(src, /ownLinksBar\(/);
  assert.ok(text.includes("Goal notes") && text.includes("Play differently"), "the example shows the owner's notes columns");
  assert.doesNotMatch(src, /gamesTable|calendarHeatmap|summaryStrip|lastGamesTable/, "example.js must not draw profile parts itself");
});

test("the example player's avatar and namecard are served from fixed art only", async () => {
  const fetched = [];
  const env = { FETCH: async (url) => { fetched.push(url); return new Response("png", { headers: { "content-type": "image/png" } }); } };
  const { req } = setup(env);
  for (const kind of ["avatar", "namecard"]) {
    const r = await req(`/media/example/${kind}`, { raw: true });
    assert.equal(r.status, 200, kind);
  }
  assert.ok(fetched.every((u) => u.startsWith("https://d15f34w2p8l1cc.cloudfront.net/overwatch/")), "only the two fixed art URLs");
  assert.equal((await req("/media/example/other")).status, 404);
});

test("link sign-in methods: password onto an email account, email onto a password account", async () => {
  const box = mailbox();
  const { req, db, signIn } = setup({ ...box, APP_ORIGIN: ORIGIN, PILOT_SIGNUPS: "0" });
  // The default test user signs in by email code and has a handle: can add a password.
  db.prepare("UPDATE users SET username = 'zero' WHERE id = '01JZERO0000000000000000000'").run();
  await signIn("01JZERO0000000000000000000");
  const me = db.prepare("SELECT * FROM users WHERE username = 'zero'").get();
  assert.ok(me && !me.password_hash);
  const st = (await req("/settings")).text;
  assert.match(st, /Add a password/);
  assert.doesNotMatch(st, /Add an email/);
  const pw = { password: "correct horse battery", password2: "correct horse battery" };
  assert.match((await req("/settings/password/add", { method: "POST", form: { ...pw, password2: "other other other" } })).location, /pw_error/);
  assert.match((await req("/settings/password/add", { method: "POST", form: { password: "short", password2: "short" } })).location, /pw_error/);
  assert.equal(db.prepare("SELECT password_hash FROM users WHERE id = ?").get(me.id).password_hash, null);
  assert.match((await req("/settings/password/add", { method: "POST", form: pw })).location, /saved=password_added/);
  assert.match(db.prepare("SELECT password_hash FROM users WHERE id = ?").get(me.id).password_hash, /^pbkdf2\$/);
  assert.equal((await req("/login/handle", { method: "POST", form: { username: "zero", password: "correct horse battery" } })).status, 303);
  assert.match((await req("/settings")).text, /Change password/);

  // A no-email account adds an email with a code.
  await req("/signup", { method: "POST", form: { username: "quiet_three", ...pw } });
  const q = db.prepare("SELECT * FROM users WHERE username = 'quiet_three'").get();
  const quiet = await req("/login/handle", { method: "POST", form: { username: "quiet_three", password: pw.password } });
  assert.equal(quiet.status, 303);
  await req("/welcome", { method: "POST", form: { username: "quiet_three", tz: "UTC" } });
  assert.match((await req("/settings")).text, /Add an email/);
  assert.match((await req("/settings/email", { method: "POST", form: { email: "nope" } })).location, /email_error/);
  const sent = box.sent.length;
  const r = await req("/settings/email", { method: "POST", form: { email: "Quiet.Three@Example.com" } });
  assert.match(r.location, /^\/settings\/email\/code\?c=/);
  assert.equal(box.sent.length, sent + 1);
  const id = r.location.split("c=")[1];
  assert.equal((await req(`/settings/email/code?c=${id}`)).status, 200);
  const wrong = codeIn(box.sent.at(-1)) === "000000" ? "111111" : "000000";
  assert.equal((await req("/settings/email/code", { method: "POST", form: { c: id, code: wrong } })).status, 400);
  assert.equal(db.prepare("SELECT email FROM users WHERE id = ?").get(q.id).email, null);
  assert.match((await req("/settings/email/code", { method: "POST", form: { c: id, code: codeIn(box.sent.at(-1)) } })).location, /saved=email_added/);
  const after = db.prepare("SELECT u.email, s.notify_email FROM users u JOIN user_settings s ON s.user_id = u.id WHERE u.id = ?").get(q.id);
  assert.equal(after.email, "quiet.three@example.com");
  assert.equal(after.notify_email, 1);
  assert.doesNotMatch((await req("/settings")).text, /Add an email/);
  // An address that belongs to someone else is refused once the code proves it's theirs to type.
  const taken = db.prepare("SELECT email FROM users WHERE username = 'zero'").get().email;
  await req("/signup", { method: "POST", form: { username: "quiet_four", ...pw } });
  await req("/welcome", { method: "POST", form: { username: "quiet_four", tz: "UTC" } });
  const t = await req("/settings/email", { method: "POST", form: { email: taken } });
  const done = await req("/settings/email/code", { method: "POST", form: { c: t.location.split("c=")[1], code: codeIn(box.sent.at(-1)) } });
  assert.match(done.location, /email_error/);
});

test("devlog: admins write and publish; everyone reads the page and the Atom feed", async () => {
  const { req, db, env, signIn } = await signedIn();
  // A signed-out visitor on the same database.
  const anon = { req: async (path, { method = "GET", form } = {}) => {
    const headers = method === "POST" ? { origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" } : {};
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers, body: form ? new URLSearchParams(form) : undefined, redirect: "manual" }), env);
    return { status: res.status, text: await res.text(), headers: res.headers };
  } };
  db.prepare("INSERT INTO users (id, email, display_name, username, setup_at) VALUES ('01JPLAYER00000000000000000', 'p@example.com', 'Pat', 'pat', '2026-01-01T00:00:00Z')").run();

  let r = await req("/devlog");
  assert.match(r.text, /Nothing here yet/);
  r = await req("/admin/devlog", { method: "POST", form: { title: "", body: "x", action: "publish" } });
  assert.equal(r.status, 400);

  r = await req("/admin/devlog", { method: "POST", form: { title: "Draft <b>", body: "secret", action: "draft" } });
  assert.equal(r.location, "/admin/devlog");
  r = await req("/admin/devlog", { method: "POST", form: { title: "Devlog added", body: "Now live **bold**.\n\n- one <script>\n- two https://example.com/x\n\n[bad](javascript:alert(1)) [rel](/plan) ![i](/media/a.png)", action: "publish" } });
  assert.equal(r.status, 303);
  const rows = db.prepare("SELECT * FROM changelog_entries ORDER BY created_at, id").all();
  assert.equal(rows.length, 2);
  const live = rows.find((x) => x.title === "Devlog added");

  // Anonymous readers see published notes only, safely escaped.
  const pub = await anon.req("/devlog");
  assert.equal(pub.status, 200);
  assert.match(pub.text, /Devlog added/);
  assert.doesNotMatch(pub.text, /secret|Draft/);
  assert.match(pub.text, /<li>one &lt;script&gt;<\/li>/);
  assert.match(pub.text, /<a href="https:\/\/example.com\/x" rel="noopener">https:\/\/example.com\/x<\/a>/);
  assert.match(pub.text, /<strong>bold<\/strong>/);
  assert.doesNotMatch(pub.text, /href="javascript:/);
  assert.match(pub.text, /rel="alternate" type="application\/atom\+xml"/);
  assert.equal((await anon.req(`/devlog/${live.id}`)).status, 200);
  const draft = rows.find((x) => x.title !== "Devlog added");
  assert.equal((await anon.req(`/devlog/${draft.id}`)).status, 404, "drafts are not public");

  const feed = await anon.req("/devlog/feed.xml");
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get("content-type"), /application\/atom\+xml/);
  assert.match(feed.text, /<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/);
  assert.match(feed.text, /<title>Devlog added<\/title>/);
  assert.doesNotMatch(feed.text, /secret/);
  assert.match(feed.text, new RegExp(`href=&quot;${ORIGIN}/plan&quot;`), "feed links are absolute");
  assert.match(feed.text, new RegExp(`src=&quot;${ORIGIN}/media/a.png&quot;`));
  assert.match(feed.text, new RegExp(`<id>[^<]*/devlog/${live.id}</id>`));

  // Unpublish, edit, delete.
  r = await req(`/admin/devlog/${live.id}`, { method: "POST", form: { title: "Devlog added", body: "Edited", action: "draft" } });
  assert.equal(r.status, 303);
  assert.doesNotMatch((await anon.req("/devlog/feed.xml")).text, /<entry>/);
  r = await req(`/admin/devlog/${live.id}/delete`, { method: "POST", form: {} });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM changelog_entries").get().n, 1);

  // Non-admins and signed-out visitors can't reach the editor.
  assert.equal((await anon.req("/admin/devlog", { method: "POST", form: { title: "x", body: "y" } })).status, 401);
  await signIn("01JPLAYER00000000000000000");
  assert.equal((await req("/admin/devlog")).status, 404);
  assert.equal((await req("/admin/devlog", { method: "POST", form: { title: "x", body: "y", action: "publish" } })).status, 404);
});

test("reference editors: admin renames and adds heroes, maps, parts, modes and formats; others get 404", async () => {
  const s = await signedIn();
  const { req, db } = s;
  const other = await asOther(s);
  for (const p of ["heroes", "maps", "modes"]) {
    assert.equal((await other(`/reference/${p}/edit`)).status, 404);
    assert.match((await req(`/reference/${p}`)).text, new RegExp(`href="/reference/${p}/edit"`));
  }
  // heroes: rename Ana, move Sombra to Damage, add a new support
  let r = await req("/reference/heroes/edit");
  assert.equal(r.status, 200);
  const form = (text) => {
    const f = {};
    for (const m of text.matchAll(/<input[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g)) f[m[1]] = m[2];
    for (const m of text.matchAll(/<select[^>]*name="([^"]+)"[^>]*>([^]*?)<\/select>/g)) f[m[1]] = /<option value="([^"]+)" selected/.exec(m[2])?.[1] ?? "";
    for (const m of text.matchAll(/<input[^>]*name="([^"]+)"[^>]*value="1"/g)) delete f[m[1]];
    return f;
  };
  const hero = (slug) => db.prepare("SELECT * FROM ow_heroes WHERE slug = ?").get(slug);
  const f = form(r.text);
  const ana = hero("ana");
  const dmg = db.prepare("SELECT id FROM entity_groups WHERE kind = 'role' AND name = 'Damage'").get().id;
  r = await req("/reference/heroes/edit", { method: "POST", form: { ...f, [`name_${ana.id}`]: "Ana B", [`role_id_${hero("sombra").id}`]: dmg, [`aliases_${ana.id}`]: " Anaa, ANA-B ,anaa", [`art_key_${ana.id}`]: "ana-art", new_name_0: "Test Hero" } });
  assert.equal(r.status, 303, r.text);
  assert.equal(hero("ana").name, "Ana B");
  assert.match((await req("/reference/heroes/edit")).text, new RegExp(`name="rs_name_${ana.id}"`), "a hand-set field can be handed back");
  assert.equal(hero("ana").id, ana.id, "id kept");
  assert.equal(hero("dva").aliases, "dva", "seeded shorthand lives in the table");
  assert.equal(hero("d-mon").art_key, "dmon");
  assert.ok(hero("test-hero"));
  assert.equal(hero("ana").aliases, "anaa, ana-b");
  assert.equal(hero("ana").art_key, "ana-art");
  r = await req("/reference/heroes/edit", { method: "POST", form: { ...f, [`art_key_${ana.id}`]: "bad key!" } });
  assert.equal(r.status, 400, "art key must be slug-shaped");
  const roleRows = db.prepare("SELECT g.name, m.valid_until FROM entity_group_members m JOIN entity_groups g ON g.id = m.group_id WHERE m.entity_id = ? AND g.kind = 'role' ORDER BY m.valid_from").all(hero("sombra").id);
  assert.deepEqual(roleRows.map((m) => [m.name, m.valid_until !== null]), [["Support", true], ["Damage", false]], "the move ends the old role and starts the new one");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM entity_group_members m JOIN entity_groups g ON g.id = m.group_id WHERE m.entity_id = ? AND g.kind = 'subrole'").get(hero("sombra").id).n, 1, "the sub-role of the old role ended, none started");
  r = await req("/reference/heroes");
  assert.match(r.text, /Ana B/);
  r = await req("/reference/heroes/edit", { method: "POST", form: { ...f, [`name_${ana.id}`]: "Ana B", new_name_0: "ana b" } });
  assert.equal(r.status, 400, "duplicate name refused");
  assert.match(r.text, /More than one hero is called ana b/);

  // maps: add a part, remove an unused one, add a map
  r = await req("/reference/maps/edit");
  const mf = form(r.text);
  const busan = db.prepare("SELECT * FROM ow_maps WHERE slug = 'busan'").get();
  const mode = db.prepare("SELECT id FROM ow_game_modes WHERE slug = 'control'").get().id;
  r = await req("/reference/maps/edit", { method: "POST", form: { ...mf, [`parts_new_${busan.id}`]: "Rooftop", new_name_0: "Test Map", new_mode_id_0: mode, new_parts_0: "A, B" } });
  assert.equal(r.status, 303, r.text);
  const parts = (id) => db.prepare("SELECT label FROM ow_map_parts WHERE map_id = ? AND slug NOT LIKE 'r_' ORDER BY ordinal, label").all(id).map((x) => x.label);
  assert.ok(parts(busan.id).includes("Rooftop"));
  const tm = db.prepare("SELECT id FROM ow_maps WHERE slug = 'test-map'").get();
  assert.deepEqual(parts(tm.id).filter((x) => !/^R\d$/.test(x)), ["A", "B"]);
  const rooftop = db.prepare("SELECT id FROM ow_map_parts WHERE map_id = ? AND label = 'Rooftop'").get(busan.id).id;
  r = await req("/reference/maps/edit");
  r = await req("/reference/maps/edit", { method: "POST", form: { [`parts_new_${busan.id}`]: "rooftop" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /Busan: two parts have the same name/);
  r = await req("/reference/maps/edit");
  r = await req("/reference/maps/edit", { method: "POST", form: { ...form(r.text), [`parts_remove_${rooftop}`]: "1" } });
  assert.equal(r.status, 303, r.text);
  assert.ok(!parts(busan.id).includes("Rooftop"));

  // A part a cue points at can't go, and nothing else in that save happens.
  const used = db.prepare("SELECT id FROM ow_map_parts WHERE map_id = ? AND kind <> 'round' LIMIT 1").get(busan.id).id;
  r = await req("/cues/new", { method: "POST", form: { then_text: "Hold the point", me_ref: ana.id, map_id: busan.id, part_id: used, state: "learning" } });
  assert.equal(r.status, 303, r.text);
  r = await req("/reference/maps/edit", { method: "POST", form: { [`parts_remove_${used}`]: "1", [`name_${busan.id}`]: "Busan B" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /still used by a game or a cue/);
  assert.equal(db.prepare("SELECT name FROM ow_maps WHERE id = ?").get(busan.id).name, "Busan");

  // modes and formats
  r = await req("/reference/modes/edit");
  const mo = db.prepare("SELECT id FROM ow_game_formats WHERE slug = '5v5_role'").get().id;
  r = await req("/reference/modes/edit", { method: "POST", form: { ...form(r.text), [`name_${mo}`]: "5v5 roles", new_formats_name_0: "3v3 arcade", new_name_0: "Test Mode" } });
  assert.equal(r.status, 303, r.text);
  assert.match((await req("/reference/modes")).text, /5v5 roles[^]*3v3 arcade|3v3 arcade/);
  assert.ok(db.prepare("SELECT 1 FROM ow_game_modes WHERE slug = 'test-mode'").get());
});

test("patch check button: admin-only, runs the watcher now and reports what it found", async () => {
  const s = await signedIn();
  const other = await asOther(s);
  clearPatches(s.db);
  assert.equal((await other("/reference/patches/check", { method: "POST", form: { x: "1" } })).status, 404);
  assert.match((await s.req("/reference/patches")).text, /action="\/reference\/patches\/check"/);
  let served = false; // the real clock decides which months are read; give the notes to the first only
  s.env.FETCH = async () => new Response(served ? "<html>nothing</html>" : ((served = true), NOTES), { status: 200 });
  let r = await s.req("/reference/patches/check", { method: "POST", form: { x: "1" } });
  assert.equal(r.status, 303);
  assert.match(r.location, /^\/reference\/patches\?checked=\d+\.[1-9]\d*\.0$/, "found and added patches, no errors");
  assert.match((await s.req(r.location)).text, /Read \d+ patches? from the notes; \d+ new or updated\./);
  s.env.FETCH = async () => new Response("down", { status: 503 });
  r = await s.req("/reference/patches/check", { method: "POST", form: { x: "1" } });
  assert.match(r.location, /checked=0\.0\.\d+$/);
  assert.match((await s.req(r.location)).text, /couldn&#39;t be read/);
});

test("sources: goals, cues and notes hang off a linked resource, tags link back, followers see it and can copy", async () => {
  const { db, req, signIn } = await signedIn();
  db.prepare("UPDATE users SET username = 'zero' WHERE id = '01JZERO0000000000000000000'").run();
  db.prepare("INSERT INTO users (id, email, display_name, username, tz, setup_at) VALUES ('01JANA00000000000000000000', 'ana@example.com', 'Ana', 'anaplays', 'UTC', '2026-01-01T00:00:00Z')").run();
  onboard(db, "01JANA00000000000000000000", { flags: ["first_loop"], settings: {} });
  const bad = await req("/sources/new", { method: "POST", form: { title: "x", url: "javascript:alert(1)" } });
  assert.equal(bad.status, 400);
  const made = await req("/sources/new", { method: "POST", form: { title: "Tale's VOD review", url: "https://example.com/vod" } });
  const sid = made.location.split("/").pop();
  // A goal made from the source page is linked and carries the tag.
  assert.match((await req(`/goals/new?source=${sid}`)).text, /name="source_id"/);
  const g = await req("/goals/new", { method: "POST", form: { title: "Dodge roll towards cover", scope: "", target_pct: "80", source_id: sid } });
  assert.equal(g.location, `/sources/${sid}`);
  // A source id that isn't yours is ignored.
  const other = (await req("/goals/new", { method: "POST", form: { title: "Not linked", scope: "", target_pct: "80", source_id: "01JNOTMINE00000000000000XX" } })).location;
  assert.match(other, /^\/goals\//);
  const page = await req(`/sources/${sid}`);
  assert.match(page.text, /Dodge roll towards cover/);
  assert.match((await req("/plan")).text, new RegExp(`href="/sources/${sid}"[^>]*>Tale&#39;s VOD review`), "the tag on the plan links to the source");
  // Link an existing goal, add and remove a note.
  const loose = db.prepare("SELECT id FROM goals WHERE title = 'Not linked'").get().id;
  await req(`/sources/${sid}/link`, { method: "POST", form: { pick: `goal:${loose}` } });
  assert.equal(db.prepare("SELECT source_id FROM item_provenance WHERE goal_id = ?").get(loose).source_id, sid);
  await req(`/sources/${sid}/note`, { method: "POST", form: { body: "High ground was the real issue" } });
  assert.match((await req(`/sources/${sid}`)).text, /High ground was the real issue/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goals g JOIN item_provenance p ON p.goal_id = g.id WHERE g.user_id = '01JZERO0000000000000000000' AND p.source_id IS NOT NULL").get().n, 2);

  // Ana follows zero: the feed shows the source, and she can copy a goal.
  db.prepare("INSERT INTO follows (follower_id, followee_id, source) VALUES ('01JANA00000000000000000000', '01JZERO0000000000000000000', 'self')").run();
  await signIn("01JANA00000000000000000000");
  assert.match((await req("/")).text, /added the source/);
  const view = await req(`/sources/${sid}`);
  assert.equal(view.status, 200);
  assert.doesNotMatch(view.text, /Add note|Unlink|Delete source/, "visitors can't edit it");
  const gid = db.prepare("SELECT id FROM goals WHERE title = 'Dodge roll towards cover'").get().id;
  await req(`/sources/${sid}/adopt`, { method: "POST", form: { kind: "goal", item: gid } });
  await req(`/sources/${sid}/adopt`, { method: "POST", form: { kind: "goal", item: gid } });
  const copies = db.prepare("SELECT g.status, p.source_id, g.author_id FROM goals g JOIN item_provenance p ON p.goal_id = g.id WHERE g.user_id = '01JANA00000000000000000000'").all().map((r) => ({ ...r }));
  assert.deepEqual(copies, [{ status: "live", source_id: sid, author_id: "01JZERO0000000000000000000" }], "copied once, still tagged, still by the original author");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goals g JOIN item_provenance p ON p.goal_id = g.id WHERE p.source_id = ?").get(sid).n, 3, "two of Zero's and Ana's copy");
  assert.equal((await req(`/sources/${sid}/delete`, { method: "POST", form: {} })).status, 404, "only the owner deletes");

  // Hidden profile: not visible to others. Owner delete keeps the goals.
  await signIn("01JZERO0000000000000000000");
  db.prepare("UPDATE users SET profile_public = 0 WHERE id = '01JZERO0000000000000000000'").run();
  await signIn("01JANA00000000000000000000");
  assert.equal((await req(`/sources/${sid}`)).status, 404);
  await signIn("01JZERO0000000000000000000");
  await req(`/sources/${sid}/delete`, { method: "POST", form: {} });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goals g JOIN item_provenance p ON p.goal_id = g.id WHERE g.user_id = '01JZERO0000000000000000000'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goals WHERE user_id = '01JZERO0000000000000000000'").get().n, 2);
  // Ana's copy keeps a tag: a source of her own with the same title and no page.
  const kept = db.prepare("SELECT s.title, s.listed, s.user_id FROM item_provenance p JOIN goals g ON g.id = p.goal_id JOIN sources s ON s.id = p.source_id WHERE g.user_id = '01JANA00000000000000000000'").get();
  assert.deepEqual({ ...kept }, { title: "Tale's VOD review", listed: 0, user_id: "01JANA00000000000000000000" });
});

test("cues take several heroes and maps at once, and map groups (each game mode is one)", async () => {
  const { req, db, env } = await signedIn();
  const { loadRef } = await import("../src/data/ow/ref.js");
  const { mapMatches, refMatches } = await import("../src/data/ref.js");
  const ref = await loadRef(env.DB, db.prepare("SELECT id FROM games LIMIT 1").get().id);
  const escort = ref.mapGroups.find((g) => g.name === "Escort");
  assert.ok(escort?.mode_id, "a group per game mode is seeded");
  assert.ok(ref.mapGroupMaps.get(escort.id).includes(mapId("Dorado")), "mode group holds the mode's maps");
  assert.ok(mapMatches(ref, `${escort.id},${mapId("Busan")}`, mapId("Busan")) && mapMatches(ref, escort.id, mapId("Dorado")) && !mapMatches(ref, escort.id, mapId("Busan")));
  assert.ok(refMatches(ref, `${heroId("Ana")},${heroId("Kiriko")}`, [heroId("Kiriko")], null) && !refMatches(ref, `${heroId("Ana")},${heroId("Kiriko")}`, [heroId("Orisa")], null));

  const base = { then_text: "hold sleep", me_ref: "", part_id: "", ally_ref: "", enemy_ref: "", state: "learning" };
  // Several heroes (ad hoc, no group) and a map group plus a map.
  let r = await req("/cues/new", { method: "POST", form: { ...base, me_ref: heroId("Ana"), enemy_ref: `${heroId("Winston")},${heroId("Reinhardt")}`, map_id: `${escort.id},${mapId("Busan")}` } });
  assert.equal(r.status, 303, r.text);
  const id = r.location.split("/").pop();
  const row = db.prepare("SELECT if_text FROM cues WHERE id = ?").get(id);
  assert.equal(row.if_text, "As Ana, on Escort or Busan, vs. Winston or Reinhardt");
  assert.deepEqual(scopeOfCue(db, id), { me: [heroId("Ana")], ally: [], enemy: [heroId("Winston"), heroId("Reinhardt")], map: [escort.id, mapId("Busan")] });
  // The edit form shows the picks again.
  r = await req(`/cues/${id}/edit`);
  assert.match(r.text, new RegExp(`<select[^>]*name="map_id" multiple[^>]*>[^]*<option value="${escort.id}" selected>`));
  await req(`/cues/${id}/edit`, { method: "POST", form: { ...base, me_ref: heroId("Ana"), enemy_ref: heroId("Winston"), map_id: mapId("Busan") } });
  assert.deepEqual(scopeOfCue(db, id).map, [mapId("Busan")]);
  // Unknown ids are refused.
  r = await req("/cues/new", { method: "POST", form: { ...base, enemy_ref: "nope,nada", map_id: "zzz" } });
  assert.equal(r.status, 400);
});

test("map group builder: admins make groups of maps; others get 404; mode groups can't be edited", async () => {
  const s = await signedIn();
  const other = await asOther(s);
  assert.equal((await other("/reference/maps/groups/new")).status, 404);
  assert.match((await s.req("/reference/maps")).text, /href="\/reference\/maps\/groups\/new"/);
  const maps = s.db.prepare("SELECT id FROM ow_maps ORDER BY slug LIMIT 2").all();
  let r = await s.req("/reference/maps/groups/new", { method: "POST", form: { name: "Empty" } });
  assert.equal(r.status, 400);
  r = await s.req("/reference/maps/groups/new", { method: "POST", form: { name: "Map test", [`m_${maps[0].id}`]: "1", [`m_${maps[1].id}`]: "1" } });
  assert.equal(r.status, 303, r.text);
  const g = s.db.prepare("SELECT id FROM entity_groups WHERE member_kind = 'map' AND name = 'Map test'").get();
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM entity_group_members WHERE group_id = ?").get(g.id).n, 2);
  assert.match((await s.req("/cues/new")).text, /<optgroup label="Map groups">[^]*Map test/);
  const mode = s.db.prepare("SELECT group_id AS id FROM ow_map_group_modes LIMIT 1").get();
  assert.equal((await s.req(`/reference/maps/groups/${mode.id}/edit`)).status, 404);
  r = await s.req(`/reference/maps/groups/${g.id}/archive`, { method: "POST" });
  assert.equal(r.status, 303);
  assert.doesNotMatch((await s.req("/cues/new")).text, /Map test/);
});

test("grading cues in the log: panel follows the typed game, grades save with it, setting turns it off", async () => {
  const { req, db } = await signedIn();
  const { cueId } = await makeGoalAndCue(req);

  let r = await req("/log");
  assert.match(r.text, /data-log-cues/, "default is both: the log has a Cues panel");

  // The fragment lists only cues that fit the typed game.
  r = await req("/log/cues", { method: "POST", form: logForm() });
  assert.match(r.text, new RegExp(`data-cue="${cueId}"`));
  assert.match(r.text, /name="g_[^"]+" value="applied"/);
  r = await req("/log/cues", { method: "POST", form: logForm({ enemies: "kiri" }) });
  assert.equal(r.text, "", "no Orisa, no cue");

  r = await req("/log", { method: "POST", form: { ...logForm(), [`g_${cueId}`]: "missed" } });
  assert.equal(r.status, 303, r.text);
  const gameId = r.location.split("saved=")[1];
  assert.equal(db.prepare("SELECT grade FROM cue_grades WHERE match_id = ? AND cue_id = ?").get(gameId, cueId).grade, "missed");
  assert.equal(db.prepare("SELECT reviewed_at FROM matches WHERE id = ?").get(gameId).reviewed_at, null, "still waiting for its review");
  r = await req(`/games/${gameId}/review`);
  assert.match(r.text, /value="missed" checked/, "the review shows the log's grade");

  // A grade for a cue that doesn't fit is ignored; review-only hides the panel.
  r = await req("/settings/tracking", { method: "POST", form: { track_checkins: "1", cue_grading: "review" } });
  assert.equal(r.status, 303, r.text);
  assert.doesNotMatch((await req("/log")).text, /data-log-cues/);
  assert.match((await req("/settings/log")).text, /name="cue_grading" value="review" checked/, "the settings page shows the saved choice");
  r = await req("/log", { method: "POST", form: { ...logForm({ enemies: "kiri" }), [`g_${cueId}`]: "applied" } });
  const g2 = r.location.split("saved=")[1];
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cue_grades WHERE match_id = ?").get(g2).n, 0);
});

test("history: All shows sources among the games, Games tab leaves them out", async () => {
  const { req } = await signedIn();
  const made = await req("/sources/new", { method: "POST", form: { title: "Feed VOD review", url: "https://example.com/v" } });
  const sid = made.location.split("/").pop();
  const all = await req("/games");
  assert.match(all.text, new RegExp(`href="/sources/${sid}"[^>]*>Feed VOD review`));
  assert.match(all.text, new RegExp(`href="/sources/${sid}/edit"`));
  assert.match(all.text, /href="\/sources\/new"/);
  assert.doesNotMatch((await req("/games?t=games")).text, /Feed VOD review/);
  assert.match((await req("/games?t=study")).text, /Feed VOD review/);
  assert.doesNotMatch(all.text, /<thead/, "the feed has no header row");
  assert.doesNotMatch((await req("/games?f=to_review")).text, /Feed VOD review/);
});

test("sources: the link's preview image and title fill the History banner", async () => {
  const { parsePreview } = await import("../src/lib/link-preview.js");
  const p = parsePreview('<head><meta property="og:image" content="/img/a.png?x=1&amp;y=2"><meta property="og:title" content="A &amp; B"><meta name="description" content="Desc"></head>', "https://example.com/post/1");
  assert.deepEqual(p, { image: "https://example.com/img/a.png?x=1&y=2", title: "A & B", desc: "Desc" });
  assert.equal(parsePreview('<meta property="og:image" content="http://x.test/a.png">', "https://x.test/").image, null, "https only");
  const FETCH = async () => new Response('<meta property="og:image" content="https://cdn.example.com/p.jpg"><meta property="og:title" content="Long page title">', { headers: { "content-type": "text/html" } });
  const s = await signedIn({ FETCH });
  await s.req("/sources/new", { method: "POST", form: { title: "Prev src", url: "https://example.com/v" } });
  const t = (await s.req("/games")).text;
  assert.match(t, /src="\/sources\/[0-9A-Z]{26}\/preview"/, "the image is served from our own address");
  assert.match(t, /Long page title/);
});

test("history feed lists what changed on a source, and reads missing previews", async () => {
  const FETCH = async () => new Response('<meta property="og:image" content="https://cdn.example.com/q.jpg"><meta property="og:title" content="Late preview">', { headers: { "content-type": "text/html" } });
  const { req, db } = await signedIn({ FETCH });
  const sid = (await req("/sources/new", { method: "POST", form: { title: "Changing src" } })).location.split("/").pop();
  await req("/goals/new", { method: "POST", form: { title: "Aim for cover", scope: "", target_pct: "80", source_id: sid } });
  await req(`/sources/${sid}/note`, { method: "POST", form: { body: "first note" } });
  let t = (await req("/games")).text;
  assert.match(t, /<span class="ct">1 goal<\/span>/);
  assert.match(t, /<span class="ct">1 note<\/span>/);
  assert.doesNotMatch(t, /Aim for cover|first note/, "counts only, no item text");
  // A change made a day later is its own entry, listing only that change.
  db.prepare("UPDATE source_events SET created_at = '2026-12-01T10:00:00Z'").run();
  await req(`/sources/${sid}/note`, { method: "POST", form: { body: "second note" } });
  await req(`/sources/${sid}/edit`, { method: "POST", form: { title: "Renamed src", url: "https://example.com/new" } });
  t = (await req("/games")).text;
  const rows = t.split('<tr class="study">').slice(1);
  assert.equal(rows.length, 2, "renaming or relinking adds no entry");
  assert.match(rows[0], /Updated/);
  assert.match(rows[0], /<span class="ct">1 note<\/span>/);
  assert.doesNotMatch(rows[0], /goal/, "the update lists only what changed");
  // A source saved without a preview is read on a later load.
  db.prepare("UPDATE sources SET preview_checked_at = NULL, preview_image = NULL WHERE id = ?").run(sid);
  await req("/games");
  assert.equal(db.prepare("SELECT preview_image FROM sources WHERE id = ?").get(sid).preview_image, "https://cdn.example.com/q.jpg");
});

test("link preview: YouTube links get the video thumbnail and oEmbed title", async () => {
  const { youtubeId, fetchPreview } = await import("../src/lib/link-preview.js");
  for (const u of ["https://youtu.be/x8w60QcB4eA?list=PLMSQDU2NjN_w", "https://www.youtube.com/watch?v=x8w60QcB4eA&t=5", "https://youtube.com/shorts/x8w60QcB4eA", "https://m.youtube.com/embed/x8w60QcB4eA"]) assert.equal(youtubeId(u), "x8w60QcB4eA", u);
  assert.equal(youtubeId("https://example.com/watch?v=x8w60QcB4eA"), null);
  const seen = [];
  const f = async (u) => { seen.push(u); return new Response(JSON.stringify({ title: "Cass guide", author_name: "Tale" }), { headers: { "content-type": "application/json" } }); };
  assert.deepEqual(await fetchPreview(f, "https://youtu.be/x8w60QcB4eA?list=PLx"), { image: "https://i.ytimg.com/vi/x8w60QcB4eA/hqdefault.jpg", title: "Cass guide", desc: "Tale" });
  const down = await fetchPreview(async () => { throw new Error("blocked"); }, "https://youtu.be/x8w60QcB4eA");
  assert.equal(down.image, "https://i.ytimg.com/vi/x8w60QcB4eA/hqdefault.jpg", "thumbnail even when oEmbed fails");
});

test("source preview image is proxied from our own address, raster only", async () => {
  let type = "image/jpeg";
  const FETCH = async (u) => (String(u).endsWith("/page") ? new Response('<meta property="og:image" content="https://cdn.example.com/p.jpg">', { headers: { "content-type": "text/html" } }) : new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": type } }));
  const { req } = await signedIn({ FETCH });
  const sid = (await req("/sources/new", { method: "POST", form: { title: "Pic", url: "https://example.com/page" } })).location.split("/").pop();
  const ok = await req(`/sources/${sid}/preview`, { raw: true });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "image/jpeg");
  type = "image/svg+xml";
  assert.equal((await req(`/sources/${sid}/preview`)).status, 404, "SVG is refused");
});

test("provenance chain: written by player 2 from a source, suggested to a coach, assigned to player 1", async () => {
  const { db, env } = await signedIn();
  const { createCueStmts } = await import("../src/data/practice/cues.js");
  const { createSuggestion, acceptSuggestion } = await import("../src/data/social/suggestions.js");
  const { assignCues } = await import("../src/data/social/coaching.js");
  const game = db.prepare("SELECT id FROM games LIMIT 1").get().id;
  const [P2, COACH, P1] = ["01JPLAYERTWO000000000000000", "01JCOACH0000000000000000000", "01JPLAYERONE00000000000000"];
  for (const [id, name] of [[P2, "player2"], [COACH, "thecoach"], [P1, "player1"]]) {
    db.prepare("INSERT INTO users (id, email, display_name, username, tz) VALUES (?, ?, ?, ?, 'UTC')").run(id, `${name}@e.com`, name, name);
  }
  const scope = { me: [heroId("Ana")], ally: [], enemy: [], map: [] };
  const run = async (kind, withCredit) => {
    // Player 2 writes a cue from a source with a page, or with a credit.
    db.prepare("DELETE FROM cues").run();
    db.prepare("INSERT OR REPLACE INTO sources (id, user_id, game_id, title, url, created_at, updated_at) VALUES ('S1', ?, ?, 'A guide', 'https://example.com/g', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')").run(P2, game);
    const prov = withCredit ? { credit: { text: "Tale review", url: "https://example.com/t" } } : { kind: "source", sourceId: "S1" };
    const made = createCueStmts(env.DB, { userId: P2, gameId: game, if_text: "if", then_text: `${kind} chain cue`, scope, prov });
    await env.DB.batch(made.stmts);
    // Suggested to the coach, who accepts.
    const sid = await createSuggestion(env.DB, { fromId: P2, toId: COACH, gameId: game, cueId: made.id });
    await acceptSuggestion(env.DB, COACH, sid);
    const coachCue = db.prepare("SELECT id FROM cues WHERE user_id = ?").get(COACH).id;
    // The coach assigns it to player 1.
    await assignCues(env.DB, { coachId: COACH, studentId: P1, gameId: game, cues: [{ id: coachCue, if_text: "if", then_text: `${kind} chain cue`, scope }] });
    const row = (user) => ({ ...db.prepare(`SELECT p.kind, p.from_user_id AS "from", c.author_id AS author, s.title, s.listed, s.user_id AS source_owner
      FROM cues c JOIN item_provenance p ON p.cue_id = c.id LEFT JOIN sources s ON s.id = p.source_id WHERE c.user_id = ?`).get(user) });
    return { coach: row(COACH), one: row(P1) };
  };
  const a = await run("page", false);
  assert.deepEqual(a.coach, { kind: "player", from: P2, author: P2, title: "A guide", listed: 1, source_owner: P2 });
  assert.deepEqual(a.one, { kind: "coach", from: COACH, author: P2, title: "A guide", listed: 1, source_owner: P2 }, "delivery is the coach; origin is player 2's source");
  // Player 2 leaves: the coach and player 1 keep their tags, with credits of their own.
  const { deleteAccount } = await import("../src/data/social/user-account.js");
  await deleteAccount(env.DB, { id: P2, email: "player2@e.com" });
  const left = db.prepare("SELECT p.kind, p.from_user_id AS \"from\", s.title, s.listed, c.user_id AS owner, s.user_id AS source_owner FROM cues c JOIN item_provenance p ON p.cue_id = c.id JOIN sources s ON s.id = p.source_id ORDER BY c.user_id").all().map((r) => ({ ...r }));
  assert.deepEqual(left, [
    { kind: "coach", from: COACH, title: "A guide", listed: 0, owner: P1, source_owner: P1 },
    { kind: "player", from: null, title: "A guide", listed: 0, owner: COACH, source_owner: COACH },
  ].sort((x, y) => (x.owner < y.owner ? -1 : 1)));
  db.prepare("INSERT INTO users (id, email, display_name, username, tz) VALUES (?, 'player2@e.com', 'player2', 'player2', 'UTC')").run(P2);
  db.prepare("DELETE FROM cues").run();
  db.prepare("DELETE FROM suggestions").run();
  const b = await run("credit", true);
  // A credit belongs to whoever typed it: each copy gets one of its own.
  assert.deepEqual(b.coach, { kind: "player", from: P2, author: P2, title: "Tale review", listed: 0, source_owner: COACH });
  assert.deepEqual(b.one, { kind: "coach", from: COACH, author: P2, title: "Tale review", listed: 0, source_owner: P1 });
  // Retyping or clearing the credit changes only the source; the coach tag stays.
  const { setCredit } = await import("../src/data/practice/provenance.js");
  const cue1 = db.prepare("SELECT id FROM cues WHERE user_id = ?").get(P1).id;
  await setCredit(env.DB, { itemKind: "cue", itemId: cue1, userId: P1, gameId: game, credit: { text: "Another review", url: null } });
  assert.deepEqual({ ...db.prepare("SELECT p.kind, s.title FROM item_provenance p JOIN sources s ON s.id = p.source_id WHERE p.cue_id = ?").get(cue1) }, { kind: "coach", title: "Another review" });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sources WHERE user_id = ? AND title = 'Tale review'").get(P1).n, 0, "the old credit is pruned");
  await setCredit(env.DB, { itemKind: "cue", itemId: cue1, userId: P1, gameId: game, credit: null });
  assert.deepEqual({ ...db.prepare("SELECT kind, source_id FROM item_provenance WHERE cue_id = ?").get(cue1) }, { kind: "coach", source_id: null });
});

test("pages have a skip link and a main landmark; fonts are ours, not Google's", async () => {
  const { req } = await signedIn();
  const { text, headers } = await req("/plan");
  assert.match(text, /<a class="skip" href="#main">/);
  assert.equal((text.match(/<main /g) ?? []).length, 1);
  assert.ok(!/fonts\.g/.test(text), "no third-party font link");
  const csp = headers.get("content-security-policy");
  assert.ok(!/googleapis|gstatic/.test(csp), "CSP no longer lists Google");
  assert.match(csp, /font-src 'self'/);
});

test("a missing path is a real page with a way home, not bare text", async () => {
  const { req } = await signedIn();
  const res = await req("/no-such-page");
  assert.equal(res.status, 404);
  assert.match(res.text, /<h1>Page not found<\/h1>/);
  assert.match(res.text, /href="\/"/);
});

test("muted text colors keep 4.5:1 on every surface", async () => {
  const { CSS } = await import("../src/style.js");
  const tok = (n) => CSS.match(new RegExp(`--${n}: (#[0-9A-Fa-f]{6})`))[1];
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  for (const fg of ["muted", "faint"]) for (const bg of ["bg", "panel", "raise"]) assert.ok(ratio(tok(fg), tok(bg)) >= 4.5, `${fg} on ${bg}`);
});

test("a rejected log marks the field that caused it, and only that one", async () => {
  const { req } = await signedIn();
  const res = await req("/log", { method: "POST", form: { queue: "competitive", stack_size: "1", map: "zzzz", hero: "Wuyang", enemies: "Orisa" } });
  assert.equal(res.status, 400);
  assert.match(res.text, /id="map"[^>]*aria-invalid="true"/);
  assert.ok(!/name="hero_0"[^>]*aria-invalid/.test(res.text), "the good hero is not flagged");
  const heroes = await req("/log", { method: "POST", form: { queue: "competitive", stack_size: "1", map: "Busan", hero_0: "Nobody" } });
  assert.match(heroes.text, /name="hero_0"[^>]*aria-invalid="true"/);
});

test("log: 6-stack only shows with a 6v6 format", async () => {
  const { req, db } = await signedIn();
  const five = db.prepare("SELECT id FROM ow_game_formats WHERE slug = '5v5_role'").get().id;
  let r = await req("/log");
  assert.match(r.text, /<label hidden title="6-stack"><input type="radio" name="stack_size" value="6">/, "hidden on the default 5v5 format");
  assert.match(r.text, /<label title="5-stack"><input type="radio" name="stack_size" value="5">/);
  const six = db.prepare("SELECT id FROM ow_game_formats WHERE name LIKE '6v6%' LIMIT 1").get();
  assert.ok(six, "a 6v6 format is seeded");
  r = await req("/log", { method: "POST", form: logForm({ stack_size: "6", format_id: six.id }) });
  assert.equal(r.status, 303);
  assert.match((await req("/log")).text, /<label title="6-stack"><input type="radio" name="stack_size" value="6" checked>/, "shown, and carried over, once the last game was 6v6");
  assert.ok(five);
});

test("plan and play: no arrows for a lone goal, Show is a no-JS fallback, one bar while the window isn't full, a next step after joining a coach", async () => {
  const { req, db } = await signedIn();
  await req("/goals/new", { method: "POST", form: { title: "Dodge roll towards cover", scope: "", target_pct: "80", status: "active" } });
  const plan = (await req("/plan")).text;
  assert.doesNotMatch(plan, /class="mvb"/, "a single goal has nothing to move past");
  assert.match(plan, /<button class="btn sm nojs">Show<\/button>/);
  const goal = db.prepare("SELECT id FROM goals WHERE user_id <> ? LIMIT 1").get(STARTER).id;
  const m = (await req("/log", { method: "POST", form: logForm() })).location.split("saved=")[1];
  const pick = db.prepare("SELECT id FROM match_picks WHERE match_id = ? AND slot = 'me'").get(m).id;
  addCount(db, "gc1", pick, goal, 2, 2);
  const home = (await req("/")).text;
  assert.match(home, /pb-l">So far</);
  assert.doesNotMatch(home, /pb-l">All time</);
  assert.match((await req("/settings/coaching?saved=coach_added")).text, /it goes first in your plan/);
});

test("review: adding the lobby saves who you played with and against, and the cues that match come up to grade", async () => {
  const { req, db } = await signedIn();
  await req("/goals/new", { method: "POST", form: { title: "Track cooldowns", scope: "", target_pct: "80", status: "active" } });
  await req("/cues/new", { method: "POST", form: { then_text: "bait javelin first", me_ref: "", enemy_ref: heroId("Orisa"), map_id: "", ally_ref: "", part_id: "", state: "learning" } });
  const id = (await req("/log", { method: "POST", form: logForm({ allies: "", enemies: "" }) })).location.split("saved=")[1];
  let r = await req(`/games/${id}/review`);
  assert.match(r.text, /<details class="rv-lobby" id="lobby">/);
  assert.match(r.text, /Add lobby/);
  assert.match(r.text, /cues about who you played with or against can't come up without it/);
  assert.doesNotMatch(r.text, /bait javelin first/, "no enemies logged, so the Orisa cue can't surface");
  r = await req(`/games/${id}/review`, { method: "POST", form: { action: "lobby", allies: "zar", enemies: "ori, kiri" } });
  assert.equal(r.status, 303, r.text);
  assert.equal(r.location, `/games/${id}/review?lobby=1#lobby`);
  const side = (s) => db.prepare("SELECT entity_id FROM match_picks WHERE match_id = ? AND slot = ? ORDER BY ordinal").all(id, s).map((x) => x.entity_id);
  assert.deepEqual(side("enemy"), [heroId("Orisa"), heroId("Kiriko")]);
  assert.deepEqual(side("ally"), [heroId("Zarya")]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM match_picks WHERE match_id = ? AND slot = 'me'").get(id).n, 1, "the heroes played are untouched");
  r = await req(`/games/${id}/review?lobby=1`);
  assert.match(r.text, /Lobby saved\. 1 more cue came up/);
  assert.match(r.text, /bait javelin first/);
  assert.match(r.text, /Edit lobby/);
  // An unknown hero is refused and nothing changes.
  r = await req(`/games/${id}/review`, { method: "POST", form: { action: "lobby", allies: "", enemies: "nobody" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /No hero matches &quot;nobody&quot;|No hero matches "nobody"/);
  assert.match(r.text, /id="enemies"[^>]*aria-invalid="true"/);
  assert.equal(side("enemy").length, 2);
});

// ---- game data screens (/reference/facts) ----

test("game data: everyone can read every fact table, only admins edit, and edits survive refreshes", async () => {
  const { req, db, env } = await signedIn();
  let r = await req("/reference/facts");
  assert.equal(r.status, 200);
  for (const t of ["Seasons", "Ranks", "Abilities", "Perks", "Queue formats", "Sides and swaps", "Hero sub-roles"]) assert.match(r.text, new RegExp(t));
  for (const key of ["seasons", "ranks", "rank-divisions", "situations", "roles", "subroles", "hero-roles"]) {
    r = await req(`/reference/facts/${key}`);
    assert.equal(r.status, 200, key);
  }
  assert.equal((await req("/reference/facts/nonsense")).status, 404);
  // Hero stats: the latest reading, and no editor.
  const stat = db.prepare("INSERT INTO ow_hero_stats (hero_id, platform, gamemode, region, rank_slug, day, pickrate, winrate, banrate) VALUES ((SELECT id FROM ow_heroes WHERE slug = 'ana'), 'pc', 'competitive', 'europe', 'all', ?, ?, 46.8, 9.3)");
  stat.run("2026-12-20", 11.1);
  stat.run("2026-12-27", 23.1);
  r = await req("/reference/facts/hero-stats?hero=ana");
  assert.match(r.text, /<td>23\.1<\/td>/);
  assert.doesNotMatch(r.text, /11\.1|hero-stats\/edit/);
  assert.equal((await req("/reference/facts/hero-stats/edit?hero=ana")).status, 404);

  // Roles and sub-roles are groups: the editors write entity_groups and memberships.
  const grp = (slug) => db.prepare("SELECT id, name FROM entity_groups WHERE slug = ?").get(slug);
  const cassidy = db.prepare("SELECT id FROM ow_heroes WHERE slug = 'cassidy'").get().id;
  const subNow = () => db.prepare("SELECT g.slug FROM entity_group_members m JOIN entity_groups g ON g.id = m.group_id WHERE m.entity_id = ? AND g.kind = 'subrole' AND m.valid_until IS NULL").get(cassidy)?.slug;
  assert.equal(subNow(), "sharpshooter");
  r = await req("/reference/facts/hero-roles/edit", { method: "POST", form: { [`subrole_id_${cassidy}`]: grp("flanker").id } });
  assert.equal(r.status, 303, r.text);
  assert.equal(subNow(), "flanker");
  assert.equal(db.prepare("SELECT field FROM ow_fact_edits WHERE table_name = 'ow_heroes' AND row_id = ?").get(cassidy).field, "subrole_id", "remembered, so the sync leaves it");
  assert.match((await req("/reference/facts/hero-roles")).text, /by hand/);
  r = await req("/reference/facts/hero-roles/edit", { method: "POST", form: { [`subrole_id_${cassidy}`]: "" } });
  assert.equal(r.status, 303, r.text);
  assert.equal(subNow(), undefined, "cleared");
  r = await req("/reference/facts/roles/edit", { method: "POST", form: { [`name_${grp("tank").id}`]: "Tanks" } });
  assert.equal(r.status, 303, r.text);
  assert.equal(grp("tank").name, "Tanks");
  db.prepare("UPDATE entity_groups SET name = 'Tank' WHERE slug = 'tank'").run();

  // Seasons: edit a start by hand; the watcher's season sync must leave it alone.
  const s6 = db.prepare("SELECT id, starts_at FROM ow_seasons WHERE era = '2026' AND number = 6").get();
  db.prepare("INSERT INTO ow_game_patches (id, released_at, version, title, created_at) VALUES ('p-s6', ?, 's6', 'Season 6', ?)").run(s6.starts_at, s6.starts_at);
  r = await req("/reference/facts/seasons/edit", { method: "POST", form: { [`starts_at_${s6.id}`]: "2026-12-09T12:00", [`name_${s6.id}`]: "Test season" } });
  assert.equal(r.status, 303, r.text);
  const mine = db.prepare("SELECT starts_at, name FROM ow_seasons WHERE id = ?").get(s6.id);
  assert.equal(mine.name, "Test season");
  assert.equal(mine.starts_at, "2026-12-09T17:00:00Z", "entered in the admin's time zone (New York)");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ow_fact_edits WHERE table_name = 'ow_seasons'").get().n, 1);
  await env.DB.batch(seasonStmts(env.DB));
  assert.equal(db.prepare("SELECT starts_at FROM ow_seasons WHERE id = ?").get(s6.id).starts_at, mine.starts_at, "the patch sync keeps the hand-set start");
  r = await req("/reference/facts/seasons/edit", { method: "POST", form: { [`rs_starts_at_${s6.id}`]: "1" } });
  await env.DB.batch(seasonStmts(env.DB));
  assert.equal(db.prepare("SELECT starts_at FROM ow_seasons WHERE id = ?").get(s6.id).starts_at, s6.starts_at, "use synced: the patch decides again");

  // Perks and abilities: add by hand, edit a refreshed field, and the kit refresh keeps both.
  const hero = db.prepare("SELECT id, slug FROM ow_heroes WHERE slug = 'cassidy'").get();
  r = await req(`/reference/facts/perks/edit?hero=${hero.slug}`, { method: "POST", form: { new_name_0: "Sure Shot", new_tier_0: "major", new_description_0: "Typed by hand." } });
  assert.equal(r.status, 303, r.text);
  const perk = db.prepare("SELECT id, description FROM ow_perks WHERE hero_id = ? AND slug = 'sure-shot'").get(hero.id);
  assert.equal(perk.description, "Typed by hand.");
  const fake = async () => new Response(JSON.stringify({ abilities: [{ name: "Peacekeeper", description: "Revolver.", icon: "https://x/p.png" }], perks: { minor: [], major: [{ name: "Sure Shot", description: "From the API." }] } }));
  await syncHeroKits({ DB: env.DB }, { limit: 100, nowMs: Date.parse("2026-12-24T00:00:00Z"), fetchFn: fake });
  assert.equal(db.prepare("SELECT description FROM ow_perks WHERE id = ?").get(perk.id).description, "Typed by hand.", "a hand-typed description survives the kit refresh");
  assert.equal(db.prepare("SELECT description FROM ow_abilities WHERE hero_id = ? AND slug = 'peacekeeper'").get(hero.id).description, "Revolver.", "unedited rows still refresh");
  // Edit the refreshed ability's text: kept on the next refresh, and "use synced" hands it back.
  const ab = db.prepare("SELECT id FROM ow_abilities WHERE hero_id = ? AND slug = 'peacekeeper'").get(hero.id);
  r = await req(`/reference/facts/abilities/edit?hero=${hero.slug}`, { method: "POST", form: { [`description_${ab.id}`]: "Corrected." } });
  assert.equal(r.status, 303, r.text);
  db.prepare("UPDATE ow_kit_sync SET synced_at = '2000-01-01T00:00:00Z'").run();
  await syncHeroKits({ DB: env.DB }, { limit: 100, nowMs: Date.parse("2026-12-25T00:00:00Z"), fetchFn: fake });
  assert.equal(db.prepare("SELECT description FROM ow_abilities WHERE id = ?").get(ab.id).description, "Corrected.");
  r = await req(`/reference/facts/abilities/edit?hero=${hero.slug}`, { method: "POST", form: { [`rs_description_${ab.id}`]: "1" } });
  db.prepare("UPDATE ow_kit_sync SET synced_at = '2000-01-01T00:00:00Z'").run();
  await syncHeroKits({ DB: env.DB }, { limit: 100, nowMs: Date.parse("2026-12-26T00:00:00Z"), fetchFn: fake });
  assert.equal(db.prepare("SELECT description FROM ow_abilities WHERE id = ?").get(ab.id).description, "Revolver.");

  // Ranks and divisions: a hand-set image survives the profile image refresh.
  const gold = db.prepare("SELECT id FROM ow_ranks WHERE slug = 'gold'").get();
  r = await req("/reference/facts/ranks/edit", { method: "POST", form: { [`icon_url_${gold.id}`]: "https://img.example/gold.png" } });
  assert.equal(r.status, 303, r.text);
  await saveEmblems(env.DB, [{ queue: "tank", rank_tier: "gold", rank_division: 3, emblem_url: "https://api.example/gold.png", badge_url: "https://api.example/d3.png" }], "2026-12-24T00:00:00Z");
  assert.equal(db.prepare("SELECT icon_url FROM ow_ranks WHERE id = ?").get(gold.id).icon_url, "https://img.example/gold.png");
  assert.equal(db.prepare("SELECT icon_url FROM ow_rank_divisions WHERE division = 3").get().icon_url, "https://api.example/d3.png", "an unedited division still refreshes");

  // Validation: nothing is saved when a value is wrong.
  r = await req("/reference/facts/ranks/edit", { method: "POST", form: { [`icon_url_${gold.id}`]: "javascript:alert(1)" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /full https:\/\/ link/);
  // Modes and formats are edited on the modes page, in one form; the old fact URLs go there.
  assert.equal((await req("/reference/facts/formats")).location, "/reference/modes");
  assert.equal((await req("/reference/facts/modes/edit")).location, "/reference/modes/edit");
  const fid = db.prepare("SELECT id FROM ow_game_formats").get().id;
  r = await req("/reference/modes/edit", { method: "POST", form: { [`team_size_${fid}`]: "99" } });
  assert.equal(r.status, 400);
  assert.match(r.text, /Team size: a whole number from 1 to 12/);
});

test("game data: Add rows never block saving, and every count on the index is what its page shows", async () => {
  const { req, db } = await signedIn();
  // The seasons Add rows say "leave blank to skip": none of their fields may be required.
  let r = await req("/reference/facts/seasons/edit");
  assert.doesNotMatch(r.text, /name="new_starts_at_\d"[^>]*required/);
  assert.match(r.text, /name="starts_at_[0-9A-Z]+"[^>]*required/, "existing rows still need a start");
  // Index counts equal the rows on the page behind each link.
  const idx = (await req("/reference/facts")).text;
  const n = (label) => Number(new RegExp(`${label}</a>[^]*?<td class="r num">(\\d+)</td>`).exec(idx)?.[1]);
  const one = (sql) => db.prepare(sql).get().n;
  assert.equal(n("Heroes and art keys"), one("SELECT COUNT(*) n FROM ow_heroes"));
  assert.equal(n("Maps"), one("SELECT COUNT(*) n FROM ow_maps"));
  assert.equal(n("Modes"), one("SELECT COUNT(*) n FROM ow_game_modes"));
  assert.equal(n("Queue formats"), one("SELECT COUNT(*) n FROM ow_game_formats"));
  assert.equal(n("Map parts \\(sub-maps and points\\)") + n("Stadium rounds \\(R1 to R7 on every map\\)"), one("SELECT COUNT(*) n FROM ow_map_parts"));
  const rows = (html, cls) => (html.match(new RegExp(`<tr><td><${cls}`, "g")) ?? []).length;
  const heroes = (await req("/reference/heroes")).text;
  assert.equal((heroes.match(/<td><span class="hero-face">/g) ?? []).length, one("SELECT COUNT(*) n FROM ow_heroes"), "the heroes page lists every hero once");
  const maps = (await req("/reference/maps")).text;
  assert.equal(rows(maps, 'span class="map-face"'), one("SELECT COUNT(*) n FROM ow_maps") + 0, "the maps page lists every map once");
  assert.match(maps, new RegExp(`<h2>Stadium rounds</h2><span class="aside">${one("SELECT COUNT(*) n FROM ow_map_parts WHERE kind = 'round'")}</span>`));
  const modes = (await req("/reference/modes")).text;
  assert.equal((modes.match(/<td><span class="map-face">/g) ?? []).length, one("SELECT COUNT(*) n FROM ow_game_modes"));
  // A hero group's edit page has no "Start from" shortcuts (they only apply to a new group).
  const gid = db.prepare("SELECT id FROM entity_groups WHERE kind = 'curated' AND member_kind = 'hero' LIMIT 1").get().id;
  assert.doesNotMatch((await req(`/reference/heroes/groups/${gid}/edit`)).text, /Start from/);
  assert.match((await req("/reference/heroes/groups/new")).text, /Start from/);
});

test("reference editors: a new row has the same fields as an existing one", async () => {
  const { req, db } = await signedIn();
  const form = (text) => {
    const f = {};
    for (const m of text.matchAll(/<input[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g)) f[m[1]] = m[2];
    for (const m of text.matchAll(/<select[^>]*name="([^"]+)"[^>]*>([^]*?)<\/select>/g)) f[m[1]] = /<option value="([^"]+)" selected/.exec(m[2])?.[1] ?? "";
    return f;
  };
  const mode = db.prepare("SELECT id FROM ow_game_modes LIMIT 1").get().id;
  const role = db.prepare("SELECT id FROM entity_groups WHERE kind = 'role' LIMIT 1").get().id;
  let page = (await req("/reference/heroes/edit")).text;
  for (const k of ["new_name_0", "new_slug_0", "new_aliases_0", "new_art_key_0", "new_role_id_0"]) assert.ok(k in form(page), `new hero field ${k}`);
  let r = await req("/reference/heroes/edit", { method: "POST", form: { ...form(page), new_name_0: "Newbie", new_slug_0: "nb", new_aliases_0: "Noob, NB", new_art_key_0: "newbie-art", new_role_id_0: role } });
  assert.equal(r.status, 303, r.text);
  assert.deepEqual({ ...db.prepare("SELECT slug, aliases, art_key FROM ow_heroes WHERE name = 'Newbie'").get() }, { slug: "nb", aliases: "noob, nb", art_key: "newbie-art" });
  page = (await req("/reference/maps/edit")).text;
  r = await req("/reference/maps/edit", { method: "POST", form: { ...form(page), new_name_0: "Fresh Map", new_slug_0: "fresh", new_aliases_0: "frsh", new_art_key_0: "fresh-art", new_mode_id_0: mode } });
  assert.equal(r.status, 303, r.text);
  assert.deepEqual({ ...db.prepare("SELECT slug, aliases, art_key FROM ow_maps WHERE name = 'Fresh Map'").get() }, { slug: "fresh", aliases: "frsh", art_key: "fresh-art" });
  page = (await req("/reference/modes/edit")).text;
  r = await req("/reference/modes/edit", { method: "POST", form: { ...form(page), new_name_0: "Arcade Two", new_art_key_0: "arcade-2", new_retired_0: "1", new_formats_name_0: "4v4 open" } });
  assert.equal(r.status, 303, r.text);
  assert.deepEqual({ ...db.prepare("SELECT slug, art_key, retired FROM ow_game_modes WHERE name = 'Arcade Two'").get() }, { slug: "arcade-two", art_key: "arcade-2", retired: 1 });
  assert.deepEqual({ ...db.prepare("SELECT team_size, queue FROM ow_game_formats WHERE name = '4v4 open'").get() }, { team_size: 4, queue: "open" });
  // A hero with no role yet has a panel, isn't given one unseen, and doesn't block a save.
  const nb = db.prepare("SELECT id FROM ow_heroes WHERE slug = 'nb'").get().id;
  db.prepare("DELETE FROM entity_group_members WHERE entity_id = ?").run(nb);
  page = (await req("/reference/heroes/edit")).text;
  assert.match(page, /No role/);
  r = await req("/reference/heroes/edit", { method: "POST", form: { ...form(page), [`name_${nb}`]: "Newbie Two" } });
  assert.equal(r.status, 303, r.text);
  assert.equal(db.prepare("SELECT name FROM ow_heroes WHERE id = ?").get(nb).name, "Newbie Two");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entity_group_members WHERE entity_id = ?").get(nb).n, 0);
  // The retired flag is edited here too (it used to be on a separate page).
  const m = db.prepare("SELECT id FROM ow_game_modes WHERE name = 'Arcade Two'").get().id;
  page = (await req("/reference/modes/edit")).text;
  r = await req("/reference/modes/edit", { method: "POST", form: { ...form(page), [`retired_${m}`]: "0" } });
  assert.equal(r.status, 303, r.text);
  assert.equal(db.prepare("SELECT retired FROM ow_game_modes WHERE id = ?").get(m).retired, 0);
});

test("game data: a signed-in player who is not an admin can read but not edit", async () => {
  const s = setup();
  s.db.prepare("INSERT INTO users (id, email, display_name, tz, is_admin, setup_at) VALUES ('01JPLAYER000000000000000000', 'p@example.com', 'Pat', 'UTC', 0, '2026-01-01T00:00:00Z')").run();
  onboard(s.db, "01JPLAYER000000000000000000");
  await s.signIn("01JPLAYER000000000000000000");
  assert.equal((await s.req("/reference/facts/seasons")).status, 200);
  assert.equal((await s.req("/reference/facts/seasons/edit")).status, 404);
  assert.equal((await s.req("/reference/facts/seasons/edit", { method: "POST", form: { x: "1" } })).status, 404);
});
