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

/** A name, text and icon: a perk or a Stadium power */
export interface OverfastHeroPerk {
  name: string;
  description?: string;
  icon?: string;
}

export interface OverfastHeroAbility extends OverfastHeroPerk {
  video?: {
    thumbnail?: string;
    link?: {
      mp4?: string;
      webm?: string;
    };
  } | null;
}

export interface OverfastHeroStory {
  summary: string;
  media: {
    /** "video", "comic", "short-story" */
    type: string;
    link: string;
  } | null;
  chapters: Array<{
    title: string;
    content: string;
    picture: string;
  }>;
}

/** /heroes/{key}: one hero's page. It has no key of its own. */
export interface OverfastHeroPage {
  name: string;
  description?: string;
  location?: string;
  /** "Jan 1" */
  birthday?: string | null;
  age?: number | null;
  hitpoints?: {
    health: number;
    armor: number;
    shields: number;
    total: number;
  } | null;
  abilities?: Array<OverfastHeroAbility>;
  perks?: {
    minor?: Array<OverfastHeroPerk>;
    major?: Array<OverfastHeroPerk>;
  } | null;
  /** Null for a hero not in Stadium */
  stadium_powers?: Array<OverfastHeroPerk> | null;
  backgrounds?: Array<{
    url: string;
    /** Screen sizes it is for: "min", "xs"... "xl+" */
    sizes: Array<string>;
  }>;
  story?: OverfastHeroStory;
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

/** A player's rank in one queue. OverFast's division is our rank, and its tier our division. */
export interface OverfastPlayerRank {
  /** "gold"; Champion is "ultimate" (see rankSlug) */
  division: string;
  /** 5 (lowest) to 1 */
  tier: number;
  role_icon?: string;
  rank_icon?: string;
  tier_icon?: string;
}

/** A player's ranks on one platform; null where unranked */
export interface OverfastPlayerRanks {
  season: number | null;
  tank: OverfastPlayerRank | null;
  damage: OverfastPlayerRank | null;
  support: OverfastPlayerRank | null;
  open: OverfastPlayerRank | null;
}

/** /players/{id}/summary */
export interface OverfastPlayerSummary {
  username: string;
  avatar?: string | null;
  namecard?: string | null;
  title: string | null;
  competitive: {
    pc: OverfastPlayerRanks | null;
    console: OverfastPlayerRanks | null;
  } | null;
}

/** One entry of /players?name= */
export interface OverfastPlayer {
  name: string;
  blizzard_id: string;
  avatar?: string | null;
  title: string | null;
  /** Unix seconds */
  last_updated_at?: number | null;
  is_public?: boolean | null;
}

/** /players?name= */
export interface OverfastPlayerSearch {
  total: number;
  results: Array<OverfastPlayer>;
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
