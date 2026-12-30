/**
 * Reads each hero's pick, win and ban rate from OverFast into ow_hero_stats.
 * OverFast answers one slice at a time (platform, mode, region, rank), so each
 * cron run reads a few, and rereads each one after a week.
 */
import type { Env } from "../../../env.d.ts";
import { selectRows } from "../../../lib/db.ts";
import { errorMessage } from "../../../lib/errors.ts";
import { indexBySlug } from "../../reference-rows.ts";
import { type HeroStatsSlice, saveHeroStats, saveHeroStatsError } from "../hero-stats.ts";
import { OVERWATCH_PLATFORMS } from "../player-ranks.ts";
import type { OwHeroRow, OwHeroStatsSyncRow } from "../rows.d.ts";
import { fetchHeroStats, parseHeroStats } from "./hero-stats.ts";

const REGIONS: Array<HeroStatsSlice["region"]> = ["americas", "europe", "asia"];

// Covers the 60 slices within a day (the cron runs every 3 hours).
const PER_RUN: number = 8;
const REFRESH_MS: number = 7 * 86400_000;

interface HeroStatsReport {
  read: number;
  rows: number;
  unknown: string[];
  errors: string[];
}

/** Lists every slice to read: all ranks together in both modes, and each rank in Competitive */
export function statSlices(
  ranks: Array<string>
) {
  const slices: Array<HeroStatsSlice> = [];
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

const sliceKey = (s: HeroStatsSlice) => `${s.platform} ${s.gamemode} ${s.region} ${s.rank_slug}`;

/**
 * Reads the slices with no success in the last week (ow_hero_stats_sync), longest
 * untried first, up to limit per run
 */
export async function syncHeroStats(
  env: Pick<Env, "DB" | "FETCH">,
  { limit = PER_RUN, nowMs = Date.now(), fetchFn = env.FETCH ?? fetch } = {},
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
  const triedAt = (s: HeroStatsSlice) => past.get(sliceKey(s))?.tried_at ?? "";
  const staleLine = new Date(nowMs - REFRESH_MS).toISOString();
  const due = statSlices(ranks.map((r) => r.slug))
    .filter((s) => (past.get(sliceKey(s))?.synced_at ?? "") <= staleLine)
    .sort((a, b) => (triedAt(a) < triedAt(b) ? -1 : triedAt(a) > triedAt(b) ? 1 : 0))
    .slice(0, limit);
  if (!due.length) return report;

  const heroes = indexBySlug(await selectRows<Pick<OwHeroRow, "id" | "slug" | "art_key">>(db, "SELECT id, slug, art_key FROM ow_heroes"));
  const unknownHeroes = new Set<string>();
  for (const slice of due) {
    try {
      const { rates, unknown } = parseHeroStats(await fetchHeroStats(slice, fetchFn), heroes);
      for (const key of unknown) unknownHeroes.add(key);
      if (!rates.length) throw new Error("no usable rates in the answer");
      await saveHeroStats(db, slice, rates, at);
      report.read++;
      report.rows += rates.length;
    } catch (e) {
      const message = errorMessage(e);
      report.errors.push(`${sliceKey(slice)}: ${message}`);
      await saveHeroStatsError(db, slice, message, at);
    }
  }
  report.unknown = [...unknownHeroes];
  return report;
}
