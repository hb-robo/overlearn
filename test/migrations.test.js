// Applies every migration to an in-memory SQLite database (D1 is SQLite), so a
// syntax or ordering mistake fails here instead of on `wrangler d1 migrations`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { gameId, heroId, mapId, modeId } from "../scripts/lib/ref.mjs";

const dir = new URL("../migrations/", import.meta.url);

test("migrations apply cleanly in order", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  assert.ok(files.length > 0);
  for (const f of files) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((r) => r.name);
  for (const t of ["users", "matches", "match_heroes", "goals", "cues", "cue_grades", "lessons", "checkins"]) {
    assert.ok(tables.includes(t), `missing table ${t}`);
  }
});

function migrated() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    db.exec(readFileSync(new URL(f, dir), "utf8"));
  }
  return db;
}

const ow = gameId();
const lijiang = mapId("Lijiang Tower");

// One OW user with a goal and a logged Kiriko game on Lijiang.
function withMatch() {
  const db = migrated();
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO goals (id, user_id, game_id, scope_kind, title, target_pct) VALUES ('goal', 'u', '${ow}', 'all', 'T', 80);
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id)
      VALUES ('x', 'u', '${ow}', '2026-12-01T00:00:00Z', '${lijiang}', '${modeId("control")}');
    INSERT INTO match_heroes (id, match_id, hero_id, goal_id) VALUES ('mh', 'x', '${heroId("Kiriko")}', 'goal');
  `);
  return db;
}

// A second game with one hero, map and part, to cross the wires with.
function addOtherGame(db) {
  db.exec(`
    INSERT INTO games (id, slug, name) VALUES ('g2', 'other', 'Other');
    INSERT INTO ow_game_modes (id, game_id, slug, name) VALUES ('g2mode', 'g2', 'standard', 'Standard');
    INSERT INTO ow_heroes (id, game_id, slug, name) VALUES ('g2hero', 'g2', 'h', 'H');
    INSERT INTO ow_maps (id, game_id, slug, name, mode_id) VALUES ('g2map', 'g2', 'm', 'M', 'g2mode');
    INSERT INTO ow_map_parts (id, map_id, slug, label) VALUES ('g2laning', 'g2map', 'laning', 'Laning');
  `);
}

test("goal_results rejects correct > total", () => {
  const db = withMatch();
  assert.throws(() =>
    db.exec("INSERT INTO goal_results (id, match_hero_id, goal_id, correct, total) VALUES ('r', 'mh', 'goal', 5, 3)"),
  );
});

test("rows can't point at another game's heroes, maps or parts", () => {
  const db = withMatch();
  addOtherGame(db);
  const cue = (cols, vals) =>
    db.exec(`INSERT INTO cues (id, user_id, game_id, if_text, then_text${cols}) VALUES ('c', 'u', '${ow}', 'if', 'then'${vals})`);
  cue("", "");
  assert.throws(() => db.exec("INSERT INTO cue_scope (cue_id, slot, ref_id, position) VALUES ('c', 'enemy', 'g2hero', 0)"), /game/);
  assert.throws(() => db.exec("INSERT INTO cue_scope (cue_id, slot, ref_id, position) VALUES ('c', 'map', 'g2map', 0)"), /game/);
  db.exec("DELETE FROM cues WHERE id = 'c'");
  assert.throws(() => cue(", part_id", ", 'g2laning'"), /another game/);
  assert.throws(() => db.exec("INSERT INTO match_others (id, match_id, side, hero_id) VALUES ('o', 'x', 'enemy', 'g2hero')"), /another game/);
  assert.throws(() => db.exec("UPDATE matches SET map_id = 'g2map' WHERE id = 'x'"), /another game/);
  assert.throws(() => db.exec("UPDATE match_heroes SET part_id = 'g2laning' WHERE id = 'mh'"), /not on the map/);
  assert.throws(() => db.exec(`INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct) VALUES ('g', 'u', 'g2', 'hero', '${heroId("Ana")}', 'T', 80)`), /game of the goal/);
  assert.throws(() => db.exec("UPDATE goals SET game_id = 'g2' WHERE id = 'goal'"), /cannot change/);
  // Same-game scopes still work, including "any" (all refs NULL).
  cue("", "");
  db.exec(`INSERT INTO cue_scope (cue_id, slot, ref_id, position) VALUES ('c', 'me', '${heroId("Kiriko")}', 0), ('c', 'enemy', '${heroId("Orisa")}', 0)`);
  db.exec(`INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c2', 'u', 'g2', 'if', 'then')`);
});

test("0024 renames Antarctic Peninsula's Labs and Sublevel and keeps links", () => {
  // A database that ran the old 0010 (Labs, Sublevel) before 0024.
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.filter((f) => f < "0024")) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const ap = mapId("Antarctic Peninsula");
  db.exec(`
    UPDATE map_parts SET slug = 'labs', label = 'Labs' WHERE slug = 'drilling-rig';
    UPDATE map_parts SET slug = 'sublevel', label = 'Sublevel' WHERE slug = 'anomaly';
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id)
      VALUES ('x', 'u', '${ow}', '2026-12-01T00:00:00Z', '${ap}', '${modeId("control")}');
    INSERT INTO match_heroes (id, match_id, hero_id) VALUES ('mh', 'x', '${heroId("Kiriko")}');
    INSERT INTO match_hero_parts (match_hero_id, part_id)
      SELECT 'mh', id FROM map_parts WHERE map_id = '${ap}' AND slug = 'labs';
    INSERT INTO cues (id, user_id, game_id, if_text, then_text, map_id, part_id)
      SELECT 'c', 'u', '${ow}', 'On Antarctic Peninsula (Sublevel)', 'T', '${ap}', id FROM map_parts WHERE map_id = '${ap}' AND slug = 'sublevel';
  `);
  for (const f of files.filter((f) => f >= "0024")) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const labels = db.prepare("SELECT label FROM map_parts WHERE map_id = ? AND slug NOT LIKE 'r_' ORDER BY ordinal").all(ap).map((r) => r.label);
  assert.deepEqual(labels, ["Icebreaker", "Drilling Rig", "Anomaly"]);
  const played = db.prepare("SELECT p.label FROM match_hero_parts hp JOIN map_parts p ON p.id = hp.part_id WHERE hp.match_hero_id = 'mh'").get();
  assert.equal(played.label, "Drilling Rig");
  const cue = db.prepare("SELECT c.if_text, p.label FROM cues c JOIN map_parts p ON p.id = c.part_id WHERE c.id = 'c'").get();
  assert.deepEqual({ ...cue }, { if_text: "On Antarctic Peninsula (Anomaly)", label: "Anomaly" });
});

test("0059 splits each cue's comma lists into cue_scope rows, in order", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.filter((f) => f < "0059")) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const [ana, kiri, orisa, busan, dorado] = [heroId("Ana"), heroId("Kiriko"), heroId("Orisa"), mapId("Busan"), mapId("Dorado")];
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO cues (id, user_id, game_id, if_text, then_text, me_ref, enemy_ref, map_id) VALUES ('one', 'u', '${ow}', 'if', 'then', '${ana}', '${orisa}', '${busan}');
    INSERT INTO cues (id, user_id, game_id, if_text, then_text, me_ref, map_ref) VALUES ('many', 'u', '${ow}', 'if', 'then', '${ana},${kiri}', '${busan},${dorado}');
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('any', 'u', '${ow}', 'if', 'then');
  `);
  db.exec(readFileSync(new URL("0059_cue_scope.sql", dir), "utf8"));
  const picks = (id) => db.prepare("SELECT slot, ref_id FROM cue_scope WHERE cue_id = ? ORDER BY slot, position").all(id).map((r) => `${r.slot}:${r.ref_id}`);
  assert.deepEqual(picks("one"), [`enemy:${orisa}`, `map:${busan}`, `me:${ana}`]);
  assert.deepEqual(picks("many"), [`map:${busan}`, `map:${dorado}`, `me:${ana}`, `me:${kiri}`]);
  assert.deepEqual(picks("any"), []);
  // Deleting a cue takes its scope with it.
  db.exec("DELETE FROM cues WHERE id = 'many'");
  assert.deepEqual(picks("many"), []);
});

test("0060 turns pending suggestions into the sender's own goals and cues and points at them", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.filter((f) => f < "0060")) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const [ana, orisa, busan] = [heroId("Ana"), heroId("Orisa"), mapId("Busan")];
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('from', 'f@example.com', 'F'), ('to', 't@example.com', 'T');
    INSERT INTO suggestions (id, game_id, from_id, to_id, kind, scope_kind, title, target_pct) VALUES ('sg', '${ow}', 'from', 'to', 'goal', 'all', 'Peel', 70);
    INSERT INTO suggestions (id, game_id, from_id, to_id, kind, scope_kind, title, target_pct) VALUES ('sg2', '${ow}', 'from', 'to', 'goal', 'all', 'Second', 70);
    INSERT INTO suggestions (id, game_id, from_id, to_id, kind, if_text, then_text, me_ref, enemy_ref, map_ref) VALUES ('sc', '${ow}', 'from', 'to', 'cue', 'if', 'then', '${ana}', '${orisa}', '${busan}');
    INSERT INTO suggestions (id, game_id, from_id, to_id, kind, scope_kind, title, status) VALUES ('old', '${ow}', 'from', 'to', 'goal', 'all', 'Done', 'accepted');
  `);
  db.exec(readFileSync(new URL("0060_suggestions_point_at_items.sql", dir), "utf8"));
  const rows = db.prepare("SELECT id, goal_id, cue_id, status FROM suggestions ORDER BY id").all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [
    { id: "old", goal_id: null, cue_id: null, status: "accepted" },
    { id: "sc", goal_id: null, cue_id: "sc", status: "pending" },
    { id: "sg", goal_id: "sg", cue_id: null, status: "pending" },
    { id: "sg2", goal_id: "sg2", cue_id: null, status: "pending" },
  ]);
  assert.equal(db.prepare("SELECT status FROM goals WHERE id = 'sg2'").get().status, "queued", "one active goal per scope");
  assert.deepEqual({ ...db.prepare("SELECT user_id, title, target_pct, status FROM goals WHERE id = 'sg'").get() }, { user_id: "from", title: "Peel", target_pct: 70, status: "active" }, "a free scope makes it active");
  assert.deepEqual({ ...db.prepare("SELECT user_id, state FROM cues WHERE id = 'sc'").get() }, { user_id: "from", state: "suggested" });
  assert.deepEqual(db.prepare("SELECT slot, ref_id FROM cue_scope WHERE cue_id = 'sc' ORDER BY slot").all().map((r) => `${r.slot}:${r.ref_id}`), [`enemy:${orisa}`, `map:${busan}`, `me:${ana}`]);
  // A pending suggestion must point at exactly one thing; deleting the item removes it.
  assert.throws(() => db.exec("INSERT INTO suggestions (id, game_id, from_id, to_id) VALUES ('bad', '" + ow + "', 'from', 'to')"));
  db.exec("DELETE FROM goals WHERE id = 'sg'");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM suggestions WHERE id = 'sg'").get().n, 0);
});

test("every hero has a role and sub-role; the hero_groups views derive role and sub-role groups from them", () => {
  const db = migrated();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM heroes WHERE id NOT IN (SELECT hero_id FROM ow_hero_current_roles WHERE subrole_id IS NOT NULL)").get().n, 0);
  // Nothing about roles is stored in the custom tables.
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM custom_hero_groups WHERE kind NOT IN ('curated', 'custom')").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM custom_hero_group_members WHERE group_id IN (SELECT id FROM ow_roles UNION SELECT id FROM ow_subroles)").get().n, 0);
  // The views show them anyway, as groups of kind role and subrole.
  const kinds = Object.fromEntries(db.prepare("SELECT kind, COUNT(*) AS n FROM hero_groups GROUP BY kind").all().map((r) => [r.kind, r.n]));
  assert.equal(kinds.role, 3);
  assert.equal(kinds.subrole, 10);
  const inRole = db.prepare("SELECT COUNT(*) AS n FROM hero_group_members WHERE group_id IN (SELECT id FROM ow_roles) AND valid_until IS NULL").get().n;
  assert.equal(inRole, db.prepare("SELECT COUNT(*) AS n FROM heroes").get().n);
});

test("moving a hero to another role ends the old membership and starts the new one", () => {
  const db = migrated();
  const ana = heroId("Ana");
  const support = db.prepare("SELECT role_id AS id FROM ow_hero_roles WHERE hero_id = ?").get(ana).id;
  const damage = db.prepare("SELECT id FROM ow_roles WHERE slug = 'damage'").get().id;
  const flanker = db.prepare("SELECT id FROM ow_subroles WHERE slug = 'flanker'").get().id;
  db.prepare("INSERT INTO ow_hero_roles (hero_id, role_id, subrole_id, valid_from) VALUES (?, ?, ?, '2030-01-01T00:00:00Z')").run(ana, damage, flanker);
  const rows = db.prepare("SELECT group_id, valid_from, valid_until FROM hero_group_members WHERE hero_id = ? AND group_id IN (?, ?) ORDER BY valid_from").all(ana, support, damage);
  assert.deepEqual(rows.map((r) => [r.group_id, r.valid_until]), [[support, "2030-01-01T00:00:00Z"], [damage, null]]);
});

test("a sub-role must belong to the hero's role", () => {
  const db = migrated();
  const hero = heroId("Ana");
  const damage = db.prepare("SELECT id FROM ow_roles WHERE slug = 'damage'").get().id;
  const medic = db.prepare("SELECT id FROM ow_subroles WHERE slug = 'medic'").get().id;
  assert.throws(() => db.prepare("INSERT INTO ow_hero_roles (hero_id, role_id, subrole_id, valid_from) VALUES (?, ?, ?, '2030-01-01T00:00:00Z')").run(hero, damage, medic), /sub-role must belong/);
});
