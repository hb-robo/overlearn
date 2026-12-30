import { test } from "node:test";
import assert from "node:assert/strict";
import { d1, migratedDb } from "./helpers/d1.js";
import { parseHeroFacts, parseKit } from "../src/data/ow/overfast/hero-page-parser.ts";
import { CHECKPOINT_DAYS, syncKit } from "../src/data/ow/overfast/sync-kits.ts";
import { staleBefore } from "../src/lib/time.js";

const cassidy = {
  abilities: [{ name: "Peacekeeper", description: "Revolver.", icon: "https://x/p.png" }, { name: "Combat Roll", description: "Roll." }],
  perks: { minor: [{ name: "Giddy Up", description: "Speed." }], major: [{ name: "Sure Shot", description: "Aim." }] },
};
const fakeFetch = (payloads) => async (url) => {
  const key = decodeURIComponent(url.split("/").pop());
  return payloads[key] ? new Response(JSON.stringify(payloads[key])) : new Response("no", { status: 404 });
};

test("parseKit reads abilities and both perk tiers", () => {
  const k = parseKit(cassidy);
  assert.equal(k.abilities.length, 2);
  assert.deepEqual(k.perks.map((p) => p.tier), ["minor", "major"]);
  assert.deepEqual(parseKit({}), { abilities: [], perks: [], powers: [] });
  assert.deepEqual(parseHeroFacts({ age: "old", hitpoints: null }), {}, "nothing usable, nothing written");
});

test("parseKit drops icon and video links that aren't https", () => {
  const video = { thumbnail: "http://x/t.jpg", link: { mp4: "https://x/v.mp4", webm: "javascript:alert(1)" } };
  const [ability] = parseKit({ abilities: [{ name: "Roll", description: "Rolls.", icon: "http://x/i.png", video }] }).abilities;
  assert.deepEqual(ability, { name: "Roll", description: "Rolls.", icon: null, thumbnail: null, mp4: "https://x/v.mp4", webm: null });
});

test("syncKit collects, makes entities, never deletes, and rotates heroes", async () => {
  const raw = migratedDb();
  const env = { DB: d1(raw) };
  const t1 = Date.parse("2026-12-24T00:00:00Z");
  const r1 = await syncKit(env, { limit: 1, nowMs: t1, doFetch: fakeFetch({ cassidy }) });
  // The stalest-first order is alphabetical on a fresh DB, so the first hero may not be Cassidy: sync all.
  const all = await syncKit(env, { limit: 100, nowMs: t1, doFetch: fakeFetch({ cassidy }) });
  assert.ok(r1.errors.length <= 1);
  assert.equal(all.read, 1);
  assert.equal(all.abilities, 2);
  const hero = raw.prepare("SELECT id FROM ow_heroes WHERE slug = 'cassidy'").get();
  assert.equal(raw.prepare("SELECT count(*) AS n FROM ow_abilities WHERE hero_id = ?").get(hero.id).n, 2);
  const ent = raw.prepare("SELECT e.kind, e.slug, p.parent_id FROM entities e JOIN entity_parent p ON p.entity_id = e.id WHERE e.kind IN ('ability','perk') ORDER BY e.slug").all();
  assert.equal(ent.length, 4);
  assert.ok(ent.every((e) => e.parent_id === hero.id && e.slug.startsWith("cassidy/")));
  // Nothing is read again until a patch lands.
  const idle = await syncKit(env, { limit: 100, nowMs: Date.parse("2026-12-24T06:00:00Z"), doFetch: fakeFetch({ cassidy }) });
  assert.equal(idle.read, 0);
  raw.prepare("INSERT INTO ow_game_patches (id, released_at, version, created_at) VALUES ('p-kit', '2026-12-24T12:00:00Z', 'kit-test', '2026-12-24T12:00:00Z')").run();
  // A later run where the source dropped an ability: row stays, last_seen_at falls behind.
  const t2 = Date.parse("2026-12-25T00:00:00Z");
  await syncKit(env, { limit: 100, nowMs: t2, doFetch: fakeFetch({ cassidy: { abilities: [cassidy.abilities[0]], perks: cassidy.perks } }) });
  const roll = raw.prepare("SELECT last_seen_at, valid_until FROM ow_abilities WHERE slug = 'combat-roll'").get();
  assert.equal(roll.last_seen_at, "2026-12-24T00:00:00.000Z");
  assert.equal(roll.valid_until, null);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM ow_abilities").get().n, 2);
  // A failing hero is recorded, not retried first next time.
  assert.ok(raw.prepare("SELECT count(*) AS n FROM ow_kit_sync WHERE error IS NOT NULL").get().n > 0);
  // Renaming the hero's slug carries to the entities.
  raw.prepare("UPDATE ow_heroes SET slug = 'cass' WHERE id = ?").run(hero.id);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM entities WHERE slug LIKE 'cass/%'").get().n, 4);
});

test("syncKit keeps the hero's own facts, videos and Stadium powers", async () => {
  const raw = migratedDb();
  const env = { DB: d1(raw) };
  const page = {
    ...cassidy, description: "A gunslinger.", location: "Santa Fe", birthday: "Jul 31", age: 39, hitpoints: { health: 275, armor: 0, shields: 0, total: 275 },
    backgrounds: [{ url: "https://x/b.jpg", sizes: ["min"] }], story: { summary: "S" },
    stadium_powers: [{ name: "Quick Draw", description: "Fast.", icon: "https://x/q.png" }],
  };
  page.abilities = [{ ...cassidy.abilities[0], video: { thumbnail: "https://x/t.jpg", link: { mp4: "https://x/v.mp4", webm: "https://x/v.webm" } } }];
  const r = await syncKit(env, { limit: 100, nowMs: Date.parse("2026-12-24T00:00:00Z"), doFetch: fakeFetch({ cassidy: page }) });
  assert.equal(r.powers, 1);
  const hero = raw.prepare("SELECT * FROM ow_heroes WHERE slug = 'cassidy'").get();
  assert.deepEqual([hero.description, hero.location, hero.birthday, hero.age, hero.health, hero.armor, hero.shields], ["A gunslinger.", "Santa Fe", "Jul 31", 39, 275, 0, 0]);
  assert.deepEqual(JSON.parse(hero.story), { summary: "S" });
  assert.equal(raw.prepare("SELECT video_mp4_url AS v FROM ow_abilities WHERE slug = 'peacekeeper'").get().v, "https://x/v.mp4");
  assert.equal(raw.prepare("SELECT name FROM ow_stadium_powers WHERE hero_id = ?").get(hero.id).name, "Quick Draw");
});

test("staleBefore reads again at the patch, a day later and three days later", () => {
  const p = Date.parse("2026-12-10T00:00:00Z");
  const at = (d) => p + d * 86400_000;
  assert.equal(staleBefore(null, at(5), CHECKPOINT_DAYS), null);
  assert.equal(staleBefore(p, p - 1, CHECKPOINT_DAYS), null);
  assert.equal(staleBefore(p, at(0.5), CHECKPOINT_DAYS), "2026-12-10T00:00:00.000Z");
  assert.equal(staleBefore(p, at(2), CHECKPOINT_DAYS), "2026-12-11T00:00:00.000Z");
  assert.equal(staleBefore(p, at(9), CHECKPOINT_DAYS), "2026-12-13T00:00:00.000Z");
});
