// Ids for shared reference rows (games, lookups, heroes, maps, role groups).
// They are stable ULIDs derived from the slug, so the seed migration and the
// player-zero import agree on every id without reading the database.
import { stableUlid } from "./ulid.mts";

export const GAME_SLUG = "ow2";

// "King's Row" -> "kings-row", "Soldier: 76" -> "soldier-76", "D.Mon" -> "d-mon".
export function slugify(name) {
  return String(name)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// kind: "game" | "mode" | "format" | "position" | "hero" | "map" | "part" | "group".
// game defaults to Overwatch 2, the only game the import knows; OW ids are
// unchanged from before games were a parameter.
export const refId = (kind, slug, game = GAME_SLUG) => stableUlid(0, `ref:${game}:${kind}:${slug}`);

export const gameId = (game = GAME_SLUG) => refId("game", game, game);
export const modeId = (mode, game) => refId("mode", slugify(mode), game);
export const formatId = (format, game) => refId("format", String(format), game);
export const positionId = (position, game) => refId("position", slugify(position), game);
export const heroId = (name, game) => refId("hero", slugify(name), game);
export const mapId = (name, game) => refId("map", slugify(name), game);
// Parts are keyed by map and part: Busan's "Downtown" and Samoa's differ.
export const partId = (mapName, label, game) => refId("part", `${slugify(mapName)}:${slugify(label)}`, game);
export const roleGroupId = (role, game) => refId("group", `role-${String(role).toLowerCase()}`, game);
export const curatedGroupId = (name, game) => refId("group", `curated-${slugify(name)}`, game);
// Sub-roles are also hero groups (so a goal or cue can be scoped to one);
// the sub-role id and its group id are the same value.
export const subroleId = (name, game) => refId("group", `subrole-${slugify(name)}`, game);
