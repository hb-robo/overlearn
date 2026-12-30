/**
 * Syncs Overwatch patches from Blizzard's patch notes. The Cloudflare Workers cron
 * and the admin-only check button on /reference/patches both run it.
 */
import type { Env } from "../../../env.d.ts";
import { recordDetected } from "../patches.ts";
import { fetchRecentPatches } from "./patch-notes.ts";

interface PatchSyncReport {
  seen: number;
  changes: string[];
  errors: string[];
}

/**
 * Reads Blizzard's recent patch notes and records new or updated patches
 */
export async function syncOverwatchPatches(
  env: Pick<Env, "DB" | "FETCH">,
  { nowMs = Date.now() } = {}
): Promise<PatchSyncReport> {
  const { found, errors } = await fetchRecentPatches(
    nowMs, env.FETCH ?? globalThis.fetch
  );
  const changes: string[] = await recordDetected(env.DB, found);
  return { seen: found.length, changes, errors };
}
