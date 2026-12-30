/**
 * Reads a player's ranks from OverFast's player summary (OverfastPlayerSummary),
 * which game_accounts.profile_json stores.
 */
import type { OverfastPlayerRanks, OverfastPlayerSummary } from "./overfast/api.d.ts";

// The queues a player can have a rank in
export const OVERWATCH_QUEUES = ["tank", "damage", "support", "open"] as const;
// The platforms a player can be ranked on, in default order
export const OVERWATCH_PLATFORMS = ["pc", "console"] as const;

export type OverwatchPlatform = (typeof OVERWATCH_PLATFORMS)[number];

/** 
 * Returns the platforms this player has any rank on, PC first,
 * or empty if none or a private profile.
 */
export function rankedOverwatchPlatforms(
  summary: OverfastPlayerSummary | null | undefined
): Array<OverwatchPlatform> {
  return OVERWATCH_PLATFORMS.filter(
    (platform) => {
      const ranks = summary?.competitive?.[platform];
      if (!ranks) return false;
      return OVERWATCH_QUEUES.some(
        (queue) => ranks[queue]
      );
    }
  );
}

/**
 * Returns the platform whose competitive ranks the player's profile shows: the
 * player's choice, else their first ranked platform, else null if they have no
 * ranks or a private Blizzard profile
 */
export function shownOverwatchPlatform(
  summary: OverfastPlayerSummary | null | undefined,
  chosenPlatform?: OverwatchPlatform | null
): OverwatchPlatform | null {
  return chosenPlatform ?? rankedOverwatchPlatforms(summary)[0] ?? null;
}

/** 
 * Returns the player's ranks on the platform they show, or null if none
 */
export function shownOverwatchRanks(
  summary: OverfastPlayerSummary | null | undefined,
  chosenPlatform?: OverwatchPlatform | null
): OverfastPlayerRanks | null {
  const platform: OverwatchPlatform | null = shownOverwatchPlatform(
    summary, chosenPlatform
  );
  return (platform && summary?.competitive?.[platform]) ?? null;
}

/**
 * Returns a rank's ow_ranks slug, correcting Blizzard's internal name for Champion, "ultimate"
 */
export function overwatchRankSlug(
  division: string
) {
  const rankSlug: string = division.toLowerCase();
  if (rankSlug === "ultimate") return "champion";
  return rankSlug;
}
