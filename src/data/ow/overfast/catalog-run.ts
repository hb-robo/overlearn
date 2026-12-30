/**
 * Holds one catalog run's state and builds the statements that
 * catalog-roles.ts, catalog-heroes.ts and catalog-maps.ts share.
 */
import type { ColumnValue } from "../../../lib/db.ts";
import { errorMessage } from "../../../lib/errors.ts";
import type { OwCatalogSyncRow } from "../rows.d.ts";

/** Lists one sync run's changes for the cron handler to log */
export interface CatalogSyncReport {
  heroesAdded: string[];
  rolesMoved: string[];
  subrolesAdded: string[];
  subrolesMoved: string[];
  modesAdded: string[];
  mapsAdded: string[];
  /** Existing rows the run changed to match OverFast: "ow_maps paraiso: name" */
  updated: string[];
  /** Roles OverFast names that we don't have, and heroes skipped for one */
  unknown: string[];
  /** What the sync can't settle, for an admin to fix by hand */
  needsAdmin: string[];
  errors: string[];
}

type SyncKind = OwCatalogSyncRow["kind"];

/** One run's shared state */
export interface CatalogRun {
  db: D1Database;
  fetchFn: typeof globalThis.fetch;
  at: string;
  /** "table:row_id:field" of every field an admin set by hand */
  handEdits: Set<string>;
  report: CatalogSyncReport;
}

/** Builds the update for columns that differ from OverFast's, skipping fields an admin set by hand. Empty when nothing changed. */
export function updateChangedStatements(
  { db, handEdits, report }: CatalogRun,
  table: string,
  row: { id: string; slug: string },
  fresh: Record<string, ColumnValue>
) {
  const current = row as unknown as Record<string, ColumnValue>;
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
