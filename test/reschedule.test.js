// A review save reschedules every cue it graded in a fixed number of D1
// round trips (it used to read each cue and its grades separately), and
// each cue gets exactly the schedule its own grade history replays to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { d1, migratedDb } from "./helpers/d1.js";
import { saveReview } from "../src/data/log/review.js";
import { replaySchedule } from "../src/data/practice/schedule.js";

const U = "01JUUUUUUUUUUUUUUUUUUUUUUU";
const GRADES = ["applied", "missed", "automatic", "late", "applied", "automatic", "missed", "applied"];

function setup(nCues) {
  const raw = migratedDb();
  raw.prepare("INSERT INTO users (id, email, display_name, username, tz) VALUES (?, 'u@e.com', 'u', 'u', 'UTC')").run(U);
  const game = raw.prepare("SELECT id FROM games LIMIT 1").get().id;
  const map = raw.prepare("SELECT id, mode_id FROM ow_maps LIMIT 1").get();
  const fmt = raw.prepare("SELECT id FROM ow_game_formats LIMIT 1").get().id;
  raw.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id, format_id) VALUES ('M', ?, ?, '2026-01-05T00:00:00Z', ?, ?, ?)").run(U, game, map.id, map.mode_id, fmt);
  raw.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id, format_id) VALUES ('M0', ?, ?, '2026-01-01T00:00:00Z', ?, ?, ?)").run(U, game, map.id, map.mode_id, fmt);
  const grades = {};
  for (let i = 0; i < nCues; i++) {
    raw.prepare("INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES (?, ?, ?, 'if', 'then')").run(`C${i}`, U, game);
    // An earlier game's grade, so the replay has history to fold in.
    raw.prepare("INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES (?, ?, 'M0', 'applied', '2026-01-01T00:00:00Z')").run(`OLD${i}`, `C${i}`);
    grades[`C${i}`] = GRADES[i % GRADES.length];
  }
  const base = d1(raw);
  const counter = { trips: 0 };
  const db = {
    prepare(sql) {
      const wrap = (s) => ({
        bind: (...a) => wrap(s.bind(...a)),
        first: (...a) => (counter.trips++, s.first(...a)),
        all: (...a) => (counter.trips++, s.all(...a)),
        run: (...a) => (counter.trips++, s.run(...a)),
        runSync: () => s.runSync(),
      });
      return wrap(base.prepare(sql));
    },
    batch: (list) => (counter.trips++, base.batch(list)),
  };
  const m = { id: "M", user_id: U, game_id: game, grades: [], reviewed_at: null, lessons: [], heroes: [] };
  return { raw, db, m, grades, counter };
}

test("saving a review reschedules 1 or 8 cues in the same number of round trips", async () => {
  const trips = [];
  for (const n of [1, 8]) {
    const { db, m, grades, counter } = setup(n);
    await saveReview(db, { m, grades, reviewed: true });
    trips.push(counter.trips);
  }
  assert.equal(trips[0], trips[1]);
});

test("each graded cue ends on the schedule its own history replays to", async () => {
  const { raw, db, m, grades } = setup(8);
  await saveReview(db, { m, grades, reviewed: true });
  for (let i = 0; i < 8; i++) {
    const hist = raw.prepare("SELECT grade, graded_at FROM cue_grades WHERE cue_id = ?").all(`C${i}`);
    assert.equal(hist.length, 2);
    const want = replaySchedule(hist, "learning");
    const got = raw.prepare("SELECT interval_days, ease, automatic_streak, due_at, state FROM cues WHERE id = ?").get(`C${i}`);
    assert.deepEqual({ ...got }, { interval_days: want.interval_days, ease: want.ease, automatic_streak: want.automatic_streak, due_at: want.due_at, state: want.state });
  }
});
