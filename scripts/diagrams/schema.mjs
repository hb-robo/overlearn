// Reads the live schema: applies every migration to an empty in-memory SQLite
// database (one transaction per file, like D1) and inspects it with PRAGMAs.
// Views are skipped. Used by gen-dbml.mjs and gen-er.mjs.
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = new URL("../../migrations/", import.meta.url);

export function migrationFiles() {
  return readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
}

export function loadSchema() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const files = migrationFiles();
  for (const f of files) {
    db.exec("BEGIN");
    db.exec(readFileSync(new URL(f, MIGRATIONS), "utf8"));
    db.exec("COMMIT");
  }
  const names = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name")
    .all()
    .map((r) => r.name);
  const tables = names.map((name) => {
    const q = JSON.stringify(name);
    const columns = db.prepare(`PRAGMA table_xinfo(${q})`).all().filter((c) => c.hidden !== 1).map((c) => ({
      name: c.name,
      type: (c.type || "text").toLowerCase(),
      notNull: !!c.notnull,
      dflt: c.dflt_value,
      pkPos: c.pk,
    }));
    // Group FK columns by constraint id so composite keys stay together.
    const byId = new Map();
    for (const r of db.prepare(`PRAGMA foreign_key_list(${q})`).all()) {
      const fk = byId.get(r.id) ?? { table: r.table, from: [], to: [], onDelete: r.on_delete };
      fk.from[r.seq] = r.from;
      fk.to[r.seq] = r.to;
      byId.set(r.id, fk);
    }
    const indexes = [];
    for (const ix of db.prepare(`PRAGMA index_list(${q})`).all()) {
      if (ix.origin === "pk") continue;
      const cols = db.prepare(`PRAGMA index_xinfo(${JSON.stringify(ix.name)})`).all().filter((c) => c.key).map((c) => c.name ?? "<expr>");
      const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?").get(ix.name)?.sql ?? "";
      indexes.push({ name: ix.name, unique: !!ix.unique, cols, partial: !!ix.partial, where: sql.match(/\bWHERE\s+([\s\S]+)$/i)?.[1]?.trim() });
    }
    return { name, columns, fks: [...byId.values()], indexes };
  });
  const views = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'view' ORDER BY name").all();
  const triggers = db.prepare("SELECT name, tbl_name AS onTable, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all();
  return { tables, views, triggers, lastMigration: files.at(-1).slice(0, 4), migrationCount: files.length };
}
