// The patch watcher, run by the Worker's cron (wrangler.toml [triggers]).
// For each seeded game that has a patch-notes reader, read the recent notes
// and record new patches in the game's own patch table. Patches
// found with inferred wording show as unconfirmed on /reference/patches
// until an admin confirms them.
import { fetchRecent } from "../games/ow2-patch-notes.js";
import { recordDetected } from "./ow/patches.js";

// By games.slug: read the source's recent notes, record what they say.
const WATCHERS = { ow2: { read: fetchRecent, record: recordDetected } };

export async function watchPatches(env, { nowMs = Date.now() } = {}) {
  const { results: games } = await env.DB.prepare("SELECT id, slug FROM games").all();
  const report = [];
  for (const g of games) {
    const watcher = WATCHERS[g.slug];
    if (!watcher) continue;
    const { found, errors } = await watcher.read(env.FETCH ?? fetch, nowMs);
    const changes = found.length ? await watcher.record(env.DB, found) : [];
    report.push({ game: g.slug, seen: found.length, changes, errors });
  }
  return report;
}
