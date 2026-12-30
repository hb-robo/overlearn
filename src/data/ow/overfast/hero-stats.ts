/**
 * Fetches the heroes' pick, win and ban rates from OverFast's /heroes/stats and
 * turns them into ours.
 */
import { getJsonList } from "../../../lib/fetch-json.ts";
import { flattenString } from "../../../lib/text.js";
import type { HeroRates, HeroStatsSlice } from "../hero-stats.ts";
import type { OwHeroRow } from "../rows.d.ts";
import type { OverfastHeroStats } from "./api.d.ts";
import { OVERFAST_BASE_URI } from "./base-uri.ts";

/** Fetches one slice's rates. Throws on an HTTP error or an empty answer. */
export async function fetchHeroStats(
  { platform, gamemode, region, rank_slug }: HeroStatsSlice,
  fetchFn: typeof globalThis.fetch
): Promise<OverfastHeroStats[]> {
  const query = new URLSearchParams({ platform, gamemode, region });
  if (rank_slug !== "all") query.set("competitive_division", rank_slug);
  return getJsonList<OverfastHeroStats>(`${OVERFAST_BASE_URI}/heroes/stats?${query}`, fetchFn);
}

const isRate = (n: unknown): n is number => typeof n === "number" && n >= 0 && n <= 100;

/**
 * Turns OverFast's rates into ours, leaving out heroes with no usable rate.
 * Lists the keys of heroes we don't have in unknown.
 */
export function parseHeroStats(
  stats: OverfastHeroStats[],
  heroes: Map<string, Pick<OwHeroRow, "id">> // by flattened slug or art_key
): { rates: HeroRates[]; unknown: string[] } {
  const rates: HeroRates[] = [];
  const unknown: string[] = [];
  for (const entry of stats) {
    const hero = heroes.get(flattenString(entry?.hero));
    if (!hero) {
      unknown.push(String(entry?.hero));
      continue;
    }
    if (!isRate(entry.pickrate) || !isRate(entry.winrate)) continue;
    rates.push([hero.id, entry.pickrate, entry.winrate, isRate(entry.banrate) ? entry.banrate : null]);
  }
  return { rates, unknown };
}
