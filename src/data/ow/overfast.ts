// What OverFast's API answers, one interface per endpoint. Only the fields we
// read are listed. OverFast can change its answers without notice and nothing
// checks them against these types, so keep the runtime guards where they're used.

export const OVERFAST_BASE: string = "https://overfast-api.tekrop.fr";

export const OW_ART = {
  heroIndex: `${OVERFAST_BASE}/heroes`,
  roleIndex: `${OVERFAST_BASE}/roles`,
  map: (key: string) => `${OVERFAST_BASE}/static/maps/${key}.jpg`,
  // Stadium has no icon there.
  mode: (key: string) => (key === "stadium" ? null : `${OVERFAST_BASE}/static/gamemodes/${key}-icon.svg`),
};

/** One entry of /heroes. */
export interface OverfastHero {
  key: string;
  name: string;
  portrait?: string | null;
  role: string;
  subrole?: string | null;
  /** "quickplay", "stadium" */
  gamemodes?: Array<string>;
}

/** One hero in /heroes/stats, for the slice asked for. Rates are percentages. */
export interface OverfastHeroStats {
  hero: string;
  pickrate: number;
  winrate: number;
  /** Null in Quick Play */
  banrate?: number | null;
}

/** One entry of /roles */
export interface OverfastRole {
  key: string;
  name: string;
  icon?: string;
  description?: string;
}

/** One entry of /maps */
export interface OverfastMap {
  key: string;
  name: string;
  screenshot?: string;
  gamemodes?: Array<string>;
  /** Where it is played: "standard", "stadium", "arcade", "training", "workshop" */
  uses?: Array<string>;
  location?: string;
  country_code?: string | null;
}

/** One entry of /gamemodes */
export interface OverfastGameMode {
  key: string;
  name: string;
  icon?: string;
  description?: string;
  screenshot?: string;
}

/**
 * Our slug for a rank OverFast names. Blizzard's career pages call Champion
 * "ultimate" internally and OverFast passes that on; the game never shows it.
 */
export function rankSlug(
  division: string
) {
  const slug = division.toLowerCase();
  return slug === "ultimate" ? "champion" : slug;
}
