# Multi-game data model: direction

Approved by Hayden 2026-12-23. **Planned, mostly not built.** `overlearn.dbml` in this folder describes the schema that exists today (migrations through 0072) and changes only with each migration. This file describes where the model is going. A second game (Deadlock has been mentioned for Q1 2027) is not a commitment; the work is to make adding one cheap.

## Goals
1. The core knows no game words. Goals, cues, five-grade grading, the spaced schedule, reviews, provenance, coaching, follows, sources and notifications are shared and do not change when a game is added.
2. Per-game fact tables stay per game (`ow_*`, later `dl_*` and so on), because games cannot be assumed similar. Their ids are shared with a generic `entities` registry (id, game_id, kind, slug, name). `kind` is a word the game defines (hero, map, part, lane, phase, character, opening).
3. Generic tables get one real FK column to `entities`, not one typed column per game. Composite (id, game_id) FKs reject cross-game picks. This replaces the 0070 consequence "each new game adds a column per fact table plus a rebuild".
4. Slots (OW: me, ally, enemy, map) are rows in `game_slots`, not CHECKs. Exactly one slot per game is the focus subject, which generalises "focus goal per hero".
5. `matches` becomes a neutral occasion (user, game, played_at, replay_code, reviewed_at). Map, mode, format, patch, competitive and stack size move to `ow_matches`. Contents become `match_picks(match_id, slot, entity_id, ordinal)`, replacing `match_heroes`, `match_others` and `match_hero_parts`. `goal_counts` points at a pick.
6. `custom_hero_groups` and `map_groups` merge into generic `entity_groups`. Roles and sub-roles are rows of `entity_groups` too (kind `role` / `subrole`, a sub-role's `parent_id` is its role), and a hero's role over time is `entity_group_members` with `valid_from` / `valid_until` (0087, Hayden 2026-12-25: "option 1 for roles"). They are no longer per-game fact tables or entities; there is no view.
7. Per-game behaviour (slots, kinds, rank format, replay policy, profile import, focus rule) lives in `src/games/<slug>.js`, with no per-game CHECKs in the schema.
8. Additive steps first; rebuilds are the risky ones. One step per PR, each applied locally on workerd with a D1 Time Travel bookmark before merging.
9. Stop rule: no new typed column in a generic table for a game concept.

## Order
1. `entities`, `entity_parent`, `game_slots` with backfill and sync triggers (additive, migration 0073, in progress).
2. Retarget generic FKs to `entities` (`item_scope`, match picks, `goal_counts.hero_id`, `coach_profile_picks`). `cues.part_id` became a cue-only `part` slot pick in `item_scope` (0078): the column is gone.
3. Merge groups into `entity_groups`.
4. Split `matches` / `ow_matches` (4a, migration 0076, built: `ow_match_log` view reads the old shape); then fold the three match tables into `match_picks` and `ow_pick_parts`, with the map as a `map` pick and `goal_counts` on `pick_id` / `entity_id` (4b, migration 0077, built: read-only views `match_heroes`, `match_others`, `match_hero_parts` keep the old shapes and `ow_match_log` derives `map_id` from the map pick; `game_slot_kinds.concrete` says which kinds a match may record).

Target: before a second game, possibly Q1 2027.

## What this changes in older docs
- `plans/04-data-plan.md` and `plans/02-feasibility.md` describe the 4-5 Dec "lookup rows in shared tables" model; they carry a note pointing here.
- The typed `item_scope` columns (0070) are transitional.
- "Focus is per hero" becomes "focus is per focus-slot pick".
- The hand TypeScript conversion waits until the base model is settled; files that name `hero_id`, `match_heroes` or `map_id` are rewritten by steps 2 and 4.

## Product requirements (Hayden, 2026-12-23; not designed yet)
- Game order: Overwatch first, then Marvel Rivals (a given once Overwatch works), with Deadlock also early and the better community to talk to first (it is built around learning the game). A later, extensive pass will make coaching more valuable. Several games under one core is part of the appeal. Monetization gets a fresh brainstorm later; nothing here depends on pricing.
- One profile connects to several games at once.
- The user can pick a combined all-games view or a single-game variant of the site (for example Deadlock only) with styling that fits that game. This implies a game scope that every page and query respects, and per-game theming; it is a product design task, separate from the data-model steps above.

## No game_id in the game's own fact tables (0084, 2026-12-24)

The `ow_*` fact tables no longer carry `game_id`: the prefix says the game. Keys are `(slug)`, `(ordinal)` and so on; the view `ow_game` holds the Overwatch `games.id` for the entities copy triggers, the `ow_matches` / `ow_pick_situations` "is an Overwatch match" checks and the read-only compatibility views (`heroes`, `maps`, `game_modes`, `game_formats`, `game_patches`, which still show a constant `game_id`). `game_id` stays in every generic table (entities, matches, goals, cues, game_slots, game_slot_kinds ...), where it filters and rejects cross-game picks. `ow_game_positions` was dropped (never written). See drop-game-id.md.

## Roles are groups (0087, 2026-12-25)

`ow_roles`, `ow_subroles`, `ow_hero_roles`, the `ow_hero_current_roles` view and the `hero_groups` / `hero_group_members` / `scope_refs` views are gone. A role or sub-role is an `entity_groups` row of `member_kind = 'hero'` with the id it always had, a `slug` (support, medic) and, for a sub-role, `parent_id` = its role. A hero's role over time is `entity_group_members` rows with `valid_from` / `valid_until` (NULL = in force); triggers keep one role and one sub-role per hero at a time and a sub-role period inside its role period. A pick of a role (a goal or cue scope, a coach pick) is a group pick, so `item_scope.group_id` and `coach_profile_picks.group_id` carry it and the `role` / `subrole` entity kinds and slot kinds were removed; `ref_id` is unchanged.

Writers: moving a hero to another role (the heroes editor, `moveRoleStmts` in `src/data/role-groups.js`) ends the old role and sub-role at now and starts the new role; the sub-role editor (`/reference/facts/hero-roles`) corrects the current sub-role in place. A new hero's first role starts at the beginning of time, like the seeded ones. `src/lib/member-at.js` answers "in the group at time T" for every group the same way. The OverFast catalog sync (`src/data/ow-catalog.js`, 0088) writes roles through `moveRoleStmts` and sub-roles through `moveSubroleStmts`, only when OverFast's own answer changes.

## Player profiles for several games (analysis, 2026-12-30; proposed, not approved or built)

**Recommendation:** leave the saved profile format alone while Overwatch is the only game. Change it when work on the second game starts, with two real games to check the design against.

### Today
- `game_accounts` has one row per user, game and account name, and one "shown" account per game, so it already allows several games per user.
- `profile_json` holds OverFast's player summary as sent. Migration 0093 chose that over our own trimmed shape, so a new format would reverse a decision; read 0093 first.
- Pages use only the avatar, namecard and ranks from it. `src/data/ow/player-ranks.ts`, `src/pages/profile.js` and `src/pages/settings.js` read OverFast's shape directly, including its reversed words (its "division" is our `rank_tier`, its "tier" our `rank_division`).
- `blizzard_id` and `shown_platform` are Overwatch columns in a generic table, against goal 9.
- Each request loads the shown account for the current game only.

### What our own format gains
- Pages can show a player from any game without knowing the source.
- Only the parser changes when OverFast does.
- It costs a parser change and a refetch for each new field. Switching is cheap: `profile_json` is a cache, so clear it and each profile is fetched again on a later visit, as 0093 did.

### Proposed split

| Part | Same for every game? | Where |
|---|---|---|
| Avatar, banner image | Yes | One shared profile type |
| Ranks | No: Overwatch has one per platform and queue; another game may have just one | Each game's folder, which also draws them |
| `blizzard_id`, `shown_platform` | No | An Overwatch table such as `ow_accounts` |

Don't design one rank format for all games up front: it would guess at the second game's rules. `PlayerRank` in `src/data/ow/rank-records.ts` is already Overwatch's own rank type, and `parsePlayerRanks` in `src/data/ow/overfast/player-profile.ts` fills it, so the Overwatch half can start from those.

### Open decision
In the combined all-games view, whose name and avatar represent the player: a main game they pick, or their Overlearn handle?
