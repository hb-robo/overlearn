/**
 * Updates the Overwatch roles, heroes, maps and game modes in D1 to match
 * OverFast's /roles, /heroes, /maps and /gamemodes. The cron runs it. OverFast decides: the sync changes any name,
 * role, sub-role, mode or image that differs from its answer, unless an admin
 * set that field by hand (ow_fact_edits). It never deletes a hero, map or mode,
 * and never changes ids or slugs.
 */
import type { Env } from "../../../env.d.ts";
import { selectRows } from "../../../lib/db.ts";
import type { OwFactEditRow } from "../rows.d.ts";
import { syncHeroes } from "./catalog-heroes.ts";
import { syncMaps } from "./catalog-maps.ts";
import { syncRoles } from "./catalog-roles.ts";
import { attempt, type CatalogRun, type CatalogSyncReport } from "./catalog-run.ts";

/**
 * Syncs roles, heroes and maps in turn; one list failing doesn't stop the others
 */
export async function syncCatalog(
  env: Pick<Env, "DB" | "FETCH">,
  { nowMs = Date.now(), fetchFn = env.FETCH ?? fetch } = {},
): Promise<CatalogSyncReport> {
  const db: D1Database = env.DB;
  const run: CatalogRun = {
    db,
    fetchFn,
    at: new Date(nowMs).toISOString(),
    handEdits: new Set(
      (await selectRows<OwFactEditRow>(db, "SELECT * FROM ow_fact_edits")).map((e) => `${e.table_name}:${e.row_id}:${e.field}`),
    ),
    report: {
      heroesAdded: [],
      rolesMoved: [],
      subrolesAdded: [],
      subrolesMoved: [],
      modesAdded: [],
      mapsAdded: [],
      updated: [],
      unknown: [],
      needsAdmin: [],
      errors: [],
    },
  };
  await attempt(run, "roles", syncRoles);
  await attempt(run, "heroes", syncHeroes);
  await attempt(run, "maps", syncMaps);
  return run.report;
}
