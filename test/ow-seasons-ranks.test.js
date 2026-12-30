import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { applyMigrations, d1, migratedDb } from "./helpers/d1.js";
import { rankedOverwatchPlatforms, shownOverwatchPlatform, shownOverwatchRanks } from "../src/data/ow/player-ranks.ts";
import { syncOverwatchPlayer } from "../src/data/ow/overfast/sync-player.ts";
import { deleteGameAccount } from "../src/data/social/game-accounts.js";
import { banner } from "../src/pages/profile.js";
import { recordDetected, savePatch } from "../src/data/ow/patches.ts";

const game = (db) => db.prepare("SELECT id FROM games WHERE slug = 'ow2'").get().id;

test("seasons are seeded and every seeded patch points at its season", () => {
  const db = migratedDb();
  const seasons = db.prepare("SELECT era, number, seq FROM ow_seasons ORDER BY seq").all();
  assert.equal(seasons.length, 26);
  assert.deepEqual({ ...seasons[0] }, { era: "ow2", number: 1, seq: 1 });
  assert.deepEqual({ ...seasons[19] }, { era: "ow2", number: 20, seq: 20 });
  assert.deepEqual({ ...seasons[20] }, { era: "2026", number: 1, seq: 21 }, "2026 Season 1 follows Season 20");
  assert.deepEqual({ ...seasons[25] }, { era: "2026", number: 6, seq: 26 }, "2026 Season 6 is OverFast's competitive season 26");
  const season = (v) => db.prepare("SELECT s.number FROM ow_game_patches p JOIN ow_seasons s ON s.id = p.season_id WHERE p.version = ?").get(v)?.number;
  assert.equal(season("2026-09-08"), 4);
  assert.equal(season("2026-10-06"), 5, "the Season 5 patch is in Season 5");
  assert.equal(season("2026-12-03"), 5);
  assert.equal(season("2026-12-08"), 6);
  assert.equal(db.prepare("SELECT count(*) AS n FROM ow_game_patches WHERE season_id IS NULL").get().n, 0);
});

test("a new Season patch from the watcher starts a season; a moved start follows its patch", async () => {
  const raw = migratedDb();
  const db = d1(raw);
  const found = [
    { version: "2027-02-10", released_at: "2027-02-10T19:00:00Z", title: "Season 7", wipes_replays: 1, confirmed: 1, replay_note: "x", source_url: "u" },
    { version: "2027-02-12", released_at: "2027-02-12T19:00:00Z", title: "Hotfix", wipes_replays: 0, confirmed: 1, replay_note: "y", source_url: "u" },
  ];
  await recordDetected(db, found);
  const row = (v) => raw.prepare("SELECT s.number FROM ow_game_patches p JOIN ow_seasons s ON s.id = p.season_id WHERE p.version = ?").get(v)?.number;
  assert.equal(row("2027-02-10"), 7);
  assert.equal(row("2027-02-12"), 7);
  assert.deepEqual({ ...raw.prepare("SELECT era, seq FROM ow_seasons WHERE number = 7 AND era = '2026'").get() }, { era: "2026", seq: 27 });
  // The expected Season 6 patch is confirmed an hour later: its season start follows.
  const exp = raw.prepare("SELECT * FROM ow_game_patches WHERE version = '2026-12-08'").get();
  await savePatch(db, { ...exp, released_at: "2026-12-08T20:00:00Z", confirmed: 1 }, exp.id);
  assert.equal(raw.prepare("SELECT starts_at FROM ow_seasons WHERE number = 6 AND era = '2026'").get().starts_at, "2026-12-08T20:00:00Z");
  assert.equal(row("2026-12-08"), 6);
  // Season 1 of the next year opens a new era.
  await recordDetected(db, [{ version: "2027-12-07", released_at: "2027-12-07T19:00:00Z", title: "Season 1", wipes_replays: 1, confirmed: 1, replay_note: "x", source_url: "u" }]);
  assert.deepEqual({ ...raw.prepare("SELECT era, seq FROM ow_seasons WHERE starts_at = '2027-12-07T19:00:00Z'").get() }, { era: "2027", seq: 28 });
});

test("the rank ladder has 45 ordered steps, Emerald between Platinum and Diamond", () => {
  const db = migratedDb();
  const ladder = db.prepare("SELECT rank_slug, division, ordinal FROM ow_rank_ladder ORDER BY ordinal").all();
  assert.equal(ladder.length, 45);
  assert.deepEqual([ladder[19], ladder[20], ladder[25]].map((l) => l.rank_slug), ["platinum", "emerald", "diamond"]);
  assert.deepEqual({ ...ladder[0] }, { rank_slug: "bronze", division: 5, ordinal: 1 });
  assert.deepEqual({ ...ladder[44] }, { rank_slug: "champion", division: 1, ordinal: 45 });
  assert.deepEqual(ladder.map((l) => l.ordinal), Array.from({ length: 45 }, (_, i) => i + 1));
});

test("OverFast's \"ultimate\" is saved as Champion, new and old", async () => {
  const dir = new URL("../migrations/", import.meta.url);
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  applyMigrations(db, (f) => f < "0091");
  const g = game(db);
  db.exec("INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U')");
  db.prepare("INSERT INTO rank_snapshots (id, user_id, game_id, queue, rank_tier, rank_division, source, taken_at) VALUES ('s', 'u', ?, 'tank', 'ultimate', 3, 'overfast', '2026-12-01T00:00:00Z')").run(g);
  db.prepare("INSERT INTO game_accounts (id, user_id, game_id, handle, profile_json) VALUES ('a', 'u', ?, 'Robo#1234', ?)").run(g, JSON.stringify({ ranks: { tank: { division: "ultimate", tier: 3 } } }));
  db.exec(`BEGIN;${readFileSync(new URL("0091_ow_overfast_facts.sql", dir), "utf8")}COMMIT;`);
  assert.equal(db.prepare("SELECT rank_tier FROM rank_snapshots").get().rank_tier, "champion");
  assert.equal(JSON.parse(db.prepare("SELECT profile_json FROM game_accounts").get().profile_json).ranks.tank.division, "champion");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  applyMigrations(db, (f) => f >= "0092");
  db.exec("UPDATE rank_snapshots SET platform = 'pc', account_id = 'a'");
  const rank = (division) => ({ division, tier: 3, rank_icon: `https://x/${division}.png`, tier_icon: "https://x/3.png" });
  const fetchImpl = async () => Response.json({ avatar: "https://x/a.png", competitive: { pc: { tank: rank("ultimate"), support: rank("emerald") } } });
  await syncOverwatchPlayer({ DB: d1(db), FETCH: fetchImpl }, db.prepare("SELECT * FROM game_accounts").get(), g);
  assert.equal(db.prepare("SELECT count(*) AS n FROM rank_snapshots WHERE queue = 'tank'").get().n, 1, "still Champion 3: no new snapshot");
  assert.equal(db.prepare("SELECT icon_url FROM ow_ranks WHERE slug = 'champion'").get().icon_url, "https://x/ultimate.png");
  assert.equal(db.prepare("SELECT icon_url FROM ow_ranks WHERE slug = 'emerald'").get().icon_url, "https://x/emerald.png");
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

test("a player's shown ranks: PC first, console when PC has none", () => {
  const none = { season: 20, tank: null, damage: null, support: null, open: null };
  const gold = { ...none, tank: { division: "gold", tier: 3 } };
  assert.equal(shownOverwatchRanks({ competitive: { pc: gold, console: { ...gold } } }), gold);
  assert.equal(shownOverwatchRanks({ competitive: { pc: none, console: gold } }), gold);
  assert.equal(shownOverwatchRanks({ competitive: { pc: none, console: null } }), null);
  assert.equal(shownOverwatchRanks({ competitive: null }), null);
  assert.equal(shownOverwatchRanks(null), null);
});

test("a player's chosen platform is final, even without ranks", () => {
  const none = { season: 20, tank: null, damage: null, support: null, open: null };
  const pc = { ...none, tank: { division: "gold", tier: 3 } };
  const console = { ...none, open: { division: "diamond", tier: 1 } };
  const both = { competitive: { pc, console } };
  assert.deepEqual(rankedOverwatchPlatforms(both), ["pc", "console"]);
  assert.equal(shownOverwatchPlatform(both), "pc");
  assert.equal(shownOverwatchRanks(both, "console"), console);
  assert.equal(shownOverwatchRanks({ competitive: { pc, console: none } }, "console"), none, "no fallback to PC once chosen");
});

test("rank history is kept per platform", async () => {
  const db = migratedDb();
  const g = game(db);
  db.exec("INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U')");
  db.prepare("INSERT INTO game_accounts (id, user_id, game_id, account_name) VALUES ('a', 'u', ?, 'Robo#1234')").run(g);
  const refresh = (pcTier) => syncOverwatchPlayer({ DB: d1(db),
    FETCH: async () => Response.json({ competitive: { pc: { tank: { division: "gold", tier: pcTier } }, console: { tank: { division: "diamond", tier: 1 } } } }) }, db.prepare("SELECT * FROM game_accounts").get(), g);
  const rows = () => db.prepare("SELECT platform, rank_tier, rank_division FROM rank_snapshots ORDER BY platform, rank_division DESC").all().map((r) => Object.values(r));
  await refresh(3);
  await refresh(3);
  assert.deepEqual(rows(), [["console", "diamond", 1], ["pc", "gold", 3]], "the same ranks add nothing");
  await refresh(2);
  assert.deepEqual(rows(), [["console", "diamond", 1], ["pc", "gold", 3], ["pc", "gold", 2]], "only the platform that changed");
});

test("rank history is kept per BattleTag, also after one is removed", async () => {
  const db = migratedDb();
  const g = game(db);
  db.exec("INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U')");
  for (const [id, name] of [["a", "Robo#1234"], ["b", "Alt#2291"]]) db.prepare("INSERT INTO game_accounts (id, user_id, game_id, account_name) VALUES (?, 'u', ?, ?)").run(id, g, name);
  const refresh = (id, division) => syncOverwatchPlayer({ DB: d1(db),
    FETCH: async () => Response.json({ competitive: { pc: { tank: { division, tier: 3 } }, console: null } }) }, db.prepare("SELECT * FROM game_accounts WHERE id = ?").get(id), g);
  for (let i = 0; i < 2; i++) {
    await refresh("a", "gold");
    await refresh("b", "diamond");
  }
  const rows = () => db.prepare("SELECT account_id, rank_tier FROM rank_snapshots ORDER BY account_id").all().map((r) => Object.values(r));
  assert.deepEqual(rows(), [["a", "gold"], ["b", "diamond"]], "refreshing in turn isn't a rank change");
  assert.equal(await deleteGameAccount(d1(db), "u", "b"), true);
  assert.deepEqual(rows(), [["a", "gold"], ["b", "diamond"]]);
});

test("Champion shows by our name, while the saved profile keeps OverFast's", async () => {
  const db = migratedDb();
  const g = game(db);
  db.exec("INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U')");
  db.prepare("INSERT INTO game_accounts (id, user_id, game_id, account_name) VALUES ('a', 'u', ?, 'Robo#1234')").run(g);
  const account = () => db.prepare("SELECT * FROM game_accounts").get();
  const tank = { division: "ultimate", tier: 1, rank_icon: "http://x/plain-http.png", tier_icon: "https://x/1.png" };
  const fetchImpl = async () => Response.json({ username: "Robo", title: null, competitive: { pc: { season: 1, tank }, console: null } });
  await syncOverwatchPlayer({ DB: d1(db), FETCH: fetchImpl }, account(), g);
  const profile = JSON.parse(account().profile_json);
  assert.deepEqual(profile.competitive.pc.tank, tank);
  assert.equal(db.prepare("SELECT rank_tier FROM rank_snapshots").get().rank_tier, "champion");
  assert.equal(db.prepare("SELECT icon_url FROM ow_ranks WHERE slug = 'champion'").get().icon_url, null, "only https images are saved");
  const page = String(banner({ game: { name: "Overwatch 2" } }, { id: "a", name: "Robo", number: "1234", profile }, { username: "robo" }));
  assert.match(page, /Champion <\/span><img class="rk-badge" src="\/media\/divisions\/1"/);
  assert.doesNotMatch(page, /ultimate/i);
});

test("0093 clears profiles saved in the old shape and leaves the rest", () => {
  const db = new DatabaseSync(":memory:");
  applyMigrations(db, (f) => f < "0093");
  const g = game(db);
  db.exec("INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U')");
  const add = db.prepare("INSERT INTO game_accounts (id, user_id, game_id, handle, profile_json, candidates_json, fetched_at) VALUES (?, 'u', ?, ?, ?, ?, '2026-12-01T00:00:00Z')");
  add.run("a", g, "Robo#1234", '{"ranks":{}}', null);
  add.run("b", g, "Alt#2291", null, '[{"blizzard_id":"p"}]');
  db.exec(readFileSync(new URL("../migrations/0093_profile_overfast_shape.sql", import.meta.url), "utf8"));
  assert.deepEqual(db.prepare("SELECT profile_json, candidates_json, fetched_at FROM game_accounts ORDER BY id").all().map((r) => ({ ...r })), [
    { profile_json: null, candidates_json: null, fetched_at: null },
    { profile_json: null, candidates_json: '[{"blizzard_id":"p"}]', fetched_at: "2026-12-01T00:00:00Z" },
  ]);
});
