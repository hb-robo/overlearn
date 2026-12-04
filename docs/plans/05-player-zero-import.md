# Overlearn — Player Zero Import Plan

> Snapshot of the living doc at https://claude.ai/artifact/G9RwEGisD2LGUdgQFRwgFs (copied 2026-12-04). The real ow-db schema is now in this repo at `legacy/ow-tracker/migrations/ow/`, so the provisional column names below can be checked against it.

Dec 4, 2026 · Hayden

## Summary

Export ow-db once, then run one script that reads the dump and writes a SQL file of upserts into the Overlearn database, with every row owned by your user and tagged `source = 'owdb'`. IDs are derived from the old row ids, so re-running the script changes nothing. You test it against a local D1 copy first, check counts against the old site, then apply it remotely. Nothing in the old database is changed, and hayden.cool/ow keeps running until the checks pass.

## Old schema and assumptions

The mapping below uses the tables listed in the [development plan](https://claude.ai/artifact/FB8WPC8tfYebhiEMGtPQkD): `heroes`, `maps`, `seasons`, `matches`, `practice_items`, plus Phase 2's `cards` and `card_reviews` and Phase 4's `match_heroes` and `match_context` if they shipped. The live schema has drifted since that plan (PR 5b dropped `status` and `min_attempts`; migration 0007 changed completeness), so treat the column names as provisional.

**Needed from you:** the real schema. Note that `.schema` is a `sqlite3` shell command, not SQL, so `wrangler d1 execute` can't run it. Use either of these:

```bash
npx wrangler d1 export ow-db --remote --no-data --output=ow-schema.sql
# or
npx wrangler d1 execute ow-db --remote --json \
  --command "SELECT name, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE '_cf%'"
```

Also useful: whether Phase 2 (cards) and any of Phase 4 are live, and roughly how many matches exist now.

## Field mapping

Import order follows foreign keys: user, reference lookups, goals, cues, matches, then match children. Names on the [data plan](https://claude.ai/artifact/3gn7TLGHrHKsNqXh7K8Se3) side are as written there.

| Old (ow-db) | New (Overlearn) | How |
| --- | --- | --- |
| (none) | `users` | Create your row first: email, display_name, tz, `track_results = 1` (you already log W/L) |
| `heroes`, `maps` | `heroes`, `maps` (shared) | Not copied. Build an old id to new id lookup by slug of the name; stop and report on any miss |
| `seasons` | (none) | Not imported. Seed `game_patches` back to your first logged game instead, so `patch_id` resolves |
| `practice_items` | `goals` | title; hero_id to `scope_kind = 'hero'`, role to `'group'` + the system role group, null to `'all'`; success_def, failure_def to success_text, failure_text; goal_pct to target_pct; completed items `status = 'done'`, others `'active'` |
| `matches` | `matches` | played_at to ISO UTC; map via lookup; mode from the map; result kept as-is; replay_code from `match_context` if present; `patch_id` = latest patch at played_at; `reviewed_at` null |
| `matches.main_hero_id` | `match_heroes` | One row, `ordinal = 0`, part_id null, goal_id = the mapped focus_item_id |
| `matches.focus_*` | `goal_results` | One row on that match_hero when focus_item_id is set: correct, total, note = focus_note. No focus, no row |
| `matches.note_play_differently` | `legacy_notes` (new, see Gaps) | Raw text kept; turned into suggested cues later |
| `cards` (Phase 2) | `cues` | body to then_text, if_text built from scope ("On Circuit Royal"); hero_id to me_ref, map_id to map_id, vs_hero_id to enemy_ref; due to due_at; stability to interval_days; ease 2.5; `state = 'learning'`; author_id = you |
| `card_reviews` | `cue_grades` | applied to applied, partly to late, missed to missed, didn't come up to not_seen |
| `match_heroes` (Phase 4) | `match_heroes` / `match_others` | is_mine rows become extra match_heroes (ordinal by order); ally/enemy rows become match_others with side |
| `match_context.rank_tier` | `rank_snapshots` | `source = 'self'`, taken_at = played_at |
| `match_context` leavers, mental | (none) | Kept in `legacy_notes.extra` as JSON; see Gaps |

## Gaps: what the old data lacks

The rule throughout: missing stays missing. Never invent a grade, a check-in or a lesson to satisfy a rule that only the review flow enforces.

| Gap | Handling |
| --- | --- |
| No lesson, no cue grades per match | Imported matches keep `reviewed_at` null and `source = 'owdb'`. The review queue and completeness stats skip legacy matches; you can still open one and review it by choice |
| Free-text "play differently" notes | New table `legacy_notes (match_id, body, extra)`. A one-time page splits lines into `cues` with `state = 'suggested'`, which you accept, edit or skip, like the old Phase 2 "old notes review" |
| No affect | No `checkins` rows. The old 1–5 mental rating is one axis and can't be placed on the 5x5 grid honestly, so it stays in `extra` |
| W/L | Copied as-is. Lists never show it anyway, and `track_results = 1` on your user only |
| queue (comp_5v5, comp_6v6, qp) and stack_size | The new `matches` has no home for them. Recommended: add both columns to Overlearn now, since every player will want those splits |
| direction (build or break) | No column on `goals`. Prefix the title ("Stop: waving into crowds") or add a column; your call |
| Ungraded cards | Fine as-is: no `cue_grades` row means it never came up |
| Old replay codes | Copied, but most are past a wiping patch; the deadline logic marks them expired automatically |
| No `match_heroes.part_id` | Left null (the column is nullable) |

**Legacy marking.** Add two columns to each table the import writes: `source TEXT NOT NULL DEFAULT 'app'` and `source_id TEXT`, with `UNIQUE (source, source_id)`. That marks imported rows, makes them easy to filter or delete as a group, and gives the upsert a conflict target.

## Export

One command dumps ow-db as a plain SQL file, which you then load into a local SQLite file the script can read with no network.

```bash
npx wrangler d1 export ow-db --remote --output=ow-db.sql
sqlite3 owdb.sqlite < ow-db.sql
```

- The export briefly holds the database while it runs; at your size that is seconds, but don't log a game during it.
- Keep `ow-db.sql` out of git (it has your notes) and store it in a private R2 bucket as the rollback copy.
- D1 Time Travel already keeps 30 days of point-in-time restores, so the dump is for reading, not for safety of the old site.

## Import script

`scripts/import-owdb.mjs` reads `owdb.sqlite`, writes `import.sql`, and prints a report. It never talks to D1 itself; wrangler applies the file. That split is what makes dry runs cheap.

**Stable ids.** Each new id is a ULID whose time part comes from the old row's own time (played_at, started_on) and whose random part is the first 80 bits of `sha256("owdb:<table>:<old id>")`. Same input, same id, every run, and imported games still sort by when they were played.

```js
import { createHash } from 'node:crypto';
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function stableUlid(ms, key) {
  let n = BigInt(ms) << 80n |
    BigInt('0x' + createHash('sha256').update(key).digest('hex').slice(0, 20));
  let s = '';
  for (let i = 0; i < 26; i++) { s = B32[Number(n & 31n)] + s; n >>= 5n; }
  return s;
}
```

**Upserts.** Every statement is `INSERT ... ON CONFLICT (source, source_id) DO UPDATE SET ...` for the fields the import owns. A rerun after fixing a mapping updates rows in place instead of duplicating them, and leaves fields you've since edited in Overlearn alone if you exclude them from the `SET`.

**Steps.**

1. Load lookups: old hero and map ids to new ids by slug, patches by date. Any miss goes in the report and the script exits non-zero before writing.
2. Upsert your `users` row, then `goals`, `cues`, `matches`, `match_heroes`, `goal_results`, `cue_grades`, `match_others`, `rank_snapshots`, `legacy_notes`.
3. Convert times: a date-only value becomes noon in your `users.tz`, then UTC, so no game shifts to the wrong day.
4. Print per-table counts (inserted vs already present) and every flagged row.

**Dry run, then real run.**

```bash
node scripts/import-owdb.mjs owdb.sqlite > import.sql   # report on stderr
npx wrangler d1 execute overlearn-db --local  --file=import.sql   # dry run
# check the local app and the verification queries, then:
npx wrangler d1 execute overlearn-db --remote --file=import.sql
```

D1 rejects `BEGIN`/`COMMIT` in a file, so a remote run that fails halfway can leave a partial import. Idempotency is the fix: correct the cause and run the same file again.

## Verification

The import passes when these hold on the local copy, and again on remote. Put them in `scripts/verify-owdb.mjs` so the check is a command, not eyeballing.

- [ ] Row counts match: old matches = new matches where `source = 'owdb'`; practice_items = goals; cards = cues; card_reviews = cue_grades; matches with a focus = goal_results.
- [ ] Per-goal `SUM(correct)` / `SUM(total)` match the old per-item totals (the Wuyang wave item's 177/245 is a good spot check).
- [ ] Games per play day match, compared in your time zone, which catches any UTC shift.
- [ ] A second run of `import.sql` reports 0 inserted and leaves `SELECT COUNT(*)` unchanged on every table.
- [ ] No orphans: every match_heroes, goal_results and cue_grades row joins to a match owned by you.
- [ ] A second test user reads zero of your rows through the data module (the access-rule test from the data plan).
- [ ] The review queue and completeness stats show no legacy matches.

After it passes, keep hayden.cool/ow read-only for a week, then point it at Overlearn or retire it.

## Concepts worth knowing

- **Idempotent import.** Running it once or ten times gives the same database. Deterministic ids plus `ON CONFLICT` upserts get you there without a separate id-mapping table.
- **Natural keys for reference data.** Old and new hero ids differ, so join on a stable name (the slug), never on the id. This is also why heroes and maps aren't copied: they're shared rows, not yours.
- **Provenance columns.** `source` and `source_id` answer "where did this row come from" forever, and let you undo the whole import with one `DELETE ... WHERE source = 'owdb'` per table.
- **Rules live in flows, not rows.** "One lesson per reviewed match" and "every surfaced cue graded" are checks in the review request, not table constraints, which is what lets imported matches sit unreviewed without breaking anything.
- **Generate SQL, then apply.** Writing a file instead of calling D1 directly gives you a diffable artifact, a free dry run against `--local`, and no API tokens in the script.
