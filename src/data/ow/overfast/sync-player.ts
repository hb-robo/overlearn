/**
 * Syncs one player's Overwatch profile on demand. The cron doesn't run it:
 * social/game-accounts.js says when an account is due.
 */
import type { Env } from "../../../env.js";
import { nowIso } from "../../../lib/time.js";
import type { GameAccountRow } from "../../rows.js";
import { saveFetchedProfile } from "../../social/game-accounts.js";
import { rankedOverwatchPlatforms } from "../player-ranks.ts";
import { saveEmblems, snapshotRanks } from "../rank-records.ts";
import { fetchPlayer, type PlayerAnswer } from "./player-profile.ts";

/**
 * Fetches a player's profile and saves it, their ranks and the rank images.
 * Never throws for a failed fetch: it saves the failure as fetch_status so the
 * page can say why the banner is plain.
 */
export async function syncOverwatchPlayer(
  env: Pick<Env, "DB" | "FETCH" | "OVERFAST_URL">,
  account: GameAccountRow,
  gameId: string
): Promise<PlayerAnswer["status"]> {
  const answer: PlayerAnswer = await fetchPlayer(account, {
    fetchImpl: env.FETCH,
    base: env.OVERFAST_URL || undefined
  });
  const at: string = nowIso();
  await saveFetchedProfile(env.DB, account, answer, at);

  for (const platform of rankedOverwatchPlatforms(answer.summary)) {
    const ranks = answer.summary?.competitive?.[platform];
    if (!ranks) continue;
    await snapshotRanks(env.DB, account, gameId, platform, ranks, at);
    await saveEmblems(env.DB, ranks, at);
  }
  return answer.status;
}
