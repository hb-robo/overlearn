// The profile summary: range rows by local day, the Competitive 5v5 default
// filter (unknown queue/format stays in), and private notes owner-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rangeRows, readFilter } from "../src/data/summary.js";
import { lastGamesTable } from "../src/pages/summary-bits.js";
import { loadRef } from "../src/data/ref.js";
import { d1, migratedDb } from "./helpers/d1.js";

const NOW = "2026-12-10T21:00:00Z";

test("filter defaults to Competitive 5v5 and ignores junk", () => {
  assert.deepEqual(readFilter(new URLSearchParams("")), { q: "comp", f: "5v5" });
  assert.deepEqual(readFilter(new URLSearchParams("queue=bogus&fmt=all")), { q: "comp", f: "all" });
});

test("range rows count days played, games and median per playday", async () => {
  const db = d1(migratedDb());
  const q = (sql, ...a) => db.prepare(sql).bind(...a).run();
  const g = await db.prepare("SELECT id FROM games LIMIT 1").first();
  const m = await db.prepare("SELECT id, mode_id FROM maps LIMIT 1").first();
  await q("INSERT INTO users (id, email, display_name) VALUES ('U1', 'a@b.c', 'U')");
  const ins = (id, at, comp) => q("INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id, competitive) VALUES (?, 'U1', ?, ?, ?, ?, ?)", id, g.id, at, m.id, m.mode_id, comp);
  await ins("A", "2026-12-09T15:00:00Z", 1);
  await ins("B", "2026-12-09T16:00:00Z", 1);
  await ins("C", "2026-12-08T15:00:00Z", 1);
  await ins("D", "2026-12-08T16:00:00Z", 0);
  const rows = await rangeRows(db, "U1", g.id, "UTC", { q: "comp", f: "all" }, { now: NOW });
  const d7 = rows.find((r) => r.label === "Last 7 days");
  assert.equal(d7.days, 2);
  assert.equal(d7.games, 3, "Quick Play is filtered out");
  assert.equal(d7.median, 1.5);
  assert.equal(d7.pct, 29);
  assert.equal(rows.at(-1).label, "Since start");
});

test("last-10 notes and lessons show only to the owner", async () => {
  const db = d1(migratedDb());
  const g = await db.prepare("SELECT id FROM games LIMIT 1").first();
  const ref = await loadRef(db, g.id, { aliases: {} }, null);
  const m = await db.prepare("SELECT id, mode_id FROM maps LIMIT 1").first();
  const hero = await db.prepare("SELECT id FROM heroes LIMIT 1").first();
  const games = [{ id: "G1", played_at: NOW, map_id: m.id, mode_id: m.mode_id, legacy_note: null, lessons: [], heroes: [{ hero_id: hero.id, goal_title: "Team check", correct: 3, total: 5, target_pct: 80, note: "secret note" }] }];
  const deps = { ref, games };
  const mine = String(lastGamesTable(deps.ref, deps.games, { mine: true, tz: "UTC" }));
  const other = String(lastGamesTable(deps.ref, deps.games, { mine: false, tz: "UTC" }));
  assert.match(mine, /secret note/);
  assert.doesNotMatch(other, /secret note|Play differently|Goal notes/);
});
