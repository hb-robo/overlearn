/**
 * Builds the ow_map_parts rows that are the same on every map: the stages of an
 * Escort or Hybrid map, and the rounds of a Stadium map. Also says which modes'
 * maps have parts that an admin has to name (Control and Flashpoint).
 */
import { insertRowStatement } from "../../lib/db.ts";
import { slugOf } from "../../lib/text.js";
import { ulid } from "../../lib/ulid.js";

// ow_game_modes slugs of the modes whose maps have a payload
const PAYLOAD_MODES: Array<string> = ["escort", "hybrid"];

// Modes whose maps each have differently named parts, and what those parts are called
const NAMED_PARTS: Map<string, string> = new Map([
  ["control", "sub-maps"],
  ["flashpoint", "points"]
]);

// Escort and Hybrid map stages
const PAYLOAD_STAGES: Array<string> = ["1st", "2nd", "3rd"];

// Stadium maps play up to 7 rounds
const STADIUM_ROUNDS: Array<string> = ["R1", "R2", "R3", "R4", "R5", "R6", "R7"];

// Stadium rounds sort after a map's own stages or sub-maps
const FIRST_ROUND_ORDINAL: number = 10;

/** Builds the statements that add a map's parts to ow_map_parts, in the order of labels */
function addPartStatements(
  db: D1Database,
  mapId: string,
  labels: Array<string>,
  kind: "stage" | "round",
  firstOrdinal: number
): Array<D1PreparedStatement> {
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

/** Returns "sub-maps" for Control, "points" for Flashpoint, or undefined for any other mode */
export function namedPartsOf(mode: string): string | undefined {
  return NAMED_PARTS.get(mode);
}

/** Builds the statements that add a new map's stages to ow_map_parts, or none if its mode has no payload */
export function addPayloadStageStatements(
  db: D1Database,
  mapId: string,
  mode: string
): Array<D1PreparedStatement> {
  if (!PAYLOAD_MODES.includes(mode)) return [];
  return addPartStatements(db, mapId, PAYLOAD_STAGES, "stage", 0);
}

/** Builds the statements that add a Stadium map's rounds to ow_map_parts */
export function addStadiumRoundStatements(
  db: D1Database,
  mapId: string
): Array<D1PreparedStatement> {
  return addPartStatements(db, mapId, STADIUM_ROUNDS, "round", FIRST_ROUND_ORDINAL);
}
