/**
 * Interfaces for OverFast's API endpoint returns.
 */

export const OVERFAST_BASE_URI: string = "https://overfast-api.tekrop.fr";

/** One entry from /heroes endpoint. */
export interface OverfastHero {
  key: string;
  name: string;
  portrait?: string | null;
  role: string;
  subrole?: string | null;
  gamemodes?: Array<string>; // "quickplay", "stadium"
}

/** A name, text and icon for a hero's perk or Stadium power */
export interface OverfastHeroPerk {
  name: string;
  description?: string;
  icon?: string;
}

/** Extension over OverfastHeroPerk that adds video information */
export interface OverfastHeroAbility extends OverfastHeroPerk {
  video?: {
    thumbnail?: string;
    link?: {
      mp4?: string;
      webm?: string;
    };
  } | null;
}

/** A story for a hero, including a summary and media links */
export interface OverfastHeroStory {
  summary: string;
  media: {
    type: string; // e.g. "video", "comic", "short-story"
    link: string;
  } | null;
  chapters: Array<{
    title: string;
    content: string;
    picture: string;
  }>;
}

/** Response from /heroes/{key} endpoint for one hero's page */
export interface OverfastHeroPage {
  name: string;
  description?: string;
  location?: string;
  birthday?: string | null; // e.g. "Jan 1"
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
  stadium_powers?: Array<OverfastHeroPerk> | null; // Null if hero not in Stadium
  backgrounds?: Array<{
    url: string;
    sizes: Array<string>; // screen sizes the bg is for, e.g. "min", "xs"... "xl+"
  }>;
  story?: OverfastHeroStory;
}

/** 
 * One entry from /heroes/stats endpoint, with percentages as rates.
 * This is for 5v5 Role Queue only (last checked 12-29-2026)
 */
export interface OverfastHeroStats {
  hero: string;
  pickrate: number;
  winrate: number;
  banrate?: number | null; // null in Quick Play
}

/** One entry from /roles endpoint */
export interface OverfastRole {
  key: string;
  name: string;
  icon?: string;
  description?: string;
}

/** One entry from /maps endpoint */
export interface OverfastMap {
  key: string;
  name: string;
  screenshot?: string;
  gamemodes?: Array<string>;
  uses?: Array<string>; // where it's played, e.g. "standard", "stadium", etc.
  location?: string;
  country_code?: string | null;
}

/** One entry from /gamemodes endpoint */
export interface OverfastGameMode {
  key: string;
  name: string;
  icon?: string;
  description?: string;
  screenshot?: string;
}

/**
 * A player's rank in one queue. OverFast's words are the reverse of the game's
 * and ours: its "division" is our rank_tier ("gold"), its "tier" our
 * rank_division (3). So rank_icon is the rank_tier's emblem, and tier_icon the
 * rank_division's numbered badge.
 */
export interface OverfastPlayerRank {
  division: string; // e.g. "gold"; Champion is "ultimate" (see rankSlug)
  tier: number; // 5 (lowest) to 1 (highest)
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

/** Response from /players/{id}/summary endpoint */
export interface OverfastPlayerSummary {
  username: string;
  avatar?: string | null;
  namecard?: string | null;
  title: string | null;
  endorsement?: { level: number; frame: string } | null;
  competitive: {
    pc: OverfastPlayerRanks | null;
    console: OverfastPlayerRanks | null;
  } | null; // null for a private profile, or one that never played Competitive
  last_updated_at?: number | null; // Unix seconds
}

/** One entry from /players?name= endpoint*/
export interface OverfastPlayer {
  name: string;
  blizzard_id: string;
  avatar?: string | null;
  title: string | null;
  last_updated_at?: number | null; // Unix seconds
  is_public?: boolean | null;
}

/** Response from /players?name= endpoint */
export interface OverfastPlayerSearch {
  total: number;
  results: Array<OverfastPlayer>;
}

/**
 * Custom rank slug to correct Blizzard's internal name for Champion rank, "ultimate".
 */
export function rankSlug(
  division: string
) {
  const slug = division.toLowerCase();
  return slug === "ultimate" ? "champion" : slug;
}

/** The queues a player has a rank in */
export const QUEUES = ["tank", "damage", "support", "open"] as const;

/** The platforms a player can be ranked on, in the order we prefer them */
export const PLATFORMS = ["pc", "console"] as const;
export type OverfastPlatform = (typeof PLATFORMS)[number];

/** The platforms this player has any rank on, PC first */
export function rankedPlatforms(
  summary: OverfastPlayerSummary | null | undefined
): Array<OverfastPlatform> {
  return PLATFORMS.filter((platform) => {
    const ranks = summary?.competitive?.[platform];
    return ranks && QUEUES.some((queue) => ranks[queue]);
  });
}

/**
 * The platform whose ranks we show: the player's choice (game_accounts.shown_platform)
 * if it has any, else the first that does.
 */
export function shownPlatform(
  summary: OverfastPlayerSummary | null | undefined,
  chosen?: OverfastPlatform | null
): OverfastPlatform | null {
  const ranked = rankedPlatforms(summary);
  return ranked.find((platform) => platform === chosen) ?? ranked[0] ?? null;
}

/** The ranks on the shown platform; null when the player has none */
export function shownRanks(
  summary: OverfastPlayerSummary | null | undefined,
  chosen?: OverfastPlatform | null
): OverfastPlayerRanks | null {
  const platform = shownPlatform(summary, chosen);
  return (platform && summary?.competitive?.[platform]) ?? null;
}
