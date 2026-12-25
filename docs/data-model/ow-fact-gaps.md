# Overwatch fact tables: gaps, before/after, data sources
2026-12-24. Plan only, no migrations. Checked against repo main (migrations to 0078, src/games/ow2.js) and OverFast.

## Corrections to the first list
| Gap proposed | Verdict after checking the repo |
|---|---|
| Queue type (role vs open) | Already covered. `ow_game_formats` seeds `5v5_role`, `6v6_open`, `6v6_role` (ow2.js formats). Nothing to add. |
| Attack / defense | Mostly covered. `ow_map_parts` already has Attack, Defense, OT on every Escort and Hybrid map, and `ow_pick_parts` records them per pick. Control, Push, Flashpoint and Clash have no attack/defense, so there is no real gap. Nothing to add. |
| Abilities and perks | Real gap. Nothing stores them; cues carry them as free text. |
| Rank ladder | Small gap. Tiers and divisions live only in code (`ow2.js ranks`) and as text in `rank_snapshots.rank_tier/rank_division`. |
| Seasons | Small gap. `ow_game_patches` has no season, but the patch watcher already reads "Season N" out of patch notes (`kind()` in ow2-patch-notes.js). |
| `ow_game_positions` | Unused by Overwatch. Safe to drop later (plus the `game_positions` view). |

## Before (Overwatch facts today)
```mermaid
erDiagram
  games ||--o{ ow_heroes : has
  games ||--o{ ow_maps : has
  games ||--o{ ow_game_patches : has
  ow_game_modes ||--o{ ow_maps : mode
  ow_maps ||--o{ ow_map_parts : parts
  ow_heroes ||--o{ entity_group_members : "versioned role (0087)"
  ow_game_formats ||--o{ ow_matches : format
  ow_game_patches ||--o{ ow_matches : patch
  ow_game_modes ||--o{ ow_matches : mode
  ow_heroes ||--|| entities : "same id"
  ow_maps ||--|| entities : "same id"
  ow_map_parts ||--|| entities : "same id"
  games ||--o{ ow_rank_emblems : "icon cache"
  rank_snapshots }o--|| games : "text tier, text division"
```
Ability/perk cues today: `cues.if_text` free text, and `entity_group_members.only_when` labels like "ult".

## After
```mermaid
erDiagram
  ow_heroes ||--o{ ow_abilities : has
  ow_heroes ||--o{ ow_perks : has
  ow_abilities ||--|| entities : "kind ability, parent = hero"
  ow_perks ||--|| entities : "kind perk, parent = hero"
  ow_ranks ||--o{ ow_rank_emblems : "tier"
  ow_ranks ||--o{ rank_snapshots : "tier (FK on text)"
  ow_game_patches }o--o| ow_seasons : season
  ow_seasons { int number  text name  text starts_at  text ends_at }
  ow_abilities { text id  text hero_id  text slug  text name  text slot  text description  text icon_url  text valid_from  text valid_until }
  ow_perks { text id  text hero_id  text slug  text name  text tier  text description  text icon_url  text valid_from  text valid_until }
  ow_ranks { text slug  text name  int ordinal  int divisions }
```
Design points:
- **ow_abilities / ow_perks follow the 0073 pattern**: own OW fact table, same id as a row in `entities` (kinds `ability`, `perk`; `entity_parent` = the hero). That gives cues ONE FK target with no new typed column in a generic table (stop rule). First use is the optional tag Hayden agreed to: a cue may name an ability/perk through the existing scope mechanism (`item_scope`), nothing added to logging.
- **Valid dates, not deletes**: `valid_from/valid_until` like a hero's role membership in `entity_group_members`, so a perk removed in a patch keeps old cues and counts readable. A rename keeps the id (same rule as map parts, PR 45).
- `slot` (primary / secondary / ability1 / ability2 / ultimate / passive) and perk `tier` (minor/major) are our curation. OverFast gives order only, not keybind slot.
- **ow_seasons** could simply be a view over patches whose title says "Season N". Cheaper: one nullable `season` column on `ow_game_patches` (an OW table, so the stop rule does not apply), filled by the watcher. "This season" = patches with that number.
- **ow_ranks** is 8 seed rows (bronze..champion, ordinal, 5 divisions). Value is sorting and coach rank-range checks without code arrays. Lowest priority; do it only when something needs it.

## Where the data comes from
| Table | Source | Freshness |
|---|---|---|
| ow_abilities, ow_perks | OverFast `GET /heroes/{key}` already used for portraits (ref-media.js). I fetched `/heroes/cassidy` and it returns `abilities[]` (name, description, icon, video) and `perks.minor[]`/`perks.major[]` (name, description, icon), plus `stadium_powers`. No ids, so we slug the name. | OverFast scrapes Blizzard's hero pages, so it lags a patch by an unknown time (not measured). Our media cache holds lists up to a day at the edge, so a sync must bypass it. |
| slot / tier curation | Admin reference editors (PR 144) | Manual, only on new abilities |
| ow_seasons / patch season | Existing patch watcher (3-hourly cron, ow2-patch-notes.js), which already extracts "Season N" | Same as patch detection |
| ow_ranks | Static seed in `src/games/ow2.js` (already has tiers) | Changes about never |

## Keeping perks current (the real cost)
Proposed sync, run from the existing cron or on a new patch detection:
1. Fetch every hero from OverFast, no edge cache.
2. Diff against `ow_abilities` / `ow_perks` by (hero, slug).
3. New ones: insert with `valid_from` = today and a flag for admin to set slot. Changed descriptions: update text. Missing ones: do NOT auto-expire; queue an admin review (matches "I don't want data loss"; a scrape glitch should not delete perks).
4. A rename shows up as one missing plus one new; the admin screen offers "this is a rename" to keep the id.

Unverified: how quickly OverFast updates after a patch, whether the Worker (not just my WebFetch) gets the same payload, and how it handles reworked abilities mid-season. Verify those in the first PR with a dry-run diff before any write.

## Skip for now
Health/damage numbers (change often, differ 5v5 vs 6v6), Stadium powers/items (OverFast has `stadium_powers`; add as kind `power` when Stadium practice is real), hero bans (per-match logging, not facts).

## Suggested order
1. `ow_abilities` + `ow_perks` + entity triggers + seed from OverFast + admin diff screen + optional cue tag (one migration, additive, no rebuild; run SQL lint and local workerd first).
2. `ow_game_patches.season` (tiny, additive).
3. `ow_ranks` only when needed. 4. Drop `ow_game_positions`.
