/**
 * Saves the heroes' pick, win and ban rates (ow_hero_stats), and when each slice
 * was last tried and last read (ow_hero_stats_sync). Each hero has one row per
 * slice and day: a second read that day replaces it, and no day is ever deleted.
 */
import type { OwHeroStatsSyncRow } from "./rows.d.ts";

/** The platform, mode, region and rank that one OverFast answer covers */
export type HeroStatsSlice = Pick<OwHeroStatsSyncRow, "platform" | "gamemode" | "region" | "rank_slug">;

/** One hero's rates; the ban rate is null in Quick Play */
export type HeroRates = [heroId: string, pickrate: number, winrate: number, banrate: number | null];

function saveTryStatement(
  db: D1Database,
  { platform, gamemode, region, rank_slug }: HeroStatsSlice,
  at: string,
  synced: string | null,
  error: string | null
) {
  return db
    .prepare(`
      INSERT INTO ow_hero_stats_sync (platform, gamemode, region, rank_slug, tried_at, synced_at, error)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (platform, gamemode, region, rank_slug)
      DO UPDATE SET
        tried_at = excluded.tried_at,
        synced_at = COALESCE(excluded.synced_at, synced_at),
        error = excluded.error
      `,
    )
    .bind(platform, gamemode, region, rank_slug, at, synced, error);
}

/** Saves one slice's rates to ow_hero_stats under the day they were read */
export async function saveHeroStats(
  db: D1Database,
  slice: HeroStatsSlice,
  rows: Array<HeroRates>,
  at: string
) {
  const { platform, gamemode, region, rank_slug } = slice;
  // One statement for the whole slice: the rows go in as JSON.
  await db.batch([
    db
      .prepare(`
        INSERT INTO ow_hero_stats (hero_id, platform, gamemode, region, rank_slug, day, pickrate, winrate, banrate)
        SELECT j.value ->> 0, ?1, ?2, ?3, ?4, ?5, j.value ->> 1, j.value ->> 2, j.value ->> 3
        FROM json_each(?6) AS j
        WHERE true
        ON CONFLICT (hero_id, platform, gamemode, region, rank_slug, day)
        DO UPDATE SET
          pickrate = excluded.pickrate,
          winrate = excluded.winrate,
          banrate = excluded.banrate
        `,
      )
      .bind(platform, gamemode, region, rank_slug, at.slice(0, 10), JSON.stringify(rows)),
    saveTryStatement(db, slice, at, at, null),
  ]);
}

/**
 * Saves a failed read's time and error to ow_hero_stats_sync. Leaves synced_at, the
 * slice's last success, unchanged.
 */
export async function saveHeroStatsError(
  db: D1Database,
  slice: HeroStatsSlice,
  message: string,
  at: string
) {
  await saveTryStatement(db, slice, at, null, message.slice(0, 200)).run();
}
