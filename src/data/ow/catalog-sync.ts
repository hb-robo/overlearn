// Keeps the Overwatch catalog in step with OverFast (/heroes and /maps): new
// heroes (with role and sub-role), role and sub-role changes, new maps, and
// the art key where OverFast spells a name differently. Collect-only: it never
// deletes, never renames an existing row, and never touches a hero's role
// unless OverFast's answer itself changed since the last run
// (ow_overfast_seen), so hand edits survive. Existing ids never change.
// Modes: a mode OverFast lists that has maps is added as retired (Assault,
// Capture the Flag, Elimination...; they may come back), and its maps come in
// with it; the pickers hide retired modes' maps. Workshop and Practice Range
// are not matchmade modes and are skipped.

import type { Env } from "../../env.js";
import { runInBatches, selectRows } from "../../lib/db.ts";
import { errorMessage } from "../../lib/errors.ts";
import { getJsonList } from "../../lib/fetch-json.ts";
import { flattenString, nameFromKey, slugOf } from "../../lib/text.js";
import { ulid } from "../../lib/ulid.js";
import { artKeyFor, indexBySlug } from "../reference-rows.ts";
import {
  moveRoleStmts,
  moveSubroleStmts
} from "../role-groups.js";
import type {
  EntityGroupRow,
  OwGameModeRow,
  OwHeroRow,
  OwMapRow,
  OwOverfastSeenRow,
} from "../rows.js";
import { OVERFAST_BASE } from "./art-source.js";
import type { 
  OverfastGameMode, 
  OverfastHero, 
  OverfastMap 
} from "./overfast.js";

// Game modes assigned to maps that aren't used for normal gameplay
const SKIP_MODES: Set<string> = new Set([
  "workshop",
  "practice-range",
]);

// Escort and Hybrid map sections
const PAYLOAD_POINTS: Array<string> = [
  "1st",
  "2nd",
  "3rd",
];

/** What one sync run changed, logged by the cron handler */
interface CatalogSyncReport {
  heroesAdded: string[];
  rolesMoved: string[];
  subrolesMoved: string[];
  modesAdded: string[];
  mapsAdded: string[];
  artKeys: number;
  unknown: string[];
  errors: string[];
}

/** An answer to save: heroes leave out modes, maps leave out the roles */
type SeenEntry = Pick<OwOverfastSeenRow, "kind" | "key"> &
  Partial<Pick<OwOverfastSeenRow, "role" | "subrole" | "modes">>;

/** Statement that saves OverFast's current answer, for the next run to compare against */
function recordSeenStmt(
  db: D1Database,
  { kind, key, role, subrole, modes }: SeenEntry,
  at: string
) {
  return db
    .prepare(`
      INSERT INTO ow_overfast_seen (kind, key, role, subrole, modes, seen_at) 
      VALUES (?, ?, ?, ?, ?, ?) 
      ON CONFLICT (kind, key) 
      DO UPDATE SET 
        role = excluded.role, 
        subrole = excluded.subrole, 
        modes = excluded.modes, 
        seen_at = excluded.seen_at;
      `,
    )
    .bind(kind, key, role ?? null, subrole ?? null, modes ?? null, at);
}

export async function syncCatalog(
  env: Pick<Env, "DB" | "FETCH">,
  { nowMs = Date.now(), doFetch = env.FETCH ?? fetch } = {},
): Promise<CatalogSyncReport> {
  const db: D1Database = env.DB;
  const at: string = new Date(nowMs).toISOString();
  const report: CatalogSyncReport = {
    heroesAdded: [],
    rolesMoved: [],
    subrolesMoved: [],
    modesAdded: [],
    mapsAdded: [],
    artKeys: 0,
    unknown: [],
    errors: [],
  };

  const seen: Map<string, OwOverfastSeenRow> = new Map(
    (
      await selectRows<OwOverfastSeenRow>(db, "SELECT * FROM ow_overfast_seen")
    ).map((r) => [
      `${r.kind}:${r.key}`,
      r,
    ]),
  );

  // ---- heroes ----
  try {
    const list = await getJsonList<OverfastHero>(`${OVERFAST_BASE}/heroes`, doFetch);
    const heroes = await selectRows<OwHeroRow>(db, "SELECT * FROM ow_heroes");
    const bySlug = indexBySlug(heroes);
    const roles = new Map(
      (await selectRows<EntityGroupRow>(db, "SELECT * FROM entity_groups WHERE kind = 'role'")).map(
        (r) => [
          r.slug,
          r.id,
        ],
      ),
    );
    const subroles = new Map(
      (
        await selectRows<EntityGroupRow>(
          db,
          "SELECT * FROM entity_groups WHERE kind = 'subrole'",
        )
      ).map((r) => [
        `${r.parent_id}:${r.slug}`,
        r.id,
      ]),
    );
    const stmts = [];
    for (const o of list) {
      if (!o?.key || !o?.name) continue;
      const roleId = roles.get(o.role);
      if (!roleId) {
        report.unknown.push(`hero ${o.key}: role ${o.role}`);
        continue;
      }
      // A sub-role Blizzard adds becomes a group under its role (name from the key).
      let subId = o.subrole ? subroles.get(`${roleId}:${o.subrole}`) : null;
      if (o.subrole && !subId) {
        subId = ulid();
        subroles.set(`${roleId}:${o.subrole}`, subId);
        const name = nameFromKey(o.subrole);
        stmts.push(
          db
            .prepare(
              "INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name, slug, parent_id) VALUES (?, NULL, (SELECT g.id FROM ow_game AS g), 'subrole', 'hero', ?, ?, ?)",
            )
            .bind(subId, name, o.subrole, roleId),
        );
        report.unknown.push(`new sub-role ${o.subrole} added`);
      }
      const last = seen.get(`hero:${o.key}`);
      const mine = bySlug.get(flattenString(o.key));
      if (!mine) {
        const id = ulid();
        const slug = slugOf(o.key);
        stmts.push(
          db
            .prepare(
              "INSERT INTO ow_heroes (id, slug, name, art_key) VALUES (?, ?, ?, ?)",
            )
            .bind(id, slug, o.name, artKeyFor(o.key)),
        );
        stmts.push(...moveRoleStmts(db, id, roleId, at));
        if (subId)
          stmts.push(
            ...moveSubroleStmts(db, id, subId, "1970-01-01T00:00:00Z"),
          );
        report.heroesAdded.push(o.name);
      } else {
        if (!mine.art_key && mine.slug !== o.key) {
          stmts.push(
            db
              .prepare(
                "UPDATE ow_heroes SET art_key = ? WHERE id = ? AND art_key IS NULL",
              )
              .bind(o.key, mine.id),
          );
          report.artKeys++;
        }
        // Act only on a change in OverFast's own answer since last time.
        if (last && last.role !== o.role) {
          stmts.push(...moveRoleStmts(db, mine.id, roleId, at));
          if (subId) stmts.push(...moveSubroleStmts(db, mine.id, subId, at));
          report.rolesMoved.push(`${o.name}: ${last.role} -> ${o.role}`);
        } else if (
          last &&
          (last.subrole ?? null) !== (o.subrole ?? null) &&
          subId
        ) {
          stmts.push(...moveSubroleStmts(db, mine.id, subId, at));
          report.subrolesMoved.push(
            `${o.name}: ${last.subrole} -> ${o.subrole}`,
          );
        }
      }
      stmts.push(recordSeenStmt(db, { kind: "hero", key: o.key, role: o.role, subrole: o.subrole }, at));
    }
    await runInBatches(db, stmts);
  } catch (e) {
    report.errors.push(`heroes: ${errorMessage(e)}`);
  }

  // ---- maps: only those in a mode the game log offers ----
  try {
    const list = await getJsonList<OverfastMap>(`${OVERFAST_BASE}/maps`, doFetch);
    const modes = new Map(
      (await selectRows<OwGameModeRow>(db, "SELECT * FROM ow_game_modes")).map((m) => [
        m.slug,
        m.id,
      ]),
    );
    // Modes OverFast has maps for but we lack: added as retired, named from /gamemodes.
    let names = new Map();
    try {
      names = new Map(
        (await getJsonList<OverfastGameMode>(`${OVERFAST_BASE}/gamemodes`, doFetch)).map((game) => [
          game.key,
          game.name,
        ]),
      );
    } catch (e) {
      report.errors.push(`gamemodes: ${errorMessage(e)}`);
    }
    const modeStmts = [];
    for (const o of list) {
      for (const g of o?.gamemodes ?? []) {
        if (modes.has(g) || SKIP_MODES.has(g)) continue;
        const id = ulid();
        modes.set(g, id);
        const name = names.get(g) ?? nameFromKey(g);
        modeStmts.push(
          db
            .prepare(
              "INSERT INTO ow_game_modes (id, slug, name, art_key, retired) VALUES (?, ?, ?, ?, 1)",
            )
            .bind(id, slugOf(g), name, artKeyFor(g)),
        );
        report.modesAdded.push(name);
      }
    }
    if (modeStmts.length) await db.batch(modeStmts);
    const maps = await selectRows<OwMapRow>(db, "SELECT * FROM ow_maps");
    const bySlug = indexBySlug(maps);
    const stmts = [];
    for (const o of list) {
      if (!o?.key || !o?.name) continue;
      const modeSlug = (o.gamemodes ?? []).find((g) => modes.has(g));
      if (!modeSlug) continue;
      const mine = bySlug.get(flattenString(o.key));
      if (!mine) {
        const id = ulid();
        const slug = slugOf(o.key);
        stmts.push(
          db
            .prepare(
              "INSERT INTO ow_maps (id, slug, name, mode_id, art_key) VALUES (?, ?, ?, ?, ?)",
            )
            .bind(
              id,
              slug,
              o.name,
              modes.get(modeSlug),
              artKeyFor(o.key),
            ),
        );
        if (modeSlug === "escort" || modeSlug === "hybrid")
          PAYLOAD_POINTS.forEach((s, i) => {
            stmts.push(
              db
                .prepare(
                  "INSERT INTO ow_map_parts (id, map_id, slug, label, ordinal, kind) VALUES (?, ?, ?, ?, ?, 'stage')",
                )
                .bind(ulid(), id, s, s, i),
            );
          });
        else if (modeSlug === "control" || modeSlug === "flashpoint")
          report.unknown.push(
            `map ${o.name}: add its ${modeSlug === "control" ? "sub-maps" : "points"} on the maps editor`,
          );
        report.mapsAdded.push(o.name);
      } else if (!mine.art_key && mine.slug !== o.key) {
        stmts.push(
          db
            .prepare(
              "UPDATE ow_maps SET art_key = ? WHERE id = ? AND art_key IS NULL",
            )
            .bind(o.key, mine.id),
        );
        report.artKeys++;
      }
      stmts.push(recordSeenStmt(db, { kind: "map", key: o.key, modes: (o.gamemodes ?? []).join(",") }, at));
    }
    await runInBatches(db, stmts);
  } catch (e) {
    report.errors.push(`maps: ${errorMessage(e)}`);
  }
  return report;
}
