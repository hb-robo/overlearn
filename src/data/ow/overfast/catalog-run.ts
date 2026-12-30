/**
 * What catalog-roles.ts, catalog-heroes.ts and catalog-maps.ts share: one run's
 * state and report, the update for changed columns, and the ow_catalog_sync row
 * that records each list's last success and error.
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
  /** D1 rows the run changed to match OverFast: "ow_maps paraiso: name" */
  updated: string[];
  /** OverFast roles missing from entity_groups, and heroes skipped because of one */
  unknown: string[];
  /** Maps whose parts an admin has to name, and heroes whose sub-role belongs to another role */
  needsAdmin: string[];
  errors: string[];
}

type SyncKind = OwCatalogSyncRow["kind"];

/** The database, fetch function, time, hand edits and report that one run's syncs share */
export interface CatalogRun {
  db: D1Database;
  fetchFn: typeof globalThis.fetch;
  at: string;
  /** "table:row_id:field" of every field an admin set by hand (ow_fact_edits) */
  handEdits: Set<string>;
  report: CatalogSyncReport;
}

/** Builds the update for a D1 row's columns that differ from OverFast's, skipping fields an admin set by hand. Empty when nothing changed. */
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

/** Runs one list's sync. Adds a failure to the report and to ow_catalog_sync, without stopping the others. */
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
