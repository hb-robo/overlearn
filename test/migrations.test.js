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

// 0061 rebuilds goals and cues. Dropping a parent table cascades into its
// children, so the test seeds a row in every table that points at them and
// checks nothing is lost, whether the migration runs on its own or inside a
// transaction the way a migration runner would.
const CHILDREN = ["cue_grades", "cue_grade_gaps", "lessons", "cue_scope", "suggestions", "goal_checks", "goal_results"];

function seedBefore0061() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.filter((f) => f < "0061")) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const kiriko = heroId("Kiriko");
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U'), ('coach', 'c@example.com', 'C');
    INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct, status, queue_pos)
      VALUES ('any', 'u', '${ow}', 'all', NULL, 'Any', 80, 'active', NULL),
             ('any2', 'u', '${ow}', 'all', NULL, 'Any second', 80, 'queued', 1),
             ('k1', 'u', '${ow}', 'hero', '${kiriko}', 'Kiriko one', 80, 'active', 2),
             ('k2', 'u', '${ow}', 'hero', '${kiriko}', 'Kiriko two (coach)', 80, 'active', 3);
    UPDATE goals SET assigned_by = 'coach', origin = 'coach' WHERE id = 'k2';
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id)
      VALUES ('x', 'u', '${ow}', '2026-12-01T00:00:00Z', '${lijiang}', '${modeId("control")}');
    INSERT INTO match_heroes (id, match_id, hero_id, goal_id) VALUES ('mh', 'x', '${kiriko}', 'any');
    INSERT INTO goal_results (id, match_hero_id, goal_id, correct, total, note) VALUES ('gr', 'mh', 'any', 3, 4, 'n');
    INSERT INTO goal_checks (id, match_id, goal_id, correct, total) VALUES ('gc', 'x', 'any', 2, 2);
    INSERT INTO cues (id, user_id, game_id, if_text, then_text, state, due_at) VALUES ('c1', 'u', '${ow}', 'if', 'live', 'learning', '2026-12-05T00:00:00Z');
    INSERT INTO cues (id, user_id, game_id, if_text, then_text, state) VALUES ('c2', 'u', '${ow}', 'if', 'backlog', 'suggested');
    INSERT INTO cue_scope (cue_id, slot, ref_id, position) VALUES ('c1', 'me', '${kiriko}', 0), ('c1', 'enemy', '${heroId("Orisa")}', 0), ('c2', 'map', '${lijiang}', 0);
    INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES ('cg', 'c1', 'x', 'applied', '2026-12-01T01:00:00Z');
    INSERT INTO cue_grade_gaps (cue_id, match_id, old_status) VALUES ('c2', 'x', 'learning');
    INSERT INTO lessons (id, match_id, cue_id, kind, before_if) VALUES ('l1', 'x', 'c1', 'sharpen', 'old');
    INSERT INTO lessons (id, match_id, goal_id, kind) VALUES ('l2', 'x', 'k1', 'goal');
    INSERT INTO suggestions (id, game_id, from_id, to_id, goal_id, note) VALUES ('s1', '${ow}', 'u', 'coach', 'any2', 'a goal');
    INSERT INTO suggestions (id, game_id, from_id, to_id, cue_id) VALUES ('s2', '${ow}', 'u', 'coach', 'c2');
    INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct, status, queue_pos) VALUES ('s3', 'u', '${ow}', 'hero', '${heroId("Ana")}', 'Made by 0060', 80, 'active', NULL);
    INSERT INTO suggestions (id, game_id, from_id, to_id, goal_id) VALUES ('s3', '${ow}', 'u', 'coach', 's3');
  `);
  return db;
}

const snapshot = (db) => ({
  ...Object.fromEntries(CHILDREN.map((t) => [t, JSON.stringify(db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all())])),
  heroGoals: JSON.stringify(db.prepare("SELECT id, goal_id FROM match_heroes ORDER BY id").all()),
});

for (const wrapped of [false, true]) {
  test(`0061 keeps every row of every table that points at goals or cues (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const db = seedBefore0061();
    const before = snapshot(db);
    const cuesBefore = db.prepare("SELECT * FROM cues ORDER BY id").all().map((c) => ({ ...c }));
    const sql = readFileSync(new URL("0061_goal_cue_library.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    assert.deepEqual(snapshot(db), before, "children are intact");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '\\_stash\\_%' ESCAPE '\\'").get().n, 0, "the stash is gone");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    // Cues keep everything; only the state name changes.
    const cuesAfter = db.prepare("SELECT * FROM cues ORDER BY id").all().map((c) => ({ ...c }));
    assert.deepEqual(cuesAfter.map((c) => ({ ...c, state: c.state === "library" ? "suggested" : c.state })), cuesBefore);
    assert.deepEqual(cuesAfter.map((c) => c.state), ["learning", "library"]);
    // Two active goals in one scope: the coach's stays, the other queues at the back.
    const goals = Object.fromEntries(db.prepare("SELECT id, status, queue_pos FROM goals").all().map((g) => [g.id, `${g.status}:${g.queue_pos}`]));
    assert.deepEqual(goals, { any: "active:null", any2: "queued:1", k1: "queued:4", k2: "active:3", s3: "library:null" }, "a goal 0060 made for a suggestion goes to the library");
    // The new rules and the old triggers are in place.
    assert.throws(() => db.exec(`INSERT INTO goals (id, user_id, game_id, scope_kind, title, target_pct, status) VALUES ('dup', 'u', '${ow}', 'all', 'Dup', 80, 'active')`), /UNIQUE/);
    db.exec(`INSERT INTO goals (id, user_id, game_id, scope_kind, title, target_pct, status) VALUES ('lib', 'u', '${ow}', 'all', 'Library goal', 80, 'library')`);
    assert.throws(() => db.exec("UPDATE goals SET queue_pos = 9 WHERE id = 'lib'"), /CHECK/);
    assert.throws(() => db.exec("INSERT INTO cues (id, user_id, game_id, if_text, then_text, state) VALUES ('old', 'u', '" + ow + "', 'i', 't', 'suggested')"), /CHECK/);
    db.exec("INSERT INTO cues (id, user_id, game_id, if_text, then_text, state) VALUES ('new', 'u', '" + ow + "', 'i', 't', 'library')");
    addOtherGame(db);
    assert.throws(() => db.exec(`INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct) VALUES ('g', 'u', 'g2', 'hero', '${heroId("Ana")}', 'T', 80)`), /game of the goal/);
    // Deleting a user still cascades through the rebuilt tables.
    db.exec("DELETE FROM users WHERE id = 'u'");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goals").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cue_grades").get().n, 0);
  });
}

test("0062 drops the frozen columns and keeps every row; it stops if a hero row still has a part_id", () => {
  const build = () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0062")) db.exec(readFileSync(new URL(f, dir), "utf8"));
    db.exec(`
      INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
      INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id) VALUES ('x', 'u', '${ow}', '2026-12-01T00:00:00Z', '${lijiang}', '${modeId("control")}');
      INSERT INTO match_heroes (id, match_id, hero_id) VALUES ('mh', 'x', '${heroId("Kiriko")}');
      INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c', 'u', '${ow}', 'if', 'then');
      INSERT INTO cue_scope (cue_id, slot, ref_id) VALUES ('c', 'me', '${heroId("Kiriko")}');
      INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES ('cg', 'c', 'x', 'applied', '2026-12-01T01:00:00Z');
    `);
    return db;
  };
  const sql = readFileSync(new URL("0062_drop_frozen_columns.sql", dir), "utf8");
  const db = build();
  const counts = () => ["cues", "cue_scope", "cue_grades", "matches", "match_heroes"].map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n);
  const before = counts();
  db.exec(sql);
  assert.deepEqual(counts(), before);
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  for (const c of ["me_ref", "ally_ref", "enemy_ref", "map_ref", "map_id"]) assert.ok(!cols("cues").includes(c), `cues.${c} is gone`);
  assert.ok(!cols("match_heroes").includes("part_id"));
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  // The game checks on match_heroes still hold.
  addOtherGame(db);
  assert.throws(() => db.exec("INSERT INTO match_heroes (id, match_id, hero_id) VALUES ('bad', 'x', 'g2hero')"), /another game/);
  // A leftover part_id on a hero row would be lost, so the migration refuses.
  const dirty = build();
  dirty.exec(`UPDATE match_heroes SET part_id = (SELECT id FROM ow_map_parts WHERE map_id = '${lijiang}' LIMIT 1)`);
  assert.throws(() => dirty.exec(sql), /NOT NULL/);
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
