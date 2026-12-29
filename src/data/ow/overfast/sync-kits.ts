/**
 * Collects each hero's page from OverFast: abilities, perks, Stadium powers and
 * the hero's own facts (hit points, story...). Run by the cron, a few heroes per
 * run: the first passes read every hero once, then it only reads again after a patch.
 */
import type { Env } from "../../../env.js";
import { errorMessage } from "../../../lib/errors.ts";
import { staleBefore } from "../../../lib/time.js";
import { saveHeroKit, saveHeroKitError } from "../hero-kits.ts";
import type { OwHeroRow } from "../rows.js";
import { fetchHeroPage, parseHeroFacts, parseKit } from "./hero-pages.ts";

const PER_RUN = 20; // a Worker run has a small subrequest budget

interface KitSyncReport {
  read: number;
  abilities: number;
  perks: number;
  powers: number;
  errors: string[];
}

// Patch notes say when abilities and perks change, so the pages are read again
// only after a patch, not on a timer. OverFast can lag a patch, so the whole
// roster is read at each of these delays after the latest patch's release.
export const CHECKPOINT_DAYS: Array<number> = [0, 1, 3];
const RETRY_MS: number = 6 * 3600_000; // a hero that failed is tried again after this

/**
 * Reads heroes never read, failed at least RETRY_MS ago, or last read before the
 * stale line (stalest first), up to limit per run. A hero whose page has no
 * abilities or perks (an empty payload) is recorded as an error and writes nothing.
 */
export async function syncKit(
  env: Pick<Env, "DB" | "FETCH">,
  { limit = PER_RUN, nowMs = Date.now(), doFetch = env.FETCH ?? fetch } = {},
): Promise<KitSyncReport> {
  const nowIso = new Date(nowMs).toISOString();
  const latest = await env.DB
    .prepare("SELECT max(p.released_at) AS at FROM ow_game_patches AS p WHERE p.released_at <= ?")
    .bind(nowIso)
    .first<{ at: string | null }>();
  const stale = staleBefore(latest?.at ? Date.parse(latest.at) : null, nowMs, CHECKPOINT_DAYS);
  const { results: heroes } = await env.DB
    .prepare(
      `SELECT h.id, h.slug, h.art_key FROM ow_heroes AS h
       LEFT JOIN ow_kit_sync AS s ON s.hero_id = h.id
       WHERE (s.hero_id IS NULL OR (s.error IS NOT NULL AND s.synced_at < ?1) OR (s.error IS NULL AND s.synced_at < COALESCE(?2, '')))
       ORDER BY s.synced_at IS NOT NULL, s.synced_at, h.slug LIMIT ?3`,
    )
    .bind(new Date(nowMs - RETRY_MS).toISOString(), stale, limit)
    .all<Pick<OwHeroRow, "id" | "slug" | "art_key">>();
  const report: KitSyncReport = { read: 0, abilities: 0, perks: 0, powers: 0, errors: [] };
  for (const h of heroes) {
    try {
      const page = await fetchHeroPage(h.art_key || h.slug, doFetch);
      const kit = parseKit(page);
      if (!kit.abilities.length && !kit.perks.length) throw new Error("no abilities or perks in payload");
      await saveHeroKit(env.DB, h.id, kit, parseHeroFacts(page), nowIso);
      report.read++;
      report.abilities += kit.abilities.length;
      report.perks += kit.perks.length;
      report.powers += kit.powers.length;
    } catch (e) {
      const message = errorMessage(e);
      report.errors.push(`${h.slug}: ${message}`);
      await saveHeroKitError(env.DB, h.id, message, nowIso);
    }
  }
  return report;
}
