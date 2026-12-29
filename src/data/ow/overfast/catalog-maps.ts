/**
 * Brings the maps and their game modes in line with OverFast's /maps and
 * /gamemodes.
 *
 * A map's `uses` say where players can play it. The sync retires a mode with no
 * Standard or Stadium map, and the pickers hide its maps. It skips Workshop and
 * Practice Range, which are not matchmade modes.
 */
import { runInBatches, selectRows } from "../../../lib/db.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { getJsonList } from "../../../lib/fetch-json.ts";
import { flattenString, nameFromKey, slugOf } from "../../../lib/text.js";
import { ulid } from "../../../lib/ulid.js";
import { artKeyFor, indexBySlug } from "../../reference-rows.ts";
import type { Flag } from "../../rows.js";
import type { OwGameModeRow, OwMapModeRow, OwMapRow } from "../rows.js";
import { OVERFAST_BASE_URI, type OverfastGameMode, type OverfastMap } from "./api.ts";
import {
  type CatalogRun,
  insertRowStatement,
  saveSyncedStatement,
  updateChangedStatements
} from "./catalog-run.ts";
import { httpsUrl, jsonList, text } from "./fields.ts";

// Game modes that OverFast lists on maps but matchmaking doesn't use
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

// Stadium maps play up to 7 rounds
const STADIUM_ROUNDS: Array<string> = [
  "R1",
  "R2",
  "R3",
  "R4",
  "R5",
  "R6",
  "R7",
];
// Stadium rounds sort after a map's own stages or sub-maps
const FIRST_ROUND_ORDINAL: number = 10;

/**
 * The saved maps that one sync compares OverFast's list with
 */
interface SavedMaps {
  maps: Map<string, OwMapRow>; // by flattened slug or art_key
  modeIds: Map<string, Set<string>>; // each map's modes, by map id
  withRounds: Set<string>; // ids of maps that already have Stadium rounds
}

/**
 * Checks whether Quick Play, Competitive or Stadium uses the map.
 * Returns null when OverFast doesn't say.
 */
function isPlayable(map: OverfastMap): boolean | null {
  if (!Array.isArray(map.uses)) return null;
  return map.uses.includes("standard") || map.uses.includes("stadium");
}

/**
 * Checks whether to retire a mode: 0 if any of its maps is playable, 1 if none
 * is, or undefined (leave the column alone) when OverFast doesn't say
 */
function isRetired(modeKey: string, maps: OverfastMap[]): Flag | undefined {
  const playable: Array<boolean | null> = maps
    .filter((map) => map?.gamemodes?.includes(modeKey))
    .map(isPlayable);
  if (playable.includes(true)) return 0;
  if (playable.includes(null)) return undefined;
  return 1;
}

/**
 * Fetches the modes' names, text and images by key. Reports a failure and
 * returns none, because the maps can still sync without them.
 */
async function fetchModeDetails(
  { doFetch, report }: CatalogRun
): Promise<Map<string, OverfastGameMode>> {
  try {
    const modes: OverfastGameMode[] = await getJsonList<OverfastGameMode>(
      `${OVERFAST_BASE_URI}/gamemodes`, doFetch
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
function modeFacts(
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
 * Updates the maps' game modes. Returns mode ids by OverFast key.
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
    const facts = modeFacts(details.get(key), isRetired(key, maps));
    const saved: OwGameModeRow | undefined = savedModes.get(flattenString(key));
    if (saved) {
      ids.set(key, saved.id);
      stmts.push(...updateChangedStatements(run, "ow_game_modes", saved, facts));
      continue;
    }

    const id: string = ulid();
    const name: string = facts.name ?? nameFromKey(key);
    ids.set(key, id);
    stmts.push(insertRowStatement(db, "ow_game_modes", {
      id,
      slug: slugOf(key),
      art_key: artKeyFor(key),
      ...facts,
      name,
      retired: facts.retired ?? 1
    }));
    report.modesAdded.push(name);
  }
  await runInBatches(db, stmts);
  return ids;
}

/**
 * Loads every saved map, its modes, and whether it has Stadium rounds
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
function mapFacts(map: OverfastMap) {
  return {
    name: map.name,
    uses: jsonList(map.uses),
    location: text(map.location),
    country_code: text(map.country_code),
    screenshot_url: httpsUrl(map.screenshot)
  };
}

/**
 * Builds the statements that add a map's stages or rounds, in order
 */
function addPartStatements(
  db: D1Database,
  mapId: string,
  labels: string[],
  kind: "stage" | "round",
  firstOrdinal: number
): D1PreparedStatement[] {
  return labels.map(
    (label, i) => insertRowStatement(db, "ow_map_parts", {
      id: ulid(),
      map_id: mapId,
      slug: slugOf(label),
      label,
      ordinal: firstOrdinal + i,
      kind
    })
  );
}

/**
 * Builds the statements that add a new map, with its stages if it has a payload.
 * Reports a Control or Flashpoint map, whose parts an admin has to name.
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
      ...mapFacts(map)
    })
  ];

  const isStandard: boolean = map.uses?.includes("standard") ?? true;
  if (mainMode.key === "escort" || mainMode.key === "hybrid") {
    stmts.push(...addPartStatements(db, id, PAYLOAD_POINTS, "stage", 0));
  } else if (isStandard && mainMode.key === "control") {
    report.unknown.push(`map ${map.name}: add its sub-maps on the maps editor`);
  } else if (isStandard && mainMode.key === "flashpoint") {
    report.unknown.push(`map ${map.name}: add its points on the maps editor`);
  }
  report.mapsAdded.push(map.name);
  return stmts;
}

/**
 * Builds the update for a saved map's changed columns. Keeps its main mode
 * while OverFast still lists it.
 */
function updateMapStatements(
  run: CatalogRun,
  saved: OwMapRow,
  map: OverfastMap,
  modeIds: string[]
): D1PreparedStatement[] {
  const needsArtKey: boolean = !saved.art_key && saved.slug !== map.key;
  return updateChangedStatements(run, "ow_maps", saved, {
    ...mapFacts(map),
    mode_id: modeIds.includes(saved.mode_id) ? undefined : modeIds[0],
    art_key: needsArtKey ? map.key : undefined
  });
}

/**
 * Builds the statements that make a map's saved modes match OverFast's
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
 * Builds every statement one of OverFast's maps needs, or none if the entry is
 * unusable or has no matchmade mode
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
    stmts.push(...addPartStatements(run.db, id, STADIUM_ROUNDS, "round", FIRST_ROUND_ORDINAL));
  }
  stmts.push(...mapModeStatements(run.db, id, savedModeIds.get(id) ?? new Set<string>(), modeIds));
  return stmts;
}

/**
 * Syncs the map list, and the game modes the maps use, from OverFast
 */
export async function syncMaps(run: CatalogRun): Promise<void> {
  const maps: OverfastMap[] = await getJsonList<OverfastMap>(
    `${OVERFAST_BASE_URI}/maps`, run.doFetch
  );
  const modeIdsByKey: Map<string, string> = await syncModes(run, maps);
  const savedMaps: SavedMaps = await loadSavedMaps(run.db);

  const stmts: D1PreparedStatement[] = maps.flatMap(
    (map) => mapStatements(run, savedMaps, modeIdsByKey, map)
  );
  stmts.push(saveSyncedStatement(run, "maps", maps.length));
  await runInBatches(run.db, stmts);
}
