/**
 * What the catalog's list syncs (catalog-roles.ts, catalog-heroes.ts,
 * catalog-maps.ts) share: one run's state and the statements they all build.
 */
import { errorMessage } from "../../../lib/errors.ts";
import type { OwCatalogSyncRow } from "../rows.js";

/** What one sync run changed, logged by the cron handler */
export interface CatalogSyncReport {
  heroesAdded: string[];
  rolesMoved: string[];
  subrolesMoved: string[];
  modesAdded: string[];
  mapsAdded: string[];
  /** Existing rows brought in line with OverFast: "ow_maps paraiso: name" */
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
  /** "table:row_id:field" of every field set by hand */
  handEdits: Set<string>;
  report: CatalogSyncReport;
}

/** Statement that inserts one row; undefined columns are saved as null */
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

/** The update for the columns OverFast has different, leaving out fields set by hand. Empty when nothing changed. */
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

/** Runs one list's sync. A failure is reported and saved, and doesn't stop the others. */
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
