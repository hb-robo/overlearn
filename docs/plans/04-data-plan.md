# Coaching Platform — Data Plan

> Snapshot of the living doc at https://claude.ai/artifact/3gn7TLGHrHKsNqXh7K8Se3 (updated 2026-12-05). Migrations 0001 to 0012 implement this plan. Diagrams, charts and screenshots stay in the live doc.

Dec 3, 2026 · Hayden

One D1 (SQLite) database per environment, about 25 tables in seven domains. Every row a person creates belongs to exactly one user, and coaches see students' data only through an active coaching link. Companion to the [infrastructure plan](https://claude.ai/artifact/YVx1uNU9xmxQNGCkDL9SsV).

> **Direction update, 23 Dec 2026.** This plan is a snapshot of the 4-5 Dec schema and is **history**, not the current model. Many tables below have since changed (per-game `ow_*` fact tables, `item_scope`, `goal_counts`, provenance, and others; see `docs/data-model/overlearn.dbml` for the live schema). The approved multi-game direction is a game-agnostic practice core plus per-game vocabulary: an `entities` registry that the `ow_*` tables share ids with, slots as rows in `game_slots`, `matches` split into a neutral occasion plus `ow_matches`, and picks in `match_picks`. **Planned, mostly not built**; step 1 (`entities`, `entity_parent`, `game_slots`, migration 0073) is in progress and the rest follows in order. Design goals and order: `docs/data-model/multi-game-direction.md`. The "One schema for every game" and "Enums" principles below describe the 4 Dec decision and are superseded on one point: per-game vocabulary is no longer "lookup rows in shared `game_*` tables", it is per-game fact tables registered in `entities`.

**Status, 5 Dec 2026.** Migrations 0001 to 0012 are merged. Migrations 0009 to 0012 (per-hero map parts, the map part seed, goal lessons, widened-cue gaps) came in [PR 11](https://github.com/hb-robo/overlearn/pull/11), merged 5 Dec 2026 and deployed to staging; prod gets them with the next release tag. The schema is game-generic: one set of tables for every game, with each game's vocabulary in lookup rows (decided 4 Dec 2026).

## Principles

- **Ownership.** Every user-created table has `user_id NOT NULL`. Shared reference data (heroes, maps, patches, system hero groups) has no owner.
- **Coach access is a join, not a copy.** A coach reads a student's rows through `coach_students` with `status = 'active'`. Ending coaching removes access instantly, and nothing is duplicated.
- **Sharing copies templates, never data.** Assigning a goal or adopting a cue creates the student's own row, with `assigned_by` / `source_cue_id` pointing back for credit.
- **One schema for every game.** Practice rows (goals, cues, matches, check-ins, rank snapshots, coaching links) carry `game_id`. Triggers in `0008_game_consistency.sql` reject a row that points at another game's heroes, groups, maps, parts, modes or positions, and `game_id` can't change after insert. Per-game code lives in `src/games/<slug>.js` (today only `ow2.js`); no second game is seeded until the business plan says to grow.
- **IDs.** Text ULIDs (`01J...`) as primary keys: sortable by creation time, safe to show in URLs, and unique across databases if data is later split per coach.
- **Time.** Store UTC as ISO 8601 text (`2026-12-03T22:05:00Z`), which SQLite sorts and compares correctly. Convert to the user's time zone (`users.tz`) only for display and for "today" boundaries.
- **Enums** are `TEXT` with a `CHECK (... IN (...))` only when the values hold for every game (grades, states, sides). Values one game defines (modes, formats, positions, map parts) are rows in `game_*` lookup tables, so adding a game never edits a CHECK.
- **Soft delete only where history matters** (goals, cues, hero groups) via `archived_at`. Everything else is a hard delete, which keeps account deletion honest.

## At a glance

*[Image: core tables · logging, goals and cues (see the live doc)]*

A match fans out into the heroes played and the other players; reviewing it writes goal_results (against each hero's goal) and cue_grades (against each surfaced cue).

## Tables

Every table also has `id` and `created_at`; owned tables have `user_id` and `updated_at`. Only the columns that carry a decision are listed.

### People and access

| Table | Key columns | Notes |
| --- | --- | --- |
| users | email, display_name, tz, track_results (default 0) | win/loss tracking is off by default |
| sessions | user_id, token_hash, expires_at | opaque cookie; delete row to revoke. Today one owner signs in with a password (PBKDF2 hash in the OWNER_PASSWORD_HASH secret); multi-user sign-in comes with the pilot |
| linked_accounts | user_id, provider (discord, battlenet), provider_id, battletag | Battle.net proves ownership only |
| coach_profiles | user_id, bio, accepting_students | exists = can coach; a coach is also a player |
| coach_students | coach_id, student_id, status (invited, active, ended), invite_code, started_at, ended_at | the only path for cross-user reads |
| upload_tokens | user_id, token_hash, label, last_used_at | KovaaK's uploader auth |

### Game reference (shared, admin-maintained)

| Table | Key columns | Notes |
| --- | --- | --- |
| games | slug (ow2), name, replay_policy (patch_wipe, ttl_days, none), replay_ttl_days | OW uses patch_wipe with game_patches |
| game_modes, game_formats, game_positions | game_id, slug, name | each game's vocabulary: OW modes, 5v5 RQ / 6v6 OQ / 6v6 RQ, lanes for a later game |
| heroes | game_id, slug, name | no role column: roles are hero groups |
| hero_groups | game_id, owner_id (null = system), kind (role, curated, custom), name | roles are system groups |
| hero_group_members | group_id, hero_id, valid_from | valid_from keeps old games grouped as they were |
| maps | game_id, slug, name, mode_id | Clash was removed from OW in 2026 |
| map_parts | map_id, slug, label, ordinal | seeded by 0010: ATT, DEF, OT on escort and hybrid; Control sub-maps; R1 to R7 on every map for Stadium; none for Flashpoint |
| game_patches | game_id, released_at, version, wipes_replays, source_url | drives replay deadlines |

### Logging

| Table | Key columns | Notes |
| --- | --- | --- |
| matches | user_id, game_id, played_at, map_id, mode_id, format_id, competitive, stack_size, result (nullable), replay_code, patch_id, reviewed_at, source (app, owdb), legacy_note, ext | played_at defaults to submit time; result only if track_results; ext is a JSON object for display-only per-game details |
| match_heroes | match_id, hero_id, goal_id (nullable), position_id, ordinal | one row per hero stint; the goal lives here, not on matches. Log a hero twice to give each side its own goal. part_id is unused from 0009 |
| match_hero_parts | match_hero_id, part_id | the parts a stint covered, all on by default; a trigger keeps parts on the match's map |
| match_others | match_id, side (ally, enemy), hero_id | no limit on rows; not tagged by part (decided 5 Dec 2026: "didn't come up" covers it) |

### Practice

| Table | Key columns | Notes |
| --- | --- | --- |
| goals | user_id, game_id, assigned_by (coach, nullable), scope_kind (all, group, hero), scope_ref, title, success_text, failure_text, target_pct, queue_pos, status (active, queued, done), source, archived_at | process goals; one per hero stint |
| goal_results | match_hero_id, goal_id, correct, total, note | count required; note is the only free text |
| note_mentions | goal_result_id, kind (hero, map, part), entity_id | unused: the split hint matches past note text when the review loads (5 Dec 2026) |
| cues | user_id, game_id, author_id, source_cue_id, source, if_text, then_text, me_ref, map_id, part_id, ally_ref, enemy_ref, due_at, interval_days, ease, automatic_streak, state (suggested, learning, learned), archived_at | each `_ref` is a hero or group; null = any. Several cues may share one scope |
| cue_grades | cue_id, match_id, grade (missed, late, applied, automatic, not_seen), graded_at | not_seen never moves the schedule |
| cue_grade_gaps | cue_id, match_id, old_status, reason (import, widened) | a game that owes a cue a grade and stays incomplete until graded: imported games, or live-replay games a widened cue now matches (reason added in 0012) |
| lessons | match_id (unique), cue_id or goal_id, kind (new, sharpen, goal), before_if, before_then | exactly one per reviewed match; kind goal (0011) when the only trigger is the hero played |

### Mental

| Table | Key columns | Notes |
| --- | --- | --- |
| checkins | user_id, match_id (nullable), phase (coming_in, now), valence (-2..2), arousal (-2..2), in_control (yes, partly, no, null), tilt_flag | coming_in carries over within 30 min of played_at |

### Extras

| Table | Key columns | Notes |
| --- | --- | --- |
| aim_runs | user_id, scenario, score, accuracy, played_at, source_hash (unique per user) | re-uploads are no-ops |
| rank_snapshots | user_id, role, rank_tier, rank_division, source (self, overfast), taken_at | peak = max over snapshots |


## Access rules

D1 has no row-level security, so these rules live in one data module that every route uses; no route writes raw SQL. Each table gets a test that a stranger reads zero rows.

| Data | Owner | Active coach | Everyone else |
| --- | --- | --- | --- |
| matches, match_heroes, match_hero_parts, match_others, goal_results, cue_grades, cue_grade_gaps, lessons | read, write | read | none |
| goals | read, write | read; create assigned goals; edit the ones they assigned | none |
| cues | read, write | read; suggest a cue (lands as `state = 'suggested'` until the student accepts) | none |
| checkins | read, write | aggregates only, after the student opts in | none |
| match results (win/loss) | read, write | aggregates only | none |
| aim_runs, rank_snapshots | read, write | read | none |
| coach_students | student can end it | coach can invite and end it | none |
| reference tables | read | read | read (admin writes) |

Two rules from the product decisions are enforced here, not just in the UI: stats are never returned on the same response as an unsaved check-in, and win/loss never appears in list queries.

## Key write flows

Each flow is one request and one D1 `batch()` call, which runs its statements as a single transaction, so a review is saved whole or not at all.

### Quick log (right after the game)

1. Insert `matches` with `played_at` (default now, override allowed, never in the future), map, mode, optional replay code, and `patch_id` = latest patch at `played_at`.
2. Insert one `match_heroes` row per hero stint with that hero's current goal (hero goal first, then group, then all-heroes), plus a match_hero_parts row for each part it covered.
3. Insert `match_others` rows for allies and enemies.
4. Insert the `now` check-in; compute `tilt_flag` against the `coming_in` check-in if one exists within 30 minutes of `played_at`.

The quick log as built in PR 11: coming-in state, queue and format, map, heroes played, lobby, and the post-game check-in with its tilt prompt.

*[Image: Quick log page (see the live doc)]*

### Review (later)

1. Load cues whose scope matches the match (me, map, part, ally, enemy; a group matches any member) and that are due by `played_at`, plus every learning cue that matches, plus any cue with an open cue_grade_gaps row for this match. A part-scoped cue surfaces when any logged hero played that part.
2. Save `goal_results` for each hero's goal (count required). The split hint (a goal note naming the same ally, enemy, map or part as 2 or more recent notes) drafts a new cue from past note text on the fly, so `note_mentions` stays empty.
3. Save one `cue_grades` row per surfaced cue; the request is rejected if any surfaced cue is ungraded.
4. Save exactly one `lessons` row: a new cue, a sharpen that stores the old if/then and updates the cue, or a new goal when the only trigger is the hero played (queued behind that hero's current goal, or active if none).
5. Update each graded cue's schedule (below) and set `matches.reviewed_at`.

**Narrow and widened cues.** The "may be too narrow" warning counts only games where the cue's context was present, so a rare map or matchup isn't punished; the fix is then a then-edit through Sharpen. Widening a cue's scope (Winston to dive tanks) is a manual edit on the cue page. Saving it adds a cue_grade_gaps row, reason widened, for each past game the cue now matches whose replay code is still live, so those games owe it a grade.

The self VOD review as built in PR 11: goal counts per hero, grades for the cues that came up, and the one lesson.

*[Image: Self VOD review page (see the live doc)]*

### Cue scheduling (computed at grading time, no background job)

| Grade | interval_days | ease | automatic_streak |
| --- | --- | --- | --- |
| missed | reset to 1 | minus 0.2 (floor 1.3) | 0 |
| late | times 1.2 | minus 0.15 | 0 |
| applied | times ease | unchanged | 0 |
| automatic | times ease times 1.3 | plus 0.15 | plus 1 if on a new day |
| not_seen | unchanged | unchanged | unchanged |

`due_at` = graded_at + interval_days. Three automatic grades on separate days set `state = 'learned'`; a learned cue resurfaces rarely, and one missed grade sets it back to learning. This is an SM-2-style starting point to tune during the pilot.

### Replay deadlines

A shared code's deadline is the first `game_patches` row after `matches.played_at` with `wipes_replays = 1`. If none is known yet, the code shows "valid until the next wiping patch". An admin adds patch rows when Blizzard announces them; a daily cron can flag patch-note wording for confirmation.

Built (migration 0017, 2026-12-06): `game_patches` gained `title`, `confirmed` (0 = expected, or inferred by the watcher) and `replay_note`, with `(game_id, version)` unique; version is the release date. Seeded with Overwatch patches since September 2026 and Season 6 as expected. The deadline applies to the replay, code or not, since a wipe also empties the in-game list: games to review show "review by" or "replay wiped", and the review queue and Games tab say when the next wipe lands and how many games to review are still watchable. Unconfirmed wipes count for deadlines but only past ones close a replay. `/reference/patches` lists patches; the owner adds, edits, confirms and deletes them. A cron every 3 hours reads this and last month's patch notes ("Replay codes have been wiped" / "...still available"; no replay line = full patch, a wipe, left unconfirmed unless a later hotfix names it).

## Indexes, retention and deletion

**Indexes** (each matches a hot query):

- `matches (user_id, played_at DESC)`: game list and the 30-minute check-in lookup
- `match_heroes (match_id)`, `match_others (match_id)`, `goal_results (goal_id)`
- `cues (user_id, state, due_at)`: due cues for review
- `cue_grades (cue_id, graded_at)`: cue history and the "may be too narrow" check
- `note_mentions (entity_id, kind)` joined to `goal_results`: only if note_mentions comes back into use
- `coach_students (coach_id, status)` and `(student_id, status)`: every coach read
- `game_patches (game_id, released_at)`: replay deadlines

**Retention**

| Data | Kept for |
| --- | --- |
| Logs, reviews, goals, cues, check-ins | until the user deletes them or the account |
| Sessions | until expiry, then purged nightly |
| Replay codes | kept as text; shown as expired after their wiping patch |
| Team comms video (later) | R2 lifecycle rule, N days |
| Ended coach_students rows | kept, so past assignments keep their credit; grants no access |
| D1 backups | Time Travel 30 days, plus nightly exports to R2 for 90 days |

**Export and deletion.** A user can download all their own rows as JSON. Deleting an account hard-deletes every owned row in one batch; goals a coach assigned are deleted with the student's data, while the coach's own templates stay. Cues adopted from another author keep working after the author leaves, with credit shown as "former user".

## Migration and scale path

**From the current /ow tables (one-time).** Export ow-db, create your user row, then load each table into its new home with `user_id` set to you: matches and their heroes, practice items into `goals`, and focus counts into `goal_results`. Done 4 Dec 2026 with scripts/import-owdb.mjs; the column mapping, the cue_grade_gaps rule and the runbook are in the player zero import plan.

**Scale path.** One database holds everyone through the pilot; at the plan's heavy-use estimate that is about 300 MB a year per 500 users. Past roughly 5 GB, split by coach: one D1 database per coach roster plus a small shared database for users, sessions and reference data. ULIDs and the single data module make that split a routing change. Postgres through Hyperdrive stays the alternative if cross-coach analytics become important.

## Open questions

- Do cues schedule by days (as above) or by games where they could have come up? Days is simpler; games fits players who play in bursts.
- Should a coach see a student's check-ins at all, or only tilt-flag counts? The access table assumes aggregates after opt-in.
- Can a coach suggest a cue? The access table assumes yes, landing as a suggestion the student accepts.
- Can a student have two active coaches? The model allows it; the UI may not want it.
- Hero groups: may a coach publish groups to their students, or are custom groups strictly personal?
