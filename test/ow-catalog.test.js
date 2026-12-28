import { test } from "node:test";
import assert from "node:assert/strict";
import { d1, migratedDb } from "./helpers/d1.js";
import { syncCatalog } from "../src/data/ow/catalog-sync.js";

const heroes = (extra = [], over = {}) => [
  { key: "ana", name: "Ana", role: "support", subrole: "tactician" },
  { key: "dmon", name: "D.Mon", role: "tank", subrole: "stalwart" },
  ...extra,
].map((h) => ({ ...h, ...(over[h.key] ?? {}) }));
const maps = (extra = []) => [
  { key: "hanamura", name: "Hanamura", gamemodes: ["assault"] },
  { key: "practice-range", name: "Practice Range", gamemodes: ["practice-range"] },
  { key: "busan", name: "Busan", gamemodes: ["control"] },
  { key: "workshop-island", name: "Workshop Island", gamemodes: ["workshop"] },
  ...extra,
];
const fake = (h, m) => async (url) => new Response(JSON.stringify(url.endsWith("/heroes") ? h : url.endsWith("/gamemodes") ? [{ key: "assault", name: "Assault" }] : m));
const role = (raw, slug) => raw.prepare(`SELECT g.slug AS role, s.slug AS sub FROM ow_heroes h
  JOIN entity_group_members m ON m.entity_id = h.id AND m.valid_until IS NULL JOIN entity_groups g ON g.id = m.group_id AND g.kind = 'role'
  LEFT JOIN (SELECT m2.entity_id, g2.slug FROM entity_group_members m2 JOIN entity_groups g2 ON g2.id = m2.group_id AND g2.kind = 'subrole' WHERE m2.valid_until IS NULL) s ON s.entity_id = h.id
  WHERE h.slug = ?`).get(slug);

test("catalog sync: baselines, adds new heroes and maps, follows upstream changes only", async () => {
  const raw = migratedDb();
  const env = { DB: d1(raw) };
  const t = (d) => Date.parse(`2026-12-${d}T00:00:00Z`);
  const before = raw.prepare("SELECT count(*) AS n FROM ow_heroes").get().n;
  const mapsBefore = raw.prepare("SELECT count(*) AS n FROM ow_maps").get().n;
  const newHero = { key: "newbie", name: "Newbie", role: "damage", subrole: "flanker" };
  const newMap = { key: "new-esc", name: "New Escort", gamemodes: ["escort"] };
  const r1 = await syncCatalog(env, { nowMs: t(26), doFetch: fake(heroes([newHero]), maps([newMap])) });
  assert.deepEqual(r1.errors, []);
  assert.deepEqual(r1.heroesAdded, ["Newbie"]);
  assert.deepEqual(r1.mapsAdded, ["Hanamura", "New Escort"]);
  assert.deepEqual(r1.modesAdded, ["Assault"]);
  assert.equal(raw.prepare("SELECT retired FROM ow_game_modes WHERE slug = 'assault'").get().retired, 1);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM ow_maps WHERE slug = 'practice-range'").get().n, 0);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM ow_heroes").get().n, before + 1);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM ow_maps").get().n, mapsBefore + 2); // workshop and practice range skipped
  assert.deepEqual({ ...role(raw, "newbie") }, { role: "damage", sub: "flanker" });
  assert.equal(raw.prepare("SELECT count(*) AS n FROM ow_map_parts p JOIN ow_maps m ON m.id = p.map_id WHERE m.slug = 'new-esc'").get().n, 3);
  // dmon matched d-mon (no duplicate) and got its art key.
  assert.equal(raw.prepare("SELECT art_key FROM ow_heroes WHERE slug = 'd-mon'").get().art_key, "dmon");
  // An admin's hand edit survives a run where OverFast says the same thing.
  raw.prepare("UPDATE entity_group_members SET valid_until = '2026-12-20T00:00:00Z' WHERE entity_id = (SELECT id FROM ow_heroes WHERE slug = 'ana') AND valid_until IS NULL AND group_id IN (SELECT id FROM entity_groups WHERE kind = 'subrole')").run();
  raw.prepare("INSERT INTO entity_group_members (group_id, entity_id, valid_from) SELECT (SELECT id FROM entity_groups WHERE kind = 'subrole' AND slug = 'medic'), id, '2026-12-20T00:00:00Z' FROM ow_heroes WHERE slug = 'ana'").run();
  const r2 = await syncCatalog(env, { nowMs: t(27), doFetch: fake(heroes([newHero]), maps([newMap])) });
  assert.deepEqual([r2.heroesAdded, r2.mapsAdded, r2.rolesMoved, r2.subrolesMoved], [[], [], [], []]);
  assert.equal(role(raw, "ana").sub, "medic");
  // Blizzard changes Ana's sub-role: dated move, history kept.
  const r3 = await syncCatalog(env, { nowMs: t(28), doFetch: fake(heroes([newHero], { ana: { subrole: "survivor" } }), maps([newMap])) });
  assert.equal(r3.subrolesMoved.length, 1);
  assert.equal(role(raw, "ana").sub, "survivor");
  assert.equal(raw.prepare("SELECT count(*) AS n FROM entity_group_members m JOIN entity_groups g ON g.id = m.group_id AND g.kind = 'subrole' WHERE m.entity_id = (SELECT id FROM ow_heroes WHERE slug = 'ana')").get().n >= 3, true);
  // A role change goes through moveRoleStmts; an unknown sub-role becomes a group.
  const r4 = await syncCatalog(env, { nowMs: t(29), doFetch: fake(heroes([newHero], { newbie: { role: "support", subrole: "brand-new" } }), maps([newMap])) });
  assert.equal(r4.rolesMoved.length, 1);
  assert.deepEqual({ ...role(raw, "newbie") }, { role: "support", sub: "brand-new" });
  // A failing source changes nothing and reports.
  const r5 = await syncCatalog(env, { nowMs: t(30), doFetch: async () => new Response("no", { status: 503 }) });
  assert.equal(r5.errors.length, 2);
});
