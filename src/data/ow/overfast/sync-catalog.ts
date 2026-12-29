/**
 * Keeps the Overwatch catalog the same as OverFast's (/roles, /heroes, /maps
 * and /gamemodes), run by the cron. OverFast decides: a name, role, sub-role,
 * mode or image that differs from its answer is changed to match, unless an
 * admin set that field by hand (ow_fact_edits). No hero, map or mode is ever
 * deleted, and ids and slugs never change.
 */
import type { Env } from "../../../env.js";
import { selectRows } from "../../../lib/db.ts";
import type { OwFactEditRow } from "../rows.js";
import { syncHeroes } from "./catalog-heroes.ts";
import { syncMaps } from "./catalog-maps.ts";
import { syncRoles } from "./catalog-roles.ts";
import { attempt, type CatalogRun, type CatalogSyncReport } from "./catalog-run.ts";

/**
 * Syncs roles, heroes and maps in turn; one list failing doesn't stop the others
 */
export async function syncCatalog(
  env: Pick<Env, "DB" | "FETCH">,
  { nowMs = Date.now(), doFetch = env.FETCH ?? fetch } = {},
): Promise<CatalogSyncReport> {
  const db: D1Database = env.DB;
  const run: CatalogRun = {
    db,
    doFetch,
    at: new Date(nowMs).toISOString(),
    handEdits: new Set(
      (await selectRows<OwFactEditRow>(db, "SELECT * FROM ow_fact_edits")).map((e) => `${e.table_name}:${e.row_id}:${e.field}`),
    ),
    report: {
      heroesAdded: [],
      rolesMoved: [],
      subrolesMoved: [],
      modesAdded: [],
      mapsAdded: [],
      updated: [],
      unknown: [],
      errors: [],
    },
  };
  await attempt(run, "roles", syncRoles);
  await attempt(run, "heroes", syncHeroes);
  await attempt(run, "maps", syncMaps);
  return run.report;
}
