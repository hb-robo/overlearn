// reviewQueue costs the same number of D1 round trips for 1 or 12 games
// (it used to run a lookup, a batch and a cue load per game), and returns
// the same per-game state a one-at-a-time read gives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { d1, migratedDb, onboard } from "./helpers/d1.js";
import { loadRef } from "../src/data/ow/ref.js";
import { getMatch, listMatches } from "../src/data/log/matches.js";
import { cueRates } from "../src/data/log/review.js";
import { reviewQueue } from "../src/data/log/review-queue.js";

const U = "01JUUUUUUUUUUUUUUUUUUUUUUU";

async function setup(n) {
  const raw = migratedDb();
  raw.prepare("INSERT INTO users (id, email, display_name, username, tz) VALUES (?, 'u@e.com', 'u', 'u', 'UTC')").run(U);
  onboard(raw, U);
  const game = raw.prepare("SELECT id FROM games LIMIT 1").get().id;
  const hero = raw.prepare("SELECT id FROM ow_heroes LIMIT 1").get().id;
  const { id: map, mode_id: mode } = raw.prepare("SELECT id, mode_id FROM ow_maps LIMIT 1").get();
  for (let i = 0; i < n; i++) {
    const id = `M${String(i).padStart(3, "0")}`;
    raw.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, source, competitive, map_id, mode_id) VALUES (?, ?, ?, ?, 'app', 1, ?, ?)").run(id, U, game, `2026-12-0${(i % 9) + 1}T1${i % 10}:00:00Z`, map, mode);
    raw.prepare("INSERT INTO match_heroes (id, match_id, hero_id, ordinal) VALUES (?, ?, ?, 0)").run(`MH${id}`, id, hero);
  }
  const base = d1(raw);
  const counter = { trips: 0 };
  const db = {
    prepare(sql) {
      const st = base.prepare(sql);
      const wrap = (s) => ({
        bind: (...a) => wrap(s.bind(...a)),
        first: (...a) => (counter.trips++, s.first(...a)),
        all: (...a) => (counter.trips++, s.all(...a)),
        run: (...a) => (counter.trips++, s.run(...a)),
        runSync: () => s.runSync(),
      });
      return wrap(st);
    },
    batch: (list) => (counter.trips++, base.batch(list)),
  };
  const ref = await loadRef(base, game, U);
  return { raw, db, base, ref, game, counter };
}

test("reviewQueue's round trips don't grow with the queue", async () => {
  const trips = [];
  for (const n of [1, 12]) {
    const { db, ref, game, counter } = await setup(n);
    counter.trips = 0;
    const q = await reviewQueue(db, ref, U, game);
    assert.equal(q.items.length, n);
    trips.push(counter.trips);
  }
  assert.equal(trips[0], trips[1]);
  assert.ok(trips[1] <= 4, `expected a handful of round trips, got ${trips[1]}`);
});

test("reviewQueue reports the full total past the limit, and each game as getMatch reads it", async () => {
  const { base, db, ref, game } = await setup(5);
  const q = await reviewQueue(db, ref, U, game, 3);
  assert.equal(q.items.length, 3);
  assert.equal(q.total, 5);
  for (const it of q.items) assert.deepEqual(it.m, await getMatch(base, U, it.m.id));
  assert.deepEqual((await reviewQueue(db, ref, U, game, 3)).items.map((i) => i.m.id), q.items.map((i) => i.m.id));
});

// D1 refuses a statement with more than 100 bound variables (the test shim
// now throws too). A full page of 50 games used to bind the ids 3 times.
test("listMatches reads a full page of 50 games within D1's 100-variable limit", async () => {
  const { base, game } = await setup(60);
  const { rows, more } = await listMatches(base, { userId: U, gameId: game });
  assert.equal(rows.length, 50);
  assert.ok(more);
});

test("cueRates takes more than 100 cue ids", async () => {
  const { base } = await setup(1);
  const ids = Array.from({ length: 150 }, (_, i) => `C${i}`);
  assert.deepEqual(await cueRates(base, ids, "M000"), {});
});
