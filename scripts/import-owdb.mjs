#!/usr/bin/env node
// Player-zero import: reads a local copy of ow-db, writes import.sql (upserts)
// to stdout and a report to stderr. Never talks to D1; wrangler applies the
// file. Plan: docs/plans/05-player-zero-import.md. The real legacy schema is
// in legacy/ow-tracker/migrations/ow/.
//
//   npx wrangler d1 export ow-db --remote --output=ow-db.sql
//   node -e "..." or sqlite3 owdb.sqlite < ow-db.sql
//   node scripts/import-owdb.mjs owdb.sqlite > import.sql
//   npx wrangler d1 execute overlearn-db --local --file=import.sql
//
// TODO: field mapping. Blocked on the open questions in the plan (queue and
// stack_size columns, goal direction) and on a migration adding
// source/source_id provenance columns to the tables the import writes.
import { stableUlid } from "./lib/ulid.mjs";

const [, , dbPath] = process.argv;
if (!dbPath) {
  console.error("usage: node scripts/import-owdb.mjs <owdb.sqlite>");
  process.exit(2);
}

console.error(`import-owdb: mapping not implemented yet (input ${dbPath})`);
console.error(`example id: ${stableUlid(Date.UTC(2026, 10, 20), "owdb:matches:1")}`);
process.exit(1);
