// Collects each hero's page from OverFast: abilities, perks and Stadium powers
// (ow_abilities, ow_perks, ow_stadium_powers) and the hero's own facts (hit
// points, story...). It inserts new rows and refreshes the rest, except fields
// set by hand, and never deletes or expires. Run by the cron, a few heroes per run:
// the first passes read every hero once, then it only reads again after a patch.
import type { Env } from "../../../env.js";
import { errorMessage } from "../../../lib/errors.ts";
import { slugOf } from "../../../lib/text.js";
import { staleBefore } from "../../../lib/time.js";
import { ulid } from "../../../lib/ulid.js";
import type { OwHeroRow, OwPerkRow } from "../rows.js";
import { keepEdited } from "../../hand-edits.ts";
import { OVERFAST_BASE_URI, type OverfastHeroAbility, type OverfastHeroPage, type OverfastHeroPerk } from "./api.ts";

const BASE = `${OVERFAST_BASE_URI}/heroes`;
const PER_RUN = 20; // a Worker run has a small subrequest budget

/** A power, or what an ability or perk has in common with one */
interface KitItem {
  name: string;
  description: string | null;
  icon: string | null;
}

interface KitAbility extends KitItem {
  thumbnail: string | null;
  mp4: string | null;
  webm: string | null;
}

interface KitPerk extends KitItem {
  tier: OwPerkRow["tier"];
}

interface Kit {
  abilities: Array<KitAbility>;
  perks: Array<KitPerk>;
  powers: Array<KitItem>;
}

type HeroFacts = Partial<Pick<OwHeroRow, "description" | "location" | "birthday" | "age" | "health" | "armor" | "shields" | "backgrounds" | "story">>;

interface KitSyncReport {
  read: number;
  abilities: number;
  perks: number;
  powers: number;
  errors: string[];
}

// OverFast hero JSON -> { abilities: [...], perks: [...], powers: [...] }. Rows with no usable name are skipped.
export function parseKit(hero: Partial<OverfastHeroPage>): Kit {
  const clean = (e: OverfastHeroPerk): KitItem => ({ name: String(e?.name ?? "").trim(), description: e?.description ? String(e.description) : null, icon: typeof e?.icon === "string" ? e.icon : null });
  const named = (e: KitItem) => !!e.name && !!slugOf(e.name);
  const list = <Item>(v: Array<Item> | null | undefined) => (Array.isArray(v) ? v : []);
  const url = (v: unknown) => (typeof v === "string" ? v : null);
  const abilities = list<OverfastHeroAbility>(hero?.abilities).map((a) => ({ ...clean(a), thumbnail: url(a?.video?.thumbnail), mp4: url(a?.video?.link?.mp4), webm: url(a?.video?.link?.webm) }));
  const perks: Array<KitPerk> = [];
  for (const tier of ["minor", "major"] as const) {
    for (const p of list(hero?.perks?.[tier])) perks.push({ ...clean(p), tier });
  }
  return { abilities: abilities.filter(named), perks: perks.filter(named), powers: list(hero?.stadium_powers).map(clean).filter(named) };
}

// The hero's own facts, as ow_heroes columns. What the page leaves out is left
// out here too, so a thin answer never blanks a column.
export function parseHeroFacts(hero: Partial<OverfastHeroPage>): HeroFacts {
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const int = (v: unknown) => (Number.isInteger(v) ? v : undefined);
  const json = (v: unknown) => (v && typeof v === "object" ? JSON.stringify(v) : undefined);
  const facts = {
    description: text(hero?.description), location: text(hero?.location), birthday: text(hero?.birthday), age: int(hero?.age),
    health: int(hero?.hitpoints?.health), armor: int(hero?.hitpoints?.armor), shields: int(hero?.hitpoints?.shields),
    backgrounds: json(hero?.backgrounds), story: json(hero?.story),
  };
  return Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined));
}

// Builds the statements that record one hero's kit. Same-slug duplicates in one
// payload collapse to the first.
function kitStatements(db: D1Database, heroId: string, kit: Kit, facts: HeroFacts, nowIso: string) {
  const stmts = [];
  const cols = Object.keys(facts);
  if (cols.length) stmts.push(db.prepare(`UPDATE ow_heroes SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).bind(...Object.values(facts), heroId));
  const seen = new Set<string>();
  for (const a of kit.abilities) {
    const slug = slugOf(a.name);
    if (seen.has("a" + slug)) continue;
    seen.add("a" + slug);
    stmts.push(
      db
        .prepare(
          `INSERT INTO ow_abilities (id, hero_id, slug, name, description, icon_url, video_thumbnail_url, video_mp4_url, video_webm_url, valid_from, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (hero_id, slug) DO UPDATE SET name = ${keepEdited("ow_abilities", "name")}, description = ${keepEdited("ow_abilities", "description")}, icon_url = ${keepEdited("ow_abilities", "icon_url")},
             video_thumbnail_url = excluded.video_thumbnail_url, video_mp4_url = excluded.video_mp4_url, video_webm_url = excluded.video_webm_url, last_seen_at = excluded.last_seen_at`,
        )
        .bind(ulid(), heroId, slug, a.name, a.description, a.icon, a.thumbnail, a.mp4, a.webm, nowIso, nowIso, nowIso),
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
           ON CONFLICT (hero_id, slug) DO UPDATE SET name = ${keepEdited("ow_perks", "name")}, tier = ${keepEdited("ow_perks", "tier")}, description = ${keepEdited("ow_perks", "description")}, icon_url = ${keepEdited("ow_perks", "icon_url")}, last_seen_at = excluded.last_seen_at`,
        )
        .bind(ulid(), heroId, slug, p.name, p.tier, p.description, p.icon, nowIso, nowIso, nowIso),
    );
  }
  for (const p of kit.powers) {
    const slug = slugOf(p.name);
    if (seen.has("s" + slug)) continue;
    seen.add("s" + slug);
    stmts.push(
      db
        .prepare(
          `INSERT INTO ow_stadium_powers (id, hero_id, slug, name, description, icon_url, valid_from, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (hero_id, slug) DO UPDATE SET name = ${keepEdited("ow_stadium_powers", "name")}, description = ${keepEdited("ow_stadium_powers", "description")}, icon_url = ${keepEdited("ow_stadium_powers", "icon_url")}, last_seen_at = excluded.last_seen_at`,
        )
        .bind(ulid(), heroId, slug, p.name, p.description, p.icon, nowIso, nowIso, nowIso),
    );
  }
  stmts.push(db.prepare("INSERT INTO ow_kit_sync (hero_id, synced_at, error) VALUES (?, ?, NULL) ON CONFLICT (hero_id) DO UPDATE SET synced_at = excluded.synced_at, error = NULL").bind(heroId, nowIso));
  return stmts;
}

// Patch notes say when abilities and perks change, so the pages are read again
// only after a patch, not on a timer. OverFast can lag a patch, so the whole
// roster is read at each of these delays after the latest patch's release.
export const CHECKPOINT_DAYS: Array<number> = [0, 1, 3];
const RETRY_MS: number = 6 * 3600_000; // a hero that failed is tried again after this

// Heroes never read, failed at least RETRY_MS ago, or last read before the
// stale line (stalest first), up to limit per run. A hero whose page has no
// abilities (an empty payload) is recorded as an error and writes nothing.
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
      const res = await doFetch(`${BASE}/${encodeURIComponent(h.art_key || h.slug)}`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const page = await res.json<OverfastHeroPage>();
      const kit = parseKit(page);
      if (!kit.abilities.length && !kit.perks.length) throw new Error("no abilities or perks in payload");
      await env.DB.batch(kitStatements(env.DB, h.id, kit, parseHeroFacts(page), nowIso));
      report.read++;
      report.abilities += kit.abilities.length;
      report.perks += kit.perks.length;
      report.powers += kit.powers.length;
    } catch (e) {
      report.errors.push(`${h.slug}: ${errorMessage(e)}`);
      // Mark the attempt so one broken hero doesn't starve the rest of the queue.
      await env.DB
        .prepare("INSERT INTO ow_kit_sync (hero_id, synced_at, error) VALUES (?, ?, ?) ON CONFLICT (hero_id) DO UPDATE SET synced_at = excluded.synced_at, error = excluded.error")
        .bind(h.id, nowIso, errorMessage(e).slice(0, 200))
        .run();
    }
  }
  return report;
}
