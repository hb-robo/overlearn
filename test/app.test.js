// The Worker end to end against migrated SQLite: login, browse, log a game,
// review it, check-ins, and the access rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { hashPassword } from "../src/lib/password.js";
import { esc, html } from "../src/lib/html.js";
import { fromLocalInput, toLocalInput } from "../src/lib/time.js";
import { replaySchedule } from "../src/data/schedule.js";
import { d1, migratedDb } from "./helpers/d1.js";
import { heroId, mapId } from "../scripts/lib/ref.mjs";

const ORIGIN = "https://overlearn.test";
const PASSWORD = "correct horse battery";
const HASH = await hashPassword(PASSWORD, 1000);

function setup(extraEnv = {}) {
  const db = migratedDb();
  db.prepare("INSERT INTO users (id, email, display_name, tz, track_results) VALUES (?, ?, ?, ?, ?)").run(
    "01JZERO0000000000000000000", "zero@example.com", "Zero", "America/New_York", 0,
  );
  const env = { DB: d1(db), OWNER_PASSWORD_HASH: HASH, ...extraEnv };
  let cookie = "";
  async function req(path, { method = "GET", form, origin = ORIGIN } = {}) {
    const headers = { cookie };
    let body;
    if (form) {
      body = new URLSearchParams(form);
      headers["content-type"] = "application/x-www-form-urlencoded";
    }
    if (method === "POST" && origin) headers.origin = origin;
    const res = await worker.fetch(new Request(ORIGIN + path, { method, headers, body, redirect: "manual" }), env);
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, location: res.headers.get("location"), text: await res.text(), setCookie: set };
  }
  return { db, env, req };
}

async function signedIn(extra) {
  const s = setup(extra);
  const r = await s.req("/login", { method: "POST", form: { password: PASSWORD, next: "/games" } });
  assert.equal(r.status, 303);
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
  const r = await req("/games");
  assert.equal(r.status, 303);
  assert.equal(r.location, "/login?next=%2Fgames");
  assert.equal((await req("/goals/new", { method: "POST", form: { title: "x" } })).status, 401);
  assert.equal((await req("/login")).status, 200);
});

test("wrong password is refused; right one sets a __Host- HttpOnly cookie", async () => {
  const { req, db } = setup();
  assert.equal((await req("/login", { method: "POST", form: { password: "nope" } })).status, 401);
  const r = await req("/login", { method: "POST", form: { password: PASSWORD, next: "//evil.example" } });
  assert.equal(r.status, 303);
  assert.equal(r.location, "/games");
  assert.match(r.setCookie, /^__Host-overlearn-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax/);
  // Only the hash of the token is stored.
  const row = db.prepare("SELECT token_hash FROM sessions").get();
  assert.notEqual(row.token_hash, r.setCookie.split(";")[0].split("=")[1]);
  assert.equal((await req("/games")).status, 200);
  await req("/logout", { method: "POST" });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 0);
  assert.equal((await req("/games")).status, 303);
});

test("cross-site posts are refused even when signed in", async () => {
  const { req } = await signedIn();
  assert.equal((await req("/goals/new", { method: "POST", form: { title: "x" }, origin: "https://evil.example" })).status, 403);
  assert.equal((await req("/goals/new", { method: "POST", form: { title: "x" }, origin: null })).status, 403);
});

test("PUBLIC_BROWSE opens reading, not check-ins or writes", async () => {
  const { req } = setup({ PUBLIC_BROWSE: "1" });
  assert.equal((await req("/games")).status, 200);
  assert.equal((await req("/cues")).status, 200);
  assert.equal((await req("/checkins")).status, 303);
  assert.equal((await req("/games/new")).status, 303);
  assert.doesNotMatch((await req("/games")).text, /Log a game/);
});

async function makeGoalAndCue(req) {
  let r = await req("/goals/new", { method: "POST", form: { title: "Path to high ground", scope: "", target_pct: "80", status: "active" } });
  assert.equal(r.status, 303, r.text);
  const goalId = r.location.split("/").pop();
  r = await req("/cues/new", {
    method: "POST",
    form: { if_text: "Orisa has javelin up", then_text: "Wait it out", me_ref: heroId("Wuyang"), enemy_ref: heroId("Orisa"), map_id: "", ally_ref: "", part_id: "", state: "learning" },
  });
  assert.equal(r.status, 303, r.text);
  return { goalId, cueId: r.location.split("/").pop() };
}

const gameForm = (goalId, extra = {}) => ({
  played_at: "2026-12-03T21:15", map_id: mapId("Busan"), mode_id: "", format_id: "", competitive: "1", stack_size: "1", replay_code: "ab12cd",
  h_hero: heroId("Wuyang"), h_part: "", h_goal: goalId, h_correct: "7", h_total: "9", h_note: "Held the left side.",
  allies: "Zarya", enemies: "orisa, Kiriko", result: "win", ...extra,
});

test("log a game, see it listed without a result, review it", async () => {
  const { req, db } = await signedIn();
  const { goalId, cueId } = await makeGoalAndCue(req);

  let r = await req("/games/new", { method: "POST", form: gameForm(goalId) });
  assert.equal(r.status, 303, r.text);
  const gameId = r.location.split("/").pop();
  const m = db.prepare("SELECT * FROM matches WHERE id = ?").get(gameId);
  assert.equal(m.played_at, "2026-12-04T02:15:00Z");
  assert.equal(m.result, null, "results are only stored when track_results is on");
  assert.equal(m.replay_code, "AB12CD");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM match_others WHERE match_id = ?").get(gameId).n, 3);

  r = await req("/games");
  assert.match(r.text, /Busan/);
  assert.match(r.text, /7\/9/);
  assert.match(r.text, /to review/);
  assert.doesNotMatch(r.text, /\b(win|loss)\b/i);

  r = await req(`/games/${gameId}`);
  assert.match(r.text, /Held the left side\./);
  assert.match(r.text, /valid until the next wiping patch/);

  // The Wuyang-vs-Orisa cue surfaces; marking reviewed without grading it fails.
  r = await req(`/games/${gameId}/review`);
  assert.match(r.text, /Orisa has javelin up/);
  r = await req(`/games/${gameId}/review`, { method: "POST", form: { [`g_${cueId}`]: "", lesson_cue: cueId, lesson_kind: "new", reviewed: "1" } });
  assert.equal(r.location, `/games/${gameId}/review?incomplete=1`);
  assert.equal(db.prepare("SELECT reviewed_at FROM matches WHERE id = ?").get(gameId).reviewed_at, null);
  r = await req(r.location);
  assert.match(r.text, /1 cue ungraded/);

  r = await req(`/games/${gameId}/review`, { method: "POST", form: { [`g_${cueId}`]: "automatic", lesson_cue: cueId, lesson_kind: "new", reviewed: "1" } });
  assert.equal(r.location, `/games/${gameId}`);
  assert.ok(db.prepare("SELECT reviewed_at FROM matches WHERE id = ?").get(gameId).reviewed_at);
  const cue = db.prepare("SELECT * FROM cues WHERE id = ?").get(cueId);
  assert.equal(cue.automatic_streak, 1);
  assert.ok(cue.due_at);
  assert.equal(db.prepare("SELECT kind FROM lessons WHERE match_id = ?").get(gameId).kind, "new");

  // Editing keeps the review and rewrites heroes.
  r = await req(`/games/${gameId}/edit`, { method: "POST", form: gameForm(goalId, { h_correct: "8" }) });
  assert.equal(r.status, 303, r.text);
  assert.equal(db.prepare("SELECT correct FROM goal_results").get().correct, 8);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cue_grades").get().n, 1);

  r = await req("/goals");
  assert.match(r.text, /8\/9/);
  r = await req(`/cues/${cueId}`);
  assert.match(r.text, /Automatic/);

  r = await req(`/games/${gameId}/delete`, { method: "POST" });
  assert.equal(r.status, 303);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cue_grades").get().n, 0);
  assert.equal(db.prepare("SELECT automatic_streak FROM cues").get().automatic_streak, 0);
});

test("invalid game forms come back with errors and the typed values", async () => {
  const { req } = await signedIn();
  const { goalId } = await makeGoalAndCue(req);
  const r = await req("/games/new", { method: "POST", form: gameForm(goalId, { h_correct: "10", enemies: "Nobody, Orisa" }) });
  assert.equal(r.status, 400);
  assert.match(r.text, /correct can&#39;t be more than total/);
  assert.match(r.text, /No hero called &quot;Nobody&quot;/);
  assert.match(r.text, /value="Nobody, Orisa"/);
});

test("check-ins save and list on their own", async () => {
  const { req, db } = await signedIn();
  let r = await req("/checkins/new", { method: "POST", form: { created_at: "2026-12-03T20:00", phase: "coming_in", match_id: "", affect: "-1,2", in_control: "partly" } });
  assert.equal(r.status, 303, r.text);
  const c = db.prepare("SELECT * FROM checkins").get();
  assert.deepEqual([c.valence, c.arousal, c.in_control, c.tilt_flag], [-1, 2, "partly", 0]);
  r = await req("/checkins");
  assert.match(r.text, /very wired/);
  assert.doesNotMatch(r.text, /tilt/i);
  r = await req("/checkins/new", { method: "POST", form: { created_at: "2026-12-03T20:00", phase: "now", affect: "9,9", in_control: "" } });
  assert.equal(r.status, 400);
});
