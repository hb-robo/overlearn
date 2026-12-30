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

/** ow_role_facts: a role's description and icon from OverFast. group_id is its entity_groups id. */
export interface OwRoleFactsRow {
  group_id: string;
  description: string | null;
  icon_url: string | null;
}

/** ow_catalog_sync: the last sync of OverFast's /roles, /heroes or /maps. */
export interface OwCatalogSyncRow {
  kind: "roles" | "heroes" | "maps";
  entries: number;
  /** Last success; null if it never worked. */
  synced_at: string | null;
  /** Why the latest try failed; null if it worked. */
  error: string | null;
}

/** ow_fact_edits: a field an admin set by hand, which the syncs leave alone. */
export interface OwFactEditRow {
  table_name: string;
  row_id: string;
  field: string;
  edited_by: string | null;
  edited_at: string;
}

/** ow_hero_stats: one hero's rates on one day, for one platform, mode, region and rank. */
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

/** ow_hero_stats_sync: the last sync of one platform, mode, region and rank. */
export interface OwHeroStatsSyncRow extends Pick<OwHeroStatsRow, "platform" | "gamemode" | "region" | "rank_slug"> {
  /** The latest try, failed or not. */
  tried_at: string;
  /** Last success; null if it never worked. */
  synced_at: string | null;
  error: string | null;
}

/** The columns that ow_abilities, ow_perks and ow_stadium_powers share. */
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
  /** Older than the hero's ow_kit_sync.synced_at once OverFast stops listing it. */
  last_seen_at: string;
}

export interface OwAbilityRow extends OwKitRow {
  /** Set by an admin; OverFast doesn't send one. */
  slot: "primary" | "secondary" | "ability1" | "ability2" | "ability3" | "ultimate" | "passive" | null;
  video_thumbnail_url: string | null;
  video_mp4_url: string | null;
  video_webm_url: string | null;
}

export interface OwPerkRow extends OwKitRow {
  tier: "minor" | "major";
}

export type OwStadiumPowerRow = OwKitRow;

/** ow_kit_sync: the last sync of a hero's page (/heroes/{key}). */
export interface OwKitSyncRow {
  hero_id: string;
  /** The latest try, failed or not. */
  tried_at: string;
  /** Last success; null if there is none on record. */
  synced_at: string | null;
  /** Why the latest try failed; null if it worked. */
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

/** ow_game_patches: one Overwatch patch, read from Blizzard's patch notes or added by an admin. */
export interface OwGamePatchRow {
  id: string;
  released_at: string;
  /** Its date in the notes, YYYY-MM-DD; for a patch not in the notes yet, its release date. */
  version: string | null;
  wipes_replays: Flag;
  source_url: string | null;
  created_at: string;
  title: string | null;
  /** 1 if the patch notes or an admin say whether it wipes replays; 0 if that is a guess. */
  confirmed: Flag;
  replay_note: string | null;
  season_id: string | null;
  /** 1 once the sync has seen it in Blizzard's notes; its version must not change after that. */
  from_notes: Flag;
}
