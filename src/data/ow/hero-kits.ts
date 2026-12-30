/**
 * Saves the heroes' kits (ow_abilities, ow_perks, ow_stadium_powers), their hit
 * points, story and other facts (ow_heroes), and when each hero was last tried and last read (ow_kit_sync).
 */
import { slugOf } from "../../lib/text.js";
import { ulid } from "../../lib/ulid.js";
import { keepEdited } from "../hand-edits.ts";
import type { OwHeroRow, OwPerkRow } from "./rows.d.ts";

/** A Stadium power, and the base for abilities and perks */
export interface KitItem {
  name: string;
  description: string | null;
  icon: string | null;
}

interface KitAbility extends KitItem {
  thumbnail: string | null;
  mp4: string | null;
  webm: string | null;
}

export interface KitPerk extends KitItem {
  tier: OwPerkRow["tier"];
}

export interface Kit {
  abilities: Array<KitAbility>;
  perks: Array<KitPerk>;
  powers: Array<KitItem>;
}

/** The ow_heroes columns a hero's page can fill */
export type HeroFacts = Partial<Pick<OwHeroRow, "description" | "location" | "birthday" | "age" | "health" | "armor" | "shields" | "backgrounds" | "story">>;

/**
 * Builds the statements that record one hero's kit. If two abilities, perks or
 * powers have the same slug, only the first is saved.
 */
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
  stmts.push(db.prepare("INSERT INTO ow_kit_sync (hero_id, tried_at, synced_at, error) VALUES (?1, ?2, ?2, NULL) ON CONFLICT (hero_id) DO UPDATE SET tried_at = excluded.tried_at, synced_at = excluded.synced_at, error = NULL").bind(heroId, nowIso));
  return stmts;
}

/**
 * Adds new abilities, perks and Stadium powers and updates the rest, except fields
 * an admin set by hand (ow_fact_edits). Never deletes one.
 */
export async function saveHeroKit(
  db: D1Database,
  heroId: string,
  kit: Kit,
  facts: HeroFacts,
  at: string
) {
  await db.batch(kitStatements(db, heroId, kit, facts, at));
}

/**
 * Saves a failed read's time and error to ow_kit_sync, so the next run tries other
 * heroes first. Leaves synced_at, the hero's last success, unchanged.
 */
export async function saveHeroKitError(
  db: D1Database,
  heroId: string,
  message: string,
  at: string
) {
  await db
    .prepare("INSERT INTO ow_kit_sync (hero_id, tried_at, error) VALUES (?, ?, ?) ON CONFLICT (hero_id) DO UPDATE SET tried_at = excluded.tried_at, error = excluded.error")
    .bind(heroId, at, message.slice(0, 200))
    .run();
}
