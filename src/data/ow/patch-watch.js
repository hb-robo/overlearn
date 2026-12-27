// The patch watcher, run by the Worker's cron (wrangler.toml [triggers]).
// For each seeded game that has a patch-notes reader, read the recent notes
// and record new patches (src/data/ow/patches.js recordDetected). Patches
// found with inferred wording show as unconfirmed on /reference/patches
// until an admin confirms them.
import { fetchRecent } from "../../games/ow2-patch-notes.js";
import { recordDetected } from "./patches.js";

const READERS = { ow2: fetchRecent };

export async function watchPatches(env, nowMs = Date.now()) {
  const { results: games } = await env.DB.prepare("SELECT id, slug FROM games").all();
  const report = [];
  for (const g of games) {
    const read = READERS[g.slug];
    if (!read) continue;
    const { found, errors } = await read(env.FETCH ?? fetch, nowMs);
    const changes = found.length ? await recordDetected(env.DB, g.id, found) : [];
    report.push({ game: g.slug, seen: found.length, changes, errors });
  }
  return report;
}
