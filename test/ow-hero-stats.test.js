import { test } from "node:test";
import assert from "node:assert/strict";
import { d1, migratedDb } from "./helpers/d1.js";
import { statSlices, syncHeroStats } from "../src/data/ow/overfast/sync-hero-stats.ts";

const start = () => {
  const raw = migratedDb();
  return { raw, env: { DB: d1(raw) }, n: (sql) => raw.prepare(sql).get().n };
};
const rates = (pickrate, banrate = 9.3) => [{ hero: "ana", pickrate, winrate: 46.8, banrate }, { hero: "dmon", pickrate: 5, winrate: 50, banrate }, { hero: "nobody", pickrate: 1, winrate: 1 }];
const at = (day) => Date.parse(`2026-12-${day}T03:00:00Z`);

test("the slices cover both modes overall and every rank OverFast can filter", () => {
  const slices = statSlices(["bronze", "champion"]);
  assert.equal(slices.length, 18, "12 overall, 6 for Bronze, none for Champion");
  assert.ok(slices.every((s) => s.gamemode === "competitive" || s.rank_slug === "all"));
});

test("hero stats are read a few slices at a time, weekly, and kept as snapshots", async () => {
  const { raw, env, n } = start();
  const urls = [];
  const source = (pick) => async (url) => {
    urls.push(new URL(url).searchParams);
    return Response.json(rates(pick, url.includes("quickplay") ? null : 9.3));
  };
  const r = await syncHeroStats(env, { nowMs: at("01"), fetchFn: source(20) });
  assert.deepEqual(r, { read: 8, rows: 16, unknown: ["nobody"], errors: [] });
  await syncHeroStats(env, { limit: 100, nowMs: at("01"), fetchFn: source(20) });
  assert.equal(urls.length, 60, "the second run read only what was left");
  assert.equal(new Set(urls.map(String)).size, 60);
  assert.ok(urls.some((q) => q.get("competitive_division") === "emerald"));
  assert.ok(!urls.some((q) => ["all", "champion"].includes(q.get("competitive_division"))));
  assert.equal(n("SELECT count(*) AS n FROM ow_hero_stats"), 120);
  assert.equal(n("SELECT count(*) AS n FROM ow_hero_stats WHERE (banrate IS NULL) <> (gamemode = 'quickplay')"), 0);
  assert.equal(n("SELECT count(*) AS n FROM ow_hero_stats WHERE typeof(pickrate) <> 'real'"), 0);
  assert.equal((await syncHeroStats(env, { nowMs: at("05"), fetchFn: source(30) })).read, 0, "nothing due inside a week");
  await syncHeroStats(env, { limit: 100, nowMs: at("08"), fetchFn: source(30) });
  const ana = raw.prepare("SELECT day, pickrate FROM ow_hero_stats WHERE hero_id = (SELECT id FROM ow_heroes WHERE slug = 'ana') AND platform = 'pc' AND gamemode = 'competitive' AND region = 'europe' AND rank_slug = 'gold' ORDER BY day").all();
  assert.deepEqual(ana.map((x) => [x.day, x.pickrate]), [["2026-12-01", 20], ["2026-12-08", 30]], "the old reading stays");
});

test("a failing slice is recorded, goes to the back of the line and is tried again", async () => {
  const { env, n } = start();
  const down = async () => new Response("no", { status: 503 });
  const r = await syncHeroStats(env, { nowMs: at("01"), fetchFn: down });
  assert.equal(r.errors.length, 8);
  assert.equal(n("SELECT count(*) AS n FROM ow_hero_stats_sync WHERE error = '/heroes/stats: HTTP 503' AND synced_at IS NULL"), 8);
  const up = async () => Response.json(rates(20));
  await syncHeroStats(env, { nowMs: at("02"), fetchFn: up });
  assert.equal(n("SELECT count(*) AS n FROM ow_hero_stats_sync WHERE error IS NOT NULL"), 8, "the untried ones went first");
  await syncHeroStats(env, { limit: 100, nowMs: at("02"), fetchFn: up });
  assert.equal(n("SELECT count(*) AS n FROM ow_hero_stats_sync WHERE error IS NOT NULL OR synced_at IS NULL"), 0);
});
