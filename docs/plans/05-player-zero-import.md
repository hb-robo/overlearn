# Overlearn — Player Zero Import Plan

> Snapshot of the living doc at https://claude.ai/artifact/G9RwEGisD2LGUdgQFRwgFs (updated 2026-12-05). Implemented by `migrations/0006`, `migrations/0007`, `scripts/load-dump.mjs`, `scripts/import-owdb.mjs` and `scripts/verify-owdb.mjs`.

Dec 4, 2026 · Hayden

## Summary

Export ow-db once, then run one script that reads the dump and writes a SQL file of upserts into the Overlearn database, with every row owned by your user and tagged `source = 'owdb'`. IDs are derived from the old row ids, so re-running the script changes nothing. You test it against a local D1 copy first, check it with the verify script, then apply it remotely. Nothing in the old database is changed, and hayden.cool/ow keeps running until the checks pass.

**Status: done, 4 Dec 2026.** Built in [PR 1](https://github.com/hb-robo/overlearn/pull/1) (import, verify, reference seed) and [PR 5](https://github.com/hb-robo/overlearn/pull/5) (tested runbook, `load-dump.mjs`), then run against the real ow-db. Every old card came in as a learning cue, and each imported game a card should have been graded in is a `cue_grade_gaps` row to grade in review. [PR 11](https://github.com/hb-robo/overlearn/pull/11) labels those rows `reason = 'import'`, next to the new `widened` gaps.

## Runbook

Run everything from the repo root, in a bash shell (WSL is fine). Each step names the database it touches. Use the same `--email` and `--name` every time: the user id is derived from the email, so one `import.sql` works for local, staging and prod.

| Target | Database name | Flags |
| --- | --- | --- |
| Old tracker | `ow-db` | `--remote` (the default is `--local`, which exports an empty local copy) |
| Local dry run | `overlearn-db` | `--local` |
| Staging | `overlearn-staging` | `--env staging --remote` |
| Prod | `overlearn-prod` | `--env prod --remote` |

### 0. Setup (once)

```bash
node --version                 # 22.5 or newer: the scripts use the built-in node:sqlite
npm ci
unset CLOUDFLARE_API_TOKEN     # a token left from Terraform overrides `wrangler login`
npx wrangler whoami            # should show your account
```

The staging and prod entries in `wrangler.toml` need their real `database_id` (from `terraform output` or `npx wrangler d1 list`), or the remote steps can't find the database.

### 1. Export the old tracker and turn it into a SQLite file

```bash
npx wrangler d1 export ow-db --remote --output=ow-data.sql
node scripts/load-dump.mjs ow-data.sql ow.sqlite
```

The export is SQL text; the scripts read a SQLite database file, so `load-dump.mjs` replays the dump into `ow.sqlite` and prints each table's row count ("file is not a database" means a script was given the `.sql` file). `sqlite3 ow.sqlite < ow-data.sql` does the same if you have `sqlite3`. Delete `ow.sqlite` before re-running this step.

### 2. Generate the import

```bash
node scripts/import-owdb.mjs ow.sqlite --email hb-robo@overlearn.gg --name ROBO > import.sql
```

Writes the upserts to `import.sql` and a report to the terminal: the user id, rows per table, and flags. Note the `cue_grade_gaps` count; step 4 should show the same number. Any `error:` line (such as a hero missing from the seed) stops it with no output. If you already have an Overlearn account in the target database, use `--user-id <your id>` instead of `--email`/`--name`. An `ExperimentalWarning` about SQLite is harmless.

### 3. Dry run on a local database

```bash
npm run db:migrate:local
npx wrangler d1 execute overlearn-db --local --file=import.sql
```

Creates the local D1 under `.wrangler/` with every migration, then applies the import. Running the `execute` line twice is safe and changes nothing.

### 4. Verify the local copy

```bash
npx wrangler d1 export overlearn-db --local --output=local-export.sql
rm -f local.sqlite && node scripts/load-dump.mjs local-export.sql local.sqlite
node scripts/verify-owdb.mjs ow.sqlite local.sqlite --email hb-robo@overlearn.gg
```

Every line should start with `ok`; any `FAIL` exits non-zero and shows expected vs actual. The last line, `info cue grade gaps: N`, should match the count from step 2. Those are imported games that owe a cue a grade, to grade in review later; they're expected, not an error. Open `npm run dev` to look around if you like.

### 5. Staging

```bash
npx wrangler d1 migrations apply overlearn-staging --env staging --remote
npx wrangler d1 execute overlearn-staging --env staging --remote --file=import.sql
npx wrangler d1 export overlearn-staging --env staging --remote --output=staging-export.sql
rm -f staging.sqlite && node scripts/load-dump.mjs staging-export.sql staging.sqlite
node scripts/verify-owdb.mjs ow.sqlite staging.sqlite --email hb-robo@overlearn.gg
```

Brings staging's schema up to date (0006 to 0008 if they aren't applied yet), applies the same `import.sql`, then pulls a copy back down and runs the same checks. Wrangler asks before the remote import; the database is briefly unavailable while it runs.

### 6. Prod

Same as staging with `overlearn-prod` and `--env prod`:

```bash
npx wrangler d1 migrations apply overlearn-prod --env prod --remote
npx wrangler d1 execute overlearn-prod --env prod --remote --file=import.sql
npx wrangler d1 export overlearn-prod --env prod --remote --output=prod-export.sql
rm -f prod.sqlite && node scripts/load-dump.mjs prod-export.sql prod.sqlite
node scripts/verify-owdb.mjs ow.sqlite prod.sqlite --email hb-robo@overlearn.gg
```

If a remote `execute` fails partway (D1 can't wrap a file in one transaction), fix the cause and run the same command again.

### Clean up

`ow-data.sql`, `ow.sqlite`, `import.sql` and the exports hold your notes. `.gitignore` already keeps them out of git. Delete them once prod verifies, keeping `ow-data.sql` somewhere private as the rollback copy.

Options: `--tz` (default `America/New_York`, the zone the old tracker logged dates in), `--user-id` to attach to an existing Overlearn user instead of creating one, `--replace` to delete earlier imported rows first.

## Old schema

The real ow-db schema is in `legacy/ow-tracker/migrations/ow/` (0001 to 0011). What matters for the import, as of 0011:

| Old table | Columns that carry data | Notes |
| --- | --- | --- |
| `heroes`, `maps` | integer id, name, role / mode_type | Capitalised enums (`Tank`, `Escort`) |
| `seasons` | name, starts_on, ends_on | Inclusive date ranges |
| `practice_items` | title, hero_id or role, success_def, failure_def, direction, goal_pct, short_name | `status` and `min_attempts` dropped in 0006; state is computed by `schedule.js` |
| `matches` | played_on (date only), map_id, format, competitive, stack_size, main_hero_id, result (W, L, D), note, focus_item_id, focus_correct, focus_total, focus_note, note_reviewed_at, created_at (unix seconds) | A focus can be chosen but not yet counted |
| `cards` | kind (map, matchup, general), hero_id, map_id, vs_hero_id, body, source_match_id, created_at | No stored schedule: `scheduleCard()` replays the grades |
| `card_reviews` | card_id, match_id, grade (applied, partly, missed, na, again), created_at | Key is (card_id, match_id) |
| `match_opponents` | match_id, hero_id | Enemy heroes from the "vs" field |

Phase 4 never shipped, so there is no replay code, rank, mental rating or leaver data to carry over.

## Field mapping

Import order follows foreign keys: user, goals, cues, matches, match children, grades, lessons, suggested cues. Every new id is `stableUlid(ms, "owdb:<table>:<old key>")`, with the time part from the old row's `created_at` (it never changes, unlike `played_on`).

| Old | New | How |
| --- | --- | --- |
| (none) | `users` | One row for you: email, display_name, tz, `track_results = 1` |
| `heroes`, `maps` | `heroes`, `maps` (shared) | Not copied. Seeded by migration 0007 with ids derived from slugs (`scripts/lib/ref.mjs`), so the import computes them without reading the database. A name missing from the seed stops the run |
| `seasons` | (none) | Dropped. `patch_id` stays null until `game_patches` is seeded |
| `practice_items` | `goals` | title; hero_id to `scope_kind 'hero'`, role to `'group'` + the system role group, neither to `'all'`; success_def, failure_def to success_text, failure_text; goal_pct to target_pct; `status 'active'` |
| `practice_items.direction`, `short_name` | (none) | Dropped. Direction is display-only in the old code and every "decrease" title already starts "Don't" |
| `matches` | `matches` | played_on + created_at to `played_at` (below); `game_id` = ow2; `mode_id` from the map; W, L, D to win, loss, draw; `format_id` from format; competitive, stack_size copied; `reviewed_at` = when the lesson card was written if the game has a lesson and its goal counts, else null |
| `matches.main_hero_id`, `focus_item_id` | `match_heroes` | One row, `ordinal 0`, `goal_id` = the mapped item |
| `matches.focus_correct`, `focus_total`, `focus_note` | `goal_results` | Only when focus_total is set (new rows require counts). A chosen-but-uncounted focus keeps just `match_heroes.goal_id`, and its focus note goes into `legacy_note` |
| `match_opponents` | `match_others` | `side 'enemy'` |
| `cards` | `cues` | then_text = body; if_text from kind: map "On <map>", matchup "Vs <hero>", general "Playing <hero>"; me_ref = hero; map_id or enemy_ref from the target |
| card schedule | `cues.state` | Every card comes in as `learning` with no due date, whatever its old status. The old tracker graduated a card after two days of "applied"; Overlearn needs three "automatic" grades on separate days, which no old card has |
| ungraded games | `cue_grade_gaps` | One row per imported game that a card's scope matches (same hero; same map or enemy for map and matchup cards), played after the card was written, other than its source game, with no grade. `old_status` is the card's old state in that game (`scheduled` = graduated early). A gap stays open until the cue is graded in that game, and keeps the game incomplete. PR 11 adds `reason = 'import'` to these rows |
| `card_reviews` | `cue_grades` | applied to applied, partly to late, missed to missed, na to not_seen, again to missed |
| `cards.source_match_id` | `lessons` | `kind 'new'` for the first map or matchup card written from each game |
| `matches.note` | `matches.legacy_note` | Raw text kept. Notes never reviewed (`note_reviewed_at` null) also become `state 'suggested'` cues via the legacy `guessLessons()` split |

**played_at.** If `created_at`, in your time zone, falls on `played_on`, the game was logged right after it was played, so that instant is used. Otherwise noon on `played_on` in your time zone. Stored in UTC; the verify script checks no game moved to another day.

## Gaps

Missing stays missing: the import never invents a grade, a check-in or a lesson. The review-flow rules live in code, not constraints, so unreviewed legacy matches are valid rows.

| Gap | Handling |
| --- | --- |
| No review in the new sense | Games with a lesson and goal counts come in reviewed (0022 backfilled earlier imports); the rest keep `reviewed_at` null and stay in the review queue, as do games with open `cue_grade_gaps` |
| No affect | No `checkins` rows |
| W/L | Copied; lists never show it |
| No replay codes, ranks or patches | Left null |
| No map parts | `part_id` null, and no `match_hero_parts` rows: the old tracker had no parts |

## Migrations

- `0006_match_context_and_source.sql`: `matches.format_id`, `competitive`, `stack_size` (nullable, useful for every player), `matches.legacy_note`, and `source` on matches, goals and cues. Child rows follow their parent and cascade on delete.
- `0007_seed_ow2_reference.sql`: the game, 54 heroes, 31 maps and the three role groups, generated from the legacy seed by `scripts/gen-reference-seed.mjs`. A test fails if the file drifts from the generator.

## Reruns

Every statement is an upsert on the deterministic id. History rows (matches, match_heroes, goal_results, match_others, cue_grades) are refreshed from ow-db on each run. Goals and cues are insert-only (`ON CONFLICT DO NOTHING`), because you keep editing them in Overlearn. Rows deleted from ow-db after a run stay in Overlearn; `--replace` starts over, but only before you've used the imported goals and cues (deleting a goal that an app match points at fails).

D1 rejects `BEGIN`/`COMMIT` in a file, so a failed remote run can leave a partial import. Fix the cause and apply the same file again.

## Verification

`scripts/verify-owdb.mjs` checks, and exits non-zero on any failure:

- Row counts: matches, match_heroes, goals, cues from cards, cue_grades, match_others, goal_results.
- No cue grade gap already has a grade.
- Per-goal `SUM(correct)` / `SUM(total)` equal the old per-item totals.
- Games per play day, in your time zone.
- Only imported matches with a lesson and goal counts are marked reviewed; `PRAGMA foreign_key_check` is clean.

`test/import-owdb.test.js` runs the whole path on a fixture built from the real legacy migrations, including a second apply that must change no counts.

After it passes on remote, keep hayden.cool/ow read-only for a week, then point it at Overlearn or retire it.
