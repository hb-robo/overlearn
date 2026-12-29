/**
 * Holds one catalog run's state and builds the statements that
 * catalog-roles.ts, catalog-heroes.ts and catalog-maps.ts share.
 */
import { errorMessage } from "../../../lib/errors.ts";
import type { OwCatalogSyncRow } from "../rows.js";

/** Lists one sync run's changes for the cron handler to log */
export interface CatalogSyncReport {
  heroesAdded: string[];
  rolesMoved: string[];
  subrolesMoved: string[];
  modesAdded: string[];
  mapsAdded: string[];
  /** Existing rows the run changed to match OverFast: "ow_maps paraiso: name" */
  updated: string[];
  unknown: string[];
  errors: string[];
}

type FetchFn = typeof globalThis.fetch;
type SyncKind = OwCatalogSyncRow["kind"];
type Column = string | number | null | undefined;

/** One run's shared state */
export interface CatalogRun {
  db: D1Database;
  doFetch: FetchFn;
  at: string;
  /** "table:row_id:field" of every field an admin set by hand */
  handEdits: Set<string>;
  report: CatalogSyncReport;
}

/** Builds the statement that inserts one row, saving undefined columns as null */
export function insertRowStatement(
  db: D1Database,
  table: string,
  row: Record<string, Column>
) {
  const columns = Object.keys(row);
  return db
    .prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
    .bind(...columns.map((c) => row[c] ?? null));
}

/** Builds the update for columns that differ from OverFast's, skipping fields an admin set by hand. Empty when nothing changed. */
export function updateChangedStatements(
  { db, handEdits, report }: CatalogRun,
  table: string,
  row: { id: string; slug: string },
  fresh: Record<string, Column>
) {
  const current = row as unknown as Record<string, Column>;
  const changed = Object.keys(fresh).filter((c) =>
    fresh[c] !== undefined &&
    fresh[c] !== current[c] &&
    !handEdits.has(`${table}:${row.id}:${c}`)
  );
  if (!changed.length) return [];
  report.updated.push(`${table} ${row.slug}: ${changed.join(", ")}`);
  return [
    db
      .prepare(`UPDATE ${table} SET ${changed.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
      .bind(...changed.map((c) => fresh[c] ?? null), row.id),
  ];
}

export function saveSyncedStatement(
  { db, at }: CatalogRun,
  kind: SyncKind,
  entries: number
) {
  return db
    .prepare(`
      INSERT INTO ow_catalog_sync (kind, entries, synced_at, error)
      VALUES (?, ?, ?, NULL)
      ON CONFLICT (kind)
      DO UPDATE SET
        entries = excluded.entries,
        synced_at = excluded.synced_at,
        error = NULL
      `,
    )
    .bind(kind, entries, at);
}

/** Runs one list's sync. Reports and saves a failure without stopping the others. */
export async function attempt(
  run: CatalogRun,
  kind: SyncKind,
  sync: (run: CatalogRun) => Promise<void>
) {
  try {
    await sync(run);
  } catch (e) {
    const message = errorMessage(e);
    run.report.errors.push(`${kind}: ${message}`);
    try {
      await run.db
        .prepare("INSERT INTO ow_catalog_sync (kind, error) VALUES (?, ?) ON CONFLICT (kind) DO UPDATE SET error = excluded.error")
        .bind(kind, message.slice(0, 200))
        .run();
    } catch (saving) {
      run.report.errors.push(`${kind}: ${errorMessage(saving)}`);
    }
  }
}
