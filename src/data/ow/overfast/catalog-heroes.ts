/**
 * Brings the hero list, and each hero's role and sub-role, in line with
 * OverFast's /heroes. Role changes are dated moves, so old games keep the old role.
 */
import { runInBatches, selectRows } from "../../../lib/db.ts";
import { getJsonList } from "../../../lib/fetch-json.ts";
import { flattenString, nameFromKey, slugOf } from "../../../lib/text.js";
import { ulid } from "../../../lib/ulid.js";
import { artKeyFor, indexBySlug } from "../../reference-rows.ts";
import { moveRoleStmts, moveSubroleStmts } from "../../role-groups.js";
import type { EntityGroupRow } from "../../rows.js";
import type { OwHeroRow } from "../rows.js";
import { OVERFAST_BASE_URI, type OverfastHero } from "./api.ts";
import {
  type CatalogRun,
  insertRowStatement,
  saveSyncedStatement,
  updateChangedStatements
} from "./catalog-run.ts";
import { httpsUrl, jsonList } from "./fields.ts";

export async function syncHeroes(
  run: CatalogRun
) {
  const { db, doFetch, at, handEdits, report } = run;
  const list = await getJsonList<OverfastHero>(`${OVERFAST_BASE_URI}/heroes`, doFetch);
  const bySlug = indexBySlug(await selectRows<OwHeroRow>(db, "SELECT * FROM ow_heroes"));
  const groups = await selectRows<EntityGroupRow>(db, "SELECT * FROM entity_groups WHERE kind IN ('role', 'subrole')");
  const roles = new Map(groups.filter((g) => g.kind === "role").map((g) => [g.slug, g]));
  const subroles = new Map(groups.filter((g) => g.kind === "subrole").map((g) => [`${g.parent_id}:${g.slug}`, g.id]));

  // Maps each hero to their current role and sub-role: "hero_id:role" -> group id
  const current = new Map(
    (await selectRows<{ entity_id: string; group_id: string; kind: string }>(
      db,
      `SELECT m.entity_id, m.group_id, g.kind FROM entity_group_members m
       INNER JOIN entity_groups g ON g.id = m.group_id
       WHERE g.kind IN ('role', 'subrole') AND m.valid_until IS NULL`,
    )).map((m) => [
      `${m.entity_id}:${m.kind}`,
      m.group_id,
    ]),
  );

  const stmts = [];
  for (const o of list) {
    if (!o?.key || !o?.name) continue;
    const role = roles.get(o.role);
    if (!role) {
      report.unknown.push(`hero ${o.key}: role ${o.role}`);
      continue;
    }

    // A sub-role Blizzard adds becomes a group under its role (name from the key).
    let subId = o.subrole ? subroles.get(`${role.id}:${o.subrole}`) : null;
    if (o.subrole && !subId) {
      subId = ulid();
      subroles.set(`${role.id}:${o.subrole}`, subId);
      stmts.push(
        db
          .prepare(
            "INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name, slug, parent_id) VALUES (?, NULL, (SELECT g.id FROM ow_game AS g), 'subrole', 'hero', ?, ?, ?)",
          )
          .bind(subId, nameFromKey(o.subrole), o.subrole, role.id),
      );
      report.unknown.push(`new sub-role ${o.subrole} added`);
    }

    const facts = {
      name: o.name,
      portrait_url: httpsUrl(o.portrait),
      gamemodes: jsonList(o.gamemodes),
    };
    const mine = bySlug.get(flattenString(o.key));
    if (!mine) {
      const id = ulid();
      stmts.push(insertRowStatement(db, "ow_heroes", { id, slug: slugOf(o.key), art_key: artKeyFor(o.key), ...facts }));
      stmts.push(...moveRoleStmts(db, id, role.id, at));
      if (subId) stmts.push(...moveSubroleStmts(db, id, subId, "1970-01-01T00:00:00Z"));
      report.heroesAdded.push(o.name);
      continue;
    }

    stmts.push(...updateChangedStatements(run, "ow_heroes", mine, {
      ...facts,
      art_key: !mine.art_key && mine.slug !== o.key ? o.key : undefined,
    }));

    const roleNow = current.get(`${mine.id}:role`);
    const roleDiffers = roleNow !== role.id;
    if (roleDiffers && handEdits.has(`ow_heroes:${mine.id}:role_id`)) continue; // the sub-role belongs to the other role
    if (roleDiffers) {
      stmts.push(...moveRoleStmts(db, mine.id, role.id, at));
      report.rolesMoved.push(`${o.name}: ${groups.find((g) => g.id === roleNow)?.slug ?? "none"} -> ${o.role}`);
    }
    const subNow = current.get(`${mine.id}:subrole`);
    if (subId && subNow !== subId && !handEdits.has(`ow_heroes:${mine.id}:subrole_id`)) {
      stmts.push(...moveSubroleStmts(db, mine.id, subId, at));
      if (!roleDiffers) report.subrolesMoved.push(`${o.name}: ${groups.find((g) => g.id === subNow)?.slug ?? "none"} -> ${o.subrole}`);
    }
  }
  stmts.push(saveSyncedStatement(run, "heroes", list.length));
  await runInBatches(db, stmts);
}
