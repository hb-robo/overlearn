# Dropping game_id from the ow_* fact tables (built as migration 0084)

Design checked against the repo at main 57adfbf (migrations to 0083). Built as written, with one change: the rebuild stashes and empties every child table instead of relying on `defer_foreign_keys`, because the migration tests (and possibly D1) apply a file statement by statement. The entities copy and delete triggers are dropped first and recreated after the rows are back, so emptying a table cannot delete an entities row or cascade into entity_parent, entity_group_members, item_scope or match_picks.

## What game_id does in ow_* today

1. Part of the unique keys: (game_id, slug), (game_id, ordinal), (game_id, era, number), (game_id, released_at), PK (game_id, division).
2. Same-game guard triggers (all compare one game_id with another):
   - ow_subroles_game_ins, ow_hero_roles_game_ins/upd (0057)
   - ow_matches_game_ins/upd: mode, format, patch vs matches.game_id (0077)
   - ow_game_patches_season_ins/upd (0080)
   - ow_pick_situations_game_ins (0081)
3. Copying into entities: the *_entity_ins triggers for heroes, maps, map_parts, roles, subroles, abilities, perks, situations write NEW.game_id (or the hero's / map's game_id) into entities.game_id.
4. Views: ow_rank_ladder joins on r.game_id; ow_part_order joins situations on game_id; ow_match_log exposes matches.game_id (that one is the generic table, stays); the compat views heroes, maps, map_parts, game_modes, game_formats, game_patches, game_positions are `SELECT *`, so they expose it.
5. Code: about 25 SQL sites filter or insert game_id on ow_* (ref.js, patches.js, reference-edit.js, fact-edits.js, accounts.js, ow-kit.js, matches.js through the views), plus fixtures in tests.

Nothing in 2 is a real protection once the tables are Overwatch-only: a row in ow_maps cannot belong to Deadlock, and a Deadlock hero would live in dl_heroes, so it can't be mixed in by an FK anyway.

## What replaces it

- ow_* keys: (slug), (ordinal), (era, number), (seq), (starts_at), (released_at), (version), PK (division). The `ow_` prefix is the game.
- One constant for the few places that still need the id: a one-row view `ow_game` = `SELECT id FROM games WHERE slug = 'ow2'`. Triggers and compat views read it; no literal ULID is baked in.
- Entity copy triggers: `INSERT INTO entities (id, game_id, ...) VALUES (NEW.id, (SELECT id FROM ow_game), 'hero', ...)`. Abilities/perks/map_parts no longer need the join to ow_heroes/ow_maps just to learn the game. So entities.game_id is still the game for every generic table (match_picks, item_scope, entity_groups keep their checks unchanged).
- Guard triggers: the ow_subroles, ow_hero_roles, ow_game_patches and the mode/format/patch halves of ow_matches checks are deleted (cannot be violated). ow_matches keeps ONE check: its match row has matches.game_id = (SELECT id FROM ow_game). ow_pick_situations keeps the same one-line check through its pick's match. ow_hero_roles keeps the "sub-role belongs to role" half, which is not about games.
- Compat views: `CREATE VIEW heroes AS SELECT h.*, (SELECT id FROM ow_game) AS game_id FROM ow_heroes h`, same for maps, game_modes, game_formats, game_patches. Readers that still say `WHERE game_id = ?` keep working untouched, so the code change is writers only (INSERT/UPDATE ... AND game_id = ? on ow_* names) and can be done in the same PR.
- Reads that want entities.game_id can still join entities by id (same id), but I would not: the constant is cheaper and the ow_ name already says it.

## Which tables are rebuilt

SQLite cannot DROP COLUMN a column that is in a UNIQUE/PK/index, so every table that has game_id is rebuilt (create new, copy, drop old, rename; the 0074-0077 pattern with defer_foreign_keys, stash, and a _check on row counts).

| Table | Rows now | Child FKs pointing at it (all NO ACTION, none cascade) |
|---|---|---|
| ow_heroes | 55 | ow_hero_roles, ow_abilities, ow_perks, ow_kit_sync |
| ow_maps | 31 | ow_map_parts |
| ow_game_modes | 7 | ow_maps, ow_matches, ow_map_group_modes |
| ow_game_formats | 3 | ow_matches |
| ow_game_patches | 12 | ow_matches |
| ow_seasons | 26 | ow_game_patches.season_id |
| ow_ranks | 8 | none (rank_snapshots joins by text) |
| ow_rank_divisions | few | none |
| ow_roles | 3 | ow_subroles, ow_hero_roles |
| ow_subroles | ~12 | ow_hero_roles |
| ow_situations | 3 | ow_pick_situations |
| ow_game_positions | 0 | none: DROP, see below |

Not touched (no game_id column): ow_map_parts, ow_hero_roles, ow_abilities, ow_perks, ow_kit_sync, ow_matches, ow_match_parts, ow_pick_parts, ow_pick_situations, ow_map_group_modes, ow_fact_edits.

## Risk to child rows

- None of the FKs cascade, so dropping a parent cannot silently delete children. The danger is the opposite: a violation at COMMIT if a rebuilt parent is missing a row. Ids are copied verbatim (the entities rows share them), so the check is `count(old) = count(new)` and `NOT EXISTS (old id missing)` per table, like 0074-0076.
- Rebuilding drops the triggers and indexes on the old table: the *_entity_* triggers (heroes, maps, roles, subroles, situations) and the ow_heroes_kit_entity_upd trigger must be recreated in the same migration. Forgetting one means new heroes silently get no entities row; add a test that inserts one of each and asserts the entities row.
- Views that read the tables (heroes, maps..., ow_rank_ladder, ow_part_order, hero_groups, scope_refs) must be dropped before and recreated after, or the rename fails.
- ow_fact_edits and entities need no change: they key on ids.
- Procedure: run on local workerd before merging (D1 limits differ from node:sqlite), Time Travel bookmark before the prod merge (Hayden's to take), SQL lint (sqlfluff) before pushing.
- Size: one migration (0084), ~11 tables, ~25 SQL call sites, test fixtures that insert game_id into ow_* (test/app.test.js ow_game_patches inserts, migrations.test.js 'g2' mode, ow-seasons-ranks.test.js), gen-reference-seed.mjs, regenerated DBML.

## ow_game_positions

Overwatch doesn't use it. match_heroes.position_id was never written by any code (0077 notes this and the column went away with match_heroes becoming a view), and the table has 0 rows. Its only readers are the compat view game_positions, the seed script (empty insert), and one test insert. Recommend dropping the table and the view now, whatever is decided about game_id. If Deadlock lanes come back they are an entities kind 'lane' plus a game_slots row, which is what the approved direction says.

## Result

One migration (0084), the writers in src/data and src/pages without a game argument, tests for the migration run bare and in a transaction on a seeded database (every row of 31 tables compared before and after), and a run on local workerd with seeded rows (entities, entity_parent, entity_group_members, item_scope, match_picks equal before and after, no foreign key violations).
