// Collects each hero's pick, win and ban rate from OverFast into ow_hero_stats.
// OverFast answers one slice at a time (platform, mode, region, rank), so a few
// are read per cron run and each one again after a week. Every read is kept as
// that day's snapshot; nothing is deleted.

import type { Env } from "../../../env.js";
import { selectRows } from "../../../lib/db.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { getJsonList } from "../../../lib/fetch-json.ts";
import { flattenString } from "../../../lib/text.js";
import { indexBySlug } from "../../reference-rows.ts";
import { OVERWATCH_PLATFORMS } from "../player-ranks.ts";
import type { OwHeroRow, OwHeroStatsSyncRow } from "../rows.js";
import { OVERFAST_BASE_URI, type OverfastHeroStats } from "./api.ts";

type Slice = Pick<OwHeroStatsSyncRow, "platform" | "gamemode" | "region" | "rank_slug">;

const REGIONS: Array<Slice["region"]> = ["americas", "europe", "asia"];

// The 60 slices are done within a day (the cron runs every 3 hours).
const PER_RUN: number = 8;
const REFRESH_MS: number = 7 * 86400_000;

interface HeroStatsReport {
  read: number;
  rows: number;
  unknown: string[];
  errors: string[];
}

/** Every slice we keep: all ranks together in both modes, and each rank in Competitive */
export function statSlices(
  ranks: Array<string>
) {
  const slices: Array<Slice> = [];
  // OverFast counts Champion under grandmaster and has no filter for it.
  for (const rank_slug of ["all", ...ranks.filter((r) => r !== "champion")]) {
    for (const platform of OVERWATCH_PLATFORMS) {
      for (const region of REGIONS) {
        slices.push({ platform, gamemode: "competitive", region, rank_slug });
        if (rank_slug === "all") slices.push({ platform, gamemode: "quickplay", region, rank_slug });
      }
    }
  }
  return slices;
}

const sliceKey = (s: Slice) => `${s.platform} ${s.gamemode} ${s.region} ${s.rank_slug}`;

const isRate = (n: unknown) => typeof n === "number" && n >= 0 && n <= 100;

export async function syncHeroStats(
  env: Pick<Env, "DB" | "FETCH">,
  { limit = PER_RUN, nowMs = Date.now(), doFetch = env.FETCH ?? fetch } = {},
): Promise<HeroStatsReport> {
  const db: D1Database = env.DB;
  const at = new Date(nowMs).toISOString();
  const report: HeroStatsReport = { read: 0, rows: 0, unknown: [], errors: [] };

  const ranks = await selectRows<{ slug: string }>(db, "SELECT slug FROM ow_ranks ORDER BY ordinal");
  const past = new Map(
    (await selectRows<OwHeroStatsSyncRow>(db, "SELECT * FROM ow_hero_stats_sync")).map((s) => [
      sliceKey(s),
      s,
    ]),
  );
  const triedAt = (s: Slice) => past.get(sliceKey(s))?.tried_at ?? "";
  const staleLine = new Date(nowMs - REFRESH_MS).toISOString();
  const due = statSlices(ranks.map((r) => r.slug))
    .filter((s) => (past.get(sliceKey(s))?.synced_at ?? "") <= staleLine)
    .sort((a, b) => (triedAt(a) < triedAt(b) ? -1 : triedAt(a) > triedAt(b) ? 1 : 0))
    .slice(0, limit);
  if (!due.length) return report;

  const heroes = indexBySlug(await selectRows<Pick<OwHeroRow, "id" | "slug" | "art_key">>(db, "SELECT id, slug, art_key FROM ow_heroes"));
  const unknown = new Set<string>();
  for (const slice of due) {
    const { platform, gamemode, region, rank_slug } = slice;
    const saveTry = (synced: string | null, error: string | null) =>
      db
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
    try {
      const query = new URLSearchParams({ platform, gamemode, region });
      if (rank_slug !== "all") query.set("competitive_division", rank_slug);
      const list = await getJsonList<OverfastHeroStats>(`${OVERFAST_BASE_URI}/heroes/stats?${query}`, doFetch);
      const rows = [];
      for (const o of list) {
        const hero = heroes.get(flattenString(o?.hero));
        if (!hero) {
          unknown.add(String(o?.hero));
          continue;
        }
        if (!isRate(o.pickrate) || !isRate(o.winrate)) continue;
        rows.push([hero.id, o.pickrate, o.winrate, isRate(o.banrate) ? o.banrate : null]);
      }
      if (!rows.length) throw new Error("no usable rates in the answer");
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
        saveTry(at, null),
      ]);
      report.read++;
      report.rows += rows.length;
    } catch (e) {
      const message = errorMessage(e);
      report.errors.push(`${sliceKey(slice)}: ${message}`);
      await saveTry(null, message.slice(0, 200)).run();
    }
  }
  report.unknown = [...unknown];
  return report;
}
