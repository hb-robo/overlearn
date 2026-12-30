import { test } from "node:test";
import assert from "node:assert/strict";
import { d1, migratedDb } from "./helpers/d1.js";
import { syncCatalog } from "../src/data/ow/overfast/sync-catalog.ts";
import { saveFacts } from "../src/data/fact-editor.js";
import { EDITORS, factEnv } from "../src/data/ow/fact-tables.js";
import { loadRef } from "../src/data/ow/ref.js";
import { mapPicker } from "../src/pages/form-bits.js";

const HEROES = [
  { key: "ana", name: "Ana", portrait: "https://cdn.test/ana.png", role: "support", subrole: "tactician", gamemodes: ["quickplay", "stadium"] },
  { key: "dmon", name: "D.Mon", role: "tank", subrole: "stalwart" },
  { key: "lucio", name: "Lúcio", role: "support", subrole: "tactician" },
];
const MAPS = [
  { key: "hanamura", name: "Hanamura", gamemodes: ["assault"], uses: ["arcade"] },
  { key: "practice-range", name: "Practice Range", gamemodes: ["practice-range"], uses: ["training"] },
  { key: "busan", name: "Busan", gamemodes: ["control"], uses: ["standard", "stadium"], location: "South Korea", country_code: "KR", screenshot: "https://cdn.test/busan.jpg" },
  { key: "hanaoka", name: "Hanaoka", gamemodes: ["clash"], uses: ["arcade"] },
  { key: "gogadoro", name: "Gogadoro", gamemodes: ["control"], uses: ["stadium"] },
  { key: "powder-keg-mine", name: "Powder Keg Mine", gamemodes: ["payload-race"], uses: ["stadium"] },
  { key: "petra", name: "Petra", gamemodes: ["deathmatch", "team-deathmatch"], uses: ["arcade"] },
  { key: "workshop-island", name: "Workshop Island", gamemodes: ["workshop"], uses: ["workshop"] },
];
const MODES = [{ key: "assault", name: "Assault", description: "Two points.", icon: "https://cdn.test/assault.svg" }, { key: "control", name: "Control", description: "Best of three." }];
const ROLES = [{ key: "tank", name: "Tank", icon: "https://cdn.test/tank.svg", description: "Leads." }];
const change = (list, over) => list.map((x) => ({ ...x, ...(over[x.key] ?? {}) }));
const fake = ({ heroes = HEROES, maps = MAPS, modes = MODES, roles = ROLES } = {}) => async (url) =>
  Response.json({ heroes, maps, gamemodes: modes, roles }[url.split("/").pop()]);
const day = (d) => Date.parse(`2026-12-${d}T00:00:00Z`);
const start = () => {
  const raw = migratedDb();
  raw.prepare("INSERT INTO users (id, email, display_name) VALUES ('admin', 'a@example.com', 'A')").run();
  const env = { DB: d1(raw) };
  const one = (sql, ...a) => raw.prepare(sql).get(...a);
  return {
    raw, env, one,
    sync: (d, source) => syncCatalog(env, { nowMs: day(d), fetchFn: fake(source) }),
    hero: (slug) => one("SELECT * FROM ow_heroes WHERE slug = ?", slug),
    map: (slug) => one("SELECT * FROM ow_maps WHERE slug = ?", slug),
    mode: (slug) => one("SELECT * FROM ow_game_modes WHERE slug = ?", slug),
    group: (slug) => one("SELECT id FROM entity_groups WHERE slug = ?", slug).id,
    now: (slug, kind) => one("SELECT g.slug FROM entity_group_members m JOIN entity_groups g ON g.id = m.group_id AND g.kind = ? WHERE m.entity_id = (SELECT id FROM ow_heroes WHERE slug = ?) AND m.valid_until IS NULL", kind, slug)?.slug,
  };
};

test("catalog sync adds what OverFast has, with everything it says", async () => {
  const s = start();
  const heroesBefore = s.one("SELECT count(*) AS n FROM ow_heroes").n;
  const r = await s.sync(26, {
    heroes: [...HEROES, { key: "newbie", name: "Newbie", role: "damage", subrole: "flanker" }],
    maps: [...MAPS, { key: "new-esc", name: "New Escort", gamemodes: ["escort"], uses: ["standard"] }],
  });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.heroesAdded, ["Newbie"]);
  assert.deepEqual([s.now("newbie", "role"), s.now("newbie", "subrole")], ["damage", "flanker"]);
  assert.equal(s.one("SELECT count(*) AS n FROM ow_heroes").n, heroesBefore + 1, "dmon matched d-mon");
  assert.equal(s.hero("d-mon").art_key, "dmon");
  assert.deepEqual([s.hero("ana").portrait_url, s.hero("ana").gamemodes], ["https://cdn.test/ana.png", '["quickplay","stadium"]']);
  assert.deepEqual(r.mapsAdded, ["Hanamura", "Hanaoka", "Gogadoro", "Powder Keg Mine", "Petra", "New Escort"], "workshop and practice range skipped");
  const busan = s.map("busan");
  assert.deepEqual([busan.uses, busan.location, busan.country_code, busan.screenshot_url], ['["standard","stadium"]', "South Korea", "KR", "https://cdn.test/busan.jpg"]);
  assert.equal(s.mode("assault").description, "Two points.");
  assert.equal(s.one("SELECT icon_url FROM ow_role_facts WHERE group_id = ?", s.group("tank")).icon_url, "https://cdn.test/tank.svg");
  const parts = (slug, kind) => s.one("SELECT count(*) AS n FROM ow_map_parts WHERE map_id = ? AND kind = ?", s.map(slug).id, kind).n;
  assert.equal(parts("new-esc", "stage"), 3);
  assert.equal(parts("gogadoro", "round"), 7, "a Stadium map gets its rounds");
  assert.equal(parts("busan", "round"), 7, "a map that had rounds gets no second set");
  assert.equal(s.one("SELECT count(*) AS n FROM ow_map_modes WHERE map_id = ?", s.map("petra").id).n, 2, "every mode of a map is kept");
  assert.deepEqual(s.raw.prepare("SELECT kind, entries, error FROM ow_catalog_sync ORDER BY kind").all().map((x) => ({ ...x })),
    [{ kind: "heroes", entries: 4, error: null }, { kind: "maps", entries: 9, error: null }, { kind: "roles", entries: 1, error: null }]);
  // The same answer again changes nothing.
  const again = await s.sync(27, {
    heroes: [...HEROES, { key: "newbie", name: "Newbie", role: "damage", subrole: "flanker" }],
    maps: [...MAPS, { key: "new-esc", name: "New Escort", gamemodes: ["escort"], uses: ["standard"] }],
  });
  assert.deepEqual([again.updated, again.heroesAdded, again.mapsAdded, again.modesAdded, again.rolesMoved, again.subrolesMoved], [[], [], [], [], [], []]);
});

test("uses decide what is playable: modes retire and pickers hide arcade-only maps", async () => {
  const s = start();
  await s.sync(26);
  assert.equal(s.mode("assault").retired, 1);
  assert.equal(s.mode("clash").retired, 1, "seeded as current, but OverFast only has arcade maps for it");
  assert.equal(s.mode("payload-race").retired, 0, "a Stadium mode is played now");
  assert.equal(s.mode("control").retired, 0);
  assert.equal(s.mode("stadium").retired, 0, "ours, and not in OverFast: left alone");
  const ref = await loadRef(s.env.DB, s.one("SELECT id FROM games WHERE slug = 'ow2'").id);
  const picker = String(mapPicker(ref, { name: "m" }));
  for (const name of ["Busan", "Gogadoro", "Powder Keg Mine", "Dorado"]) assert.match(picker, new RegExp(name));
  for (const name of ["Hanamura", "Hanaoka", "Petra"]) assert.doesNotMatch(picker, new RegExp(name));
  // OverFast lists it as Standard again: it comes back by itself.
  await s.sync(27, { maps: change(MAPS, { hanaoka: { uses: ["standard"] } }) });
  assert.equal(s.mode("clash").retired, 0);
});

test("OverFast's answer wins over ours, with role history kept", async () => {
  const s = start();
  assert.equal(s.hero("lucio").name, "Lucio");
  s.raw.prepare("UPDATE ow_maps SET mode_id = ? WHERE slug = 'busan'").run(s.mode("push").id);
  const r = await s.sync(26);
  assert.equal(s.hero("lucio").name, "Lúcio");
  assert.equal(s.one("SELECT name FROM entities WHERE id = ?", s.hero("lucio").id).name, "Lúcio");
  assert.equal(s.map("busan").mode_id, s.mode("control").id);
  assert.ok(r.updated.some((u) => u.startsWith("ow_heroes lucio: name")));
  const moved = await s.sync(27, { heroes: change(HEROES, { ana: { role: "damage", subrole: "brand-new" } }) });
  assert.deepEqual(moved.rolesMoved, ["Ana: support -> damage"]);
  assert.deepEqual([s.now("ana", "role"), s.now("ana", "subrole")], ["damage", "brand-new"]);
  const old = s.one("SELECT valid_until FROM entity_group_members WHERE entity_id = ? AND group_id = ?", s.hero("ana").id, s.group("support"));
  assert.equal(old.valid_until, "2026-12-27T00:00:00.000Z", "the old role ends, it isn't erased");
});

test("a field set by hand is left alone until it is handed back", async () => {
  const s = start();
  await s.sync(26);
  const edit = (page, form) => saveFacts(s.env.DB, EDITORS[page].defs, { userId: "admin", form: new URLSearchParams(form), env });
  const env = await factEnv(s.env.DB);
  const [ana, lucio] = [s.hero("ana").id, s.hero("lucio").id];
  assert.deepEqual(await edit("heroes", { [`role_id_${ana}`]: s.group("damage"), [`name_${ana}`]: "Ana", [`name_${lucio}`]: "Lucio" }), {});
  assert.deepEqual(await edit("maps", { [`mode_id_${s.map("busan").id}`]: s.mode("push").id }), {});
  assert.deepEqual(await edit("modes", { [`retired_${s.mode("clash").id}`]: "0", [`name_${s.mode("push").id}`]: "Push" }), {});
  assert.deepEqual(s.raw.prepare("SELECT table_name || '.' || field AS f FROM ow_fact_edits ORDER BY f").all().map((x) => x.f),
    ["ow_game_modes.retired", "ow_heroes.name", "ow_heroes.role_id", "ow_maps.mode_id"], "only what actually changed");
  const r = await s.sync(27);
  assert.deepEqual([r.updated, r.rolesMoved, r.subrolesMoved], [[], [], []]);
  assert.deepEqual([s.now("ana", "role"), s.hero("lucio").name, s.map("busan").mode_id, s.mode("clash").retired], ["damage", "Lucio", s.mode("push").id, 0]);
  assert.deepEqual(await edit("heroes", { [`rs_role_id_${ana}`]: "1", [`rs_name_${lucio}`]: "1" }), {});
  await s.sync(28);
  assert.deepEqual([s.now("ana", "role"), s.now("ana", "subrole"), s.hero("lucio").name], ["support", "tactician", "Lúcio"]);
});

test("a failing or thin source changes nothing and is reported", async () => {
  const s = start();
  await s.sync(26);
  const before = s.hero("ana");
  const r = await syncCatalog(s.env, { nowMs: day(27), fetchFn: async () => new Response("no", { status: 503 }) });
  assert.equal(r.errors.length, 3);
  assert.deepEqual({ ...s.one("SELECT entries, synced_at, error FROM ow_catalog_sync WHERE kind = 'heroes'") }, { entries: 3, synced_at: "2026-12-26T00:00:00.000Z", error: "/heroes: HTTP 503" });
  // Fields missing from an answer don't blank ours, and maps without uses don't change the queue.
  const thin = await s.sync(28, { heroes: HEROES.map(({ key, name, role, subrole }) => ({ key, name, role, subrole })), maps: MAPS.map(({ key, name, gamemodes }) => ({ key, name, gamemodes })) });
  assert.deepEqual(thin.updated, []);
  assert.deepEqual(s.hero("ana"), before);
});

test("a sub-role stays with one role, and a hero who has it under another still syncs", async () => {
  const s = start();
  const r = await s.sync(26, { heroes: [
    { key: "one", name: "One", role: "damage", subrole: "brand-new" },
    { key: "two", name: "Two", role: "support", subrole: "brand-new" },
    { key: "ana", name: "Ana", role: "support", subrole: "stalwart" },
  ] });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.heroesAdded, ["One", "Two"]);
  assert.deepEqual([s.now("one", "role"), s.now("one", "subrole")], ["damage", "brand-new"]);
  assert.deepEqual([s.now("two", "role"), s.now("two", "subrole")], ["support", undefined]);
  assert.equal(s.now("ana", "subrole"), "tactician", "a tank sub-role doesn't replace a support hero's own");
  assert.deepEqual(r.subrolesAdded, ["brand-new"]);
  const role = s.one("SELECT game_id, member_kind FROM entity_groups WHERE id = ?", s.group("damage"));
  assert.deepEqual({ ...s.one("SELECT game_id, member_kind, name FROM entity_groups WHERE slug = 'brand-new'") }, { ...role, name: "Brand New" }, "in its role's game");
  assert.deepEqual(r.needsAdmin, [
    "hero two: sub-role brand-new is not a support sub-role",
    "hero ana: sub-role stalwart is not a support sub-role",
  ]);
});

test("a new map whose parts need names is left for an admin, unless it isn't Standard", async () => {
  const s = start();
  const r = await s.sync(26, { maps: [
    { key: "new-control", name: "New Control", gamemodes: ["control"], uses: ["standard"] },
    { key: "new-flash", name: "New Flash", gamemodes: ["flashpoint"], uses: ["standard"] },
    { key: "new-stadium", name: "New Stadium", gamemodes: ["control"], uses: ["stadium"] },
  ] });
  assert.deepEqual(r.needsAdmin, [
    "map New Control: add its sub-maps on the maps editor",
    "map New Flash: add its points on the maps editor",
  ]);
});

test("a mode OverFast lists twice on a map is saved once", async () => {
  const s = start();
  const r = await s.sync(26, { maps: [{ key: "new-esc", name: "New Escort", gamemodes: ["escort", "escort"], uses: ["standard"] }] });
  assert.deepEqual(r.errors, []);
  assert.equal(s.one("SELECT count(*) AS n FROM ow_map_modes WHERE map_id = ?", s.map("new-esc").id).n, 1);
});
