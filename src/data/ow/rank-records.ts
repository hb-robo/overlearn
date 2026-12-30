/**
 * Saves a player's ranks as rank history (rank_snapshots), and saves and reads
 * the rank and division images.
 */
import { selectRows } from "../../lib/db.ts";
import { ulid } from "../../lib/ulid.js";
import { keepEdited } from "../hand-edits.ts";
import type { GameAccountRow, RankSnapshotRow } from "../rows.d.ts";
import type { OVERWATCH_QUEUES, OverwatchPlatform } from "./player-ranks.ts";

/** A player's rank in one queue, in our terms */
export interface PlayerRank {
  queue: (typeof OVERWATCH_QUEUES)[number];
  rank_tier: string; // ow_ranks slug, e.g. "gold"
  rank_division: number; // 5 (lowest) to 1 (highest)
  emblem_url: string | null; // the rank's image
  badge_url: string | null; // the division's numbered image
}

/**
 * Saves every rank and division image a refresh sees (ow_ranks, ow_rank_divisions;
 * migration 0080), so the coach line can draw ranks the viewer has never been in.
 * Blizzard draws one image per rank and one per division number, so we store each
 * one once. Skips a rank the ladder does not list.
 */
export async function saveEmblems(
  db: D1Database,
  ranks: Array<PlayerRank>,
  at: string
) {
  const stmts: Array<D1PreparedStatement> = [];
  for (const { rank_tier, rank_division, emblem_url, badge_url } of ranks) {
    if (emblem_url) stmts.push(db.prepare(`UPDATE ow_ranks SET icon_url = ${keepEdited("ow_ranks", "icon_url", { fresh: "?1" })}, icon_seen_at = ?2 WHERE slug = ?3`).bind(emblem_url, at, rank_tier));
    if (badge_url) stmts.push(db.prepare(`UPDATE ow_rank_divisions SET icon_url = ${keepEdited("ow_rank_divisions", "icon_url", { fresh: "?1", row: "CAST(ow_rank_divisions.division AS TEXT)" })}, icon_seen_at = ?2 WHERE division = ?3`).bind(badge_url, at, rank_division));
  }
  if (stmts.length) await db.batch(stmts);
}

/**
 * Adds a rank_snapshots row (data plan) for a BattleTag, platform and queue whenever
 * the rank changes, so refreshes build up a rank history.
 */
export async function snapshotRanks(
  db: D1Database,
  account: Pick<GameAccountRow, "id" | "user_id">,
  gameId: string,
  platform: OverwatchPlatform,
  ranks: Array<PlayerRank>,
  at: string
) {
  const stmts: Array<D1PreparedStatement> = [];
  for (const { queue, rank_tier, rank_division } of ranks) {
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

/** Lists the ranks with a saved image, lowest first. rank_tier is an ow_ranks slug: "gold" */
export async function emblemTiers(
  db: D1Database
) {
  return selectRows<{ rank_tier: string; icon_url: string }>(
    db, "SELECT slug AS rank_tier, icon_url FROM ow_ranks WHERE icon_url IS NOT NULL ORDER BY ordinal"
  );
}

/** Returns the image of a division's numbered badge (1 to 5), or null until a refresh has seen it */
export async function divisionBadgeUrl(
  db: D1Database,
  rank_division: number
) {
  return db
    .prepare("SELECT icon_url FROM ow_rank_divisions WHERE division = ?")
    .bind(rank_division)
    .first<string>("icon_url");
}
