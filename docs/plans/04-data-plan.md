# Coaching Platform — Data Plan

> Snapshot of the living doc at https://claude.ai/artifact/3gn7TLGHrHKsNqXh7K8Se3 (copied 2026-12-04). The scaffold's first migrations in `migrations/` implement this plan.

Dec 3, 2026 · Hayden

One D1 (SQLite) database per environment, about 25 tables in seven domains. Every row a person creates belongs to exactly one user, and coaches see students' data only through an active coaching link. Companion to the [infrastructure plan](https://claude.ai/artifact/YVx1uNU9xmxQNGCkDL9SsV).

## Principles

- **Ownership.** Every user-created table has `user_id NOT NULL`. Shared reference data (heroes, maps, patches, system hero groups) has no owner.
- **Coach access is a join, not a copy.** A coach reads a student's rows through `coach_students` with `status = 'active'`. Ending coaching removes access instantly, and nothing is duplicated.
- **Sharing copies templates, never data.** Assigning a goal or adopting a cue creates the student's own row, with `assigned_by` / `source_cue_id` pointing back for credit.
- **IDs.** Text ULIDs (`01J...`) as primary keys: sortable by creation time, safe to show in URLs, and unique across databases if data is later split per coach.
- **Time.** Store UTC as ISO 8601 text (`2026-12-03T22:05:00Z`), which SQLite sorts and compares correctly. Convert to the user's time zone (`users.tz`) only for display and for "today" boundaries.
- **One schema for every game.** Practice tables are shared and carry `game_id`. What differs between games (modes, formats, positions, replay rules) is rows in `game_*` lookup tables, seeded from one module per game in `src/games/`. Triggers (migration 0008) reject a row that points at another game's heroes, groups, maps or parts. Decided 2026-12-04 over per-game tables (the practice loop would be written once per game) and one D1 per game (users, coaches and billing span games, and D1 can't join across databases).
- **Enums** are `TEXT` with a `CHECK (... IN (...))` constraint, so values read clearly in exports. A CHECK never lists one game's values; those are lookup rows.
- **Soft delete only where history matters** (goals, cues, hero groups) via `archived_at`. Everything else is a hard delete, which keeps account deletion honest.

## At a glance

_(Diagram: core tables, logging, goals and cues. See the live doc.)_

A match fans out into the heroes played and the other players; reviewing it writes goal_results (against each hero's goal) and cue_grades (against each surfaced cue).

## Tables

Every table also has `id` and `created_at`; owned tables have `user_id` and `updated_at`. Only the columns that carry a decision are listed.

### People and access

| Table | Key columns | Notes |
| --- | --- | --- |
| users | email, display_name, tz, track_results (default 0) | win/loss tracking is off by default |
| sessions | user_id, token_hash, expires_at | opaque cookie; delete row to revoke |
| linked_accounts | user_id, provider (discord, battlenet), provider_id, battletag | Battle.net proves ownership only |
| coach_profiles | user_id, bio, accepting_students | exists = can coach; a coach is also a player |
| coach_students | coach_id, student_id, game_id, status (invited, active, ended), invite_code, started_at, ended_at | the only path for cross-user reads |
| upload_tokens | user_id, token_hash, label, last_used_at | KovaaK's uploader auth |

### Game reference (shared, admin-maintained)

| Table | Key columns | Notes |
| --- | --- | --- |
| games | slug (ow2), name, replay_policy (patch_wipe, ttl_days, none), replay_ttl_days | one row per title |
| game_modes, game_formats, game_positions | game_id, slug, name | per-game vocabulary; OW has no positions, Deadlock lanes would be positions |
| heroes | game_id, slug, name | roles are role hero_groups, so games without fixed roles need nothing |
| hero_groups | owner_id (null = system), kind (role, curated, custom), name | roles are system groups |
| hero_group_members | group_id, hero_id |  |
| maps | game_id, slug, name, mode_id |  |
| map_parts | map_id, slug, label (ATT, DEF, OT, Downtown, R1...) | Control uses sub-maps; Stadium R1 to R7; a one-map game (Deadlock) puts its phases here |
| game_patches | game_id, released_at, version, wipes_replays, source_url | drives replay deadlines |

### Logging

| Table | Key columns | Notes |
| --- | --- | --- |
| matches | user_id, game_id, played_at, map_id, mode_id, format_id, result (nullable), replay_code, patch_id, reviewed_at, ext (JSON object) | played_at defaults to submit time; result only if track_results; ext holds display-only per-game details, anything filtered on gets a column |
| match_heroes | match_id, hero_id, part_id (nullable), position_id (nullable), goal_id (nullable), ordinal | one row per hero played; the goal lives here, not on matches |
| match_others | match_id, side (ally, enemy), hero_id, part_id (nullable) | no limit on rows |

### Practice

| Table | Key columns | Notes |
| --- | --- | --- |
| goals | user_id, game_id, assigned_by (coach, nullable), scope_kind (all, group, hero), scope_ref, title, success_text, failure_text, target_pct, queue_pos, status (active, queued, done), archived_at | process goals; one per hero played |
| goal_results | match_hero_id, goal_id, correct, total, note | count required; note is the only free text |
| note_mentions | goal_result_id, kind (hero, map, part), entity_id | extracted at save time |
| cues | user_id, game_id, author_id, source_cue_id, if_text, then_text, me_ref, map_id, part_id, ally_ref, enemy_ref, due_at, interval_days, ease, automatic_streak, state (suggested, learning, learned), archived_at | each `_ref` is a hero or group; null = any |
| cue_grades | cue_id, match_id, grade (missed, late, applied, automatic, not_seen), graded_at | not_seen never moves the schedule |
| cue_grade_gaps | cue_id, match_id, old_status (learning, scheduled, due) | imported games that owe a cue a grade; open until graded, and the game counts as incomplete |
| lessons | match_id (unique), cue_id, kind (new, sharpen), before_if, before_then | exactly one per reviewed match |

### Mental

| Table | Key columns | Notes |
| --- | --- | --- |
| checkins | user_id, game_id, match_id (nullable), phase (coming_in, now), valence (-2..2), arousal (-2..2), in_control (yes, partly, no, null), tilt_flag | coming_in carries over within 30 min of played_at |

### Extras

| Table | Key columns | Notes |
| --- | --- | --- |
| aim_runs | user_id, scenario, score, accuracy, played_at, source_hash (unique per user) | re-uploads are no-ops |
| rank_snapshots | user_id, game_id, queue, rank_tier, rank_division, source (self or a per-game provider such as overfast), taken_at | peak = max over snapshots |

### Billing

| Table | Key columns | Notes |
| --- | --- | --- |
| entitlements | user_id, plan, status, current_period_end, provider, provider_customer_id, provider_subscription_id | the app checks this, never the provider. provider = 'stripe' (Stripe Managed Payments, decided 2026-12-04). plan covers the coach tiers and the yearly supporter plan. Ko-fi tips never create a row. The Academy tier will need an entitlement owned by a coach group, not a single user_id. |
| webhook_events | provider, event_id (unique), received_at, processed_at | idempotency |

## Access rules

D1 has no row-level security, so these rules live in one data module that every route uses; no route writes raw SQL. Each table gets a test that a stranger reads zero rows.

| Data | Owner | Active coach | Everyone else |
| --- | --- | --- | --- |
| matches, match_heroes, match_others, goal_results, cue_grades, lessons | read, write | read | none |
| goals | read, write | read; create assigned goals; edit the ones they assigned | none |
| cues | read, write | read; suggest a cue (lands as `state = 'suggested'` until the student accepts) | none |
| checkins | read, write | aggregates only, after the student opts in | none |
| match results (win/loss) | read, write | aggregates only | none |
| aim_runs, rank_snapshots | read, write | read | none |
| coach_students | student can end it | coach can invite and end it | none |
| entitlements, webhook_events | read own entitlement | none | server only |
| reference tables | read | read | read (admin writes) |

Two rules from the product decisions are enforced here, not just in the UI: stats are never returned on the same response as an unsaved check-in, and win/loss never appears in list queries.

## Key write flows

Each flow is one request and one D1 `batch()` call, which runs its statements as a single transaction, so a review is saved whole or not at all.

### Quick log (right after the game)

1. Insert `matches` with `played_at` (default now, override allowed, never in the future), map, mode, optional replay code, and `patch_id` = latest patch at `played_at`.
2. Insert one `match_heroes` row per hero played, with part and the hero's current goal.
3. Insert `match_others` rows for allies and enemies.
4. Insert the `now` check-in; compute `tilt_flag` against the `coming_in` check-in if one exists within 30 minutes of `played_at`.

### Review (later)

1. Load cues whose scope matches the match (me, map, part, ally, enemy; a group matches any member) and that are due by `played_at`, plus every learning cue that matches.
2. Save `goal_results` for each hero's goal (count required), then extract `note_mentions` from each note with a whole-word dictionary match against the match's own heroes, map and parts.
3. Save one `cue_grades` row per surfaced cue; the request is rejected if any surfaced cue is ungraded.
4. Save exactly one `lessons` row: a new cue, or a sharpen that stores the old if/then and updates the cue.
5. Update each graded cue's schedule (below) and set `matches.reviewed_at`.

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

Per `games.replay_policy`. For `patch_wipe` (Overwatch), a shared code's deadline is the first `game_patches` row after `matches.played_at` with `wipes_replays = 1`. If none is known yet, the code shows "valid until the next wiping patch". An admin adds patch rows when Blizzard announces them; a daily cron can flag patch-note wording for confirmation.

## Indexes, retention and deletion

**Indexes** (each matches a hot query):

- `matches (user_id, game_id, played_at DESC)`: game list and the 30-minute check-in lookup
- `match_heroes (match_id)`, `match_others (match_id)`, `goal_results (goal_id)`
- `cues (user_id, game_id, state, due_at)`: due cues for review
- `cue_grades (cue_id, graded_at)`: cue history and the "may be too narrow" check
- `note_mentions (entity_id, kind)` joined to `goal_results`: the last-5-notes strip
- `coach_students (coach_id, status)` and `(student_id, status)`: every coach read
- `game_patches (game_id, released_at)`: replay deadlines

**Retention**

| Data | Kept for |
| --- | --- |
| Logs, reviews, goals, cues, check-ins | until the user deletes them or the account |
| Sessions | until expiry, then purged nightly |
| webhook_events | 90 days |
| Replay codes | kept as text; shown as expired after their wiping patch |
| Team comms video (later) | R2 lifecycle rule, N days |
| Ended coach_students rows | kept, so past assignments keep their credit; grants no access |
| D1 backups | Time Travel 30 days, plus nightly exports to R2 for 90 days |

**Export and deletion.** A user can download all their own rows as JSON. Deleting an account hard-deletes every owned row in one batch; goals a coach assigned are deleted with the student's data, while the coach's own templates stay. Cues adopted from another author keep working after the author leaves, with credit shown as "former user".

## Migration and scale path

**From the current /ow tables (one-time).** Export ow-db, create your user row, then load each table into its new home with `user_id` set to you: matches and their heroes, practice items into `goals`, and focus counts into `goal_results`. Run the mention backfill over the imported notes. The exact column mapping is in 05-player-zero-import.md.

**Scale path.** One database holds everyone through the pilot and the first paid tier; at the plan's heavy-use estimate that is about 300 MB a year per 500 users. Past roughly 5 GB, split by coach: one D1 database per coach roster plus a small shared database for users, sessions, reference data and billing. ULIDs and the single data module make that split a routing change. Postgres through Hyperdrive stays the alternative if cross-coach analytics become important.

## Open questions

- Do cues schedule by days (as above) or by games where they could have come up? Days is simpler; games fits players who play in bursts.
- Should a coach see a student's check-ins at all, or only tilt-flag counts? The access table assumes aggregates after opt-in.
- Can a coach suggest a cue? The access table assumes yes, landing as a suggestion the student accepts.
- Can a student have two active coaches? The model allows it; the UI may not want it.
- Hero groups: may a coach publish groups to their students, or are custom groups strictly personal?
