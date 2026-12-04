// Applies every migration to an in-memory SQLite database (D1 is SQLite), so a
// syntax or ordering mistake fails here instead of on `wrangler d1 migrations`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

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

test("goal_results rejects correct > total", () => {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    db.exec(readFileSync(new URL(f, dir), "utf8"));
  }
  db.exec(`
    INSERT INTO games (id, slug, name) VALUES ('g', 'ow2', 'Overwatch 2');
    INSERT INTO heroes (id, game_id, slug, name, role) VALUES ('h', 'g', 'kiriko', 'Kiriko', 'support');
    INSERT INTO maps (id, game_id, slug, name, mode) VALUES ('m', 'g', 'lijiang', 'Lijiang Tower', 'control');
    INSERT INTO users (id, email, display_name) VALUES ('u', 'u@example.com', 'U');
    INSERT INTO goals (id, user_id, scope_kind, title, target_pct) VALUES ('goal', 'u', 'all', 'T', 80);
    INSERT INTO matches (id, user_id, played_at, map_id, mode) VALUES ('x', 'u', '2026-12-01T00:00:00Z', 'm', 'control');
    INSERT INTO match_heroes (id, match_id, hero_id, goal_id) VALUES ('mh', 'x', 'h', 'goal');
  `);
  assert.throws(() =>
    db.exec("INSERT INTO goal_results (id, match_hero_id, goal_id, correct, total) VALUES ('r', 'mh', 'goal', 5, 3)"),
  );
});
