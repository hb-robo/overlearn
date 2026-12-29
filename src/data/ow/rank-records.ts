/**
 * Saves what a player's profile says about ranks: their rank history
 * (rank_snapshots) and the rank and division images.
 */
import { ulid } from "../../lib/ulid.js";
import { keepEdited } from "../hand-edits.ts";
import type { GameAccountRow, RankSnapshotRow } from "../rows.js";
import type { OverfastPlayerRanks } from "./overfast/api.ts";
import { httpsUrl } from "./overfast/fields.ts";
import { OVERWATCH_QUEUES, type OverwatchPlatform, overwatchRankSlug } from "./player-ranks.ts";

/**
 * Every rank and division image a refresh sees is kept (ow_ranks, ow_rank_divisions;
 * migration 0080), so the coach line can draw ranks the viewer has never been in.
 * Blizzard draws one image per rank and one per division number, so each is
 * stored once. A rank the ladder does not list is skipped.
 */
export async function saveEmblems(
  db: D1Database,
  ranks: OverfastPlayerRanks,
  at: string
) {
  const stmts: Array<D1PreparedStatement> = [];
  for (const queue of OVERWATCH_QUEUES) {
    const r = ranks[queue];
    if (!r) continue;
    const emblem = httpsUrl(r.rank_icon);
    const badge = httpsUrl(r.tier_icon);
    if (emblem) stmts.push(db.prepare(`UPDATE ow_ranks SET icon_url = ${keepEdited("ow_ranks", "icon_url", { fresh: "?1" })}, icon_seen_at = ?2 WHERE slug = ?3`).bind(emblem, at, overwatchRankSlug(r.division)));
    if (badge) stmts.push(db.prepare(`UPDATE ow_rank_divisions SET icon_url = ${keepEdited("ow_rank_divisions", "icon_url", { fresh: "?1", row: "CAST(ow_rank_divisions.division AS TEXT)" })}, icon_seen_at = ?2 WHERE division = ?3`).bind(badge, at, r.tier));
  }
  if (stmts.length) await db.batch(stmts);
}

/**
 * rank_snapshots (data plan): one row per BattleTag, platform and queue whenever the
 * rank changes, so a rank history builds up from refreshes.
 */
export async function snapshotRanks(
  db: D1Database,
  account: Pick<GameAccountRow, "id" | "user_id">,
  gameId: string,
  platform: OverwatchPlatform,
  ranks: OverfastPlayerRanks,
  at: string
) {
  const stmts: Array<D1PreparedStatement> = [];
  for (const queue of OVERWATCH_QUEUES) {
    const r = ranks[queue];
    if (!r) continue;
    const rank_tier = overwatchRankSlug(r.division);
    const rank_division = r.tier;
    const last = await db
      .prepare("SELECT rank_tier, rank_division FROM rank_snapshots WHERE account_id = ? AND platform = ? AND queue = ? AND source = 'overfast' ORDER BY taken_at DESC LIMIT 1")
      .bind(account.id, platform, queue)
      .first<Pick<RankSnapshotRow, "rank_tier" | "rank_division">>();
    if (last && last.rank_tier === rank_tier && last.rank_division === rank_division) continue;
    stmts.push(
      db.prepare("INSERT INTO rank_snapshots (id, user_id, game_id, account_id, platform, queue, rank_tier, rank_division, source, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'overfast', ?)")
        .bind(ulid(), account.user_id, gameId, account.id, platform, queue, rank_tier, rank_division, at),
    );
  }
  if (stmts.length) await db.batch(stmts);
}
