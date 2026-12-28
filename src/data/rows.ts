/**
 * D1 rows as SELECT returns them, one interface per table, matching migrations/.
 * A query that reads only some columns should say so with a Pick, e.g.
 * `Pick<OwMapRow, "id" | "slug">`. Nothing checks these against the database:
 * a migration that changes a column here has to change it in this file too.
 */

/** SQLite has no booleans. */
type Flag = 0 | 1;

export interface EntityGroupRow {
  id: string;
  /** Set only on custom groups. */
  owner_id: string | null;
  game_id: string;
  kind: "role" | "subrole" | "curated" | "custom";
  member_kind: string;
  name: string;
  slug: string | null;
  /** Set only on sub-roles: the role they sit under. */
  parent_id: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  ordinal: number | null;
}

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

/** What OverFast says about a role. */
export interface OwRoleFactsRow {
  group_id: string;
  description: string | null;
  icon_url: string | null;
}

/** When one of OverFast's lists was last read. */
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

/** One hero's rates in one slice, as read on one day. */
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

/** When one slice of the hero stats was last read. */
export interface OwHeroStatsSyncRow extends Pick<OwHeroStatsRow, "platform" | "gamemode" | "region" | "rank_slug"> {
  tried_at: string;
  /** Last success; null if it never worked. */
  synced_at: string | null;
  error: string | null;
}
