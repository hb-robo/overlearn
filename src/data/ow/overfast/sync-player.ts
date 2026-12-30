/**
 * Syncs one player's Overwatch profile on demand. The cron doesn't run it:
 * social/game-accounts.js says when an account is due.
 */
import type { Env } from "../../../env.d.ts";
import { nowIso } from "../../../lib/time.js";
import type { GameAccountRow } from "../../rows.d.ts";
import { saveFetchedProfile } from "../../social/game-accounts.js";
import { rankedOverwatchPlatforms } from "../player-ranks.ts";
import { saveEmblems, snapshotRanks } from "../rank-records.ts";
import type { OverfastPlayer, OverfastPlayerSummary } from "./api.d.ts";
import { fetchOverfastPlayerSummary, isPrivateProfile, parsePlayerRanks, searchOverfastPlayers } from "./player-profile.ts";

type FetchStatus = NonNullable<GameAccountRow["fetch_status"]>;

/**
 * Fetches a player's profile and saves it (game_accounts), their ranks
 * (rank_snapshots) and the rank images (ow_ranks, ow_rank_divisions).
 * Never throws for a failed fetch: it saves the failure as game_accounts.fetch_status so the
 * page can say why the banner is plain.
 */
export async function syncOverwatchPlayer(
  env: Pick<Env, "DB" | "FETCH">,
  account: GameAccountRow,
  gameId: string
): Promise<FetchStatus> {
  const fetchFn = env.FETCH ?? fetch;
  let status: FetchStatus;
  let summary: OverfastPlayerSummary | null = null;
  let candidates: Array<OverfastPlayer> = [];
  try {
    summary = await fetchOverfastPlayerSummary(account, fetchFn);
    if (summary) {
      status = isPrivateProfile(summary) ? "private" : "ok";
    } else {
      // Blizzard 404s some tags whose profile is public, so offer the public
      // profiles with that name, unless the player already picked one.
      if (!account.blizzard_id) candidates = await searchOverfastPlayers(account.account_name.split("#")[0], fetchFn);
      status = candidates.length ? "pick" : "not_found";
    }
  } catch {
    status = "error";
  }

  const at: string = nowIso();
  await saveFetchedProfile(env.DB, account, { status, summary, candidates }, at);

  for (const platform of rankedOverwatchPlatforms(summary)) {
    const platformRanks = summary?.competitive?.[platform];
    if (!platformRanks) continue;
    const ranks = parsePlayerRanks(platformRanks);
    await snapshotRanks(env.DB, account, gameId, platform, ranks, at);
    await saveEmblems(env.DB, ranks, at);
  }
  return status;
}
