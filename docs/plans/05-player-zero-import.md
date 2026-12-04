# Overlearn — Player Zero Import Plan

> Snapshot of the living doc at https://claude.ai/artifact/G9RwEGisD2LGUdgQFRwgFs (updated 2026-12-04). Implemented by `migrations/0006`, `migrations/0007`, `scripts/import-owdb.mjs` and `scripts/verify-owdb.mjs`.

Dec 4, 2026 · Hayden

## Summary

Export ow-db once, then run one script that reads the dump and writes a SQL file of upserts into the Overlearn database, with every row owned by your user and tagged `source = 'owdb'`. IDs are derived from the old row ids, so re-running the script changes nothing. You test it against a local D1 copy first, check it with the verify script, then apply it remotely. Nothing in the old database is changed, and hayden.cool/ow keeps running until the checks pass.

## Runbook

```bash
npm run db:migrate:local                       # includes 0006 and 0007
npx wrangler d1 export ow-db --remote --output=ow-db.sql
sqlite3 owdb.sqlite < ow-db.sql

node scripts/import-owdb.mjs owdb.sqlite --email you@example.com --name Hayden > import.sql
npx wrangler d1 execute overlearn-db --local --file=import.sql
node scripts/verify-owdb.mjs owdb.sqlite .wrangler/state/v3/d1/miniflare-D1DatabaseObject/<hash>.sqlite --email you@example.com

# then, against the real database (after its migrations are applied):
npx wrangler d1 execute overlearn-prod --env prod --remote --file=import.sql
npx wrangler d1 export overlearn-prod --env prod --remote --output=prod.sql && sqlite3 prod.sqlite < prod.sql
node scripts/verify-owdb.mjs owdb.sqlite prod.sqlite --email you@example.com
```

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
| `matches` | `matches` | played_on + created_at to `played_at` (below); `game_id` = ow2; `mode_id` from the map; W, L, D to win, loss, draw; `format_id` from format; competitive, stack_size copied; `reviewed_at` null |
| `matches.main_hero_id`, `focus_item_id` | `match_heroes` | One row, `ordinal 0`, `goal_id` = the mapped item |
| `matches.focus_correct`, `focus_total`, `focus_note` | `goal_results` | Only when focus_total is set (new rows require counts). A chosen-but-uncounted focus keeps just `match_heroes.goal_id`, and its focus note goes into `legacy_note` |
| `match_opponents` | `match_others` | `side 'enemy'` |
| `cards` | `cues` | then_text = body; if_text from kind: map "On <map>", matchup "Vs <hero>", general "Playing <hero>"; me_ref = hero; map_id or enemy_ref from the target |
| card schedule | `cues.state` | Every card comes in as `learning` with no due date, whatever its old status. The old tracker graduated a card after two days of "applied"; Overlearn needs three "automatic" grades on separate days, which no old card has |
| ungraded games | `cue_grade_gaps` | One row per imported game that a card's scope matches (same hero; same map or enemy for map and matchup cards), played after the card was written, other than its source game, with no grade. `old_status` is the card's old state in that game (`scheduled` = graduated early). A gap stays open until the cue is graded in that game, and keeps the game incomplete |
| `card_reviews` | `cue_grades` | applied to applied, partly to late, missed to missed, na to not_seen, again to missed |
| `cards.source_match_id` | `lessons` | `kind 'new'` for the first map or matchup card written from each game |
| `matches.note` | `matches.legacy_note` | Raw text kept. Notes never reviewed (`note_reviewed_at` null) also become `state 'suggested'` cues via the legacy `guessLessons()` split |

**played_at.** If `created_at`, in your time zone, falls on `played_on`, the game was logged right after it was played, so that instant is used. Otherwise noon on `played_on` in your time zone. Stored in UTC; the verify script checks no game moved to another day.

## Gaps

Missing stays missing: the import never invents a grade, a check-in or a lesson. The review-flow rules live in code, not constraints, so unreviewed legacy matches are valid rows.

| Gap | Handling |
| --- | --- |
| No review in the new sense | `reviewed_at` stays null. The review queue and completeness stats must skip `source = 'owdb'` matches |
| No affect | No `checkins` rows |
| W/L | Copied; lists never show it |
| No replay codes, ranks or patches | Left null |
| No map parts | `part_id` null |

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
- No imported match is marked reviewed; `PRAGMA foreign_key_check` is clean.

`test/import-owdb.test.js` runs the whole path on a fixture built from the real legacy migrations, including a second apply that must change no counts.

After it passes on remote, keep hayden.cool/ow read-only for a week, then point it at Overlearn or retire it.
