/**
 * Brings the maps, and the game modes they are played in, in line with
 * OverFast's /maps and /gamemodes.
 *
 * A map's `uses` say where it is played. A mode with no Standard or Stadium map
 * is retired, and the pickers hide its maps. Workshop and Practice Range are
 * not matchmade modes and are skipped.
 */
import { runInBatches, selectRows } from "../../../lib/db.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { getJsonList } from "../../../lib/fetch-json.ts";
import { flattenString, nameFromKey, slugOf } from "../../../lib/text.js";
import { ulid } from "../../../lib/ulid.js";
import { artKeyFor, indexBySlug } from "../../reference-rows.ts";
import type { OwGameModeRow, OwMapModeRow, OwMapRow } from "../rows.js";
import { OVERFAST_BASE_URI, type OverfastGameMode, type OverfastMap } from "./api.ts";
import {
  type CatalogRun,
  insertRowStatement,
  saveSyncedStatement,
  updateChangedStatements
} from "./catalog-run.ts";
import { httpsUrl, jsonList, text } from "./fields.ts";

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

/** In Quick Play or Competitive, or in Stadium. Null when OverFast doesn't say. */
function isPlayable(
  map: OverfastMap
) {
  if (!Array.isArray(map.uses)) return null;
  return map.uses.includes("standard") || map.uses.includes("stadium");
}

/** Brings the modes the maps are played in up to date. Returns mode ids by OverFast key. */
async function syncModes(
  run: CatalogRun,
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

export async function syncMaps(
  run: CatalogRun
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
