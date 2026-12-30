/**
 * Updates the maps in D1 (ow_maps, ow_map_modes, ow_map_parts) and their game
 * modes (ow_game_modes) to match OverFast's /maps and /gamemodes.
 *
 * A map's `uses` say where players can play it. The sync retires a mode with no
 * Standard or Stadium map, and the pickers hide its maps. It skips Workshop and
 * Practice Range, which are not matchmade modes.
 */
import { insertRowStatement, runInBatches, selectRows } from "../../../lib/db.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { getJsonList } from "../../../lib/fetch-json.ts";
import { httpsUrl, json, text } from "../../../lib/json-fields.ts";
import { flattenString, nameFromKey, slugOf } from "../../../lib/text.js";
import { ulid } from "../../../lib/ulid.js";
import { artKeyFor, indexBySlug } from "../../reference-rows.ts";
import type { Flag } from "../../rows.d.ts";
import { addPayloadStageStatements, addStadiumRoundStatements, namedPartsOf } from "../map-parts.ts";
import { isInMainQueues } from "../map-uses.ts";
import type { OwGameModeRow, OwMapModeRow, OwMapRow } from "../rows.d.ts";
import type { OverfastGameMode, OverfastMap } from "./api.d.ts";
import { OVERFAST_BASE_URI } from "./base-uri.ts";
import {
  type CatalogRun,
  saveSyncedStatement,
  updateChangedStatements
} from "./catalog-run.ts";

// Game modes that OverFast lists on maps but matchmaking doesn't use
const SKIP_MODES: Set<string> = new Set([
  "workshop",
  "practice-range",
]);

/**
 * The D1 rows that one sync compares with OverFast's /maps
 */
interface SavedMaps {
  maps: Map<string, OwMapRow>; // by flattened slug or art_key
  modeIds: Map<string, Set<string>>; // ow_game_modes ids, by ow_maps id
  withRounds: Set<string>; // ow_maps ids that already have Stadium rounds in ow_map_parts
}

/**
 * Checks whether to retire a mode: 0 if any of its maps is in the main queues, 1
 * if none is, or undefined (leave the column alone) when a map has no `uses`
 */
function isRetired(modeKey: string, maps: OverfastMap[]): Flag | undefined {
  const inQueues: Array<boolean | null> = maps
    .filter((map) => map?.gamemodes?.includes(modeKey))
    .map((map) => Array.isArray(map.uses) ? isInMainQueues(map.uses) : null);
  if (inQueues.includes(true)) return 0;
  if (inQueues.includes(null)) return undefined;
  return 1;
}

/**
 * Fetches the modes' names, text and images by key. Reports a failure and
 * returns none, because the maps can still sync without them.
 */
async function fetchModeDetails(
  { fetchFn, report }: CatalogRun
): Promise<Map<string, OverfastGameMode>> {
  try {
    const modes: OverfastGameMode[] = await getJsonList<OverfastGameMode>(
      `${OVERFAST_BASE_URI}/gamemodes`, fetchFn
    );
    return new Map(modes.map((mode) => [mode.key, mode]));
  } catch (e) {
    report.errors.push(`gamemodes: ${errorMessage(e)}`);
    return new Map();
  }
}

/**
 * Turns OverFast's mode into the ow_game_modes columns it decides
 */
function modeColumns(
  mode: OverfastGameMode | undefined,
  retired: Flag | undefined
) {
  return {
    name: text(mode?.name),
    description: text(mode?.description),
    icon_url: httpsUrl(mode?.icon),
    screenshot_url: httpsUrl(mode?.screenshot),
    retired
  };
}

/**
 * Adds or updates the maps' game modes in ow_game_modes. Returns their ids by
 * OverFast key.
 */
async function syncModes(
  run: CatalogRun,
  maps: OverfastMap[]
): Promise<Map<string, string>> {
  const { db, report } = run;
  const savedModes: Map<string, OwGameModeRow> = indexBySlug(
    await selectRows<OwGameModeRow>(db, "SELECT * FROM ow_game_modes")
  );
  const details: Map<string, OverfastGameMode> = await fetchModeDetails(run);
  const keys: Set<string> = new Set(
    maps.flatMap((map) => map?.gamemodes ?? []).filter((key) => !SKIP_MODES.has(key))
  );

  const ids: Map<string, string> = new Map<string, string>();
  const stmts: D1PreparedStatement[] = [];
  for (const key of keys) {
    const columns = modeColumns(details.get(key), isRetired(key, maps));
    const saved: OwGameModeRow | undefined = savedModes.get(flattenString(key));
    if (saved) {
      ids.set(key, saved.id);
      stmts.push(...updateChangedStatements(run, "ow_game_modes", saved, columns));
      continue;
    }

    const id: string = ulid();
    const name: string = columns.name ?? nameFromKey(key);
    ids.set(key, id);
    stmts.push(insertRowStatement(db, "ow_game_modes", {
      id,
      slug: slugOf(key),
      art_key: artKeyFor(key),
      ...columns,
      name,
      retired: columns.retired ?? 1
    }));
    report.modesAdded.push(name);
  }
  await runInBatches(db, stmts);
  return ids;
}

/**
 * Loads every map from ow_maps, its modes from ow_map_modes, and whether it has
 * Stadium rounds in ow_map_parts
 */
async function loadSavedMaps(db: D1Database): Promise<SavedMaps> {
  const maps: OwMapRow[] = await selectRows<OwMapRow>(db, "SELECT * FROM ow_maps");
  const mapModes: OwMapModeRow[] = await selectRows<OwMapModeRow>(db, "SELECT * FROM ow_map_modes");
  const rounds = await selectRows<{ map_id: string }>(
    db, "SELECT DISTINCT map_id FROM ow_map_parts WHERE kind = 'round'"
  );

  const modeIds: Map<string, Set<string>> = new Map<string, Set<string>>();
  for (const { map_id, mode_id } of mapModes) {
    modeIds.set(map_id, (modeIds.get(map_id) ?? new Set<string>()).add(mode_id));
  }
  return {
    maps: indexBySlug(maps),
    modeIds,
    withRounds: new Set(rounds.map((round) => round.map_id))
  };
}

/**
 * Turns OverFast's map into the ow_maps columns it decides
 */
function mapColumns(map: OverfastMap) {
  return {
    name: map.name,
    uses: json(map.uses),
    location: text(map.location),
    country_code: text(map.country_code),
    screenshot_url: httpsUrl(map.screenshot)
  };
}

/**
 * Builds the statements that add a new map to ow_maps, and its stages to
 * ow_map_parts if it has a payload. Reports a map whose sub-maps or points an
 * admin has to name.
 */
function addMapStatements(
  { db, report }: CatalogRun,
  id: string,
  map: OverfastMap,
  mainMode: { key: string; id: string }
): D1PreparedStatement[] {
  const stmts: D1PreparedStatement[] = [
    insertRowStatement(db, "ow_maps", {
      id,
      slug: slugOf(map.key),
      art_key: artKeyFor(map.key),
      mode_id: mainMode.id,
      ...mapColumns(map)
    }),
    ...addPayloadStageStatements(db, id, mainMode.key)
  ];

  const isStandard: boolean = map.uses?.includes("standard") ?? true;
  const namedParts: string | undefined = namedPartsOf(mainMode.key);
  if (isStandard && namedParts) {
    report.needsAdmin.push(`map ${map.name}: add its ${namedParts} on the maps editor`);
  }
  report.mapsAdded.push(map.name);
  return stmts;
}

/**
 * Builds the update for the ow_maps columns that differ from OverFast's. Changes
 * the main mode (mode_id) only if OverFast no longer lists it for the map.
 */
function updateMapStatements(
  run: CatalogRun,
  saved: OwMapRow,
  map: OverfastMap,
  modeIds: string[]
): D1PreparedStatement[] {
  const needsArtKey: boolean = !saved.art_key && saved.slug !== map.key;
  return updateChangedStatements(run, "ow_maps", saved, {
    ...mapColumns(map),
    mode_id: modeIds.includes(saved.mode_id) ? undefined : modeIds[0],
    art_key: needsArtKey ? map.key : undefined
  });
}

/**
 * Builds the statements that make a map's ow_map_modes rows match OverFast's
 */
function mapModeStatements(
  db: D1Database,
  mapId: string,
  savedModeIds: Set<string>,
  modeIds: string[]
): D1PreparedStatement[] {
  const added: string[] = modeIds.filter((modeId) => !savedModeIds.has(modeId));
  const removed: string[] = [...savedModeIds].filter((modeId) => !modeIds.includes(modeId));
  return [
    ...added.map(
      (modeId) => insertRowStatement(db, "ow_map_modes", { map_id: mapId, mode_id: modeId })
    ),
    ...removed.map(
      (modeId) => db.prepare("DELETE FROM ow_map_modes WHERE map_id = ? AND mode_id = ?").bind(mapId, modeId)
    )
  ];
}

/**
 * Builds every statement one of OverFast's maps needs, or none if the entry has
 * no key, name or matchmade mode
 */
function mapStatements(
  run: CatalogRun,
  { maps, modeIds: savedModeIds, withRounds }: SavedMaps,
  modeIdsByKey: Map<string, string>,
  map: OverfastMap
): D1PreparedStatement[] {
  if (!map?.key || !map?.name) return [];
  const modes: Array<{ key: string; id: string }> = (map.gamemodes ?? []).flatMap(
    (key) => {
      const id: string | undefined = modeIdsByKey.get(key);
      return id ? [{ key, id }] : [];
    }
  );
  if (!modes.length) return [];
  // OverFast could list a mode twice, but a map can only have it once
  const modeIds: string[] = [...new Set(modes.map((mode) => mode.id))];

  const saved: OwMapRow | undefined = maps.get(flattenString(map.key));
  const id: string = saved?.id ?? ulid();
  const stmts: D1PreparedStatement[] = saved
    ? updateMapStatements(run, saved, map, modeIds)
    : addMapStatements(run, id, map, modes[0]);

  if (map.uses?.includes("stadium") && !withRounds.has(id)) {
    stmts.push(...addStadiumRoundStatements(run.db, id));
  }
  stmts.push(...mapModeStatements(run.db, id, savedModeIds.get(id) ?? new Set<string>(), modeIds));
  return stmts;
}

/**
 * Fetches OverFast's /maps and /gamemodes and saves the differences to D1
 */
export async function syncMaps(run: CatalogRun): Promise<void> {
  const maps: OverfastMap[] = await getJsonList<OverfastMap>(
    `${OVERFAST_BASE_URI}/maps`, run.fetchFn
  );
  const modeIdsByKey: Map<string, string> = await syncModes(run, maps);
  const savedMaps: SavedMaps = await loadSavedMaps(run.db);

  const stmts: D1PreparedStatement[] = maps.flatMap(
    (map) => mapStatements(run, savedMaps, modeIdsByKey, map)
  );
  stmts.push(saveSyncedStatement(run, "maps", maps.length));
  await runInBatches(run.db, stmts);
}
