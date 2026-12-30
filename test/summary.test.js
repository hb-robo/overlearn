// The profile summary: range rows by local day, the Competitive 5v5 default
// filter (unknown queue/format stays in), and private notes owner-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rangeRows, readFilter } from "../src/data/stats/profile-summary.js";
import { lastGamesTable } from "../src/pages/summary-bits.js";
import { loadRef } from "../src/data/ow/ref.js";
import { d1, migratedDb } from "./helpers/d1.js";

const NOW = "2026-12-10T21:00:00Z";

test("filter defaults to Competitive 5v5 and ignores junk", () => {
  assert.deepEqual(readFilter(new URLSearchParams("")), { q: "comp", f: "5v5", s: "all" });
  assert.deepEqual(readFilter(new URLSearchParams("queue=bogus&fmt=all")), { q: "comp", f: "all", s: "all" });
});

test("range rows count days played, games and median per playday", async () => {
  const db = d1(migratedDb());
  const q = (sql, ...a) => db.prepare(sql).bind(...a).run();
  const g = await db.prepare("SELECT id FROM games LIMIT 1").first();
  const m = await db.prepare("SELECT id, mode_id FROM ow_maps LIMIT 1").first();
  await q("INSERT INTO users (id, email, display_name) VALUES ('U1', 'a@b.c', 'U')");
  const ins = (id, at, comp) => q("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id, competitive) VALUES (?, 'U1', ?, ?, ?, ?, ?)", id, g.id, at, m.id, m.mode_id, comp);
  await ins("A", "2026-12-09T15:00:00Z", 1);
  await ins("B", "2026-12-09T16:00:00Z", 1);
  await ins("C", "2026-12-08T15:00:00Z", 1);
  await ins("D", "2026-12-08T16:00:00Z", 0);
  const rows = await rangeRows(db, "U1", g.id, "UTC", { q: "comp", f: "all", s: "all" }, { now: NOW });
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
  const ref = await loadRef(db, g.id, null);
  const m = await db.prepare("SELECT id, mode_id FROM ow_maps LIMIT 1").first();
  const hero = await db.prepare("SELECT id FROM ow_heroes LIMIT 1").first();
  const games = [{ id: "G1", played_at: NOW, map_id: m.id, mode_id: m.mode_id, legacy_note: null, lessons: [], heroes: [{ hero_id: hero.id, goal_title: "Team check", correct: 3, total: 5, target_pct: 80, note: "secret note" }] }];
  const deps = { ref, games };
  const mine = String(lastGamesTable(deps.ref, deps.games, { mine: true, tz: "UTC" }));
  const other = String(lastGamesTable(deps.ref, deps.games, { mine: false, tz: "UTC" }));
  assert.match(mine, /secret note/);
  assert.doesNotMatch(other, /secret note|Play differently|Goal notes/);
});

test("one filter narrows calendar and goal counts by mode, format and group", async () => {
  const { dayCounts } = await import("../src/data/stats/calendar.js");
  const db = d1(migratedDb());
  const q = (sql, ...a) => db.prepare(sql).bind(...a).run();
  const g = await db.prepare("SELECT id FROM games LIMIT 1").first();
  const stadium = await db.prepare("SELECT id FROM ow_game_modes WHERE slug = 'stadium'").first();
  const m = await db.prepare("SELECT id, mode_id FROM ow_maps WHERE mode_id != ? LIMIT 1").bind(stadium.id).first();
  await q("INSERT INTO users (id, email, display_name) VALUES ('U1', 'a@b.c', 'U')");
  const ins = (id, comp, stack, mode) => q("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id, competitive, stack_size) VALUES (?, 'U1', ?, '2026-12-09T20:00:00Z', ?, ?, ?, ?)", id, g.id, m.id, mode, comp, stack);
  await ins("M1", 1, 1, m.mode_id);
  await ins("M2", 1, 3, m.mode_id);
  await ins("M3", 0, 1, m.mode_id);
  await ins("M4", null, 1, stadium.id);
  const n = async (f) => (await dayCounts(db, "U1", g.id, "UTC", { q: "all", f: "all", s: "all", ...f }, "2026-12-10T21:00:00Z")).get("2026-12-09")?.n ?? 0;
  assert.equal(await n({}), 4);
  assert.equal(await n({ q: "comp" }), 2);
  assert.equal(await n({ q: "qp" }), 1);
  assert.equal(await n({ q: "stadium" }), 1);
  assert.equal(await n({ q: "comp", s: "stacked" }), 1);
  assert.equal(await n({ q: "comp", s: "solo" }), 1);
});
