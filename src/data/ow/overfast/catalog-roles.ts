/**
 * Updates each role's description and icon in D1 (ow_role_facts) to match
 * OverFast's /roles. Never adds a role: it reports one missing from entity_groups.
 */
import { runInBatches, selectRows } from "../../../lib/db.ts";
import { getJsonList } from "../../../lib/fetch-json.ts";
import { httpsUrl, text } from "../../../lib/json-fields.ts";
import type { EntityGroupRow } from "../../rows.d.ts";
import type { OwRoleFactsRow } from "../rows.d.ts";
import type { OverfastRole } from "./api.d.ts";
import { OVERFAST_BASE_URI } from "./base-uri.ts";
import { type CatalogRun, saveSyncedStatement } from "./catalog-run.ts";

/** A role from entity_groups, with its description and icon from ow_role_facts */
type SavedRole = Pick<EntityGroupRow, "id" | "slug"> & Pick<OwRoleFactsRow, "description" | "icon_url">;

/**
 * Loads the roles from entity_groups and ow_role_facts, by slug, e.g. "tank"
 */
async function loadSavedRoles(db: D1Database): Promise<Map<string | null, SavedRole>> {
  const roles: SavedRole[] = await selectRows<SavedRole>(
    db,
    `SELECT g.id, g.slug, f.description, f.icon_url
     FROM entity_groups g
     LEFT JOIN ow_role_facts f ON f.group_id = g.id
     WHERE g.kind = 'role'`
  );
  return new Map(roles.map((role) => [role.slug, role]));
}

/**
 * Turns OverFast's role into the ow_role_facts columns it decides
 */
function roleColumns(role: OverfastRole) {
  return {
    description: text(role.description),
    icon_url: httpsUrl(role.icon)
  };
}

/**
 * Builds the statement that updates a role's ow_role_facts row, or none if
 * nothing changed or the role isn't in entity_groups. A field OverFast leaves out
 * is not changed.
 */
function roleStatements(
  { db, report }: CatalogRun,
  savedRoles: Map<string | null, SavedRole>,
  role: OverfastRole
): D1PreparedStatement[] {
  const saved: SavedRole | undefined = savedRoles.get(role?.key);
  if (!saved) {
    report.unknown.push(`role ${role?.key}`);
    return [];
  }

  const fresh = roleColumns(role);
  const description: string | null = fresh.description ?? saved.description;
  const icon_url: string | null = fresh.icon_url ?? saved.icon_url;
  if (saved.description === description && saved.icon_url === icon_url) return [];
  return [
    db
      .prepare(`
        INSERT INTO ow_role_facts (group_id, description, icon_url)
        VALUES (?, ?, ?)
        ON CONFLICT (group_id)
        DO UPDATE SET
          description = excluded.description,
          icon_url = excluded.icon_url
        `,
      )
      .bind(saved.id, description, icon_url)
  ];
}

/**
 * Fetches OverFast's /roles and saves the differences to D1
 */
export async function syncRoles(run: CatalogRun): Promise<void> {
  const roles: OverfastRole[] = await getJsonList<OverfastRole>(
    `${OVERFAST_BASE_URI}/roles`, run.fetchFn
  );
  const savedRoles: Map<string | null, SavedRole> = await loadSavedRoles(run.db);

  const stmts: D1PreparedStatement[] = roles.flatMap(
    (role) => roleStatements(run, savedRoles, role)
  );
  stmts.push(saveSyncedStatement(run, "roles", roles.length));
  await runInBatches(run.db, stmts);
}
