-- Blizzard-controlled facts move to ow_* tables so they can later be sourced
-- from an API without touching player data. The old names stay as read-only
-- views, so existing queries keep working; write to the ow_* tables.
-- (SQLite/D1 has no schemas and no materialized views; plain views it is.)
-- ALTER TABLE ... RENAME also repoints foreign keys and triggers.
ALTER TABLE heroes RENAME TO ow_heroes;
ALTER TABLE maps RENAME TO ow_maps;
ALTER TABLE map_parts RENAME TO ow_map_parts;
ALTER TABLE game_modes RENAME TO ow_game_modes;
ALTER TABLE game_formats RENAME TO ow_game_formats;
ALTER TABLE game_patches RENAME TO ow_game_patches;
ALTER TABLE rank_emblems RENAME TO ow_rank_emblems;
ALTER TABLE game_positions RENAME TO ow_game_positions;

CREATE VIEW heroes AS SELECT * FROM ow_heroes; -- noqa: AM04
CREATE VIEW maps AS SELECT * FROM ow_maps; -- noqa: AM04
CREATE VIEW map_parts AS SELECT * FROM ow_map_parts; -- noqa: AM04
CREATE VIEW game_modes AS SELECT * FROM ow_game_modes; -- noqa: AM04
CREATE VIEW game_formats AS SELECT * FROM ow_game_formats; -- noqa: AM04
CREATE VIEW game_patches AS SELECT * FROM ow_game_patches; -- noqa: AM04
CREATE VIEW rank_emblems AS SELECT * FROM ow_rank_emblems; -- noqa: AM04
CREATE VIEW game_positions AS SELECT * FROM ow_game_positions; -- noqa: AM04
