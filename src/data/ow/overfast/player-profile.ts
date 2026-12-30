/**
 * Looks up a player's public profile on OverFast.
 * This collects data from Blizzard's career pages if the profile is public.
 */
import { getJson, HttpError } from "../../../lib/fetch-json.ts";
import { httpsUrl } from "../../../lib/json-fields.ts";
import type { GameAccountRow } from "../../rows.d.ts";
import { OVERWATCH_QUEUES, overwatchRankSlug, rankedOverwatchPlatforms } from "../player-ranks.ts";
import type { PlayerRank } from "../rank-records.ts";
import type {
  OverfastPlayer,
  OverfastPlayerRanks,
  OverfastPlayerSearch,
  OverfastPlayerSummary
} from "./api.d.ts";
import { OVERFAST_BASE_URI } from "./base-uri.ts";


const BLIZZARD_ID_REGEX: RegExp = /^[0-9a-f]{8,64}%7C[0-9a-f]{8,64}$/i;

function isBlizzardId(str: unknown): boolean {
  if (typeof str !== 'string') return false;
  return BLIZZARD_ID_REGEX.test(str);
}

/** 
 * Fetches one of OverFast's player answers, or null on a 404. 
 * Throws on any other failure. 
 */
async function getPlayerJson<Body>(
  path: string,
  fetchFn: typeof globalThis.fetch
): Promise<Body | null> {
  try {
    return await getJson<Body>(`${OVERFAST_BASE_URI}${path}`, fetchFn);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
}

/** 
 * Fetches the Blizzard account's Overwatch profile summary, or null if Blizzard
 * can't find the player.
 */
export async function fetchOverfastPlayerSummary(
  account: Pick<GameAccountRow, "account_name" | "blizzard_id">,
  fetchFn: typeof globalThis.fetch
): Promise<OverfastPlayerSummary | null> {
  // saved Blizzard IDs are already URL-encoded ("%7C"), so don't re-encode them
  const id: string = account.blizzard_id ?? encodeURIComponent(
    account.account_name.replace("#", "-")
  );
  return getPlayerJson<OverfastPlayerSummary>(`/players/${id}/summary`, fetchFn);
}

/**
 * Finds up to 12 public Overwatch profiles with the provided name.
 * Results are ordered by time of last profile update.
 */
export async function searchOverfastPlayers(
  name: string,
  fetchFn: typeof globalThis.fetch
): Promise<OverfastPlayer[]> {
  const body = await getPlayerJson<OverfastPlayerSearch>(
    `/players?name=${encodeURIComponent(name)}&limit=12&order_by=last_updated_at:desc`, fetchFn
  );
  if (!Array.isArray(body?.results)) return [];
  return body.results
    .filter(
      (p) => p 
      && p.is_public !== false 
      && isBlizzardId(p.blizzard_id)
    )
    .slice(0, 12); // first 12 results only
}

/**
 * Checks for a private Blizzard profile. OverFast has no flag for it, so we
 * detect it by checking if the summary comes back empty.
 */
export function isPrivateProfile(
  summary: OverfastPlayerSummary
): boolean{
  return !summary.avatar && !rankedOverwatchPlatforms(summary).length;
}

/**
 * Turns one platform's ranks into PlayerRanks, leaving out queues with no rank.
 * OverFast's "division" is rank_tier in D1, and its "tier" is rank_division.
 */
export function parsePlayerRanks(
  ranks: OverfastPlayerRanks
): PlayerRank[] {
  return OVERWATCH_QUEUES.flatMap((queue) => {
    const rank = ranks[queue];
    if (!rank) return [];
    return [{
      queue,
      rank_tier: overwatchRankSlug(rank.division),
      rank_division: rank.tier,
      emblem_url: httpsUrl(rank.rank_icon) ?? null,
      badge_url: httpsUrl(rank.tier_icon) ?? null
    }];
  });
}
