/**
 * Knows which parts (ow_map_parts) a map has, and builds the ones every map of a
 * kind shares: a payload map's stages and a Stadium map's rounds.
 */
import { insertRowStatement } from "../../lib/db.ts";
import { slugOf } from "../../lib/text.js";
import { ulid } from "../../lib/ulid.js";

// The modes, by slug, whose maps have a payload
const PAYLOAD_MODES: Array<string> = ["escort", "hybrid"];

// The modes whose maps each have parts of their own, which an admin has to name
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

/** Builds the statements that add parts to a map, in order */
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

/** Returns what a mode's maps call the parts an admin has to name, or undefined if they have none */
export function namedPartsOf(mode: string): string | undefined {
  return NAMED_PARTS.get(mode);
}

/** Builds the statements that add a new map's stages, or none if its mode has no payload */
export function addPayloadStageStatements(
  db: D1Database,
  mapId: string,
  mode: string
): Array<D1PreparedStatement> {
  if (!PAYLOAD_MODES.includes(mode)) return [];
  return addPartStatements(db, mapId, PAYLOAD_STAGES, "stage", 0);
}

/** Builds the statements that add a Stadium map's rounds */
export function addStadiumRoundStatements(
  db: D1Database,
  mapId: string
): Array<D1PreparedStatement> {
  return addPartStatements(db, mapId, STADIUM_ROUNDS, "round", FIRST_ROUND_ORDINAL);
}
