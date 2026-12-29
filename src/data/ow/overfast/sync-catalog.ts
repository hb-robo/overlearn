// Keeps the Overwatch catalog the same as OverFast's (/roles, /heroes, /maps
// and /gamemodes). OverFast decides: a name, role, sub-role, mode or image that
// differs from its answer is changed to match, unless an admin set that field
// by hand (ow_fact_edits). Role changes are dated moves, so old games keep the
// old role. No hero, map or mode is ever deleted, and ids and slugs never change.
//
// A map's `uses` say where it is played. A mode with no Standard or Stadium map
// is retired, and the pickers hide its maps. Workshop and Practice Range are
// not matchmade modes and are skipped.

import type { Env } from "../../../env.js";
import { runInBatches, selectRows } from "../../../lib/db.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { getJsonList } from "../../../lib/fetch-json.ts";
import { flattenString, nameFromKey, slugOf } from "../../../lib/text.js";
import { ulid } from "../../../lib/ulid.js";
import { artKeyFor, indexBySlug } from "../../reference-rows.ts";
import {
  moveRoleStmts,
  moveSubroleStmts
} from "../../role-groups.js";
import type { EntityGroupRow } from "../../rows.js";
import type {
  OwCatalogSyncRow,
  OwFactEditRow,
  OwGameModeRow,
  OwHeroRow,
  OwMapModeRow,
  OwMapRow,
  OwRoleFactsRow,
} from "../rows.js";
import {
  OVERFAST_BASE_URI,
  type OverfastGameMode,
  type OverfastHero,
  type OverfastMap,
  type OverfastRole
} from "./api.ts";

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

const STADIUM_ROUNDS: Array<string> = [
  "R1",
  "R2",
  "R3",
  "R4",
  "R5",
  "R6",
  "R7",
];

/** What one sync run changed, logged by the cron handler */
interface CatalogSyncReport {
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
interface Run {
  db: D1Database;
  doFetch: FetchFn;
  at: string;
  /** "table:row_id:field" of every field set by hand */
  handEdits: Set<string>;
  report: CatalogSyncReport;
}

/** A usable string, or undefined (leave the column alone) when OverFast sent none */
function text(
  value: unknown
) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function httpsUrl(
  value: unknown
) {
  return typeof value === "string" && value.startsWith("https://") ? value : undefined;
}

/** A list of keys as the JSON the database keeps */
function jsonList(
  value: unknown
) {
  return Array.isArray(value) ? JSON.stringify(value) : undefined;
}

/** In Quick Play or Competitive, or in Stadium. Null when OverFast doesn't say. */
function isPlayable(
  map: OverfastMap
) {
  if (!Array.isArray(map.uses)) return null;
  return map.uses.includes("standard") || map.uses.includes("stadium");
}

/** Statement that inserts one row; undefined columns are saved as null */
function insertRowStatement(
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
function updateChangedStatements(
  { db, handEdits, report }: Run,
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

function saveSyncedStatement(
  { db, at }: Run,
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
async function attempt(
  run: Run,
  kind: SyncKind,
  sync: (run: Run) => Promise<void>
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

async function syncRoles(
  run: Run
) {
  const { db, doFetch, report } = run;
  const list = await getJsonList<OverfastRole>(`${OVERFAST_BASE_URI}/roles`, doFetch);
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

async function syncHeroes(
  run: Run
) {
  const { db, doFetch, at, handEdits, report } = run;
  const list = await getJsonList<OverfastHero>(`${OVERFAST_BASE_URI}/heroes`, doFetch);
  const bySlug = indexBySlug(await selectRows<OwHeroRow>(db, "SELECT * FROM ow_heroes"));
  const groups = await selectRows<EntityGroupRow>(db, "SELECT * FROM entity_groups WHERE kind IN ('role', 'subrole')");
  const roles = new Map(groups.filter((g) => g.kind === "role").map((g) => [g.slug, g]));
  const subroles = new Map(groups.filter((g) => g.kind === "subrole").map((g) => [`${g.parent_id}:${g.slug}`, g.id]));

  // The role and sub-role each hero is in now: "hero_id:role" -> group id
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

/** Brings the modes the maps are played in up to date. Returns mode ids by OverFast key. */
async function syncModes(
  run: Run,
  maps: Array<OverfastMap>
) {
  const { db, doFetch, report } = run;
  const bySlug = indexBySlug(await selectRows<OwGameModeRow>(db, "SELECT * FROM ow_game_modes"));
  // Without /gamemodes the maps can still be synced: new modes are named from their key.
  let details = new Map<string, OverfastGameMode>();
  try {
    details = new Map(
      (await getJsonList<OverfastGameMode>(`${OVERFAST_BASE_URI}/gamemodes`, doFetch)).map((mode) => [
        mode.key,
        mode,
      ]),
    );
  } catch (e) {
    report.errors.push(`gamemodes: ${errorMessage(e)}`);
  }

  const ids = new Map<string, string>();
  const stmts = [];
  const keys = new Set(maps.flatMap((m) => m?.gamemodes ?? []).filter((key) => !SKIP_MODES.has(key)));
  for (const key of keys) {
    const playable = maps.filter((m) => m?.gamemodes?.includes(key)).map(isPlayable);
    const retired = playable.includes(true) ? 0 : playable.includes(null) ? undefined : 1;
    const detail = details.get(key);
    const facts = {
      name: text(detail?.name),
      description: text(detail?.description),
      icon_url: httpsUrl(detail?.icon),
      screenshot_url: httpsUrl(detail?.screenshot),
      retired,
    };
    const mine = bySlug.get(flattenString(key));
    if (mine) {
      ids.set(key, mine.id);
      stmts.push(...updateChangedStatements(run, "ow_game_modes", mine, facts));
      continue;
    }
    const id = ulid();
    const name = facts.name ?? nameFromKey(key);
    ids.set(key, id);
    stmts.push(insertRowStatement(db, "ow_game_modes", { id, slug: slugOf(key), art_key: artKeyFor(key), ...facts, name, retired: retired ?? 1 }));
    report.modesAdded.push(name);
  }
  await runInBatches(db, stmts);
  return ids;
}

async function syncMaps(
  run: Run
) {
  const { db, doFetch, report } = run;
  const list = await getJsonList<OverfastMap>(`${OVERFAST_BASE_URI}/maps`, doFetch);
  const modes = await syncModes(run, list);
  const bySlug = indexBySlug(await selectRows<OwMapRow>(db, "SELECT * FROM ow_maps"));
  const mapModes = new Map<string, Set<string>>();
  for (const { map_id, mode_id } of await selectRows<OwMapModeRow>(db, "SELECT * FROM ow_map_modes")) {
    mapModes.set(map_id, (mapModes.get(map_id) ?? new Set()).add(mode_id));
  }
  const withRounds = new Set(
    (await selectRows<{ map_id: string }>(db, "SELECT DISTINCT map_id FROM ow_map_parts WHERE kind = 'round'")).map((p) => p.map_id),
  );

  const stmts: Array<D1PreparedStatement> = [];
  const addParts = (mapId: string, labels: Array<string>, kind: "stage" | "round", firstOrdinal: number) => {
    labels.forEach((label, i) => {
      stmts.push(insertRowStatement(db, "ow_map_parts", { id: ulid(), map_id: mapId, slug: slugOf(label), label, ordinal: firstOrdinal + i, kind }));
    });
  };
  for (const o of list) {
    if (!o?.key || !o?.name) continue;
    const modeKeys = (o.gamemodes ?? []).filter((key) => modes.has(key));
    if (!modeKeys.length) continue;
    const modeIds = modeKeys.map((key) => modes.get(key) as string);
    const facts = {
      name: o.name,
      uses: jsonList(o.uses),
      location: text(o.location),
      country_code: text(o.country_code),
      screenshot_url: httpsUrl(o.screenshot),
    };
    const mine = bySlug.get(flattenString(o.key));
    const id = mine?.id ?? ulid();
    if (mine) {
      stmts.push(...updateChangedStatements(run, "ow_maps", mine, {
        ...facts,
        mode_id: modeIds.includes(mine.mode_id) ? undefined : modeIds[0],
        art_key: !mine.art_key && mine.slug !== o.key ? o.key : undefined,
      }));
    } else {
      stmts.push(insertRowStatement(db, "ow_maps", { id, slug: slugOf(o.key), art_key: artKeyFor(o.key), mode_id: modeIds[0], ...facts }));
      const standard = o.uses?.includes("standard") ?? true;
      if (modeKeys[0] === "escort" || modeKeys[0] === "hybrid") addParts(id, PAYLOAD_POINTS, "stage", 0);
      else if (standard && (modeKeys[0] === "control" || modeKeys[0] === "flashpoint"))
        report.unknown.push(
          `map ${o.name}: add its ${modeKeys[0] === "control" ? "sub-maps" : "points"} on the maps editor`,
        );
      report.mapsAdded.push(o.name);
    }
    if (o.uses?.includes("stadium") && !withRounds.has(id)) addParts(id, STADIUM_ROUNDS, "round", 10);

    const had = mapModes.get(id) ?? new Set();
    for (const modeId of modeIds) {
      if (!had.has(modeId)) stmts.push(insertRowStatement(db, "ow_map_modes", { map_id: id, mode_id: modeId }));
    }
    for (const modeId of had) {
      if (!modeIds.includes(modeId)) stmts.push(db.prepare("DELETE FROM ow_map_modes WHERE map_id = ? AND mode_id = ?").bind(id, modeId));
    }
  }
  stmts.push(saveSyncedStatement(run, "maps", list.length));
  await runInBatches(db, stmts);
}

export async function syncCatalog(
  env: Pick<Env, "DB" | "FETCH">,
  { nowMs = Date.now(), doFetch = env.FETCH ?? fetch } = {},
): Promise<CatalogSyncReport> {
  const db: D1Database = env.DB;
  const run: Run = {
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
