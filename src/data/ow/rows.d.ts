/** Rows of the ow_* tables. The notes in ../rows.d.ts apply here too. */
import type { Flag } from "../rows.d.ts";

export interface OwHeroRow {
  id: string;
  slug: string;
  name: string;
  created_at: string;
  aliases: string | null;
  /** OverFast's key, where it differs from slug. */
  art_key: string | null;
  portrait_url: string | null;
  /** JSON array: "quickplay", "stadium". */
  gamemodes: string | null;
  description: string | null;
  location: string | null;
  birthday: string | null;
  age: number | null;
  health: number | null;
  armor: number | null;
  shields: number | null;
  /** JSON, as OverFast sends it. */
  backgrounds: string | null;
  /** JSON, as OverFast sends it. */
  story: string | null;
}

export interface OwGameModeRow {
  id: string;
  slug: string;
  name: string;
  /** OverFast's key, where it differs from slug. */
  art_key: string | null;
  retired: Flag;
  offers_situations: Flag;
  description: string | null;
  icon_url: string | null;
  screenshot_url: string | null;
}

export interface OwMapRow {
  id: string;
  slug: string;
  name: string;
  /** Its main mode; ow_map_modes has all of them. */
  mode_id: string;
  created_at: string;
  aliases: string | null;
  /** OverFast's key, where it differs from slug. */
  art_key: string | null;
  /** JSON array: "standard", "stadium", "arcade"... */
  uses: string | null;
  location: string | null;
  country_code: string | null;
  screenshot_url: string | null;
}

export interface OwMapModeRow {
  map_id: string;
  mode_id: string;
}

/** A role's description and icon from OverFast. */
export interface OwRoleFactsRow {
  group_id: string;
  description: string | null;
  icon_url: string | null;
}

/** The last sync of one of OverFast's lists. */
export interface OwCatalogSyncRow {
  kind: "roles" | "heroes" | "maps";
  entries: number;
  /** Last success; null if it never worked. */
  synced_at: string | null;
  /** Why the latest try failed; null if it worked. */
  error: string | null;
}

/** A field an admin set by hand, which the syncs leave alone. */
export interface OwFactEditRow {
  table_name: string;
  row_id: string;
  field: string;
  edited_by: string | null;
  edited_at: string;
}

/** One hero's rates in one slice on one day. */
export interface OwHeroStatsRow {
  hero_id: string;
  platform: "pc" | "console";
  gamemode: "quickplay" | "competitive";
  region: "americas" | "europe" | "asia";
  /** "all" or an ow_ranks slug; grandmaster includes champion. */
  rank_slug: string;
  /** YYYY-MM-DD, UTC. */
  day: string;
  pickrate: number;
  winrate: number;
  /** Null in Quick Play. */
  banrate: number | null;
}

/** The last sync of one slice of the hero stats. */
export interface OwHeroStatsSyncRow extends Pick<OwHeroStatsRow, "platform" | "gamemode" | "region" | "rank_slug"> {
  tried_at: string;
  /** Last success; null if it never worked. */
  synced_at: string | null;
  error: string | null;
}

/** Columns every part of a hero's kit has. */
interface OwKitRow {
  id: string;
  hero_id: string;
  /** Made from the name; unique per hero. */
  slug: string;
  name: string;
  description: string | null;
  icon_url: string | null;
  valid_from: string;
  /** Set by an admin, never by the sync. */
  valid_until: string | null;
  first_seen_at: string;
  /** Behind the hero's ow_kit_sync.synced_at once OverFast stops listing it. */
  last_seen_at: string;
}

export interface OwAbilityRow extends OwKitRow {
  /** Ours; OverFast has no slot. */
  slot: "primary" | "secondary" | "ability1" | "ability2" | "ability3" | "ultimate" | "passive" | null;
  video_thumbnail_url: string | null;
  video_mp4_url: string | null;
  video_webm_url: string | null;
}

export interface OwPerkRow extends OwKitRow {
  tier: "minor" | "major";
}

export type OwStadiumPowerRow = OwKitRow;

/** The last sync of a hero's page. */
export interface OwKitSyncRow {
  hero_id: string;
  /** The latest try, failed or not. */
  tried_at: string;
  /** Last success; null if there is none on record. */
  synced_at: string | null;
  /** Why it failed; null if it worked. */
  error: string | null;
}

export interface OwRankRow {
  id: string;
  slug: string;
  name: string;
  /** 1 is the lowest rank. */
  ordinal: number;
  icon_url: string | null;
  icon_seen_at: string | null;
}

export interface OwRankDivisionRow {
  /** 5 (lowest) to 1. */
  division: number;
  icon_url: string | null;
  icon_seen_at: string | null;
}

/** One of Blizzard's patches, from the patch notes. */
export interface OwGamePatchRow {
  id: string;
  released_at: string;
  /** Its date in the notes, YYYY-MM-DD. */
  version: string | null;
  wipes_replays: Flag;
  source_url: string | null;
  created_at: string;
  title: string | null;
  /** 0 while the watcher only inferred it. */
  confirmed: Flag;
  replay_note: string | null;
  season_id: string | null;
}
