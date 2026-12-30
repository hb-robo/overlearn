/**
 * D1 rows as SELECT returns them, one interface per table, matching migrations/.
 * A game's own tables are in its folder (ow/rows.d.ts).
 * A query that reads only some columns should say so with a Pick, e.g.
 * `Pick<OwMapRow, "id" | "slug">`. Nothing checks these against the database:
 * a migration that changes a column here has to change it in this file too.
 */

// SQLite has no booleans.
export type Flag = 0 | 1;

export interface EntityGroupRow {
  id: string;
  owner_id: string | null;   // set only on custom groups
  game_id: string;
  kind: "role" | "subrole" | "curated" | "custom";
  member_kind: string;
  name: string;
  slug: string | null;
  parent_id: string | null; // set only on sub-roles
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
  account_id: string | null; // game_accounts id, kept after the account is removed; null before 0094
  platform: "pc" | "console" | null; // null before 0094
  queue: string | null; // "tank", "damage", "support", or "open"
  rank_tier: string; // ow_ranks slug
  rank_division: number | null;
  source: string; // overfast
  taken_at: string;
  created_at: string;
}

export interface GameAccountRow {
  id: string;
  user_id: string;
  game_id: string;
  account_name: string; // the player's name in the game: "Name#1234" for Overwatch
  shown: Flag;
  verified: Flag;
  shown_platform: "pc" | "console" | null; // whose ranks to show; null until chosen
  profile_json: string | null; // JSON: OverfastPlayerSummary
  // Null until first fetched
  fetch_status: "ok" | "private" | "not_found" | "pick" | "error" | null;
  fetched_at: string | null;
  created_at: string;
  updated_at: string;
  blizzard_id: string | null;
  // JSON: OverfastPlayer, while player is picking which profile is theirs
  candidates_json: string | null;  
}
