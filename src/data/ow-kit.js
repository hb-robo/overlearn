// Collects each hero's abilities and perks from OverFast into ow_abilities and
// ow_perks (migration 0079). Collect-only: it inserts new rows and refreshes
// text, and never deletes or expires. Run by the cron, a few heroes per run:
// the first passes read every hero once, then it only reads again after a patch.
import { ulid } from "../lib/ulid.js";
import { keepEdited } from "./fact-edits.js";

const BASE = "https://overfast-api.tekrop.fr/heroes";
const PER_RUN = 20; // a Worker run has a small subrequest budget

export const slugOf = (name) =>
  String(name).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// OverFast hero JSON -> { abilities: [...], perks: [...] }. Rows with no usable name are skipped.
export function parseKit(hero) {
  const clean = (e) => ({ name: String(e?.name ?? "").trim(), description: e?.description ? String(e.description) : null, icon: typeof e?.icon === "string" ? e.icon : null });
  const abilities = (Array.isArray(hero?.abilities) ? hero.abilities : []).map(clean).filter((a) => a.name);
  const perks = [];
  for (const tier of ["minor", "major"]) {
    for (const p of Array.isArray(hero?.perks?.[tier]) ? hero.perks[tier] : []) perks.push({ ...clean(p), tier });
  }
  return { abilities: abilities.filter((a) => slugOf(a.name)), perks: perks.filter((p) => p.name && slugOf(p.name)) };
}

// Builds the statements that record one hero's kit. Same-slug duplicates in one
// payload collapse to the first.
export function kitStatements(db, heroId, kit, nowIso) {
  const stmts = [];
  const seen = new Set();
  for (const a of kit.abilities) {
    const slug = slugOf(a.name);
    if (seen.has("a" + slug)) continue;
    seen.add("a" + slug);
    stmts.push(
      db
        .prepare(
          `INSERT INTO ow_abilities (id, hero_id, slug, name, description, icon_url, valid_from, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (hero_id, slug) DO UPDATE SET description = ${keepEdited("ow_abilities", "description")}, icon_url = ${keepEdited("ow_abilities", "icon_url")}, last_seen_at = excluded.last_seen_at`,
        )
        .bind(ulid(), heroId, slug, a.name, a.description, a.icon, nowIso, nowIso, nowIso),
    );
  }
  for (const p of kit.perks) {
    const slug = slugOf(p.name);
    if (seen.has("p" + slug)) continue;
    seen.add("p" + slug);
    stmts.push(
      db
        .prepare(
          `INSERT INTO ow_perks (id, hero_id, slug, name, tier, description, icon_url, valid_from, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (hero_id, slug) DO UPDATE SET tier = ${keepEdited("ow_perks", "tier")}, description = ${keepEdited("ow_perks", "description")}, icon_url = ${keepEdited("ow_perks", "icon_url")}, last_seen_at = excluded.last_seen_at`,
        )
        .bind(ulid(), heroId, slug, p.name, p.tier, p.description, p.icon, nowIso, nowIso, nowIso),
    );
  }
  stmts.push(db.prepare("INSERT INTO ow_kit_sync (hero_id, synced_at, error) VALUES (?, ?, NULL) ON CONFLICT (hero_id) DO UPDATE SET synced_at = excluded.synced_at, error = NULL").bind(heroId, nowIso));
  return stmts;
}

// Patch notes say when abilities and perks change, so the pages are read again
// only after a patch, not on a timer. OverFast can lag a patch, so the whole
// roster is read at each of these delays after the latest patch's release.
const CHECKPOINT_DAYS = [0, 1, 3];
const RETRY_MS = 6 * 3600_000; // a hero that failed is tried again after this

// ISO time after which a hero's last read counts as stale: the latest passed
// checkpoint of the newest patch released by nowMs. Null when no patch is known.
export function staleBefore(latestPatchMs, nowMs) {
  if (latestPatchMs == null) return null;
  const passed = CHECKPOINT_DAYS.map((d) => latestPatchMs + d * 86400_000).filter((t) => t <= nowMs);
  return passed.length ? new Date(Math.max(...passed)).toISOString() : null;
}

// Heroes never read, failed at least RETRY_MS ago, or last read before the
// stale line (stalest first), up to limit per run. A hero whose page has no
// abilities (an empty payload) is recorded as an error and writes nothing.
export async function syncKit(env, game = "ow2", limit = PER_RUN, nowMs = Date.now(), doFetch = env.FETCH ?? fetch) {
  const nowIso = new Date(nowMs).toISOString();
  const latest = await env.DB
    .prepare("SELECT max(p.released_at) AS at FROM ow_game_patches AS p INNER JOIN games AS g ON g.id = p.game_id WHERE g.slug = ? AND p.released_at <= ?")
    .bind(game, nowIso)
    .first();
  const stale = staleBefore(latest?.at ? Date.parse(latest.at) : null, nowMs);
  const { results: heroes } = await env.DB
    .prepare(
      `SELECT h.id, h.slug FROM ow_heroes AS h INNER JOIN games AS g ON g.id = h.game_id
       LEFT JOIN ow_kit_sync AS s ON s.hero_id = h.id
       WHERE g.slug = ?1 AND (s.hero_id IS NULL OR (s.error IS NOT NULL AND s.synced_at < ?2) OR (s.error IS NULL AND s.synced_at < COALESCE(?3, '')))
       ORDER BY s.synced_at IS NOT NULL, s.synced_at, h.slug LIMIT ?4`,
    )
    .bind(game, new Date(nowMs - RETRY_MS).toISOString(), stale, limit)
    .all();
  const report = { read: 0, abilities: 0, perks: 0, errors: [] };
  for (const h of heroes) {
    try {
      const res = await doFetch(`${BASE}/${encodeURIComponent(h.slug)}`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const kit = parseKit(await res.json());
      if (!kit.abilities.length && !kit.perks.length) throw new Error("no abilities or perks in payload");
      await env.DB.batch(kitStatements(env.DB, h.id, kit, nowIso));
      report.read++;
      report.abilities += kit.abilities.length;
      report.perks += kit.perks.length;
    } catch (e) {
      report.errors.push(`${h.slug}: ${e.message}`);
      // Mark the attempt so one broken hero doesn't starve the rest of the queue.
      await env.DB
        .prepare("INSERT INTO ow_kit_sync (hero_id, synced_at, error) VALUES (?, ?, ?) ON CONFLICT (hero_id) DO UPDATE SET synced_at = excluded.synced_at, error = excluded.error")
        .bind(h.id, nowIso, String(e.message).slice(0, 200))
        .run();
    }
  }
  return report;
}
