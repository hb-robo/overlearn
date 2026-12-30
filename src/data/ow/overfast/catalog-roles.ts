/**
 * Brings each role's description and icon in line with OverFast's /roles.
 */
import { runInBatches, selectRows } from "../../../lib/db.ts";
import { getJsonList } from "../../../lib/fetch-json.ts";
import { httpsUrl, text } from "../../../lib/json-fields.ts";
import type { EntityGroupRow } from "../../rows.d.ts";
import type { OwRoleFactsRow } from "../rows.d.ts";
import type { OverfastRole } from "./api.d.ts";
import { OVERFAST_BASE_URI } from "./base-uri.ts";
import { type CatalogRun, saveSyncedStatement } from "./catalog-run.ts";

export async function syncRoles(
  run: CatalogRun
) {
  const { db, fetchFn, report } = run;
  const list = await getJsonList<OverfastRole>(`${OVERFAST_BASE_URI}/roles`, fetchFn);
  const roles = await selectRows<EntityGroupRow>(db, "SELECT * FROM entity_groups WHERE kind = 'role'");
  const facts = new Map(
    (await selectRows<OwRoleFactsRow>(db, "SELECT * FROM ow_role_facts")).map((f) => [
      f.group_id,
      f,
    ]),
  );
  const stmts = [];
  for (const o of list) {
    const role = roles.find((r) => r.slug === o?.key);
    if (!role) {
      report.unknown.push(`role ${o?.key}`);
      continue;
    }
    const mine = facts.get(role.id);
    const description = text(o.description) ?? mine?.description ?? null;
    const icon = httpsUrl(o.icon) ?? mine?.icon_url ?? null;
    if (mine && mine.description === description && mine.icon_url === icon) continue;
    stmts.push(
      db
        .prepare("INSERT INTO ow_role_facts (group_id, description, icon_url) VALUES (?, ?, ?) ON CONFLICT (group_id) DO UPDATE SET description = excluded.description, icon_url = excluded.icon_url")
        .bind(role.id, description, icon),
    );
  }
  stmts.push(saveSyncedStatement(run, "roles", list.length));
  await runInBatches(db, stmts);
}
