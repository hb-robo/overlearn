// Just enough of the D1 binding over node:sqlite to run the Worker in tests:
// prepare().bind().first/all/run and batch() as one transaction.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const plain = (row) => (row ? { ...row } : null);

class Stmt {
  constructor(db, sql, args = []) {
    this.db = db;
    this.sql = sql;
    this.args = args;
  }
  bind(...args) {
    for (const a of args) if (a === undefined) throw new TypeError(`D1_TYPE_ERROR: undefined bound in: ${this.sql}`);
    // D1 allows at most 100 bound parameters per statement; node:sqlite doesn't.
    if (args.length > 100) throw new Error(`D1_ERROR: too many SQL variables (${args.length}): ${this.sql.slice(0, 80)}`);
    return new Stmt(this.db, this.sql, args);
  }
  async first(col) {
    const row = plain(this.db.prepare(this.sql).get(...this.args));
    return col ? (row?.[col] ?? null) : row;
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.args).map(plain), success: true };
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { success: true, meta: { changes: Number(r.changes) } };
  }
  runSync() {
    const s = this.db.prepare(this.sql);
    if (s.columns().length) return { results: s.all(...this.args).map(plain), meta: { changes: 0 } };
    const r = s.run(...this.args);
    return { results: [], meta: { changes: Number(r.changes) } };
  }
}

export function d1(db) {
  return {
    prepare: (sql) => new Stmt(db, sql),
    async batch(stmts) {
      db.exec("BEGIN");
      try {
        const out = stmts.map((s) => s.runSync());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

// Applies the migration files to a node:sqlite database. One transaction per
// file, as D1 applies them: PRAGMA defer_foreign_keys only holds inside one.
export function applyMigrations(db, keep = () => true) {
  const dir = new URL("../../migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql") && keep(f)).sort()) {
    db.exec("BEGIN");
    db.exec(readFileSync(new URL(f, dir), "utf8"));
    db.exec("COMMIT");
  }
}

export function migratedDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  applyMigrations(db);
  asOneTable(db);
  return db;
}

// Tests seed a game with one INSERT into ow_match_log (the old matches shape);
// this test-only trigger splits it over matches and ow_matches like the app does.
export function asOneTable(db) {
  db.exec(`
    CREATE TEMP TRIGGER test_ow_match_log_ins INSTEAD OF INSERT ON ow_match_log
    BEGIN
      INSERT INTO matches (id, user_id, game_id, played_at, result, replay_code, reviewed_at, coming_in_skipped, no_lesson, legacy_note, source, created_at)
      VALUES (NEW.id, NEW.user_id, NEW.game_id, NEW.played_at, NEW.result, NEW.replay_code, NEW.reviewed_at, COALESCE(NEW.coming_in_skipped, 0),
        COALESCE(NEW.no_lesson, 0), NEW.legacy_note, COALESCE(NEW.source, 'app'), COALESCE(NEW.created_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')));
      INSERT INTO ow_matches (match_id, mode_id, format_id, patch_id, competitive, stack_size)
      VALUES (NEW.id, NEW.mode_id, NEW.format_id, NEW.patch_id, NEW.competitive, NEW.stack_size);
      INSERT INTO match_picks (id, match_id, slot, entity_id) VALUES ('map-' || NEW.id, NEW.id, 'map', NEW.map_id);
    END;
    -- The same for the three old pick tables, now views over match_picks / ow_pick_parts.
    CREATE TEMP TRIGGER test_match_heroes_ins INSTEAD OF INSERT ON match_heroes
    BEGIN
      INSERT INTO match_picks (id, match_id, slot, entity_id, ordinal, goal_id)
      VALUES (NEW.id, NEW.match_id, 'me', NEW.hero_id, COALESCE(NEW.ordinal, 0), NEW.goal_id);
    END;
    CREATE TEMP TRIGGER test_match_others_ins INSTEAD OF INSERT ON match_others
    BEGIN
      INSERT INTO match_picks (id, match_id, slot, entity_id, ordinal)
      VALUES (NEW.id, NEW.match_id, NEW.side, NEW.hero_id,
        (SELECT COUNT(*) FROM match_picks WHERE match_id = NEW.match_id AND slot = NEW.side));
      INSERT INTO ow_pick_parts (pick_id, part_id) SELECT NEW.id, id FROM ow_map_parts WHERE id = NEW.part_id;
      INSERT INTO ow_pick_situations (pick_id, situation_id) SELECT NEW.id, id FROM ow_situations WHERE id = NEW.part_id;
    END;
    CREATE TEMP TRIGGER test_match_hero_parts_ins INSTEAD OF INSERT ON match_hero_parts
    BEGIN
      INSERT INTO ow_pick_parts (pick_id, part_id) SELECT NEW.match_hero_id, id FROM ow_map_parts WHERE id = NEW.part_id;
      INSERT INTO ow_pick_situations (pick_id, situation_id) SELECT NEW.match_hero_id, id FROM ow_situations WHERE id = NEW.part_id;
    END;
  `);
}

// Mark a test user as past the first-run steps: the flags it has answered
// (default all four) and any settings that differ from the defaults.
export function onboard(db, userId, { flags = ["start_seen", "results_asked", "first_loop"], settings = { log_hints_left: 0 } } = {}) {
  for (const key of flags) db.prepare("INSERT INTO user_flags (user_id, key, at) VALUES (?, ?, '2026-01-01T00:00:00Z')").run(userId, key);
  for (const [col, value] of Object.entries(settings)) db.prepare(`UPDATE user_settings SET ${col} = ? WHERE user_id = ?`).run(value, userId);
}
