// Applies every migration to an in-memory SQLite database (D1 is SQLite), so a
// syntax or ordering mistake fails here instead of on `wrangler d1 migrations`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { applyMigrations } from "./helpers/d1.js";

// One transaction per file, as D1 applies them (defer_foreign_keys only holds inside one).
function applyFile(db, sql) {
  db.exec("BEGIN");
  db.exec(sql);
  db.exec("COMMIT");
}
import { formatId, gameId, heroId, mapId, modeId, roleGroupId } from "../scripts/lib/ref.mjs";

const dir = new URL("../migrations/", import.meta.url);

test("migrations apply cleanly in order", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  assert.ok(files.length > 0);
  applyMigrations(db);
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((r) => r.name);
  for (const t of ["users", "matches", "match_picks", "goals", "cues", "cue_grades", "cue_revisions", "checkins"]) {
    assert.ok(tables.includes(t), `missing table ${t}`);
  }
});

function migrated() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  applyMigrations(db);
  return db;
}

const ow = gameId();
const lijiang = mapId("Lijiang Tower");

// One OW user with a goal and a logged Kiriko game on Lijiang.
function withMatch() {
  const db = migrated();
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('goal', 'u', '${ow}', 'T', 80);
    INSERT INTO matches (id, user_id, game_id, played_at) VALUES ('x', 'u', '${ow}', '2026-12-01T00:00:00Z');
    INSERT INTO ow_matches (match_id, mode_id) VALUES ('x', '${modeId("control")}');
    INSERT INTO match_picks (id, match_id, slot, entity_id) VALUES ('map-x', 'x', 'map', '${lijiang}');
    INSERT INTO match_picks (id, match_id, slot, entity_id, goal_id) VALUES ('mh', 'x', 'me', '${heroId("Kiriko")}', 'goal');
  `);
  return db;
}

// A second game with one hero, map and part, to cross the wires with. Once the
// ow_* tables lost game_id (0084) another game's rows can only be entities.
function addOtherGame(db) {
  if (!db.prepare("PRAGMA table_info(ow_heroes)").all().some((c) => c.name === "game_id")) {
    db.exec(`
      INSERT INTO games (id, slug, name) VALUES ('g2', 'other', 'Other');
      INSERT INTO game_slots (game_id, slot, is_focus_subject) VALUES ('g2', 'me', 1), ('g2', 'map', 0);
      INSERT INTO game_slot_kinds (game_id, slot, kind) VALUES ('g2', 'me', 'hero'), ('g2', 'map', 'map');
      INSERT INTO entities (id, game_id, kind, slug, name) VALUES ('g2hero', 'g2', 'hero', 'h', 'H'), ('g2map', 'g2', 'map', 'm', 'M'), ('g2laning', 'g2', 'part', 'm/laning', 'Laning');
      INSERT INTO entity_parent (entity_id, parent_id) VALUES ('g2laning', 'g2map');
    `);
    return;
  }
  db.exec(`
    INSERT INTO games (id, slug, name) VALUES ('g2', 'other', 'Other');
    INSERT INTO ow_game_modes (id, game_id, slug, name) VALUES ('g2mode', 'g2', 'standard', 'Standard');
    INSERT INTO ow_heroes (id, game_id, slug, name) VALUES ('g2hero', 'g2', 'h', 'H');
    INSERT INTO ow_maps (id, game_id, slug, name, mode_id) VALUES ('g2map', 'g2', 'm', 'M', 'g2mode');
    INSERT INTO ow_map_parts (id, map_id, slug, label) VALUES ('g2laning', 'g2map', 'laning', 'Laning');
  `);
}

test("goal_counts rejects correct > total", () => {
  const db = withMatch();
  assert.throws(() =>
    db.exec("INSERT INTO goal_counts (id, match_id, pick_id, goal_id, kind, correct, total) VALUES ('r', 'x', 'mh', 'goal', 'focus', 5, 3)"),
  );
});

test("rows can't point at another game's heroes, maps or parts", () => {
  const db = withMatch();
  addOtherGame(db);
  const cue = (cols, vals) =>
    db.exec(`INSERT INTO cues (id, user_id, game_id, if_text, then_text${cols}) VALUES ('c', 'u', '${ow}', 'if', 'then'${vals})`);
  cue("", "");
  assert.throws(() => db.exec("INSERT INTO item_scope (cue_id, slot, entity_id, position) VALUES ('c', 'enemy', 'g2hero', 0)"), /game/);
  assert.throws(() => db.exec("INSERT INTO item_scope (cue_id, slot, entity_id, position) VALUES ('c', 'map', 'g2map', 0)"), /game/);
  db.exec("DELETE FROM cues WHERE id = 'c'");
  assert.throws(() => db.exec("INSERT INTO item_scope (cue_id, slot, entity_id, position) VALUES ('c', 'part', 'g2laning', 0)"), /game/);
  assert.throws(() => db.exec("INSERT INTO match_picks (id, match_id, slot, entity_id) VALUES ('o', 'x', 'enemy', 'g2hero')"), /another game/);
  assert.throws(() => db.exec("UPDATE match_picks SET entity_id = 'g2map' WHERE id = 'map-x'"), /another game/);
  assert.throws(() => db.exec("INSERT INTO item_scope (goal_id, slot, entity_id, position) VALUES ('goal', 'me', 'g2hero', 0)"), /game/);
  assert.throws(() => db.exec("UPDATE goals SET game_id = 'g2' WHERE id = 'goal'"), /cannot change/);
  // Same-game scopes still work, including "any" (no rows).
  cue("", "");
  db.exec(`INSERT INTO item_scope (cue_id, slot, entity_id, position) VALUES ('c', 'me', '${heroId("Kiriko")}', 0), ('c', 'enemy', '${heroId("Orisa")}', 0)`);
  db.exec(`INSERT INTO item_scope (goal_id, slot, entity_id, position) VALUES ('goal', 'me', '${heroId("Kiriko")}', 0)`);
  db.exec(`INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c2', 'u', 'g2', 'if', 'then')`);
});

test("0024 renames Antarctic Peninsula's Labs and Sublevel and keeps links", () => {
  // A database that ran the old 0010 (Labs, Sublevel) before 0024.
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  applyMigrations(db, (f) => f < "0024");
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
  for (const f of files.filter((f) => f >= "0024")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const labels = db.prepare("SELECT label FROM ow_map_parts WHERE map_id = ? AND slug NOT LIKE 'r_' ORDER BY ordinal").all(ap).map((r) => r.label);
  assert.deepEqual(labels, ["Icebreaker", "Drilling Rig", "Anomaly"]);
  const played = db.prepare("SELECT p.label FROM ow_pick_parts hp JOIN ow_map_parts p ON p.id = hp.part_id WHERE hp.pick_id = 'mh'").get();
  assert.equal(played.label, "Drilling Rig");
  const cue = db.prepare("SELECT c.if_text, p.label FROM cues c JOIN item_scope s ON s.cue_id = c.id AND s.slot = 'part' JOIN ow_map_parts p ON p.id = s.ref_id WHERE c.id = 'c'").get();
  assert.deepEqual({ ...cue }, { if_text: "On Antarctic Peninsula (Anomaly)", label: "Anomaly" });
});

test("0059 splits each cue's comma lists into cue_scope rows, in order", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.filter((f) => f < "0059")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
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
  for (const f of files.filter((f) => f < "0060")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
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
  for (const f of files.filter((f) => f < "0061")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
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
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0062")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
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

// 0063 replaces five provenance columns on goals and cues with one
// item_provenance row, makes credits unlisted sources, and drops the columns.
function seedBefore0063() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0063")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const kiriko = heroId("Kiriko");
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U'), ('coach', 'c@example.com', 'C'), ('other', 'o@example.com', 'O');
    INSERT INTO sources (id, user_id, game_id, title, url, created_at, updated_at) VALUES ('s1', 'other', '${ow}', 'A guide', 'https://example.com/g', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
    INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct, status, queue_pos, assigned_by, origin, suggested_by, source_id, credit_text, credit_url) VALUES
      ('g_coach', 'u', '${ow}', 'all', NULL, 'Coach', 80, 'active', NULL, 'coach', 'coach', NULL, NULL, NULL, NULL),
      ('g_coach_credit', 'u', '${ow}', 'all', NULL, 'Coach + credit', 80, 'queued', 1, 'coach', 'coach', NULL, NULL, 'Tale review', 'https://example.com/t'),
      ('g_src', 'u', '${ow}', 'all', NULL, 'Source + credit', 80, 'queued', 2, NULL, NULL, NULL, 's1', 'ignored', NULL),
      ('g_credit1', 'u', '${ow}', 'all', NULL, 'Credit one', 80, 'queued', 3, NULL, NULL, NULL, NULL, '  Tale review ', 'https://example.com/t'),
      ('g_credit2', 'u', '${ow}', 'all', NULL, 'Credit two', 80, 'queued', 4, NULL, NULL, NULL, NULL, 'Tale review', 'https://example.com/t'),
      ('g_player', 'u', '${ow}', 'all', NULL, 'Player', 80, 'queued', 5, NULL, NULL, 'other', NULL, NULL, NULL),
      ('g_starter', 'u', '${ow}', 'all', NULL, 'Starter', 80, 'queued', 6, NULL, 'starter', NULL, NULL, NULL, NULL),
      ('g_plain', 'u', '${ow}', 'all', NULL, 'Plain', 80, 'queued', 7, NULL, NULL, NULL, NULL, NULL, NULL),
      ('g_copy', 'coach', '${ow}', 'all', NULL, 'Copy of a source goal', 80, 'active', NULL, NULL, NULL, NULL, 's1', NULL, NULL);
    INSERT INTO cues (id, user_id, author_id, game_id, if_text, then_text, origin, suggested_by, source_id, credit_text, credit_url) VALUES
      ('c_coach', 'u', 'coach', '${ow}', 'if', 'coach cue', 'coach', NULL, NULL, NULL, NULL),
      ('c_player', 'u', 'u', '${ow}', 'if', 'player cue', NULL, 'other', NULL, NULL, NULL),
      ('c_credit', 'u', 'u', '${ow}', 'if', 'credit cue', NULL, NULL, NULL, 'Tale review', 'https://example.com/t'),
      ('c_credit2', 'u', 'u', '${ow}', 'if', 'credit cue 2', NULL, NULL, NULL, 'Another', NULL),
      ('c_plain', 'u', 'u', '${ow}', 'if', 'plain cue', NULL, NULL, NULL, NULL, NULL);
    INSERT INTO cue_scope (cue_id, slot, ref_id, position) VALUES ('c_plain', 'me', '${kiriko}', 0);
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id) VALUES ('x', 'u', '${ow}', '2026-12-01T00:00:00Z', '${lijiang}', '${modeId("control")}');
    INSERT INTO match_heroes (id, match_id, hero_id, goal_id) VALUES ('mh', 'x', '${kiriko}', 'g_plain');
    INSERT INTO goal_results (id, match_hero_id, goal_id, correct, total) VALUES ('gr', 'mh', 'g_plain', 3, 4);
    INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES ('cg', 'c_plain', 'x', 'applied', '2026-12-01T01:00:00Z');
    INSERT INTO suggestions (id, game_id, from_id, to_id, goal_id) VALUES ('sg', '${ow}', 'u', 'coach', 'g_plain');
  `);
  return db;
}

for (const wrapped of [false, true]) {
  test(`0063 moves provenance into item_provenance and loses nothing (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const db = seedBefore0063();
    const kids = () => JSON.stringify(["goal_results", "cue_grades", "cue_scope", "suggestions", "match_heroes"].map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()));
    const before = kids();
    const sql = readFileSync(new URL("0063_item_provenance.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    assert.equal(kids(), before, "rows that point at goals and cues are intact");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    const tag = (col, id) => {
      const r = db.prepare(`SELECT p.kind, p.from_user_id AS "from", s.title, s.url, s.listed, s.user_id AS owner FROM item_provenance p LEFT JOIN sources s ON s.id = p.source_id WHERE p.${col} = ?`).get(id);
      return r && { ...r };
    };
    // A source with a page wins over a credit typed beside it.
    assert.deepEqual(tag("goal_id", "g_coach"), { kind: "coach", from: "coach", title: null, url: null, listed: null, owner: null });
    // Delivery decides the kind; a source or credit rides along on any kind.
    assert.deepEqual(tag("goal_id", "g_coach_credit"), { kind: "coach", from: "coach", title: "Tale review", url: "https://example.com/t", listed: 0, owner: "u" });
    assert.deepEqual(tag("goal_id", "g_src"), { kind: "source", from: null, title: "A guide", url: "https://example.com/g", listed: 1, owner: "other" });
    assert.deepEqual(tag("goal_id", "g_copy").title, "A guide", "a copy keeps pointing at the source");
    // Credits become sources with no page, one per person and credit.
    const one = tag("goal_id", "g_credit1");
    assert.deepEqual(one, { kind: "source", from: null, title: "Tale review", url: "https://example.com/t", listed: 0, owner: "u" });
    assert.deepEqual(tag("goal_id", "g_credit2"), one);
    assert.deepEqual(tag("cue_id", "c_credit"), one);
    assert.deepEqual(tag("cue_id", "c_credit2"), { kind: "source", from: null, title: "Another", url: null, listed: 0, owner: "u" });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sources WHERE listed = 0").get().n, 2, "one credit per person, game and words, shared by goals and cues");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM source_events").get().n, 0, "nothing in any feed");
    assert.deepEqual([tag("goal_id", "g_player").kind, tag("goal_id", "g_player").from], ["player", "other"]);
    assert.equal(tag("goal_id", "g_starter").kind, "starter");
    assert.deepEqual([tag("cue_id", "c_coach").kind, tag("cue_id", "c_coach").from], ["coach", "coach"]);
    assert.deepEqual([tag("cue_id", "c_player").kind, tag("cue_id", "c_player").from], ["player", "other"]);
    assert.equal(tag("goal_id", "g_plain"), undefined, "self-made items have no row");
    assert.equal(tag("cue_id", "c_plain"), undefined);
    // Authors: who wrote it, not who gave it.
    const authors = (t) => Object.fromEntries(db.prepare(`SELECT id, author_id FROM ${t}`).all().map((r) => [r.id, r.author_id]));
    assert.deepEqual(authors("goals"), { g_coach: "coach", g_coach_credit: "coach", g_src: "u", g_credit1: "u", g_credit2: "u", g_player: "other", g_starter: "u", g_plain: "u", g_copy: "coach" });
    assert.deepEqual(authors("cues"), { c_coach: "coach", c_player: "other", c_credit: "u", c_credit2: "u", c_plain: "u" });
    // The old columns are frozen, not dropped: nothing is lost, including the
    // second tag on a coach goal that also had a credit.
    assert.deepEqual({ ...db.prepare("SELECT assigned_by, origin, credit_text FROM goals WHERE id = 'g_coach_credit'").get() }, { assigned_by: "coach", origin: "coach", credit_text: "Tale review" });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM goals").get().n, 9);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cues").get().n, 5);
    // The rules: at most one row per item, one of goal or cue, source only for kind source.
    assert.throws(() => db.exec("INSERT INTO item_provenance (goal_id, kind) VALUES ('g_coach', 'starter')"), /UNIQUE/);
    assert.throws(() => db.exec("INSERT INTO item_provenance (goal_id, cue_id, kind) VALUES ('g_plain', 'c_plain', 'starter')"), /CHECK/);
    assert.throws(() => db.exec("INSERT INTO item_provenance (goal_id, kind) VALUES ('g_plain', 'source')"), /CHECK/);
    db.exec("INSERT INTO item_provenance (goal_id, kind, source_id) VALUES ('g_plain', 'starter', 's1')");
    db.exec("DELETE FROM item_provenance WHERE goal_id = 'g_plain'");
    assert.throws(() => db.exec("INSERT INTO item_provenance (goal_id, kind, from_user_id) VALUES ('g_plain', 'starter', 'coach')"), /CHECK/);
    // Deleting an item or a user removes its row.
    db.exec("DELETE FROM users WHERE id = 'u'");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_provenance WHERE goal_id IN ('g_coach', 'g_credit1')").get().n, 0);
  });
}

// 0064 drops the columns 0063 froze. Run on top of a seeded 0063 database
// the way production will see it.
for (const wrapped of [false, true]) {
  test(`0064 drops the old provenance columns and keeps every row (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const db = seedBefore0063();
    db.exec(readFileSync(new URL("0063_item_provenance.sql", dir), "utf8"));
    const rows = (t) => JSON.stringify(db.prepare(`SELECT id, user_id, title FROM ${t} ORDER BY id`).all().map((r) => ({ ...r })));
    const goalsBefore = rows("goals");
    const kids = () => JSON.stringify(["goal_results", "cue_grades", "cue_scope", "suggestions", "match_heroes", "item_provenance"].map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()));
    const before = kids();
    const sql = readFileSync(new URL("0064_drop_old_provenance.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    assert.equal(rows("goals"), goalsBefore);
    assert.equal(kids(), before, "children and provenance rows are intact");
    const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
    for (const c of ["assigned_by", "suggested_by", "origin", "credit_text", "credit_url", "source_id"]) assert.ok(!cols("goals").includes(c), `goals.${c}`);
    for (const c of ["suggested_by", "origin", "credit_text", "credit_url", "source_id"]) assert.ok(!cols("cues").includes(c), `cues.${c}`);
    assert.ok(cols("goals").includes("author_id") && cols("cues").includes("author_id") && cols("goals").includes("source"), "the author and the import marker stay");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    // The game checks on goals still hold, and deleting a goal removes its provenance.
    addOtherGame(db);
    assert.throws(() => db.exec(`INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct) VALUES ('g', 'u', 'g2', 'hero', '${heroId("Ana")}', 'T', 80)`), /game of the goal/);
    db.exec("DELETE FROM goals WHERE id = 'g_coach'");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_provenance WHERE goal_id = 'g_coach'").get().n, 0);
  });
}

test("0065 moves settings and one-time flags out of users and gives every user a settings row", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0065")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  db.exec(`
    INSERT INTO users (id, email, display_name, track_results, track_checkins, cue_grading, notify_email, suggest_from, queue_break_reviews, queue_break_tilt, log_hints_left, start_seen_at, results_asked_at, first_loop_at, private_notice_dismissed_at)
      VALUES ('a', 'a@e.com', 'A', 1, 0, 'log', 0, 'nobody', 12, 0, 1, '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', NULL, '2026-12-03T00:00:00Z'),
             ('b', 'b@e.com', 'B', 0, 1, 'both', 1, 'following', 5, 1, 3, NULL, NULL, NULL, NULL);
  `);
  db.exec(readFileSync(new URL("0065_user_settings_flags.sql", dir), "utf8"));
  const settings = (id) => ({ ...db.prepare("SELECT track_results, track_checkins, cue_grading, notify_email, suggest_from, queue_break_reviews, queue_break_tilt, log_hints_left FROM user_settings WHERE user_id = ?").get(id) });
  assert.deepEqual(settings("a"), { track_results: 1, track_checkins: 0, cue_grading: "log", notify_email: 0, suggest_from: "nobody", queue_break_reviews: 12, queue_break_tilt: 0, log_hints_left: 1 });
  assert.deepEqual(settings("b"), { track_results: 0, track_checkins: 1, cue_grading: "both", notify_email: 1, suggest_from: "following", queue_break_reviews: 5, queue_break_tilt: 1, log_hints_left: 3 });
  const flags = (id) => db.prepare("SELECT key, at FROM user_flags WHERE user_id = ? ORDER BY key").all(id).map((r) => `${r.key}@${r.at.slice(0, 10)}`);
  assert.deepEqual(flags("a"), ["private_notice_dismissed@2026-12-03", "results_asked@2026-12-02", "start_seen@2026-12-01"]);
  assert.deepEqual(flags("b"), []);
  // A user made later gets a row with the defaults from the trigger.
  db.exec("INSERT INTO users (id, email, display_name) VALUES ('c', 'c@e.com', 'C')");
  assert.equal(settings("c").queue_break_reviews, 5);
  assert.throws(() => db.exec("UPDATE user_settings SET cue_grading = 'nope' WHERE user_id = 'c'"), /CHECK/);
  assert.throws(() => db.exec("INSERT INTO user_flags (user_id, key, at) VALUES ('c', 'whatever', 'x')"), /CHECK/);
  // Deleting the user removes both.
  db.exec("DELETE FROM users WHERE id = 'a'");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM user_settings WHERE user_id = 'a'").get().n + db.prepare("SELECT COUNT(*) AS n FROM user_flags WHERE user_id = 'a'").get().n, 0);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

// 0066 rebuilds users. Dropping it cascades into every table that points at it
// and on down the chain, so the migration stashes them all. The test seeds a row
// in many of them, compares every table before and after, and fails if a table
// that can be reached from users is missing from the migration's stash list.
function seedBefore0066() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0066")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const kiriko = heroId("Kiriko");
  db.exec(`
    INSERT INTO users (id, email, display_name, username, password_hash, is_admin, tz, banner_goal, twitch, profile_public, setup_at)
      VALUES ('u', 'u@example.com', 'U', 'uu', NULL, 1, 'America/Chicago', 'b', 't', 0, '2026-12-01T00:00:00Z'),
             ('pw', 'pwid@no-email.invalid', 'PW', 'pwuser', 'hash', 0, 'UTC', NULL, NULL, 1, NULL),
             ('coach', 'c@example.com', 'C', NULL, NULL, 0, 'UTC', NULL, NULL, 1, NULL);
    UPDATE user_settings SET track_results = 1, notify_email = 0, queue_break_reviews = 9 WHERE user_id = 'pw';
    INSERT INTO user_flags (user_id, key, at) VALUES ('u', 'first_loop', '2026-12-02T00:00:00Z');
    INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES ('se', 'u', 'h', '2027-01-01T00:00:00Z');
    INSERT INTO follows (follower_id, followee_id) VALUES ('u', 'coach'), ('coach', 'u');
    INSERT INTO notifications (id, user_id, kind, actor_id) VALUES ('n', 'u', 'assigned', 'coach');
    INSERT INTO user_badges (user_id, badge, granted_by) VALUES ('u', 'pilot', 'coach');
    INSERT INTO suggestion_mutes (user_id, muted_id) VALUES ('u', 'coach');
    INSERT INTO coach_profiles (id, user_id) VALUES ('cp', 'coach');
    INSERT INTO coach_students (id, coach_id, student_id, game_id, status) VALUES ('cs', 'coach', 'u', '${ow}', 'active');
    INSERT INTO game_accounts (id, user_id, game_id, handle) VALUES ('ga', 'u', '${ow}', 'Name#1234');
    INSERT INTO rank_snapshots (id, user_id, game_id, rank_tier, source, taken_at) VALUES ('rs', 'u', '${ow}', 'gold', 'manual', '2026-12-01T00:00:00Z');
    INSERT INTO custom_hero_groups (id, owner_id, game_id, kind, name) VALUES ('chg', 'u', '${ow}', 'custom', 'Mine');
    INSERT INTO sources (id, user_id, game_id, title, url, created_at, updated_at) VALUES ('s1', 'u', '${ow}', 'A guide', 'https://example.com/g', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
    INSERT INTO source_notes (id, source_id, body, created_at) VALUES ('sn', 's1', 'note', '2026-12-01T00:00:00Z');
    INSERT INTO goals (id, user_id, author_id, game_id, scope_kind, scope_ref, title, target_pct, status, queue_pos)
      VALUES ('g1', 'u', 'coach', '${ow}', 'all', NULL, 'Coach goal', 80, 'active', NULL), ('g2', 'pw', 'pw', '${ow}', 'all', NULL, 'Mine', 80, 'active', NULL);
    INSERT INTO cues (id, user_id, author_id, game_id, if_text, then_text) VALUES ('c1', 'u', 'coach', '${ow}', 'if', 'then');
    INSERT INTO cue_scope (cue_id, slot, ref_id, position) VALUES ('c1', 'me', '${kiriko}', 0);
    INSERT INTO item_provenance (goal_id, kind, from_user_id) VALUES ('g1', 'coach', 'coach');
    INSERT INTO item_provenance (cue_id, kind, from_user_id, source_id) VALUES ('c1', 'source', NULL, 's1');
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id) VALUES ('x', 'u', '${ow}', '2026-12-01T00:00:00Z', '${lijiang}', '${modeId("control")}');
    INSERT INTO match_heroes (id, match_id, hero_id, goal_id) VALUES ('mh', 'x', '${kiriko}', 'g1');
    INSERT INTO goal_results (id, match_hero_id, goal_id, correct, total) VALUES ('gr', 'mh', 'g1', 3, 4);
    INSERT INTO goal_checks (id, match_id, goal_id, correct, total) VALUES ('gc', 'x', 'g1', 2, 2);
    INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES ('cg', 'c1', 'x', 'applied', '2026-12-01T01:00:00Z');
    INSERT INTO lessons (id, match_id, goal_id, kind) VALUES ('l', 'x', 'g1', 'goal');
    INSERT INTO suggestions (id, game_id, from_id, to_id, goal_id) VALUES ('sg', '${ow}', 'u', 'coach', 'g1');
    INSERT INTO checkins (id, user_id, match_id, game_id, phase, valence, arousal) VALUES ('ck', 'u', 'x', '${ow}', 'now', 1, 1);
  `);
  return db;
}

const tablesOf = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name").all().map((r) => r.name);
const dumpAll = (db, skip) => Object.fromEntries(tablesOf(db).filter((t) => !skip.includes(t)).map((t) => [t, JSON.stringify(db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all())]));

// Tables a delete of a user reaches: CASCADE or SET NULL, then on down.
function reachedFromUsers(db) {
  const tables = tablesOf(db);
  const reached = new Set();
  const queue = ["users"];
  while (queue.length) {
    const parent = queue.pop();
    for (const t of tables) {
      const hit = db.prepare(`PRAGMA foreign_key_list(${t})`).all().some((f) => f.table === parent && ["CASCADE", "SET NULL"].includes(f.on_delete));
      if (hit && !reached.has(t)) {
        reached.add(t);
        queue.push(t);
      }
    }
  }
  return [...reached].sort();
}

for (const wrapped of [false, true]) {
  test(`0066 rebuilds users, loses no row anywhere, and turns placeholder emails into NULL (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const db = seedBefore0066();
    const before = dumpAll(db, ["users"]);
    const userCols = (u) => ({ id: u.id, display_name: u.display_name, tz: u.tz, username: u.username, banner_goal: u.banner_goal, twitch: u.twitch, is_admin: u.is_admin, setup_at: u.setup_at, profile_public: u.profile_public, password_hash: u.password_hash });
    const usersBefore = db.prepare("SELECT * FROM users ORDER BY id").all().map(userCols);
    const sql = readFileSync(new URL("0066_rebuild_users.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    assert.deepEqual(dumpAll(db, ["users"]), before, "every other table is intact");
    assert.deepEqual(db.prepare("SELECT * FROM users ORDER BY id").all().map(userCols), usersBefore, "identity columns are intact");
    assert.deepEqual(db.prepare("SELECT id, email FROM users ORDER BY id").all().map((u) => ({ ...u })), [
      { id: "coach", email: "c@example.com" },
      { id: "pw", email: null },
      { id: "u", email: "u@example.com" },
    ]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '\\_stash\\_%' ESCAPE '\\'").get().n, 0, "the stash is gone");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    const cols = db.prepare("SELECT name FROM pragma_table_info('users')").all().map((c) => c.name);
    assert.deepEqual(cols, ["id", "email", "display_name", "tz", "username", "banner_goal", "twitch", "is_admin", "setup_at", "profile_public", "password_hash", "created_at", "updated_at"]);
    // Email is optional but still unique when present; the handle index is back.
    db.exec("INSERT INTO users (id, display_name) VALUES ('n1', 'N1'), ('n2', 'N2')");
    assert.throws(() => db.exec("INSERT INTO users (id, email, display_name) VALUES ('dup', 'u@example.com', 'D')"), /UNIQUE/);
    assert.throws(() => db.exec("INSERT INTO users (id, display_name, username) VALUES ('d2', 'D', 'UU')"), /UNIQUE/);
    // The triggers came back: a new user still gets a settings row, and a goal still checks its game.
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM user_settings WHERE user_id = 'n1'").get().n, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM user_settings").get().n, 5, "one settings row per user, none doubled");
    addOtherGame(db);
    assert.throws(() => db.exec(`INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct) VALUES ('g', 'u', 'g2', 'hero', '${heroId("Ana")}', 'T', 80)`), /game of the goal/);
    // Deleting a user still cascades, and SET NULL still works.
    db.exec("DELETE FROM users WHERE id = 'coach'");
    assert.equal(db.prepare("SELECT author_id FROM goals WHERE id = 'g1'").get().author_id, null);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM coach_profiles").get().n, 0);
    db.exec("DELETE FROM users WHERE id = 'u'");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM matches").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cue_grades").get().n, 0);
  });
}

test("0066 stashes every table that a user delete can reach (add new tables to its list)", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0066")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const sql = readFileSync(new URL("0066_rebuild_users.sql", dir), "utf8");
  const stashed = [...sql.matchAll(/^CREATE TABLE _stash_(\w+) AS/gm)].map((m) => m[1]).filter((t) => t !== "users").sort();
  assert.deepEqual(stashed, reachedFromUsers(db));
});

test("every hero has a role and sub-role as group memberships (0087)", () => {
  const db = migrated();
  const open = "m.valid_until IS NULL";
  const inKind = (kind) => db.prepare(`SELECT COUNT(DISTINCT m.entity_id) AS n FROM entity_group_members m JOIN entity_groups g ON g.id = m.group_id WHERE g.kind = ? AND ${open}`).get(kind).n;
  const heroes = db.prepare("SELECT COUNT(*) AS n FROM ow_heroes").get().n;
  assert.equal(inKind("role"), heroes);
  assert.equal(inKind("subrole"), heroes);
  const kinds = Object.fromEntries(db.prepare("SELECT kind, COUNT(*) AS n FROM entity_groups GROUP BY kind").all().map((r) => [r.kind, r.n]));
  assert.equal(kinds.role, 3);
  assert.equal(kinds.subrole, 10);
  // Roles and sub-roles are groups, not entities, and sub-roles point at their role.
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entities WHERE kind IN ('role', 'subrole')").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entity_groups s JOIN entity_groups r ON r.id = s.parent_id AND r.kind = 'role' WHERE s.kind = 'subrole'").get().n, 10);
  assert.equal(db.prepare("SELECT slug FROM entity_groups WHERE id = ?").get(roleGroupId("Support")).slug, "support");
});

test("a move to another role ends the old memberships and starts the new one", () => {
  const db = migrated();
  const ana = heroId("Ana");
  const g = (slug) => db.prepare("SELECT id FROM entity_groups WHERE slug = ?").get(slug).id;
  const [support, damage, flanker, medic] = [g("support"), g("damage"), g("flanker"), g("medic")];
  const rows = () => db.prepare("SELECT group_id, valid_until FROM entity_group_members WHERE entity_id = ? AND group_id IN (?, ?) ORDER BY valid_from").all(ana, support, damage);
  db.prepare("UPDATE entity_group_members SET valid_until = '2030-01-01T00:00:00Z' WHERE entity_id = ? AND group_id IN (SELECT id FROM entity_groups WHERE kind IN ('role', 'subrole'))").run(ana);
  db.prepare("INSERT INTO entity_group_members (group_id, entity_id, valid_from) VALUES (?, ?, '2030-01-01T00:00:00Z')").run(damage, ana);
  db.prepare("INSERT INTO entity_group_members (group_id, entity_id, valid_from) VALUES (?, ?, '2030-01-01T00:00:00Z')").run(flanker, ana);
  assert.deepEqual(rows().map((r) => [r.group_id, r.valid_until]), [[support, "2030-01-01T00:00:00Z"], [damage, null]]);
  // One role at a time, and a sub-role only inside its role.
  assert.throws(() => db.prepare("INSERT INTO entity_group_members (group_id, entity_id, valid_from) VALUES (?, ?, '2031-01-01T00:00:00Z')").run(support, ana), /already in another role/);
  assert.throws(() => db.prepare("INSERT INTO entity_group_members (group_id, entity_id, valid_from) VALUES (?, ?, '2031-01-01T00:00:00Z')").run(medic, ana), /already in another role|must belong/);
});

test("a sub-role must belong to the hero's role", () => {
  const db = migrated();
  const hero = heroId("Ana");
  const g = (slug) => db.prepare("SELECT id FROM entity_groups WHERE slug = ?").get(slug).id;
  // Ana is a Support medic or similar; give her a later period in Damage with a Medic sub-role.
  db.prepare("UPDATE entity_group_members SET valid_until = '2030-01-01T00:00:00Z' WHERE entity_id = ? AND group_id IN (SELECT id FROM entity_groups WHERE kind IN ('role', 'subrole'))").run(hero);
  db.prepare("INSERT INTO entity_group_members (group_id, entity_id, valid_from) VALUES (?, ?, '2030-01-01T00:00:00Z')").run(g("damage"), hero);
  assert.throws(() => db.prepare("INSERT INTO entity_group_members (group_id, entity_id, valid_from) VALUES (?, ?, '2030-01-01T00:00:00Z')").run(g("medic"), hero), /sub-role must belong/);
});

test("0067 copies cue and goal scopes into item_scope, and keeps goals in step afterwards", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.filter((f) => f < "0067")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const kiriko = heroId("Kiriko");
  const support = db.prepare("SELECT id FROM ow_roles WHERE slug = 'support'").get().id;
  db.exec(`
    INSERT INTO users (id, display_name) VALUES ('u', 'U');
    INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct, status) VALUES
      ('g_all', 'u', '${ow}', 'all', NULL, 'A', 80, 'active'),
      ('g_hero', 'u', '${ow}', 'hero', '${kiriko}', 'B', 80, 'active'),
      ('g_group', 'u', '${ow}', 'group', '${support}', 'C', 80, 'active');
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c', 'u', '${ow}', 'if', 'then');
    INSERT INTO cue_scope (cue_id, slot, ref_id, position) VALUES ('c', 'me', '${kiriko}', 0), ('c', 'enemy', '${heroId("Orisa")}', 0), ('c', 'map', '${lijiang}', 0);
  `);
  db.exec(readFileSync(new URL("0067_item_scope.sql", dir), "utf8"));
  const picks = (col, id) => db.prepare(`SELECT slot, ref_id FROM item_scope WHERE ${col} = ? ORDER BY slot, position`).all(id).map((r) => `${r.slot}:${r.ref_id}`);
  assert.deepEqual(picks("goal_id", "g_all"), []);
  assert.deepEqual(picks("goal_id", "g_hero"), [`me:${kiriko}`]);
  assert.deepEqual(picks("goal_id", "g_group"), [`me:${support}`]);
  assert.deepEqual(picks("cue_id", "c"), [`enemy:${heroId("Orisa")}`, `map:${lijiang}`, `me:${kiriko}`]);

  // New goals and scope changes show up in item_scope.
  db.exec(`INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct, status) VALUES ('g_new', 'u', '${ow}', 'hero', '${heroId("Ana")}', 'D', 80, 'queued')`);
  assert.deepEqual(picks("goal_id", "g_new"), [`me:${heroId("Ana")}`]);
  db.exec(`UPDATE goals SET scope_kind = 'all', scope_ref = NULL WHERE id = 'g_new'`);
  assert.deepEqual(picks("goal_id", "g_new"), []);
  db.exec(`UPDATE goals SET scope_kind = 'group', scope_ref = '${support}' WHERE id = 'g_new'`);
  assert.deepEqual(picks("goal_id", "g_new"), [`me:${support}`]);

  // An item has exactly one owner, goals only have the me slot, deleting the owner deletes the picks.
  assert.throws(() => db.exec(`INSERT INTO item_scope (goal_id, cue_id, slot, ref_id) VALUES ('g_all', 'c', 'me', '${kiriko}')`));
  assert.throws(() => db.exec(`INSERT INTO item_scope (slot, ref_id) VALUES ('me', '${kiriko}')`));
  assert.throws(() => db.exec(`INSERT INTO item_scope (goal_id, slot, ref_id) VALUES ('g_all', 'enemy', '${kiriko}')`));
  db.exec("DELETE FROM cues WHERE id = 'c'");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_scope WHERE cue_id = 'c'").get().n, 0);
});

test("0068 numbers live goals the way compareGoals orders them, and drops the one-active-per-scope index", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0068")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const kiriko = heroId("Kiriko");
  const support = db.prepare("SELECT id FROM ow_roles WHERE slug = 'support'").get().id;
  db.exec(`
    INSERT INTO users (id, display_name) VALUES ('u', 'U'), ('coach', 'C');
    INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct, status, queue_pos, rank_pos, pinned_at, created_at) VALUES
      ('hero',    'u', '${ow}', 'hero',  '${kiriko}', 'hero',    80, 'active', NULL, NULL, NULL, '2026-12-01T00:00:00Z'),
      ('hero2',   'u', '${ow}', 'hero',  '${kiriko}', 'hero2',   80, 'queued', 1,    NULL, NULL, '2026-12-02T00:00:00Z'),
      ('group',   'u', '${ow}', 'group', '${support}', 'group',  80, 'active', NULL, NULL, NULL, '2026-12-03T00:00:00Z'),
      ('any',     'u', '${ow}', 'all',   NULL,         'any',    80, 'active', NULL, NULL, NULL, '2026-12-04T00:00:00Z'),
      ('pinned',  'u', '${ow}', 'hero',  '${kiriko}', 'pinned',  80, 'queued', 2,    NULL, '2026-12-05T00:00:00Z', '2026-12-05T00:00:00Z'),
      ('manual',  'u', '${ow}', 'hero',  '${kiriko}', 'manual',  80, 'queued', 3,    1,    NULL, '2026-12-06T00:00:00Z'),
      ('coach',   'u', '${ow}', 'all',   NULL,         'coach',  80, 'queued', 4,    NULL, NULL, '2026-12-07T00:00:00Z'),
      ('done',    'u', '${ow}', 'all',   NULL,         'done',   80, 'done',   NULL, NULL, NULL, '2026-12-08T00:00:00Z'),
      ('library', 'u', '${ow}', 'all',   NULL,         'library', 80, 'library', NULL, NULL, NULL, '2026-12-09T00:00:00Z');
    INSERT INTO item_provenance (goal_id, kind, from_user_id) VALUES ('coach', 'coach', 'coach');
  `);
  db.exec(readFileSync(new URL("0068_goal_position.sql", dir), "utf8"));
  const order = db.prepare("SELECT id FROM goals WHERE position IS NOT NULL ORDER BY position").all().map((r) => r.id);
  // coach, then pinned, then the manual order, then widest first (any, group, hero), active before queued.
  assert.deepEqual(order, ["coach", "pinned", "manual", "any", "group", "hero", "hero2"]);
  assert.deepEqual(db.prepare("SELECT id FROM goals WHERE position IS NULL ORDER BY id").all().map((r) => r.id), ["done", "library"]);
  // Two active goals in one scope are allowed now.
  db.exec(`INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct, status) VALUES ('twin', 'u', '${ow}', 'hero', '${kiriko}', 'twin', 80, 'active')`);
});

// ---- 0069: goal_counts, sources.game_id key, note_mentions dropped ----

function seedBefore0069() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0069")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const kiriko = heroId("Kiriko");
  const ana = heroId("Ana");
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO sources (id, user_id, game_id, title, url, created_at, updated_at) VALUES ('s1', 'u', '${ow}', 'A guide', 'https://example.com/g', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
    INSERT INTO source_notes (id, source_id, body, created_at) VALUES ('sn', 's1', 'note', '2026-12-01T00:00:00Z');
    INSERT INTO source_events (id, source_id, kind, created_at) VALUES ('se', 's1', 'created', '2026-12-01T00:00:00Z');
    INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct) VALUES ('g1', 'u', '${ow}', 'all', NULL, 'Shared', 80), ('g2', 'u', '${ow}', 'all', NULL, 'Done one', 80);
    INSERT INTO item_provenance (goal_id, kind, source_id) VALUES ('g1', 'source', 's1');
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id) VALUES ('x', 'u', '${ow}', '2026-12-01T00:00:00Z', '${lijiang}', '${modeId("control")}');
    INSERT INTO match_heroes (id, match_id, hero_id, goal_id, ordinal) VALUES ('mh1', 'x', '${kiriko}', 'g1', 0), ('mh2', 'x', '${ana}', 'g1', 1), ('mh3', 'x', '${heroId("Mercy")}', 'g2', 2);
    -- One goal carried by two heroes in one game: two rows with the same goal.
    INSERT INTO goal_results (id, match_hero_id, goal_id, correct, total, note) VALUES ('r1', 'mh1', 'g1', 3, 4, 'kiri note'), ('r2', 'mh2', 'g1', 5, 6, 'ana note');
    INSERT INTO goal_results (id, match_hero_id, goal_id, correct, total) VALUES ('r3', 'mh3', 'g2', 1, 1);
    INSERT INTO goal_checks (id, match_id, goal_id, correct, total) VALUES ('gc', 'x', 'g2', 2, 2);
    INSERT INTO note_mentions (goal_result_id, kind, entity_id) VALUES ('r1', 'hero', '${ana}');
  `);
  return { db, kiriko, ana };
}

for (const wrapped of [false, true]) {
  test(`0069 merges the two count tables, rebuilds sources with a game key, and loses no row (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const { db, kiriko, ana } = seedBefore0069();
    const keep = ["sources", "source_notes", "source_events", "item_provenance", "goals", "matches", "match_heroes"];
    const before = Object.fromEntries(keep.map((t) => [t, JSON.stringify(db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all())]));
    const sql = readFileSync(new URL("0069_goal_counts.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    for (const t of keep) assert.equal(JSON.stringify(db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()), before[t], t);
    const counts = db.prepare("SELECT id, kind, match_id, match_hero_id, hero_id, goal_id, correct, total, note FROM goal_counts ORDER BY id").all().map((r) => ({ ...r }));
    assert.deepEqual(counts, [
      { id: "gc", kind: "check", match_id: "x", match_hero_id: null, hero_id: null, goal_id: "g2", correct: 2, total: 2, note: null },
      { id: "r1", kind: "focus", match_id: "x", match_hero_id: "mh1", hero_id: null, goal_id: "g1", correct: 3, total: 4, note: "kiri note" },
      { id: "r2", kind: "focus", match_id: "x", match_hero_id: "mh2", hero_id: null, goal_id: "g1", correct: 5, total: 6, note: "ana note" },
      { id: "r3", kind: "focus", match_id: "x", match_hero_id: "mh3", hero_id: null, goal_id: "g2", correct: 1, total: 1, note: null },
    ], "a goal shared by two heroes keeps both counts and notes");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'note_mentions' OR name LIKE '\\_stash\\_%' ESCAPE '\\'").get().n, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");

    // sources.game_id is a real key now.
    assert.throws(() => db.exec("INSERT INTO sources (id, user_id, game_id, title, created_at, updated_at) VALUES ('s2', 'u', 'nope', 'T', 'a', 'a')"), /FOREIGN KEY/);
    // Its children still cascade from it.
    db.exec("DELETE FROM sources WHERE id = 's1'");
    for (const t of ["source_notes", "source_events", "item_provenance"]) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0, t);

    // A goal is spot-checked once per hero per game; each hero is its own row.
    const check = (id, hero, total = 2) => db.prepare("INSERT INTO goal_counts (id, match_id, hero_id, goal_id, kind, correct, total) VALUES (?, 'x', ?, 'g1', 'check', 0, ?)").run(id, hero, total);
    check("k1", kiriko);
    check("k2", ana, 0);
    assert.throws(() => check("k3", kiriko), /UNIQUE/);
    assert.throws(() => check("k4", heroId("Lucio")), /not played/);
    // A hero carries one goal; a focus count needs its hero row and no spot-check hero.
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, match_hero_id, goal_id, kind, correct, total) VALUES ('f', 'x', 'mh1', 'g2', 'focus', 1, 1)"), /UNIQUE/);
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, goal_id, kind, correct, total) VALUES ('f2', 'x', 'g1', 'focus', 1, 1)"), /CHECK/);
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, goal_id, kind, correct, total) VALUES ('f3', 'x', 'g1', 'check', 5, 3)"), /CHECK/);
    // The old checks (no hero) stay one per goal per game.
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, goal_id, kind, correct, total) VALUES ('f4', 'x', 'g2', 'check', 1, 1)"), /UNIQUE/);
    // Another game's goal can't be counted here.
    addOtherGame(db);
    db.exec(`INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct) VALUES ('go', 'u', 'g2', 'all', NULL, 'Other', 80)`);
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, goal_id, kind, correct, total) VALUES ('f5', 'x', 'go', 'check', 1, 1)"), /different games/);
    // Rewriting a game's hero rows removes focus counts but leaves spot checks.
    db.exec("DELETE FROM match_heroes WHERE match_id = 'x'");
    assert.deepEqual(db.prepare("SELECT kind, COUNT(*) AS n FROM goal_counts GROUP BY kind").all().map((r) => ({ ...r })), [{ kind: "check", n: 3 }]);
  });
}

test("0069 stops before changing anything when a source names a game that doesn't exist", () => {
  const { db } = seedBefore0069();
  db.exec("INSERT INTO sources (id, user_id, game_id, title, created_at, updated_at) VALUES ('bad', 'u', 'nope', 'T', 'a', 'a')");
  assert.throws(() => db.exec(readFileSync(new URL("0069_goal_counts.sql", dir), "utf8")), /NOT NULL/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'note_mentions'").get().n, 1, "nothing was dropped");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sources").get().n, 2);
});

test("0069 stashes every table that a delete from sources can reach (add new tables to its list)", () => {
  const { db } = seedBefore0069();
  const stashed = [...readFileSync(new URL("0069_goal_counts.sql", dir), "utf8").matchAll(/^CREATE TABLE _stash_(\w+) AS/gm)].map((m) => m[1]).filter((t) => t !== "sources").sort();
  const reached = [];
  for (const t of tablesOf(db)) {
    if (db.prepare(`PRAGMA foreign_key_list(${t})`).all().some((f) => f.table === "sources" && ["CASCADE", "SET NULL"].includes(f.on_delete))) reached.push(t);
  }
  assert.deepEqual(stashed, reached.sort());
});

// ---- 0070: typed scope references ----

function seedBefore0070() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0070")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const kiriko = heroId("Kiriko");
  const support = roleGroupId("Support");
  const curated = db.prepare("SELECT id FROM custom_hero_groups WHERE kind = 'curated' LIMIT 1").get().id;
  const modeGroup = db.prepare("SELECT id FROM map_groups LIMIT 1").get().id;
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U'), ('coach', 'c@example.com', 'C');
    INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct) VALUES ('g1', 'u', '${ow}', 'group', '${support}', 'Group goal', 80), ('g2', 'u', '${ow}', 'all', NULL, 'Any goal', 80);
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c1', 'u', '${ow}', 'if', 'then');
    INSERT INTO item_scope (cue_id, slot, ref_id, position) VALUES
      ('c1', 'me', '${kiriko}', 0), ('c1', 'me', '${support}', 1), ('c1', 'ally', '${curated}', 0),
      ('c1', 'enemy', '${heroId("Orisa")}', 0), ('c1', 'map', '${mapId("Lijiang Tower")}', 0), ('c1', 'map', '${modeGroup}', 1);
    INSERT INTO coach_profiles (id, user_id) VALUES ('cp', 'coach');
    INSERT INTO coach_profile_picks (user_id, scope_ref, position) VALUES ('coach', '${support}', 0), ('coach', '${kiriko}', 1);
  `);
  return { db, kiriko, support, curated, modeGroup };
}

for (const wrapped of [false, true]) {
  test(`0070 sorts every scope pick and coach pick into its typed column and keeps the rows (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const { db, kiriko, support, curated, modeGroup } = seedBefore0070();
    const picks = () => db.prepare("SELECT goal_id, cue_id, slot, position, ref_id FROM item_scope ORDER BY goal_id, cue_id, slot, position").all().map((r) => ({ ...r }));
    const before = picks();
    assert.equal(before.length, 7, "six cue picks and the group goal's first pick");
    const sql = readFileSync(new URL("0070_typed_scope_refs.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    assert.deepEqual(picks(), before, "ref_id still reads the same, row for row");
    const typed = db.prepare("SELECT ref_id, hero_id, role_id, subrole_id, group_id, map_id, map_group_id FROM item_scope").all();
    const col = (r) => Object.entries(r).find(([k, v]) => k !== "ref_id" && v !== null)[0];
    const kindOf = Object.fromEntries(typed.map((r) => [r.ref_id, col(r)]));
    assert.deepEqual(kindOf, {
      [kiriko]: "hero_id", [support]: "role_id", [curated]: "group_id", [heroId("Orisa")]: "hero_id", [mapId("Lijiang Tower")]: "map_id", [modeGroup]: "map_group_id",
    });
    assert.deepEqual(db.prepare("SELECT hero_id, role_id, position FROM coach_profile_picks ORDER BY position").all().map((r) => ({ ...r })), [
      { hero_id: null, role_id: support, position: 0 },
      { hero_id: kiriko, role_id: null, position: 1 },
    ]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '\\_stash\\_%' ESCAPE '\\' OR name = '_scope_pick_kinds'").get().n, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");

    // The columns are real foreign keys and the CHECKs hold.
    const ins = (cols, vals) => db.exec(`INSERT INTO item_scope (cue_id, slot, ${cols}) VALUES ('c1', ${vals})`);
    assert.throws(() => ins("hero_id", "'enemy', 'nobody'"), /FOREIGN KEY|game/);
    assert.throws(() => ins("role_id", `'enemy', '${kiriko}'`), /FOREIGN KEY/, "a hero id is not a role");
    assert.throws(() => db.exec(`INSERT INTO item_scope (cue_id, slot, position, hero_id, role_id) VALUES ('c1', 'enemy', 5, '${kiriko}', '${support}')`), /CHECK/, "exactly one column");
    assert.throws(() => db.exec(`INSERT INTO item_scope (cue_id, slot, position, map_id) VALUES ('c1', 'me', 5, '${mapId("Busan")}')`), /CHECK|game/, "a map can't go in a hero slot");
    assert.throws(() => db.exec(`INSERT INTO item_scope (cue_id, slot, position, hero_id) VALUES ('c1', 'map', 5, '${heroId("Ana")}')`), /CHECK|game/, "a hero can't go in the map slot");
    assert.throws(() => ins("hero_id", `'me', '${kiriko}'`), /UNIQUE/, "the same pick twice in a slot");
    // A pick still has to be from the item's game.
    addOtherGame(db);
    assert.throws(() => ins("hero_id", "'enemy', 'g2hero'"), /game/);
    // The goal trigger from 0067 now writes the typed column.
    db.exec(`UPDATE goals SET scope_kind = 'hero', scope_ref = '${kiriko}' WHERE id = 'g1'`);
    assert.deepEqual(db.prepare("SELECT hero_id, role_id FROM item_scope WHERE goal_id = 'g1'").all().map((r) => ({ ...r })), [{ hero_id: kiriko, role_id: null }]);
    db.exec(`UPDATE goals SET scope_kind = 'group', scope_ref = '${support}' WHERE id = 'g1'`);
    assert.deepEqual(db.prepare("SELECT hero_id, role_id FROM item_scope WHERE goal_id = 'g1'").all().map((r) => ({ ...r })), [{ hero_id: null, role_id: support }]);
    // Coach picks: one of hero or role, once each.
    assert.throws(() => db.exec(`INSERT INTO coach_profile_picks (user_id, hero_id, role_id, position) VALUES ('coach', '${kiriko}', '${support}', 9)`), /CHECK/);
    assert.throws(() => db.exec(`INSERT INTO coach_profile_picks (user_id, hero_id, position) VALUES ('coach', '${kiriko}', 9)`), /UNIQUE/);
    assert.throws(() => db.exec("INSERT INTO coach_profile_picks (user_id, hero_id, position) VALUES ('coach', 'nobody', 9)"), /FOREIGN KEY/);
    // Deleting the cue or the profile still takes its rows along.
    db.exec("DELETE FROM cues WHERE id = 'c1'");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_scope WHERE cue_id IS NOT NULL").get().n, 0);
    db.exec("DELETE FROM coach_profiles WHERE user_id = 'coach'");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM coach_profile_picks").get().n, 0);
  });
}

test("0070 stops before changing anything when a pick matches no table", () => {
  const { db } = seedBefore0070();
  // A pick whose group was removed afterwards: the old table had no key to stop that.
  db.exec(`INSERT INTO custom_hero_groups (id, owner_id, game_id, kind, name) VALUES ('tmp', 'u', '${ow}', 'custom', 'Tmp')`);
  db.exec("INSERT INTO item_scope (cue_id, slot, ref_id, position) VALUES ('c1', 'enemy', 'tmp', 3)");
  db.exec("DELETE FROM custom_hero_groups WHERE id = 'tmp'");
  assert.throws(() => db.exec(readFileSync(new URL("0070_typed_scope_refs.sql", dir), "utf8")), /NOT NULL/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'item_scope' AND sql LIKE '%hero_id%'").get().n, 0, "item_scope is still the old shape");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_scope").get().n, 8);
});

test("0070 stops when a coach pick is neither a hero nor a role", () => {
  const { db, curated } = seedBefore0070();
  db.exec(`INSERT INTO coach_profile_picks (user_id, scope_ref, position) VALUES ('coach', '${curated}', 5)`);
  assert.throws(() => db.exec(readFileSync(new URL("0070_typed_scope_refs.sql", dir), "utf8")), /NOT NULL/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM coach_profile_picks").get().n, 3);
});

// D1 refuses a compound SELECT of more than five terms ("too many terms in
// compound SELECT"), which node:sqlite lets through. 0070 shipped a six-term view
// and failed on staging. Keep every statement at five terms or fewer.
test("no migration statement has more than five UNION terms (D1's limit)", () => {
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const text = readFileSync(new URL(f, dir), "utf8").replace(/--[^\n]*/g, "");
    for (const stmt of text.split(";")) {
      const terms = (stmt.match(/\bUNION\b/gi) ?? []).length + 1;
      assert.ok(terms <= 5 || !/\bUNION\b/i.test(stmt), `${f}: a statement has ${terms} compound terms: ${stmt.trim().slice(0, 60)}`);
    }
  }
});

// ---- 0071: goals without scope_kind, scope_ref, queue_pos, rank_pos ----

function seedBefore0071() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0071")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const kiriko = heroId("Kiriko");
  const ana = heroId("Ana");
  const support = roleGroupId("Support");
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U'), ('other', 'o@example.com', 'O');
    -- scope_kind/scope_ref still drive item_scope through the 0067 triggers.
    INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct, status, position, pinned_at, source) VALUES
      ('any',   'u', '${ow}', 'all',   NULL,         'Any hero live',  80, 'active', 1, NULL, 'app'),
      ('queued','u', '${ow}', 'hero',  '${kiriko}',  'Queued',         80, 'queued', 2, NULL, 'owdb'),
      ('group', 'u', '${ow}', 'group', '${support}', 'Group goal',     80, 'active', 3, '2026-12-02T00:00:00Z', 'app'),
      ('done',  'u', '${ow}', 'hero',  '${ana}',     'Done',           80, 'done',   NULL, NULL, 'app'),
      ('lib',   'u', '${ow}', 'all',   NULL,         'Library',        80, 'library', NULL, NULL, 'app'),
      ('arch',  'u', '${ow}', 'hero',  '${kiriko}',  'Archived live',  80, 'active', NULL, NULL, 'app');
    UPDATE goals SET archived_at = '2026-12-05T00:00:00Z' WHERE id = 'arch';
    UPDATE goals SET done_at = '2026-12-01T00:00:00Z', check_interval_days = 7, check_ease = 2.5, check_due_at = '2026-12-08T00:00:00Z' WHERE id = 'done';
    -- A goal for two picks: item_scope holds both, scope_ref only the first.
    INSERT INTO item_scope (goal_id, slot, position, hero_id) VALUES ('queued', 'me', 1, '${ana}');
    INSERT INTO item_provenance (goal_id, kind) VALUES ('any', 'starter'), ('group', 'player');
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id) VALUES
      ('m1', 'u', '${ow}', '2026-12-03T00:00:00Z', '${lijiang}', '${modeId("control")}'),
      ('m2', 'u', '${ow}', '2026-12-04T00:00:00Z', '${lijiang}', '${modeId("control")}');
    INSERT INTO match_heroes (id, match_id, hero_id, goal_id, ordinal) VALUES ('mh1', 'm1', '${kiriko}', 'queued', 0), ('mh2', 'm1', '${ana}', 'any', 1), ('mh3', 'm2', '${kiriko}', NULL, 0);
    INSERT INTO goal_results (id, match_hero_id, goal_id, correct, total, note) VALUES ('r1', 'mh1', 'queued', 3, 4, 'n1'), ('r2', 'mh2', 'any', 1, 2, NULL);
    INSERT INTO goal_checks (id, match_id, goal_id, correct, total) VALUES ('gc', 'm2', 'done', 2, 2);
    INSERT INTO goal_counts (id, match_id, match_hero_id, goal_id, kind, correct, total, note) VALUES
      ('r1', 'm1', 'mh1', 'queued', 'focus', 3, 4, 'n1'), ('r2', 'm1', 'mh2', 'any', 'focus', 1, 2, NULL);
    INSERT INTO goal_counts (id, match_id, goal_id, kind, correct, total) VALUES ('gc', 'm2', 'done', 'check', 2, 2);
    INSERT INTO lessons (id, match_id, goal_id, kind) VALUES ('l1', 'm1', 'any', 'goal');
    INSERT INTO suggestions (id, game_id, from_id, to_id, goal_id) VALUES ('s1', '${ow}', 'u', 'other', 'group');
  `);
  return { db, kiriko, ana, support };
}

const GOALS_KIDS = ["goal_counts", "lessons", "suggestions", "item_provenance", "item_scope", "match_heroes"];

for (const wrapped of [false, true]) {
  test(`0071 rebuilds goals without the old columns and loses no row (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const { db, kiriko, ana, support } = seedBefore0071();
    const kids = () => JSON.stringify(GOALS_KIDS.map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()));
    const goalsBefore = db.prepare("SELECT id, user_id, game_id, title, success_text, failure_text, target_pct, position, pinned_at, archived_at, created_at, updated_at, author_id, source, done_at, check_interval_days, check_ease, check_due_at FROM goals ORDER BY id").all();
    const statusBefore = Object.fromEntries(db.prepare("SELECT id, status FROM goals").all().map((g) => [g.id, g.status]));
    const kidsBefore = kids();
    const sql = readFileSync(new URL("0071_goals_contract.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);

    // Every goal is back, unchanged apart from the dropped columns and the status rename.
    assert.deepEqual(db.prepare("SELECT id, user_id, game_id, title, success_text, failure_text, target_pct, position, pinned_at, archived_at, created_at, updated_at, author_id, source, done_at, check_interval_days, check_ease, check_due_at FROM goals ORDER BY id").all(), goalsBefore);
    assert.deepEqual(Object.fromEntries(db.prepare("SELECT id, status FROM goals").all().map((g) => [g.id, g.status])), {
      any: "live", queued: "live", group: "live", done: "done", lib: "library", arch: "live",
    }, `was ${JSON.stringify(statusBefore)}`);
    const cols = db.prepare("PRAGMA table_info(goals)").all().map((c) => c.name);
    for (const gone of ["scope_kind", "scope_ref", "queue_pos", "rank_pos"]) assert.ok(!cols.includes(gone), `${gone} is gone`);
    // Every table that pointed at goals has all its rows, and the tables nothing reads are gone.
    assert.equal(kids(), kidsBefore);
    assert.deepEqual(db.prepare("SELECT hero_id FROM item_scope WHERE goal_id = 'queued' ORDER BY position").all().map((r) => r.hero_id), [kiriko, ana], "a two-pick goal keeps both picks");
    assert.equal(db.prepare("SELECT role_id FROM item_scope WHERE goal_id = 'group'").get().role_id, support);
    for (const gone of ["goal_results", "goal_checks", "cue_scope"]) assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = ?").get(gone).n, 0, `${gone} is gone`);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '\\_stash\\_%' ESCAPE '\\' OR name LIKE 'goals\\_scope\\_%' ESCAPE '\\' OR name IN ('goals_game_ins', 'goals_game_upd')").get().n, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");

    // The rebuilt table holds its rules.
    const ins = (status) => db.exec(`INSERT INTO goals (id, user_id, game_id, title, target_pct, status) VALUES ('n${status}', 'u', '${ow}', 'T', 80, '${status}')`);
    assert.throws(() => ins("active"), /CHECK/);
    assert.throws(() => ins("queued"), /CHECK/);
    ins("live");
    assert.throws(() => db.exec("UPDATE goals SET game_id = 'nope' WHERE id = 'any'"), /cannot change/);
    assert.throws(() => db.exec("INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('bad', 'u', '" + ow + "', 'T', 101)"), /CHECK/);
    // Scope is item_scope alone: a pick must be from the goal's game.
    addOtherGame(db);
    assert.throws(() => db.exec("INSERT INTO item_scope (goal_id, slot, hero_id, position) VALUES ('any', 'me', 'g2hero', 0)"), /game/);
    // The triggers on the children are back.
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, goal_id, kind, correct, total) VALUES ('x', 'm2', 'any', 'check', 5, 3)"), /CHECK/);
    db.exec("INSERT INTO games (id, slug, name) VALUES ('g3', 'third', 'Third')");
    db.exec("INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('g3goal', 'u', 'g3', 'Other game goal', 80)");
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, goal_id, kind, correct, total) VALUES ('x', 'm2', 'g3goal', 'check', 1, 1)"), /different games/);
    assert.throws(() => db.exec("INSERT INTO lessons (id, match_id, goal_id, kind) VALUES ('lx', 'm2', 'g3goal', 'goal')"), /another game/);
    assert.throws(() => db.exec("UPDATE match_heroes SET goal_id = 'g3goal' WHERE id = 'mh3'"), /another game/);

    // Children still cascade from a goal (one a game row doesn't hold).
    db.exec("DELETE FROM goals WHERE id = 'group'");
    for (const t of ["suggestions", "item_scope"]) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE goal_id = 'group'`).get().n, 0, t);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_provenance WHERE goal_id = 'group'").get().n, 0);
    // A goal a game was played under can't be deleted out from under it.
    assert.throws(() => db.exec("DELETE FROM goals WHERE id = 'any'"), /FOREIGN KEY/);
  });
}

test("0071 stops before changing anything when goal_counts is missing a count", () => {
  const { db } = seedBefore0071();
  db.exec("DELETE FROM goal_counts WHERE id = 'r1'");
  assert.throws(() => db.exec(readFileSync(new URL("0071_goals_contract.sql", dir), "utf8")), /NOT NULL/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'goal_results'").get().n, 1, "nothing was dropped");
});

test("0071 stops when a scoped goal has no item_scope row, or an any-hero goal has one", () => {
  for (const sql of ["DELETE FROM item_scope WHERE goal_id = 'group'", "INSERT INTO item_scope (goal_id, slot, position, hero_id) VALUES ('any', 'me', 0, 'x')"]) {
    const { db, kiriko } = seedBefore0071();
    db.exec(sql.replace("'x'", `'${kiriko}'`));
    assert.throws(() => db.exec(readFileSync(new URL("0071_goals_contract.sql", dir), "utf8")), /NOT NULL/, sql);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'goal_results'").get().n, 1);
  }
});

test("0071 stops when a live goal has no position", () => {
  const { db } = seedBefore0071();
  db.exec("UPDATE goals SET position = NULL WHERE id = 'any'");
  assert.throws(() => db.exec(readFileSync(new URL("0071_goals_contract.sql", dir), "utf8")), /NOT NULL/);
});

test("0071 stashes every table that points at goals (add new tables to its list)", () => {
  const { db } = seedBefore0071();
  const sql = readFileSync(new URL("0071_goals_contract.sql", dir), "utf8");
  const stashed = [...sql.matchAll(/^CREATE TABLE _stash_(\w+) AS/gm)].map((m) => m[1]).filter((t) => t !== "goal_ids").sort();
  // match_heroes keeps its rows and has only its goal column cleared; goal_results and
  // goal_checks are dropped before the rebuild.
  const reached = tablesOf(db).filter((t) => !["goal_results", "goal_checks"].includes(t)
    && db.prepare(`PRAGMA foreign_key_list(${t})`).all().some((f) => f.table === "goals"));
  assert.deepEqual(stashed, reached.map((t) => (t === "match_heroes" ? "match_hero_goals" : t)).sort());
});

// 0072 turns the lessons link table into columns on cues and goals plus
// cue_revisions, and keeps every row's meaning.
test("0072 moves lessons onto cues, goals and cue_revisions", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files.filter((f) => f < "0072")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id)
      VALUES ('m', 'u', '${ow}', '2026-12-01T00:00:00Z', '${lijiang}', '${modeId("control")}');
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('made', 'u', '${ow}', 'if', 'new'), ('rewritten', 'u', '${ow}', 'if', 'now'), ('plain', 'u', '${ow}', 'if', 'x');
    INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('g', 'u', '${ow}', 'Goal', 80);
    INSERT INTO lessons (id, match_id, cue_id, kind) VALUES ('l1', 'm', 'made', 'new');
    INSERT INTO lessons (id, match_id, cue_id, kind, before_if, before_then) VALUES ('l2', 'm', 'rewritten', 'sharpen', 'old if', 'old then');
    INSERT INTO lessons (id, match_id, goal_id, kind) VALUES ('l3', 'm', 'g', 'goal');
  `);
  db.exec(readFileSync(new URL("0072_drop_lessons.sql", dir), "utf8"));
  const made = (t) => db.prepare(`SELECT id FROM ${t} WHERE made_in_match_id = 'm'`).all().map((r) => r.id);
  assert.deepEqual(made("cues"), ["made"]);
  assert.deepEqual(made("goals"), ["g"]);
  assert.deepEqual({ ...db.prepare("SELECT cue_id, match_id, before_if, before_then FROM cue_revisions").get() }, { cue_id: "rewritten", match_id: "m", before_if: "old if", before_then: "old then" });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'lessons'").get().n, 0);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  // An edit outside a review has no game; it is history, never a lesson.
  db.exec("INSERT INTO cue_revisions (id, cue_id, before_if, before_then) VALUES ('e1', 'plain', 'a', 'b'), ('e2', 'plain', 'b', 'c')");
  // A rewrite is recorded once per game and cue, and the made-in game must be the cue's game.
  assert.throws(() => db.exec("INSERT INTO cue_revisions (id, cue_id, match_id) VALUES ('r2', 'rewritten', 'm')"), /UNIQUE/);
  db.exec("INSERT INTO games (id, slug, name) VALUES ('g3', 'third', 'Third')");
  assert.throws(() => db.exec("UPDATE cues SET game_id = 'g3' WHERE id = 'plain'; UPDATE cues SET made_in_match_id = 'm' WHERE id = 'plain'"), /another game|cannot change/);
  // Deleting the game clears the marks and the revisions; the cue and goal stay.
  db.exec("DELETE FROM matches WHERE id = 'm'");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cues WHERE made_in_match_id IS NOT NULL").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cue_revisions").get().n, 2, "only the edits made outside a review remain");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cues").get().n, 3);
});

// entities mirrors the ow_* reference tables (0073) so later steps can point
// generic tables at one registry. Same ids, kept in step by triggers.
function entityDrift(db) {
  const q = (sql) => db.prepare(sql).all();
  const missing = q(`
    SELECT 'hero' AS kind, id FROM ow_heroes WHERE id NOT IN (SELECT id FROM entities)
    UNION ALL SELECT 'map', id FROM ow_maps WHERE id NOT IN (SELECT id FROM entities)
    UNION ALL SELECT 'part', id FROM ow_map_parts WHERE id NOT IN (SELECT id FROM entities)
    UNION ALL SELECT 'situation', id FROM ow_situations WHERE id NOT IN (SELECT id FROM entities)`);
  const extra = q(`
    SELECT id FROM entities WHERE id NOT IN (
      SELECT id FROM ow_heroes UNION SELECT id FROM ow_maps UNION SELECT id FROM ow_map_parts
      UNION SELECT id FROM ow_situations UNION SELECT id FROM ow_abilities UNION SELECT id FROM ow_perks)`);
  const parents = q("SELECT COUNT(*) AS n FROM entity_parent WHERE parent_id IN (SELECT id FROM ow_maps)")[0].n;
  return { missing, extra, parents, parts: q("SELECT COUNT(*) AS n FROM ow_map_parts")[0].n };
}

test("entities is backfilled from every ow_* reference table", () => {
  const db = migrated();
  const d = entityDrift(db);
  assert.deepEqual(d.missing, []);
  assert.deepEqual(d.extra, []);
  assert.equal(d.parents, d.parts);
  assert.ok(d.parts > 0);
  assert.equal(db.prepare("SELECT kind FROM entities WHERE id = ?").get(heroId("Kiriko")).kind, "hero");
});

test("entities follow inserts, renames and deletes on the ow_* tables, always as Overwatch (0084)", () => {
  const db = migrated();
  db.exec(`
    INSERT INTO ow_game_modes (id, slug, name) VALUES ('tmode', 'standard', 'Standard');
    INSERT INTO ow_heroes (id, slug, name) VALUES ('thero', 'h', 'H');
    INSERT INTO ow_maps (id, slug, name, mode_id) VALUES ('tmap', 'm', 'M', 'tmode');
    INSERT INTO ow_map_parts (id, map_id, slug, label) VALUES ('tlaning', 'tmap', 'laning', 'Laning');
    INSERT INTO ow_situations (id, slug, name, kind) VALUES ('tsit', 'x', 'X', 'side');
    INSERT INTO ow_abilities (id, hero_id, slug, name, slot, valid_from, first_seen_at, last_seen_at) VALUES ('tab', 'thero', 'a', 'A', 'ability1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
    INSERT INTO ow_perks (id, hero_id, slug, name, tier, valid_from, first_seen_at, last_seen_at) VALUES ('tperk', 'thero', 'p', 'P', 'minor', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
  `);
  assert.deepEqual(entityDrift(db).missing, []);
  const e = (id) => ({ ...db.prepare("SELECT kind, slug, name, game_id FROM entities WHERE id = ?").get(id) });
  for (const id of ["thero", "tmap", "tlaning", "tsit", "tab", "tperk"]) assert.equal(e(id).game_id, ow, id);
  assert.deepEqual(e("tlaning"), { kind: "part", slug: "m/laning", name: "Laning", game_id: ow });
  assert.deepEqual(e("tab"), { kind: "ability", slug: "h/a", name: "A", game_id: ow });
  db.exec("UPDATE ow_maps SET slug = 'm2' WHERE id = 'tmap'; UPDATE ow_map_parts SET label = 'Lane' WHERE id = 'tlaning'; UPDATE ow_heroes SET slug = 'h2', name = 'Renamed' WHERE id = 'thero'");
  assert.deepEqual(e("tlaning"), { kind: "part", slug: "m2/laning", name: "Lane", game_id: ow });
  assert.equal(e("thero").name, "Renamed");
  assert.equal(e("tab").slug, "h2/a", "a hero's new slug reaches its ability");
  db.exec("DELETE FROM ow_abilities WHERE id = 'tab'; DELETE FROM ow_perks WHERE id = 'tperk'; DELETE FROM ow_map_parts WHERE id = 'tlaning'; DELETE FROM ow_heroes WHERE id = 'thero'");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entities WHERE id IN ('tab', 'tperk', 'tlaning', 'thero')").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entity_parent WHERE entity_id IN ('tab', 'tperk', 'tlaning')").get().n, 0);
  assert.deepEqual(entityDrift(db).extra, []);
  // The game's own facts hold a slug once.
  assert.throws(() => db.exec("INSERT INTO ow_heroes (id, slug, name) VALUES ('dup', 'cassidy', 'Dup')"), /UNIQUE/);
});

test("game_slots has one focus subject per game, seeded for Overwatch", () => {
  const db = migrated();
  const slots = db.prepare("SELECT slot, is_focus_subject AS f FROM game_slots WHERE game_id = ? ORDER BY slot").all(ow).map((r) => `${r.slot}:${r.f}`);
  assert.deepEqual(slots, ["ally:0", "enemy:0", "map:0", "me:1", "part:0"]);
  assert.throws(() => db.exec(`INSERT INTO game_slots (game_id, slot, is_focus_subject) VALUES ('${ow}', 'extra', 1)`));
});

// ---- 0074: item_scope and coach_profile_picks point at entities ----

function seedBefore0074() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0074")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const kiriko = heroId("Kiriko");
  const support = roleGroupId("Support");
  const curated = db.prepare("SELECT id FROM custom_hero_groups WHERE kind = 'curated' LIMIT 1").get().id;
  const modeGroup = db.prepare("SELECT id FROM map_groups LIMIT 1").get().id;
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U'), ('coach', 'c@example.com', 'C');
    INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('g1', 'u', '${ow}', 'Group goal', 80);
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c1', 'u', '${ow}', 'if', 'then');
    INSERT INTO item_scope (goal_id, slot, position, role_id) VALUES ('g1', 'me', 0, '${support}');
    INSERT INTO item_scope (cue_id, slot, position, hero_id, group_id, map_id, map_group_id) VALUES
      ('c1', 'me', 0, '${kiriko}', NULL, NULL, NULL), ('c1', 'ally', 0, NULL, '${curated}', NULL, NULL),
      ('c1', 'enemy', 0, '${heroId("Orisa")}', NULL, NULL, NULL), ('c1', 'map', 0, NULL, NULL, '${mapId("Lijiang Tower")}', NULL),
      ('c1', 'map', 1, NULL, NULL, NULL, '${modeGroup}');
    INSERT INTO coach_profiles (id, user_id) VALUES ('cp', 'coach');
    INSERT INTO coach_profile_picks (user_id, role_id, hero_id, position) VALUES ('coach', '${support}', NULL, 0), ('coach', NULL, '${kiriko}', 1);
  `);
  return { db, kiriko, support, curated, modeGroup };
}

for (const wrapped of [false, true]) {
  test(`0074 moves picks to entity_id and loses none (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const { db, kiriko, support, curated, modeGroup } = seedBefore0074();
    const picks = () => db.prepare("SELECT goal_id, cue_id, slot, position, ref_id FROM item_scope ORDER BY goal_id, cue_id, slot, position").all().map((r) => ({ ...r }));
    const before = picks();
    const sql = readFileSync(new URL("0074_entity_picks.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    assert.deepEqual(picks(), before, "every pick keeps its ref_id, slot and order");
    const cols = db.prepare("PRAGMA table_info(item_scope)").all().map((c) => c.name);
    for (const gone of ["hero_id", "role_id", "subrole_id", "map_id"]) assert.ok(!cols.includes(gone), `${gone} is gone`);
    const kinds = db.prepare("SELECT s.slot, COALESCE(e.kind, CASE WHEN s.group_id IS NOT NULL THEN 'hero_group' ELSE 'map_group' END) AS k FROM item_scope s LEFT JOIN entities e ON e.id = s.entity_id WHERE s.cue_id = 'c1' ORDER BY s.slot, s.position").all().map((r) => `${r.slot}:${r.k}`);
    assert.deepEqual(kinds, ["ally:hero_group", "enemy:hero", "map:map", "map:map_group", "me:hero"]);
    assert.equal(db.prepare("SELECT e.kind FROM item_scope s JOIN entities e ON e.id = s.entity_id WHERE s.goal_id = 'g1'").get().kind, "role");
    assert.deepEqual(db.prepare("SELECT entity_id FROM coach_profile_picks ORDER BY position").all().map((r) => r.entity_id), [support, kiriko]);
    assert.ok(curated && modeGroup);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '\\_stash\\_%' ESCAPE '\\'").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM game_slot_kinds WHERE game_id = ?").get(ow).n, 14);
  });
}

test("0074: a slot only takes the kinds game_slot_kinds lists, from the item's own game", () => {
  const { db, kiriko, support } = seedBefore0074();
  db.exec(readFileSync(new URL("0074_entity_picks.sql", dir), "utf8"));
  addOtherGame(db);
  const ins = (owner, id, slot, ref) => db.prepare(`INSERT INTO item_scope (${owner}, slot, position, entity_id) VALUES (?, ?, 9, ?)`).run(id, slot, ref);
  ins("cue_id", "c1", "ally", heroId("Ana"));
  assert.throws(() => ins("cue_id", "c1", "me", mapId("Busan")), /kind is not allowed/, "a map can't go in a hero slot");
  assert.throws(() => ins("cue_id", "c1", "map", heroId("Ana")), /kind is not allowed/, "a hero can't go in the map slot");
  assert.throws(() => ins("cue_id", "c1", "lane", heroId("Ana")), /kind is not allowed/, "a slot the game doesn't have");
  assert.throws(() => ins("cue_id", "c1", "enemy", "g2hero"), /game/, "another game's hero");
  assert.throws(() => ins("goal_id", "g1", "enemy", kiriko), /focus-subject/, "a goal only takes the focus slot");
  assert.throws(() => db.exec(`INSERT INTO item_scope (cue_id, slot, position) VALUES ('c1', 'me', 9)`), /CHECK|kind is not allowed/, "a pick must be set");
  const coach = (id) => db.prepare("INSERT INTO coach_profile_picks (user_id, entity_id, position) VALUES ('coach', ?, 9)").run(id);
  assert.throws(() => coach(mapId("Busan")), /can be/, "a coach can't pick a map");
  assert.throws(() => coach(kiriko), /UNIQUE/);
  assert.throws(() => coach("nobody"), /can be/, "not an entity at all");
  // A game adds slots and kinds as rows: no CHECK, no rebuild.
  db.exec(`
    INSERT INTO game_slots (game_id, slot, is_focus_subject) VALUES ('g2', 'me', 1), ('g2', 'lane', 0);
    INSERT INTO game_slot_kinds (game_id, slot, kind) VALUES ('g2', 'me', 'hero'), ('g2', 'lane', 'part');
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c2', 'u', 'g2', 'if', 'then');
  `);
  ins("cue_id", "c2", "me", "g2hero");
  ins("cue_id", "c2", "lane", "g2laning");
  assert.throws(() => ins("cue_id", "c2", "lane", "g2hero"), /kind is not allowed/);
  assert.ok(support);
});

test("0074: an entity in use can't be deleted", () => {
  const { db, kiriko } = seedBefore0074();
  db.exec(readFileSync(new URL("0074_entity_picks.sql", dir), "utf8"));
  assert.throws(() => db.prepare("DELETE FROM ow_heroes WHERE id = ?").run(kiriko), /FOREIGN KEY/);
});

// ---- 0075: one groups table for every kind of entity ----

function seedBefore0075() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0075")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const curated = db.prepare("SELECT id FROM custom_hero_groups WHERE kind = 'curated' LIMIT 1").get().id;
  const modeGroup = db.prepare("SELECT id FROM map_groups WHERE mode_id IS NOT NULL LIMIT 1").get().id;
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO custom_hero_groups (id, owner_id, game_id, kind, name) VALUES ('mine', 'u', '${ow}', 'custom', 'Mine');
    INSERT INTO custom_hero_group_members (group_id, hero_id, only_when) VALUES ('mine', '${heroId("Kiriko")}', 'ult');
    INSERT INTO map_groups (id, game_id, name) VALUES ('mapg', '${ow}', 'Hand made');
    INSERT INTO map_group_members (group_id, map_id) VALUES ('mapg', '${mapId("Busan")}');
    INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('g1', 'u', '${ow}', 'Group goal', 80);
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c1', 'u', '${ow}', 'if', 'then');
    INSERT INTO item_scope (goal_id, slot, position, group_id) VALUES ('g1', 'me', 0, '${curated}');
    INSERT INTO item_scope (cue_id, slot, position, group_id) VALUES ('c1', 'ally', 0, 'mine');
    INSERT INTO item_scope (cue_id, slot, position, map_group_id) VALUES ('c1', 'map', 0, 'mapg'), ('c1', 'map', 1, '${modeGroup}');
  `);
  return { db, curated, modeGroup };
}

for (const wrapped of [false, true]) {
  test(`0075 merges hero and map groups into entity_groups and loses nothing (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const { db, curated, modeGroup } = seedBefore0075();
    const q = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
    const picks = () => q("SELECT goal_id, cue_id, slot, position, ref_id FROM item_scope ORDER BY goal_id, cue_id, slot, position");
    const groupsBefore = q("SELECT id, name, kind, archived_at FROM hero_groups WHERE kind IN ('curated', 'custom') ORDER BY id");
    const mapGroupsBefore = q("SELECT id, game_id, mode_id, name, archived_at FROM map_groups ORDER BY id");
    const heroMembersBefore = q("SELECT group_id, hero_id, valid_from, only_when, valid_until FROM hero_group_members ORDER BY group_id, hero_id, valid_from");
    const mapMembersBefore = q("SELECT group_id, map_id FROM map_group_members ORDER BY group_id, map_id");
    const before = picks();
    const sql = readFileSync(new URL("0075_entity_groups.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    assert.deepEqual(picks(), before, "every pick keeps its ref_id, slot and order");
    assert.deepEqual(q("SELECT id, name, kind, archived_at FROM hero_groups WHERE kind IN ('curated', 'custom') ORDER BY id"), groupsBefore);
    assert.deepEqual(q("SELECT id, game_id, mode_id, name, archived_at FROM map_groups ORDER BY id"), mapGroupsBefore, "the map_groups view reads as before");
    assert.deepEqual(q("SELECT group_id, hero_id, valid_from, only_when, valid_until FROM hero_group_members ORDER BY group_id, hero_id, valid_from"), heroMembersBefore);
    assert.deepEqual(q("SELECT group_id, map_id FROM map_group_members ORDER BY group_id, map_id"), mapMembersBefore);
    assert.deepEqual(db.prepare("SELECT member_kind FROM entity_groups WHERE id IN (?, 'mapg', 'mine') ORDER BY id").all(curated).map((r) => r.member_kind).sort(), ["hero", "hero", "map"]);
    assert.ok(db.prepare("SELECT mode_id FROM ow_map_group_modes WHERE group_id = ?").get(modeGroup));
    const cols = db.prepare("PRAGMA table_info(item_scope)").all().map((c) => c.name);
    assert.ok(!cols.includes("map_group_id"), "map_group_id is gone");
    for (const gone of ["custom_hero_groups", "custom_hero_group_members"]) assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?").get(gone).n, 0, gone);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '\\_stash\\_%' ESCAPE '\\'").get().n, 0);
  });
}

test("0075: a group only holds entities of its own game and kind, and a pick's kind decides its slot", () => {
  const { db } = seedBefore0075();
  db.exec(readFileSync(new URL("0075_entity_groups.sql", dir), "utf8"));
  addOtherGame(db);
  const member = (g, e) => db.prepare("INSERT INTO entity_group_members (group_id, entity_id) VALUES (?, ?)").run(g, e);
  member("mine", heroId("Ana"));
  assert.throws(() => member("mine", mapId("Busan")), /game and kind/, "a map in a hero group");
  assert.throws(() => member("mapg", heroId("Ana")), /game and kind/, "a hero in a map group");
  assert.throws(() => member("mine", "g2hero"), /game and kind/, "another game's hero");
  const scope = (cue, slot, g) => db.prepare("INSERT INTO item_scope (cue_id, slot, position, group_id) VALUES (?, ?, 9, ?)").run(cue, slot, g);
  scope("c1", "enemy", "mine");
  assert.throws(() => scope("c1", "map", "mine"), /kind is not allowed/, "a hero group in the map slot");
  assert.throws(() => scope("c1", "me", "mapg"), /kind is not allowed/, "a map group in a hero slot");
  // Every kind of group has one place now: a group of another game's lanes needs no new table.
  db.exec(`
    INSERT INTO game_slots (game_id, slot) VALUES ('g2', 'lane');
    INSERT INTO game_slot_kinds (game_id, slot, kind) VALUES ('g2', 'lane', 'part_group');
    INSERT INTO entity_groups (id, game_id, kind, member_kind, name) VALUES ('g2lanes', 'g2', 'curated', 'part', 'Lanes');
    INSERT INTO entity_group_members (group_id, entity_id) VALUES ('g2lanes', 'g2laning');
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c2', 'u', 'g2', 'if', 'then');
  `);
  scope("c2", "lane", "g2lanes");
});

// ---- 0076: matches split into a neutral core and ow_matches ----

function seedBefore0076() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0076")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const kiriko = heroId("Kiriko");
  const ana = heroId("Ana");
  const part = db.prepare("SELECT id FROM ow_map_parts WHERE map_id = ? ORDER BY id LIMIT 1").get(lijiang).id;
  const control = modeId("control");
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U'), ('v', 'v@example.com', 'V');
    INSERT INTO ow_game_patches (id, game_id, released_at, version, wipes_replays, confirmed) VALUES ('p1', '${ow}', '2026-12-01T00:00:00Z', 'x', 1, 1);
    INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('g1', 'u', '${ow}', 'Goal', 80), ('g2', 'u', '${ow}', 'Done goal', 80);
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c1', 'u', '${ow}', 'if', 'then'), ('c2', 'u', '${ow}', 'if2', 'then2');
    -- Fully filled in, with a patch; the same map as the next game.
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id, format_id, competitive, stack_size, replay_code, result, patch_id, reviewed_at, coming_in_skipped, no_lesson, legacy_note, source)
      VALUES ('m1', 'u', '${ow}', '2026-12-03T00:00:00Z', '${lijiang}', '${control}', '${formatId("5v5_role")}', 1, 3, 'AB12CD', 'win', 'p1', '2026-12-03T01:00:00Z', 1, 1, 'note', 'owdb');
    -- Bare minimum: every optional column empty.
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id) VALUES ('m2', 'u', '${ow}', '2026-12-04T00:00:00Z', '${lijiang}', '${control}');
    -- Another player's game, and a quick play game with no format.
    INSERT INTO matches (id, user_id, game_id, played_at, map_id, mode_id, competitive) VALUES ('m3', 'v', '${ow}', '2026-12-05T00:00:00Z', '${mapId("Busan")}', '${control}', 0);
    -- m1: two heroes, the second with a map segment and a focus count; allies and enemies, one with a part.
    INSERT INTO match_heroes (id, match_id, hero_id, goal_id, ordinal) VALUES ('mh1', 'm1', '${kiriko}', NULL, 0), ('mh2', 'm1', '${ana}', 'g1', 1), ('mh3', 'm2', '${kiriko}', 'g1', 0);
    INSERT INTO match_hero_parts (match_hero_id, part_id) VALUES ('mh2', '${part}');
    INSERT INTO match_others (id, match_id, side, hero_id, part_id) VALUES ('o1', 'm1', 'ally', '${ana}', NULL), ('o2', 'm1', 'enemy', '${kiriko}', '${part}'), ('o3', 'm2', 'enemy', '${ana}', NULL);
    INSERT INTO goal_counts (id, match_id, match_hero_id, goal_id, kind, correct, total, note) VALUES ('k1', 'm1', 'mh2', 'g1', 'focus', 3, 4, 'n'), ('k2', 'm2', 'mh3', 'g1', 'focus', 1, 2, NULL);
    -- A spot check of a done goal, about a hero played in the game.
    INSERT INTO goal_counts (id, match_id, hero_id, goal_id, kind, correct, total) VALUES ('k3', 'm1', '${kiriko}', 'g2', 'check', 2, 2);
    INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES ('cg1', 'c1', 'm1', 'applied', '2026-12-03T01:00:00Z'), ('cg2', 'c2', 'm1', 'missed', '2026-12-03T01:00:00Z'), ('cg3', 'c1', 'm2', 'late', '2026-12-04T01:00:00Z');
    INSERT INTO cue_grade_gaps (cue_id, match_id, old_status) VALUES ('c2', 'm2', 'due');
    INSERT INTO cue_revisions (id, cue_id, match_id, before_if, before_then) VALUES ('r1', 'c1', 'm1', 'old if', 'old then');
    INSERT INTO checkins (id, user_id, match_id, game_id, phase, valence, arousal) VALUES ('ck1', 'u', 'm1', '${ow}', 'coming_in', 1, 0), ('ck2', 'u', NULL, '${ow}', 'now', 0, 0);
    UPDATE cues SET made_in_match_id = 'm1' WHERE id = 'c2';
    UPDATE goals SET made_in_match_id = 'm2' WHERE id = 'g1';
  `);
  return { db, kiriko, ana, part };
}

const MATCH_KIDS = ["match_heroes", "match_hero_parts", "match_others", "goal_counts", "checkins", "cue_grades", "cue_grade_gaps", "cue_revisions"];
const OLD_MATCH_COLS = "id, user_id, game_id, played_at, map_id, mode_id, result, replay_code, patch_id, reviewed_at, created_at, updated_at, format_id, competitive, stack_size, legacy_note, source, coming_in_skipped, no_lesson";

for (const wrapped of [false, true]) {
  test(`0076 splits matches into matches + ow_matches and loses no row (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const { db, kiriko, part } = seedBefore0076();
    const q = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
    const kids = () => JSON.stringify(MATCH_KIDS.map((t) => q(`SELECT * FROM ${t} ORDER BY 1, 2`)));
    const matchesBefore = q(`SELECT ${OLD_MATCH_COLS} FROM matches ORDER BY id`);
    const madeInBefore = JSON.stringify([q("SELECT id, made_in_match_id FROM cues ORDER BY id"), q("SELECT id, made_in_match_id FROM goals ORDER BY id")]);
    const kidsBefore = kids();
    const sql = readFileSync(new URL("0076_ow_matches.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);

    assert.deepEqual(q(`SELECT ${OLD_MATCH_COLS} FROM ow_match_log ORDER BY id`), matchesBefore, "the view reads exactly as matches did");
    assert.equal(kids(), kidsBefore, "every child row is back, unchanged");
    assert.equal(JSON.stringify([q("SELECT id, made_in_match_id FROM cues ORDER BY id"), q("SELECT id, made_in_match_id FROM goals ORDER BY id")]), madeInBefore);
    const cols = db.prepare("PRAGMA table_info(matches)").all().map((c) => c.name);
    for (const gone of ["map_id", "mode_id", "format_id", "patch_id", "competitive", "stack_size"]) assert.ok(!cols.includes(gone), `${gone} left matches`);
    assert.equal(q("SELECT * FROM ow_matches").length, 3);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '\\_stash\\_%' ESCAPE '\\' OR name IN ('matches_game_ins', 'matches_game_upd')").get().n, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");

    // The rules moved with the columns.
    addOtherGame(db);
    const ins = (id, map, mode) => {
      db.exec(`INSERT INTO matches (id, user_id, game_id, played_at) VALUES ('${id}', 'u', '${ow}', '2026-12-06T00:00:00Z')`);
      db.exec(`INSERT INTO ow_matches (match_id, map_id, mode_id) VALUES ('${id}', '${map}', '${mode}')`);
    };
    assert.throws(() => ins("x1", "g2map", modeId("control")), /another game/);
    db.exec("DELETE FROM matches WHERE id = 'x1'");
    assert.throws(() => ins("x2", mapId("Busan"), "g2mode"), /another game/);
    db.exec("DELETE FROM matches WHERE id = 'x2'");
    assert.throws(() => db.exec("UPDATE ow_matches SET map_id = 'g2map' WHERE match_id = 'm1'"), /another game/);
    assert.throws(() => db.exec("UPDATE ow_matches SET patch_id = 'nope' WHERE match_id = 'm1'"), /FOREIGN KEY|another game/);
    assert.throws(() => db.exec("UPDATE matches SET game_id = 'g2' WHERE id = 'm1'"), /cannot change/);
    // Game checks on the children are back, and read the map from ow_matches.
    assert.throws(() => db.exec("INSERT INTO match_hero_parts (match_hero_id, part_id) VALUES ('mh3', 'g2laning')"), /not on the map/);
    assert.throws(() => db.exec(`INSERT INTO match_others (id, match_id, side, hero_id, part_id) VALUES ('ox', 'm3', 'ally', '${kiriko}', '${part}')`), /another game|not on the map/);
    assert.throws(() => db.exec("INSERT INTO match_others (id, match_id, side, hero_id) VALUES ('oy', 'm1', 'enemy', 'g2hero')"), /another game/);
    db.exec("INSERT INTO games (id, slug, name) VALUES ('g3', 'third', 'Third')");
    db.exec("INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('g3goal', 'u', 'g3', 'Other', 80)");
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, goal_id, kind, correct, total) VALUES ('x', 'm2', 'g3goal', 'check', 1, 1)"), /different games/);
    assert.throws(() => db.exec("INSERT INTO checkins (id, user_id, match_id, game_id, phase, valence, arousal) VALUES ('cx', 'u', 'm1', 'g3', 'now', 0, 0)"), /another game/);
    assert.throws(() => db.exec("UPDATE goals SET made_in_match_id = 'm1' WHERE id = 'g3goal'"), /another game/);

    // Deleting a match still takes its children, its ow_matches row and its check-ins with it.
    db.exec("DELETE FROM matches WHERE id = 'm1'");
    for (const t of [...MATCH_KIDS.filter((k) => k !== "match_hero_parts"), "ow_matches"]) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE match_id = 'm1'`).get().n, 0, t);
    assert.equal(db.prepare("SELECT made_in_match_id FROM cues WHERE id = 'c2'").get().made_in_match_id, null, "a cue made in a deleted game stays");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM match_hero_parts").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM checkins WHERE id = 'ck2'").get().n, 1, "a check-in with no game stays");
  });
}

// ---- 0077: match_heroes / match_others / match_hero_parts become match_picks ----

function seedBefore0077({ position = false } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0077")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const [kiriko, ana, orisa] = [heroId("Kiriko"), heroId("Ana"), heroId("Orisa")];
  const lijiangParts = db.prepare("SELECT id FROM ow_map_parts WHERE map_id = ? ORDER BY id").all(lijiang).map((r) => r.id);
  const control = modeId("control");
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U'), ('v', 'v@example.com', 'V');
    INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('g1', 'u', '${ow}', 'Goal', 80), ('g2', 'u', '${ow}', 'Shared goal', 80), ('g3', 'u', '${ow}', 'Done goal', 80);
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c1', 'u', '${ow}', 'if', 'then');
    INSERT INTO matches (id, user_id, game_id, played_at, source, reviewed_at, created_at) VALUES
      ('m1', 'u', '${ow}', '2026-12-03T00:00:00Z', 'owdb', '2026-12-03T01:00:00Z', '2026-12-03T00:00:01Z'),
      ('m2', 'u', '${ow}', '2026-12-04T00:00:00Z', 'app', NULL, '2026-12-04T00:00:01Z'),
      ('m3', 'v', '${ow}', '2026-12-05T00:00:00Z', 'app', NULL, '2026-12-05T00:00:01Z');
    INSERT INTO ow_matches (match_id, map_id, mode_id, competitive, stack_size) VALUES
      ('m1', '${lijiang}', '${control}', 1, 3), ('m2', '${mapId("Busan")}', '${control}', 0, NULL), ('m3', '${lijiang}', '${control}', 1, NULL);
    -- m1: three hero rows (one hero twice, on different segments), two sharing a goal; allies and enemies,
    -- the same hero on both sides, one with a segment.
    INSERT INTO match_heroes (id, match_id, hero_id, goal_id, ordinal) VALUES
      ('mh1', 'm1', '${kiriko}', 'g2', 0), ('mh2', 'm1', '${ana}', 'g2', 1), ('mh3', 'm1', '${kiriko}', NULL, 2), ('mh4', 'm2', '${orisa}', 'g1', 0);
    INSERT INTO match_hero_parts (match_hero_id, part_id) VALUES ('mh1', '${lijiangParts[0]}'), ('mh1', '${lijiangParts[1]}'), ('mh2', '${lijiangParts[1]}');
    INSERT INTO match_others (id, match_id, side, hero_id, part_id) VALUES
      ('o1', 'm1', 'ally', '${ana}', NULL), ('o2', 'm1', 'ally', '${orisa}', '${lijiangParts[0]}'), ('o3', 'm1', 'enemy', '${kiriko}', NULL),
      ('o4', 'm1', 'enemy', '${ana}', '${lijiangParts[1]}'), ('o5', 'm2', 'enemy', '${kiriko}', NULL), ('o6', 'm3', 'ally', '${ana}', NULL);
    -- Focus counts (two on one game sharing a goal), and spot checks: one on a hero played, one naming a hero
    -- an edit has since taken out of the game, one with no hero (imported before heroes were recorded).
    INSERT INTO goal_counts (id, match_id, match_hero_id, goal_id, kind, correct, total, note) VALUES
      ('k1', 'm1', 'mh1', 'g2', 'focus', 3, 4, 'n1'), ('k2', 'm1', 'mh2', 'g2', 'focus', 1, 2, NULL), ('k3', 'm2', 'mh4', 'g1', 'focus', 0, 0, NULL);
    INSERT INTO goal_counts (id, match_id, hero_id, goal_id, kind, correct, total) VALUES ('k4', 'm1', '${kiriko}', 'g3', 'check', 2, 2);
    INSERT INTO goal_counts (id, match_id, hero_id, goal_id, kind, correct, total) VALUES ('k5', 'm2', '${orisa}', 'g3', 'check', 1, 3);
    DELETE FROM match_heroes WHERE id = 'mh4';
    INSERT INTO goal_counts (id, match_id, goal_id, kind, correct, total) VALUES ('k6', 'm3', 'g3', 'check', 4, 5);
    INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES ('cg1', 'c1', 'm1', 'applied', '2026-12-03T01:00:00Z');
    INSERT INTO cue_grade_gaps (cue_id, match_id, old_status) VALUES ('c1', 'm2', 'due');
  `);
  if (position) db.exec(`INSERT INTO ow_game_positions (id, game_id, slug, name) VALUES ('pos', '${ow}', 'p', 'P'); UPDATE match_heroes SET position_id = 'pos' WHERE id = 'mh1'`);
  return { db, kiriko, ana, orisa, parts: lijiangParts };
}

for (const wrapped of [false, true]) {
  test(`0077 turns hero, other and part rows into picks and loses nothing (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const { db, kiriko, ana, parts } = seedBefore0077();
    const q = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
    const old = {
      heroes: q("SELECT id, match_id, hero_id, goal_id, ordinal, created_at FROM match_heroes ORDER BY id"),
      others: q("SELECT id, match_id, side, hero_id, part_id, created_at FROM match_others ORDER BY id"),
      parts: q("SELECT match_hero_id, part_id FROM match_hero_parts ORDER BY 1, 2"),
      counts: q("SELECT id, match_id, match_hero_id, hero_id, goal_id, kind, correct, total, note, created_at FROM goal_counts ORDER BY id"),
      log: q("SELECT * FROM ow_match_log ORDER BY id"),
      kids: JSON.stringify(["cue_grades", "cue_grade_gaps"].map((t) => q(`SELECT * FROM ${t} ORDER BY 1, 2`))),
    };
    assert.equal(old.counts.length, 5, "seed: two focus counts and three spot checks");
    const sql = readFileSync(new URL("0077_match_picks.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);

    // The compat views read exactly what the old tables held.
    assert.deepEqual(q("SELECT id, match_id, hero_id, goal_id, ordinal, created_at FROM match_heroes ORDER BY id"), old.heroes);
    assert.deepEqual(q("SELECT id, match_id, side, hero_id, part_id, created_at FROM match_others ORDER BY id"), old.others);
    assert.deepEqual(q("SELECT match_hero_id, part_id FROM match_hero_parts ORDER BY 1, 2"), old.parts);
    assert.deepEqual(q("SELECT * FROM ow_match_log ORDER BY id"), old.log, "the map comes from the map pick");
    assert.equal(JSON.stringify(["cue_grades", "cue_grade_gaps"].map((t) => q(`SELECT * FROM ${t} ORDER BY 1, 2`))), old.kids);
    // Counts: same ids and numbers, now on pick_id / entity_id (ids kept, so each still hangs off its hero row).
    assert.deepEqual(
      q("SELECT id, match_id, pick_id AS match_hero_id, entity_id AS hero_id, goal_id, kind, correct, total, note, created_at FROM goal_counts ORDER BY id"),
      old.counts,
    );
    // Shape: one map pick per game, picks in order, allies/enemies ordered within a side.
    assert.equal(q("SELECT COUNT(*) AS n FROM match_picks WHERE slot = 'map'")[0].n, 3);
    assert.deepEqual(q("SELECT id, ordinal FROM match_picks WHERE match_id = 'm1' AND slot = 'ally' ORDER BY ordinal"), [{ id: "o1", ordinal: 0 }, { id: "o2", ordinal: 1 }]);
    assert.deepEqual(q("SELECT id FROM match_picks WHERE match_id = 'm1' AND slot = 'me' ORDER BY ordinal").map((r) => r.id), ["mh1", "mh2", "mh3"]);
    assert.deepEqual(q("SELECT part_id FROM ow_pick_parts WHERE pick_id = 'o2'"), [{ part_id: parts[0] }]);
    assert.equal(q("SELECT COUNT(*) AS n FROM ow_pick_parts")[0].n, 5);
    // The goal-credit split rule's input: segments per hero row.
    assert.deepEqual(q("SELECT part_id FROM match_hero_parts WHERE match_hero_id = 'mh1' ORDER BY part_id").map((r) => r.part_id), [parts[0], parts[1]]);
    // Gone: the old tables (now views), map_id on ow_matches, and every stash.
    for (const t of ["match_heroes", "match_others", "match_hero_parts"]) assert.equal(q(`SELECT type FROM sqlite_master WHERE name = '${t}'`)[0].type, "view", t);
    assert.ok(!db.prepare("PRAGMA table_info(ow_matches)").all().some((c) => c.name === "map_id"));
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '\\_stash\\_%' ESCAPE '\\'").get().n, 0);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.deepEqual(q("SELECT slot, kind, concrete FROM game_slot_kinds WHERE concrete = 1 ORDER BY slot, kind"), [
      { slot: "ally", kind: "hero", concrete: 1 }, { slot: "enemy", kind: "hero", concrete: 1 }, { slot: "map", kind: "map", concrete: 1 }, { slot: "me", kind: "hero", concrete: 1 },
    ]);

    // The rules. A pick is a concrete entity of the match's game that the slot takes.
    addOtherGame(db);
    const pick = (id, slot, entity, extra = "") => db.exec(`INSERT INTO match_picks (id, match_id, slot, entity_id${extra ? ", goal_id" : ""}) VALUES ('${id}', 'm1', '${slot}', '${entity}'${extra ? `, '${extra}'` : ""})`);
    assert.throws(() => pick("x1", "me", "g2hero"), /another game/);
    assert.throws(() => pick("x2", "me", db.prepare("SELECT id FROM entities WHERE kind = 'role' LIMIT 1").get().id), /kind is not recorded|another game/); // a role is not concrete
    assert.throws(() => pick("x3", "map", kiriko), /kind is not recorded/);
    assert.throws(() => pick("x4", "ally", lijiang), /kind is not recorded/);
    assert.throws(() => pick("x5", "nope", kiriko), /kind is not recorded/);
    assert.throws(() => pick("x6", "ally", kiriko, "g1"), /focus subject/);
    db.exec("INSERT INTO games (id, slug, name) VALUES ('g3', 'third', 'Third')");
    db.exec("INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('g3goal', 'u', 'g3', 'Other', 80)");
    assert.throws(() => pick("x7", "me", kiriko, "g3goal"), /another game/);
    assert.throws(() => db.exec("UPDATE match_picks SET entity_id = 'g2map' WHERE id = 'map-m1'"), /another game/);
    // A segment must be on the map the game was played on.
    assert.throws(() => db.exec(`INSERT INTO ow_pick_parts (pick_id, part_id) VALUES ('mh3', '${db.prepare("SELECT id FROM ow_map_parts WHERE map_id = ? LIMIT 1").get(mapId("Busan")).id}')`), /not on the map/);
    assert.throws(() => db.exec("INSERT INTO ow_pick_parts (pick_id, part_id) VALUES ('mh3', 'g2laning')"), /not on the map/);
    // A focus count hangs off a hero pick of its own game; a spot check names a hero played.
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, pick_id, goal_id, kind, correct, total) VALUES ('y1', 'm1', 'o1', 'g1', 'focus', 1, 1)"), /not played/);
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, pick_id, goal_id, kind, correct, total) VALUES ('y2', 'm2', 'mh3', 'g1', 'focus', 1, 1)"), /not played/);
    assert.throws(() => db.exec(`INSERT INTO goal_counts (id, match_id, entity_id, goal_id, kind, correct, total) VALUES ('y3', 'm1', '${heroId("Orisa")}', 'g1', 'check', 1, 1)`), /not played/);
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, goal_id, kind, correct, total) VALUES ('y4', 'm2', 'g3goal', 'check', 1, 1)"), /different games/);
    assert.throws(() => db.exec("INSERT INTO goal_counts (id, match_id, pick_id, goal_id, kind, correct, total) VALUES ('y5', 'm1', 'mh1', 'g2', 'focus', 1, 1)"), /UNIQUE/);
    assert.throws(() => db.exec("UPDATE goal_counts SET correct = 9 WHERE id = 'k1'"), /CHECK/);
    // Edit-a-game rewrite: deleting a game's picks takes its focus counts and segments, not its spot checks.
    db.exec("DELETE FROM match_picks WHERE match_id = 'm1'");
    assert.deepEqual(q("SELECT id FROM goal_counts WHERE match_id = 'm1'"), [{ id: "k4" }]);
    assert.equal(q("SELECT COUNT(*) AS n FROM ow_pick_parts WHERE pick_id IN ('mh1', 'mh2', 'o2', 'o4')")[0].n, 0);
    // Deleting a match takes every pick with it.
    db.exec("DELETE FROM matches WHERE id = 'm2'");
    assert.equal(q("SELECT COUNT(*) AS n FROM match_picks WHERE match_id = 'm2'")[0].n, 0);
    assert.ok(ana);
  });
}

test("0077 stops before changing anything when a hero row has a position", () => {
  const { db } = seedBefore0077({ position: true });
  assert.throws(() => db.exec(readFileSync(new URL("0077_match_picks.sql", dir), "utf8")), /NOT NULL/);
  // Nothing changed: the old tables are still tables.
  assert.equal(db.prepare("SELECT type FROM sqlite_master WHERE name = 'match_heroes'").get().type, "table");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM match_heroes").get().n, 3);
});

// ---- 0078: cues.part_id becomes a 'part' pick in item_scope ----

function seedBefore0078() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0078")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const busan = mapId("Busan");
  const parts = db.prepare("SELECT id FROM ow_map_parts WHERE map_id = ? ORDER BY ordinal").all(busan).map((r) => r.id);
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO matches (id, user_id, game_id, played_at) VALUES ('m', 'u', '${ow}', '2026-12-03T00:00:00Z');
    INSERT INTO ow_matches (match_id, mode_id) VALUES ('m', '${modeId("control")}');
    INSERT INTO match_picks (id, match_id, slot, entity_id) VALUES ('map-m', 'm', 'map', '${busan}');
    -- c1: a map and a part; c2: no part; c3: a part with no map pick (older data).
    INSERT INTO cues (id, user_id, game_id, if_text, then_text, part_id, state) VALUES
      ('c1', 'u', '${ow}', 'if1', 'then1', '${parts[0]}', 'learning'),
      ('c2', 'u', '${ow}', 'if2', 'then2', NULL, 'learned'),
      ('c3', 'u', '${ow}', 'if3', 'then3', '${parts[1]}', 'learning');
    INSERT INTO item_scope (cue_id, slot, position, entity_id) VALUES ('c1', 'map', 0, '${busan}'), ('c2', 'enemy', 0, '${heroId("Orisa")}');
    INSERT INTO cue_grades (id, cue_id, match_id, grade, graded_at) VALUES ('cg1', 'c1', 'm', 'applied', '2026-12-03T01:00:00Z'), ('cg2', 'c3', 'm', 'missed', '2026-12-03T01:00:00Z');
    INSERT INTO cue_revisions (id, cue_id, match_id, before_if, before_then) VALUES ('r1', 'c1', 'm', 'old', 'old');
  `);
  return { db, busan, parts };
}

for (const wrapped of [false, true]) {
  test(`0078 moves each cue's part into a part pick and loses nothing (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const { db, parts } = seedBefore0078();
    const q = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
    const cueCols = "id, user_id, game_id, if_text, then_text, due_at, interval_days, ease, automatic_streak, state, archived_at, created_at, updated_at, source, made_in_match_id";
    const cuesBefore = q(`SELECT ${cueCols} FROM cues ORDER BY id`);
    const kids = () => JSON.stringify(["cue_grades", "cue_revisions"].map((t) => q(`SELECT * FROM ${t} ORDER BY 1`)).concat([q("SELECT * FROM item_scope WHERE slot != 'part' ORDER BY cue_id, slot, position")]));
    const kidsBefore = kids();
    const sql = readFileSync(new URL("0078_cue_part_pick.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);

    assert.deepEqual(q(`SELECT ${cueCols} FROM cues ORDER BY id`), cuesBefore, "every cue column but part_id is unchanged");
    assert.ok(!db.prepare("PRAGMA table_info(cues)").all().some((c) => c.name === "part_id"));
    assert.deepEqual(
      q("SELECT cue_id, ref_id, position FROM item_scope WHERE slot = 'part' ORDER BY cue_id"),
      [{ cue_id: "c1", ref_id: parts[0], position: 0 }, { cue_id: "c3", ref_id: parts[1], position: 0 }],
    );
    const kidsAfter = kids();
    assert.equal(kidsAfter, kidsBefore, "grades, revisions and the other picks are untouched");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");

    // Rules: a part pick is of the cue's game, kind 'part', on cues only.
    addOtherGame(db);
    assert.throws(() => db.exec("INSERT INTO item_scope (cue_id, slot, entity_id, position) VALUES ('c2', 'part', 'g2laning', 0)"), /game/);
    assert.throws(() => db.exec(`INSERT INTO item_scope (cue_id, slot, entity_id, position) VALUES ('c2', 'part', '${heroId("Kiriko")}', 0)`), /kind/);
    assert.throws(() => db.exec(`INSERT INTO item_scope (cue_id, slot, entity_id, position) VALUES ('c2', 'map', '${parts[0]}', 0)`), /kind/);
    db.exec("INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('g', 'u', '" + ow + "', 'G', 80)");
    assert.throws(() => db.exec(`INSERT INTO item_scope (goal_id, slot, entity_id, position) VALUES ('g', 'part', '${parts[0]}', 0)`), /focus-subject/);
    db.exec(`INSERT INTO item_scope (cue_id, slot, entity_id, position) VALUES ('c2', 'part', '${parts[0]}', 0)`);
    // Deleting a cue takes its part pick.
    db.exec("DELETE FROM cues WHERE id = 'c1'");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_scope WHERE cue_id = 'c1'").get().n, 0);
  });
}

test("0078 stops before dropping the column when a part has no entity", () => {
  const { db } = seedBefore0078();
  db.exec("PRAGMA foreign_keys = OFF; DELETE FROM entities WHERE id = (SELECT part_id FROM cues WHERE id = 'c3'); PRAGMA foreign_keys = ON");
  assert.throws(() => db.exec(readFileSync(new URL("0078_cue_part_pick.sql", dir), "utf8")), /NOT NULL/);
});

// ---- 0081: Attack, Defense and OT leave the per-map parts; sections and formats ----

function seedBefore0081() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().filter((f) => f < "0081")) applyFile(db, readFileSync(new URL(f, dir), "utf8"));
  const dorado = mapId("Dorado");
  const part = (slug) => db.prepare("SELECT id FROM ow_map_parts WHERE map_id = ? AND slug = ?").get(dorado, slug).id;
  const [att, def, ot] = ["attack", "defense", "ot"].map(part);
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO matches (id, user_id, game_id, played_at) VALUES ('m', 'u', '${ow}', '2026-12-03T00:00:00Z');
    INSERT INTO ow_matches (match_id, mode_id) VALUES ('m', '${modeId("escort")}');
    INSERT INTO match_picks (id, match_id, slot, entity_id) VALUES ('map-m', 'm', 'map', '${dorado}');
    INSERT INTO match_picks (id, match_id, slot, entity_id) VALUES ('h1', 'm', 'me', '${heroId("Kiriko")}'), ('h2', 'm', 'me', '${heroId("Ana")}');
    INSERT INTO ow_pick_parts (pick_id, part_id) VALUES ('h1', '${att}'), ('h1', '${def}'), ('h1', '${ot}'), ('h2', '${def}');
    INSERT INTO cues (id, user_id, game_id, if_text, then_text, state) VALUES
      ('c1', 'u', '${ow}', 'if1', 'then1', 'learning'), ('c2', 'u', '${ow}', 'if2', 'then2', 'learning');
    INSERT INTO item_scope (cue_id, slot, position, entity_id) VALUES ('c1', 'map', 0, '${dorado}'), ('c1', 'part', 0, '${def}'), ('c2', 'part', 0, '${att}');
  `);
  return { db, dorado, att, def, ot };
}

for (const wrapped of [false, true]) {
  test(`0081 moves sides and OT to situations and loses nothing (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const { db, dorado } = seedBefore0081();
    const sql = readFileSync(new URL("0081_ow_sections_situations_formats.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    const q = (s) => db.prepare(s).all().map((r) => ({ ...r }));
    const slugOf = (id) => db.prepare("SELECT slug FROM ow_situations WHERE id = ?").get(id)?.slug;
    assert.deepEqual(q("SELECT pick_id, situation_id FROM ow_pick_situations ORDER BY pick_id, situation_id").map((r) => [r.pick_id, slugOf(r.situation_id)]).sort(), [["h1", "attack"], ["h1", "defense"], ["h1", "ot"], ["h2", "defense"]]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ow_pick_parts").get().n, 0, "no pick keeps an old per-map part");
    assert.deepEqual(q("SELECT cue_id, entity_id FROM item_scope WHERE slot = 'part' ORDER BY cue_id").map((r) => [r.cue_id, slugOf(r.entity_id)]), [["c1", "defense"], ["c2", "attack"]]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM item_scope WHERE slot = 'map'").get().n, 1, "other scopes untouched");
    // The old per-map parts are gone from Dorado, sections are in, and parts and situations are entities.
    assert.deepEqual(q("SELECT slug, kind FROM ow_map_parts WHERE map_id = '" + dorado + "' ORDER BY ordinal"), [{ slug: "1st", kind: "stage" }, { slug: "2nd", kind: "stage" }, { slug: "3rd", kind: "stage" }, ...["r1", "r2", "r3", "r4", "r5", "r6", "r7"].map((slug) => ({ slug, kind: "round" }))]);
    assert.deepEqual(db.prepare("SELECT kind FROM entities WHERE slug = 'dorado/1st'").get().kind, "part");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entities WHERE kind = 'situation'").get().n, 3);
    // The old read shapes list every part of a pick, stages and situations alike.
    assert.deepEqual(q("SELECT part_id FROM match_hero_parts WHERE match_hero_id = 'h2'").map((r) => slugOf(r.part_id)), ["defense"]);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    // Formats carry team size and queue.
    assert.deepEqual(q("SELECT slug, team_size, queue FROM ow_game_formats ORDER BY slug"), [
      { slug: "5v5_role", team_size: 5, queue: "role" }, { slug: "6v6_open", team_size: 6, queue: "open" }, { slug: "6v6_role", team_size: 6, queue: "role" },
    ]);
    // Rules: a pick's situation must be of the match's game; a goal can't be scoped by one.
    addOtherGame(db);
    db.exec("INSERT INTO ow_situations (id, game_id, slug, name, kind) VALUES ('g2side', 'g2', 'attack', 'Attack', 'side')");
    assert.throws(() => db.exec("INSERT INTO ow_pick_situations (pick_id, situation_id) VALUES ('h1', 'g2side')"), /another game/);
  });
}

test("every Escort and Hybrid map has three sections and no per-map side rows", () => {
  const db = migrated();
  const maps = db.prepare("SELECT m.id, m.name FROM ow_maps m JOIN ow_game_modes md ON md.id = m.mode_id WHERE md.slug IN ('escort', 'hybrid')").all();
  assert.equal(maps.length, 17);
  for (const m of maps) {
    const slugs = db.prepare("SELECT slug FROM ow_map_parts WHERE map_id = ? ORDER BY ordinal").all(m.id).map((r) => r.slug);
    assert.deepEqual(slugs, ["1st", "2nd", "3rd", "r1", "r2", "r3", "r4", "r5", "r6", "r7"], m.name);
  }
});

test("0081 stops before deleting when a pick link did not come across", () => {
  const { db } = seedBefore0081();
  // Break the copy step in the SQL text: the check must refuse to go on to the deletes.
  const sql = readFileSync(new URL("0081_ow_sections_situations_formats.sql", dir), "utf8");
  const copy = "SELECT pp.pick_id, o.situation_id FROM ow_pick_parts AS pp INNER JOIN _old AS o ON o.part_id = pp.part_id;";
  const broken = sql.replace(copy, copy.replace("pp.part_id;", "pp.part_id AND 0;"));
  assert.notEqual(broken, sql);
  assert.throws(() => db.exec(broken), /NOT NULL/);
});

// ---- 0084: the ow_* fact tables lose game_id ----

// A database at 0083 with a game's worth of rows in every table that points at
// a fact table (and the tables that hang off entities).
function seedBefore0084() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  applyMigrations(db, (f) => f < "0084");
  const dorado = mapId("Dorado");
  const att = db.prepare("SELECT id FROM ow_situations WHERE slug = 'attack'").get().id;
  const first = db.prepare("SELECT id FROM ow_map_parts WHERE map_id = ? AND slug = '1st'").get(dorado).id;
  const patch = db.prepare("SELECT id FROM ow_game_patches ORDER BY released_at DESC LIMIT 1").get().id;
  const format = db.prepare("SELECT id FROM ow_game_formats LIMIT 1").get().id;
  const group = db.prepare("SELECT id FROM entity_groups LIMIT 1").get().id;
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('goal', 'u', '${ow}', 'G', 80);
    INSERT INTO matches (id, user_id, game_id, played_at) VALUES ('m', 'u', '${ow}', '2026-12-03T00:00:00Z');
    INSERT INTO ow_matches (match_id, mode_id, format_id, patch_id) VALUES ('m', '${modeId("escort")}', '${format}', '${patch}');
    INSERT INTO match_picks (id, match_id, slot, entity_id) VALUES ('map-m', 'm', 'map', '${dorado}');
    INSERT INTO match_picks (id, match_id, slot, entity_id, goal_id) VALUES ('h1', 'm', 'me', '${heroId("Kiriko")}', 'goal');
    INSERT INTO ow_match_parts (match_id, part_id) VALUES ('m', '${first}');
    INSERT INTO ow_pick_parts (pick_id, part_id) VALUES ('h1', '${first}');
    INSERT INTO ow_pick_situations (pick_id, situation_id) VALUES ('h1', '${att}');
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c1', 'u', '${ow}', 'if', 'then');
    INSERT INTO item_scope (cue_id, slot, position, entity_id) VALUES ('c1', 'me', 0, '${heroId("Kiriko")}'), ('c1', 'map', 0, '${dorado}'), ('c1', 'part', 0, '${first}');
    INSERT INTO ow_abilities (id, hero_id, slug, name, slot, valid_from, first_seen_at, last_seen_at)
      VALUES ('ab', '${heroId("Kiriko")}', 'swift-step', 'Swift Step', 'ability1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
    INSERT INTO ow_perks (id, hero_id, slug, name, tier, valid_from, first_seen_at, last_seen_at)
      VALUES ('pk', '${heroId("Kiriko")}', 'p', 'P', 'minor', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
    INSERT INTO ow_kit_sync (hero_id, synced_at) VALUES ('${heroId("Kiriko")}', '2026-12-01T00:00:00Z');
    INSERT INTO ow_fact_edits (table_name, row_id, field, edited_at) VALUES ('ow_ranks', 'x', 'icon_url', '2026-12-01T00:00:00Z');
    UPDATE ow_ranks SET icon_url = 'https://img.example/g.png' WHERE slug = 'gold';
  `);
  assert.ok(group);
  return db;
}

// Every row of every table that holds game data, except the dropped column.
const TABLES_0084 = [
  "entities", "entity_parent", "entity_groups", "entity_group_members", "item_scope", "match_picks", "matches", "ow_matches", "ow_match_parts", "ow_pick_parts", "ow_pick_situations",
  "ow_map_group_modes", "ow_map_parts", "ow_hero_roles", "ow_abilities", "ow_perks", "ow_kit_sync", "ow_fact_edits", "goals", "cues",
  "ow_heroes", "ow_maps", "ow_game_modes", "ow_game_formats", "ow_game_patches", "ow_seasons", "ow_ranks", "ow_rank_divisions", "ow_situations",
];
function snapshot0084(db) {
  const out = {};
  for (const t of TABLES_0084) {
    const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name).filter((c) => t.startsWith("ow_") ? c !== "game_id" : true);
    out[t] = db.prepare(`SELECT ${cols.join(", ")} FROM ${t} ORDER BY ${cols.join(", ")}`).all().map((r) => JSON.stringify(r));
  }
  return out;
}

for (const wrapped of [false, true]) {
  test(`0084 drops game_id from the ow_* tables and loses nothing (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const db = seedBefore0084();
    const before = snapshot0084(db);
    const sql = readFileSync(new URL("0084_ow_facts_drop_game_id.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    assert.deepEqual(snapshot0084(db), before, "every row, entity, child and pick is the same");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    // No fact table keeps a game_id; the old names still show one, the Overwatch id.
    for (const t of ["ow_heroes", "ow_maps", "ow_map_parts", "ow_game_modes", "ow_game_formats", "ow_game_patches", "ow_seasons", "ow_ranks", "ow_rank_divisions", "ow_situations"]) {
      assert.ok(!db.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === "game_id"), t);
    }
    assert.equal(db.prepare("SELECT DISTINCT game_id FROM heroes").all().map((r) => r.game_id).join(), ow);
    assert.equal(db.prepare("SELECT DISTINCT game_id FROM game_patches").get().game_id, ow);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('ow_game_positions', 'game_positions')").get().n, 0);
    // The rebuilt tables still feed entities, and the checks that remain still bite.
    db.exec("INSERT INTO ow_heroes (id, slug, name) VALUES ('newhero', 'newhero', 'New')");
    assert.equal(db.prepare("SELECT game_id FROM entities WHERE id = 'newhero'").get().game_id, ow);
    db.exec("DELETE FROM ow_heroes WHERE id = 'newhero'");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entities WHERE id = 'newhero'").get().n, 0);
    db.exec("INSERT INTO games (id, slug, name) VALUES ('g2', 'other', 'Other'); INSERT INTO matches (id, user_id, game_id, played_at) VALUES ('m2', 'u', 'g2', '2026-12-03T00:00:00Z')");
    assert.throws(() => db.exec(`INSERT INTO ow_matches (match_id, mode_id) VALUES ('m2', '${modeId("escort")}')`), /not an Overwatch match/);
    // The rank ladder works without a game.
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ow_rank_ladder").get().n, 40);
  });
}

test("0084 stops before it ends when a fact row does not come across", () => {
  const db = seedBefore0084();
  const sql = readFileSync(new URL("0084_ow_facts_drop_game_id.sql", dir), "utf8");
  const broken = sql.replace("INSERT INTO ow_heroes (id, slug, name, created_at, aliases, art_key) SELECT id, slug, name, created_at, aliases, art_key FROM _s_ow_heroes;", "INSERT INTO ow_heroes (id, slug, name, created_at, aliases, art_key) SELECT id, slug, name, created_at, aliases, art_key FROM _s_ow_heroes WHERE id <> 'none';\nDELETE FROM ow_heroes WHERE slug = 'tracer';");
  assert.notEqual(broken, sql);
  assert.throws(() => db.exec(broken));
});

// ---- 0087: roles and sub-roles become entity_groups rows ----

function seedBefore0087() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  applyMigrations(db, (f) => f < "0087");
  const support = db.prepare("SELECT id FROM ow_roles WHERE slug = 'support'").get().id;
  const damage = db.prepare("SELECT id FROM ow_roles WHERE slug = 'damage'").get().id;
  const medic = db.prepare("SELECT id FROM ow_subroles WHERE slug = 'medic'").get().id;
  const flanker = db.prepare("SELECT id FROM ow_subroles WHERE slug = 'flanker'").get().id;
  const sombra = heroId("Sombra");
  const curated = db.prepare("SELECT id FROM entity_groups WHERE kind = 'curated' AND member_kind = 'hero' LIMIT 1").get().id;
  db.exec(`
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U'), ('coach', 'c@example.com', 'C');
    INSERT INTO goals (id, user_id, game_id, title, target_pct) VALUES ('g1', 'u', '${ow}', 'Role goal', 80);
    INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c1', 'u', '${ow}', 'if', 'then');
    INSERT INTO item_scope (goal_id, slot, position, entity_id) VALUES ('g1', 'me', 0, '${support}');
    INSERT INTO item_scope (cue_id, slot, position, entity_id, group_id) VALUES
      ('c1', 'me', 0, '${medic}', NULL), ('c1', 'ally', 0, NULL, '${curated}'), ('c1', 'enemy', 0, '${heroId("Orisa")}', NULL);
    INSERT INTO coach_profiles (id, user_id) VALUES ('cp', 'coach');
    INSERT INTO coach_profile_picks (user_id, entity_id, position) VALUES ('coach', '${support}', 0), ('coach', '${heroId("Kiriko")}', 1);
    -- Sombra moved from Damage (Recon) to Support (Tactician) at the start of 2026.
    UPDATE ow_hero_roles SET valid_from = '2026-01-01T00:00:00Z' WHERE hero_id = '${sombra}';
    INSERT INTO ow_hero_roles (hero_id, role_id, subrole_id, valid_from) VALUES ('${sombra}', '${damage}', '${flanker}', '1970-01-01T00:00:00Z');
  `);
  const sombraNow = db.prepare("SELECT role_id FROM ow_hero_roles WHERE hero_id = ? AND valid_from = '2026-01-01T00:00:00Z'").get(sombra).role_id;
  return { db, support, damage, medic, flanker, sombra, sombraNow, curated };
}

const snapshot0087 = (db) => ({
  scope: db.prepare("SELECT goal_id, cue_id, slot, position, ref_id FROM item_scope ORDER BY goal_id, cue_id, slot, position").all().map((r) => ({ ...r })),
  picks: db.prepare("SELECT user_id, position FROM coach_profile_picks ORDER BY position").all().map((r) => ({ ...r })),
  members: db.prepare("SELECT group_id, entity_id, valid_from FROM entity_group_members m JOIN entity_groups g ON g.id = m.group_id WHERE g.kind IN ('curated', 'custom') ORDER BY 1, 2, 3").all().map((r) => JSON.stringify(r)),
  heroes: db.prepare("SELECT COUNT(*) AS n FROM ow_heroes").get().n,
});

for (const wrapped of [false, true]) {
  test(`0087 moves roles into entity_groups and loses nothing (${wrapped ? "in a transaction" : "on its own"})`, () => {
    const { db, support, damage, medic, flanker, sombra, sombraNow } = seedBefore0087();
    const before = snapshot0087(db);
    const oldRoleRows = db.prepare("SELECT hero_id, role_id, subrole_id, valid_from FROM ow_hero_roles ORDER BY hero_id, valid_from").all().map((r) => ({ ...r }));
    const sql = readFileSync(new URL("0087_roles_as_groups.sql", dir), "utf8");
    db.exec(wrapped ? `BEGIN;\n${sql}\nCOMMIT;` : sql);
    assert.deepEqual(snapshot0087(db), before, "every scope, coach pick and curated membership is the same");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '\\_stash\\_%' ESCAPE '\\'").get().n, 0);
    for (const gone of ["ow_roles", "ow_subroles", "ow_hero_roles", "ow_hero_current_roles", "hero_groups", "hero_group_members", "scope_refs"]) {
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = ?").get(gone).n, 0, gone);
    }
    // Role picks are group picks with the same ids.
    assert.deepEqual({ ...db.prepare("SELECT entity_id, group_id FROM item_scope WHERE goal_id = 'g1'").get() }, { entity_id: null, group_id: support });
    assert.equal(db.prepare("SELECT group_id FROM item_scope WHERE cue_id = 'c1' AND slot = 'me'").get().group_id, medic);
    assert.deepEqual(db.prepare("SELECT entity_id, group_id FROM coach_profile_picks ORDER BY position").all().map((r) => [r.entity_id, r.group_id]), [[null, support], [heroId("Kiriko"), null]]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM entities WHERE kind IN ('role', 'subrole')").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM game_slot_kinds WHERE kind IN ('role', 'subrole')").get().n, 0);
    // Every old role row is one role membership (and one sub-role membership), with the old LEAD as its end.
    const sub = (kind) => db.prepare("SELECT m.group_id, m.entity_id AS hero_id, m.valid_from, m.valid_until FROM entity_group_members m JOIN entity_groups g ON g.id = m.group_id WHERE g.kind = ? ORDER BY m.entity_id, m.valid_from").all(kind).map((r) => ({ ...r }));
    assert.equal(sub("role").length, oldRoleRows.length);
    assert.equal(sub("subrole").length, oldRoleRows.filter((r) => r.subrole_id).length);
    const sombraRoles = sub("role").filter((r) => r.hero_id === sombra).map((r) => [r.group_id, r.valid_from, r.valid_until]);
    assert.deepEqual(sombraRoles, [[damage, "1970-01-01T00:00:00Z", "2026-01-01T00:00:00Z"], [sombraNow, "2026-01-01T00:00:00Z", null]]);
    assert.equal(sub("subrole").find((r) => r.hero_id === sombra && r.valid_from === "1970-01-01T00:00:00Z").group_id, flanker);
    // The group kinds the pickers rely on now include the roles.
    assert.deepEqual(db.prepare("SELECT kind, COUNT(*) AS n FROM entity_groups WHERE kind IN ('role', 'subrole') GROUP BY kind ORDER BY kind").all().map((r) => `${r.kind}:${r.n}`), ["role:3", "subrole:10"]);
  });
}

test("0087 stops before it ends when a role membership does not come across", () => {
  const { db } = seedBefore0087();
  const sql = readFileSync(new URL("0087_roles_as_groups.sql", dir), "utf8");
  const broken = sql.replace("FROM _stash_hero_roles;\nINSERT INTO entity_group_members (group_id, entity_id, valid_from, valid_until)\nSELECT subrole_id", "FROM _stash_hero_roles WHERE 0;\nINSERT INTO entity_group_members (group_id, entity_id, valid_from, valid_until)\nSELECT subrole_id");
  assert.notEqual(broken, sql);
  assert.throws(() => db.exec(broken));
});
