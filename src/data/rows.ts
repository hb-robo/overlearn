/**
 * D1 rows as SELECT returns them, one interface per table, matching migrations/.
 * A game's own tables are in its folder (ow/rows.ts).
 * A query that reads only some columns should say so with a Pick, e.g.
 * `Pick<OwMapRow, "id" | "slug">`. Nothing checks these against the database:
 * a migration that changes a column here has to change it in this file too.
 */

/** SQLite has no booleans. */
export type Flag = 0 | 1;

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

/** A player's rank in one queue, saved whenever it changes. */
export interface RankSnapshotRow {
  id: string;
  user_id: string;
  game_id: string;
  /** "tank", "damage", "support" or "open"; null where a game ranks the account. */
  queue: string | null;
  /** An ow_ranks slug, for Overwatch. */
  rank_tier: string;
  rank_division: number | null;
  /** "overfast" */
  source: string;
  taken_at: string;
  created_at: string;
}

export interface GameAccountRow {
  id: string;
  user_id: string;
  game_id: string;
  /** "Name#1234" for Overwatch. */
  handle: string;
  shown: Flag;
  verified: Flag;
  /** JSON: the banner's icon, title and ranks. */
  profile_json: string | null;
  /** Null until first fetched. */
  fetch_status: "ok" | "private" | "not_found" | "pick" | "error" | null;
  fetched_at: string | null;
  created_at: string;
  updated_at: string;
  blizzard_id: string | null;
  /** JSON: profiles to pick from while fetch_status is "pick". */
  candidates_json: string | null;
}
