// Ids for shared reference rows (games, heroes, maps, role groups).
// They are stable ULIDs derived from the slug, so the seed migration and the
// player-zero import agree on every id without reading the database.
import { stableUlid } from "./ulid.mjs";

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

// kind: "game" | "hero" | "map" | "group"
export const refId = (kind, slug) => stableUlid(0, `ref:${GAME_SLUG}:${kind}:${slug}`);

export const gameId = () => refId("game", GAME_SLUG);
export const heroId = (name) => refId("hero", slugify(name));
export const mapId = (name) => refId("map", slugify(name));
export const roleGroupId = (role) => refId("group", `role-${String(role).toLowerCase()}`);
