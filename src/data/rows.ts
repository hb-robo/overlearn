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
}

export interface OwGameModeRow {
  id: string;
  slug: string;
  name: string;
  /** OverFast's key, where it differs from slug. */
  art_key: string | null;
  retired: Flag;
  offers_situations: Flag;
}

export interface OwMapRow {
  id: string;
  slug: string;
  name: string;
  mode_id: string;
  created_at: string;
  aliases: string | null;
  /** OverFast's key, where it differs from slug. */
  art_key: string | null;
}

/** What OverFast last said about one hero or map. */
export interface OwOverfastSeenRow {
  kind: "hero" | "map";
  key: string;
  role: string | null;
  subrole: string | null;
  /** Comma-separated mode keys. */
  modes: string | null;
  seen_at: string;
}
