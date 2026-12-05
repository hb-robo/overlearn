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

export function migratedDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = new URL("../../migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  return db;
}
