-- The compatibility views are gone from the code (PR 218): every reader asks
-- matches / ow_matches / match_picks and the ow_* tables directly. Dropping
-- them removes only definitions, no rows.
--   * ow_match_log, match_heroes, match_others, match_hero_parts: the old
--     match shape (matches + ow_matches, and the match_picks slots).
--   * heroes, maps, map_parts, game_modes, game_formats, game_patches: old
--     names for the ow_* fact tables, with a constant game_id.
-- Still views: hero_groups, hero_group_members, scope_refs and ow_game (they
-- merge tables), ow_rank_ladder and ow_hero_current_roles (they compute; no
-- reader yet), plus map_groups, map_group_members and ow_part_order, whose
-- last readers move off them in the same release as this migration, so a
-- later migration drops those three.
DROP VIEW ow_match_log;
DROP VIEW match_heroes;
DROP VIEW match_others;
DROP VIEW match_hero_parts;
DROP VIEW heroes;
DROP VIEW maps;
DROP VIEW map_parts;
DROP VIEW game_modes;
DROP VIEW game_formats;
DROP VIEW game_patches;
