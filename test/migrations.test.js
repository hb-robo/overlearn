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
    INSERT INTO game_modes (id, game_id, slug, name) VALUES ('g2mode', 'g2', 'standard', 'Standard');
    INSERT INTO heroes (id, game_id, slug, name) VALUES ('g2hero', 'g2', 'h', 'H');
    INSERT INTO maps (id, game_id, slug, name, mode_id) VALUES ('g2map', 'g2', 'm', 'M', 'g2mode');
    INSERT INTO map_parts (id, map_id, slug, label) VALUES ('g2laning', 'g2map', 'laning', 'Laning');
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
  assert.throws(() => cue(", enemy_ref", ", 'g2hero'"), /another game/);
  assert.throws(() => cue(", part_id", ", 'g2laning'"), /another game/);
  assert.throws(() => db.exec("INSERT INTO match_others (id, match_id, side, hero_id) VALUES ('o', 'x', 'enemy', 'g2hero')"), /another game/);
  assert.throws(() => db.exec("UPDATE matches SET map_id = 'g2map' WHERE id = 'x'"), /another game/);
  assert.throws(() => db.exec("UPDATE match_heroes SET part_id = 'g2laning' WHERE id = 'mh'"), /not on the map/);
  assert.throws(() => db.exec(`INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, target_pct) VALUES ('g', 'u', 'g2', 'hero', '${heroId("Ana")}', 'T', 80)`), /game of the goal/);
  assert.throws(() => db.exec("UPDATE goals SET game_id = 'g2' WHERE id = 'goal'"), /cannot change/);
  // Same-game scopes still work, including "any" (all refs NULL).
  cue(", me_ref, enemy_ref", `, '${heroId("Kiriko")}', '${heroId("Orisa")}'`);
  db.exec(`INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('c2', 'u', 'g2', 'if', 'then')`);
});

test("matches.ext must be a JSON object", () => {
  const db = withMatch();
  db.exec(`UPDATE matches SET ext = '{"souls": 41000}' WHERE id = 'x'`);
  assert.throws(() => db.exec(`UPDATE matches SET ext = '[1]' WHERE id = 'x'`));
  assert.throws(() => db.exec(`UPDATE matches SET ext = 'not json' WHERE id = 'x'`));
});
