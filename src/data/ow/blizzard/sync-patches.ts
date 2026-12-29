/**
 * Blizzard Overwatch patch synchronization job run by Cloudflare Workers cron 
 * and the manual admin-only check button on /reference/patches. 
 */
import type { Env } from "../../../env.js";
import { recordDetected } from "../patches.ts";
import { fetchRecent } from "./patch-notes.ts";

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
  const { found, errors } = await fetchRecent(
    nowMs, env.FETCH ?? globalThis.fetch
  );
  const changes: string[] = await recordDetected(env.DB, found);
  return { seen: found.length, changes, errors };
}
