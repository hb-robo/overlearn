import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { d1, migratedDb } from "./helpers/d1.js";
import { recordDetected, savePatch } from "../src/data/patches.js";

const game = (db) => db.prepare("SELECT id FROM games WHERE slug = 'ow2'").get().id;

test("seasons are seeded and every seeded patch points at its season", () => {
  const db = migratedDb();
  const seasons = db.prepare("SELECT number, starts_at FROM ow_seasons ORDER BY number").all();
  assert.deepEqual(seasons.map((s) => s.number), [1, 2, 3, 4, 5, 6]);
  const season = (v) => db.prepare("SELECT s.number FROM ow_game_patches p JOIN ow_seasons s ON s.id = p.season_id WHERE p.version = ?").get(v)?.number;
  assert.equal(season("2026-09-08"), 4);
  assert.equal(season("2026-10-06"), 5, "the Season 5 patch is in Season 5");
  assert.equal(season("2026-12-03"), 5);
  assert.equal(season("2026-12-08"), 6);
  assert.equal(db.prepare("SELECT count(*) AS n FROM ow_game_patches WHERE season_id IS NULL").get().n, 0);
  const other = db.prepare("INSERT INTO games (id, slug, name, created_at) VALUES ('G2', 'dl', 'Deadlock', '2026-12-24T00:00:00Z')").run();
  assert.ok(other);
  assert.throws(
    () => db.prepare("UPDATE ow_game_patches SET season_id = (SELECT id FROM ow_seasons LIMIT 1), game_id = 'G2' WHERE version = '2026-09-08'").run(),
    /another game/,
  );
});

test("a new Season patch from the watcher starts a season; a moved start follows its patch", async () => {
  const raw = migratedDb();
  const db = d1(raw);
  const g = game(raw);
  const found = [
    { version: "2027-02-10", released_at: "2027-02-10T19:00:00Z", title: "Season 7", wipes_replays: 1, explicit: true, replay_note: "x", source_url: "u" },
    { version: "2027-02-12", released_at: "2027-02-12T19:00:00Z", title: "Hotfix", wipes_replays: 0, explicit: true, replay_note: "y", source_url: "u" },
  ];
  await recordDetected(db, g, found);
  const row = (v) => raw.prepare("SELECT s.number FROM ow_game_patches p JOIN ow_seasons s ON s.id = p.season_id WHERE p.version = ?").get(v)?.number;
  assert.equal(row("2027-02-10"), 7);
  assert.equal(row("2027-02-12"), 7);
  // The expected Season 6 patch is confirmed an hour later: its season start follows.
  const exp = raw.prepare("SELECT * FROM ow_game_patches WHERE version = '2026-12-08'").get();
  await savePatch(db, g, { ...exp, released_at: "2026-12-08T20:00:00Z", confirmed: 1 }, exp.id);
  assert.equal(raw.prepare("SELECT starts_at FROM ow_seasons WHERE number = 6").get().starts_at, "2026-12-08T20:00:00Z");
  assert.equal(row("2026-12-08"), 6);
});

test("the rank ladder has 40 ordered steps", () => {
  const db = migratedDb();
  const ladder = db.prepare("SELECT rank_slug, division, ordinal FROM ow_rank_ladder ORDER BY ordinal").all();
  assert.equal(ladder.length, 40);
  assert.deepEqual({ ...ladder[0] }, { rank_slug: "bronze", division: 5, ordinal: 1 });
  assert.deepEqual({ ...ladder[39] }, { rank_slug: "champion", division: 1, ordinal: 40 });
  assert.deepEqual(ladder.map((l) => l.ordinal), Array.from({ length: 40 }, (_, i) => i + 1));
});

test("0080 carries saved rank emblems into ow_ranks", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = new URL("../migrations/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.filter((f) => f < "0080")) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const g = game(db);
  const ins = db.prepare("INSERT INTO ow_rank_emblems (game_id, division, tier, icon_url, seen_at) VALUES (?, ?, ?, ?, ?)");
  ins.run(g, "gold", 4, "https://x/gold4.png", "2026-12-01T00:00:00Z");
  ins.run(g, "gold", 2, "https://x/gold2.png", "2026-12-02T00:00:00Z");
  ins.run(g, "ultimate", 1, "https://x/top.png", "2026-12-02T00:00:00Z");
  db.exec(readFileSync(new URL("0080_ow_seasons_ranks.sql", dir), "utf8"));
  const gold = db.prepare("SELECT icon_url, icon_seen_at FROM ow_ranks WHERE slug = 'gold'").get();
  assert.equal(gold.icon_url, "https://x/gold2.png", "the best-numbered division's image");
  assert.equal(db.prepare("SELECT count(*) AS n FROM ow_ranks WHERE icon_url IS NOT NULL").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name IN ('ow_rank_emblems', 'rank_emblems')").get().n, 0);
});
