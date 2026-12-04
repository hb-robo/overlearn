#!/usr/bin/env node
// Turns a `wrangler d1 export` SQL dump into a SQLite database file, which is
// what the import and verify scripts read. Same as `sqlite3 out.sqlite < dump.sql`,
// for machines without the sqlite3 command.
//
//   node scripts/load-dump.mjs ow-data.sql ow.sqlite
import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const [dump, out] = process.argv.slice(2);
if (!dump || !out) {
  console.error("usage: node scripts/load-dump.mjs <dump.sql> <out.sqlite>");
  process.exit(2);
}
if (existsSync(out)) {
  console.error(`${out} already exists; delete it first so the dump isn't loaded twice`);
  process.exit(1);
}
const db = new DatabaseSync(out);
db.exec(readFileSync(dump, "utf8"));
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
for (const { name } of tables) {
  console.error(`  ${name.padEnd(22)} ${db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get().n}`);
}
db.close();
