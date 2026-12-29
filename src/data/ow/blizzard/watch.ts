// The patch watcher, run by the Worker's cron (wrangler.toml [triggers]) and
// the check button on /reference/patches. Reads Blizzard's recent patch notes
// and records new patches. Patches found with inferred wording show as
// unconfirmed on /reference/patches until an admin confirms them.
import type { Env } from "../../../env.js";
import { selectRows } from "../../../lib/db.ts";
import { recordDetected } from "../patches.ts";
import { fetchRecent } from "./patch-notes.ts";

interface PatchWatchReport {
  game: string;
  seen: number;
  changes: string[];
  errors: string[];
}

export async function watchPatches(
  env: Pick<Env, "DB" | "FETCH">,
  { nowMs = Date.now() } = {}
) {
  const report: Array<PatchWatchReport> = [];
  // No row when the site doesn't have Overwatch.
  for (const game of await selectRows<{ slug: string }>(env.DB, "SELECT slug FROM games WHERE slug = 'ow2'")) {
    const { found, errors } = await fetchRecent(nowMs, env.FETCH ?? globalThis.fetch);
    const changes = found.length ? await recordDetected(env.DB, found) : [];
    report.push({ game: game.slug, seen: found.length, changes, errors });
  }
  return report;
}
