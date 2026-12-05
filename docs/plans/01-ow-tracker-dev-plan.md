# Overwatch Tracker — Development Plan

> Snapshot of the living doc at https://claude.ai/artifact/FB8WPC8tfYebhiEMGtPQkD (updated 2026-12-05). This is the plan for the original tracker at `hayden.cool/ow`, which Overlearn grows out of; the live doc marks it superseded. Diagrams, charts and screenshots stay in the live doc.

Nov 28, 2026 · Hayden

**Status, 5 Dec 2026: superseded by Overlearn.** Phases 0 to 3 shipped on hayden.cool/ow; Phase 4 never did. The tracker's code is kept in [hb-robo/overlearn](https://github.com/hb-robo/overlearn) under `legacy/ow-tracker` (hayden.cool at commit 4301552), and its data moved into Overlearn with the [player zero import](https://claude.ai/artifact/G9RwEGisD2LGUdgQFRwgFs) on 4 Dec 2026. The rest of this page is the plan as it was. What carried over:

- Practice items became **goals**, one per hero played in a game, with counts filled in during a later self VOD review.
- Cards became **cues** in if-then form, graded Missed, Late, Applied, Automatic or Didn't come up on an SM-2-style schedule. Old cards came in as learning, and games where they should have been graded are queued for grading.
- The "play differently" note became exactly one **lesson** per reviewed game: a new cue, a sharpened cue, or a goal.
- Phase 4's ideas landed in Overlearn's design: several heroes per match with the map parts each covered, allies and enemies, replay codes with patch deadlines, and a 5x5 check-in with a tilt flag instead of a 1 to 5 mental rating.
- The paths-or-subdomains question below was answered for Overlearn: its own subdomain, overlearn.hayden.cool.

Current plans: [data](https://claude.ai/artifact/3gn7TLGHrHKsNqXh7K8Se3), [infrastructure](https://claude.ai/artifact/YVx1uNU9xmxQNGCkDL9SsV), [business model](https://claude.ai/artifact/K1CFVVkq4RXimeehLTUd81).

## Overview

Build it as a public-readable section of the existing Cloudflare Worker at `hayden.cool/ow`, shipped in four phases: logging parity with the sheet first, then the Anki-style review loop, then analytics, then richer match context.

What the sheet does today, from the 2.1 export:

- **Game Data** — one row per match: 6v6 / QP / stack flags, date, map, main hero, a free-text "play differently" note, exactly one practice item (the match's focus) with correct/total counts — the app keeps this as a hard rule, item notes.
- **Practice Items** — a habit to build or break, scoped to a hero or all heroes, with success/failure definitions, a direction, a goal %, and a status.
- **Analysis** — completion logic is a 2-playday rolling average against the goal with a 10-attempt minimum; plus activity windows, a playday heatmap, and role/hero/mode/stack splits.
- **Reference** — maps with mode type, heroes with role, seasons with date ranges.

What it can't do, and the app should: no win/loss or rank, no leavers or comps, and notes are written once and never resurfaced. That last gap is where the Anki idea fits: each "play differently" note becomes a card tagged by map and matchup, shown again before you queue into that map and scheduled by how well you applied it.

*[Image: roadmap · 4 phases, 3 gates (see the live doc)]*

A short Phase 0 (splitting the blog out of the Worker) comes before all of this. Phases 2 and 3 can swap if you'd rather see stats before building review; both depend only on phase 1.

## Data model

Normalize the sheet's wide row into a match plus child rows, so a game can carry hero swaps, cards and context without new columns. All of these tables live in their own D1 database, `ow-db`, separate from the blog's `notes-db`, so they need no name prefix.

| Table | Key columns | Replaces in the sheet | Phase |
| --- | --- | --- | --- |
| `heroes` | id, name, role, active | \[X\] Information heroes | 1 |
| `maps` | id, name, mode_type (Push, Hybrid, Flashpoint, Escort, Control) | \[X\] Information maps | 1 |
| `seasons` | id, name, starts_on, ends_on | \[X\] Information seasons | 1 |
| `matches` | id, played_at, map_id, queue (`comp_5v5`, `comp_6v6`, `qp`), stack_size, main_hero_id, result, note_play_differently, focus_item_id, focus_correct, focus_total, focus_note | Game Data, all columns | 1 |
| `practice_items` | id, title, hero_id or role (null = all), success_def, failure_def, direction, goal_pct, min_attempts, status, started_on, completed_on | Practice Items | 1 |
| `cards` | id, body, map_id?, hero_id?, vs_hero_id?, source_match_id, FSRS state (due, stability, difficulty, reps, lapses) | nothing — notes die in the sheet today | 2 |
| `card_reviews` | card_id, match_id, rating, graded_at | nothing | 2 |
| `match_heroes` | match_id, hero_id, side (ally/enemy), is_mine | nothing | 4 |
| `match_context` | match_id, leavers_ally, leavers_enemy, leaver_timing, rank_tier, mental (1–5), replay_code | nothing | 4 |

Design choices worth noting:

- **One focus per match, enforced by the schema.** The focus lives as four columns on `matches`, not a child table, so a second focus can't be stored at all. A `CHECK` constraint keeps the group consistent: either `focus_item_id` is null and the counts are null, or all are set and `focus_correct <= focus_total`. Games with no focus are valid.
- **`card_reviews` hangs off a match, not a date.** A grade means "in this game I applied (or missed) this lesson", so any logged game — including old ones with no focus — can be graded later.
- `stack_size` as an integer (1–5) instead of the sheet's `Stack?` boolean; "solo" is just `1`. Same idea for `queue` replacing two booleans that can contradict each other.
- `result` is nullable, so the 30 imported games stay valid without W/L. It's stored for aggregates only (see Phase 3).
- Role and mode type are derived through joins, never stored on the match — the sheet's `[HIDE] Game Data Processing` tab exists only to do those lookups.
- Seasons are a date-range lookup, so "This Season" filters are `played_at BETWEEN starts_on AND ends_on` with no season column on matches.

## Architecture on hayden.cool

Extend the Worker that already serves hayden.cool: same deploy, same login, a new D1 database for tracker data, and server-rendered HTML in the site's existing monospace style. No framework.

- **Runtime** — after Phase 0, `worker.js` is a router and the tracker lives in `src/ow/` (routes, queries, views, completion logic). Wrangler bundles ES module imports, so no build step is added.
- **Data** — a dedicated D1 database, `ow-db`, bound to the Worker as `OW_DB` with its own `migrations_dir = "migrations/ow"` in `wrangler.toml`. Schema changes are numbered `wrangler d1 migrations` files, applied locally then remotely. D1 is SQLite, so the model above maps directly; `env.OW_DB.batch([...])` runs several statements as one transaction when a save writes more than one row.
- **Auth** — every GET under `/ow` is public. Every POST runs the shared `isAuthenticated()` check and redirects to `/login` without it. Same pages either way; logged in, they add the log form and edit controls.
- **UI** — template functions in the style of the blog's `adminPage()`, and forms that POST then 303-redirect, so everything works with no client JS. A small script adds the correct/total steppers and map filtering.
- **Style** — the blog's look and nothing more: `public/style.css`, monospace, a 65ch column, `#111` on `#fafafa`, plain HTML tables. Phase 3 charts are small inline SVGs in the same ink, not a charting library.
- **Scheduling library** — `ts-fsrs` (phase 2) is plain TypeScript with no Node APIs, so it bundles into the Worker like `iron-webcrypto` does.

Routes for phase 1 (all GETs public, all POSTs need the admin session):

| Route | Methods | Purpose |
| --- | --- | --- |
| `/ow` | GET, POST | Recent games and active focus items; the log form when logged in |
| `/ow/matches` | GET | Filterable match list |
| `/ow/matches/:id` | GET, POST | Match detail; edit or delete |
| `/ow/items` | GET, POST | Practice item list; create |
| `/ow/items/:id` | GET, POST | Item detail (daily correct/total, 2-day %, goal line); edit |
| `/ow/import` | POST | One-time CSV import from the sheet |

Why not add a framework: the site has no build step beyond wrangler, and the tracker is forms and tables. Staying inside the Worker keeps one deploy, one auth system, and no client state to keep in sync.

## Phase 0 — Split the site

Before any tracker code, give the blog its own section in the code and the database, and turn `/` into a plain index of sections. It ships as one deploy. Status: built and tested locally in [PR \#1](https://github.com/hb-robo/hayden.cool/pull/1), merged and deployed.

Target layout:

```text
worker.js            router only: picks a section by path, else static assets
src/shared/auth.js   cookies, sessions, login/logout (moved out of worker.js)
src/shared/html.js   escapeHtml, page layout, inline markdown
src/home/            / — list of sections
src/blog/            feed, RSS, notes admin
src/ow/              tracker (phase 1 onward)
migrations/          numbered D1 migrations for every section
public/style.css     one stylesheet, replacing the two inline copies
```

1. **Extract shared code.** Move the cookie, session and HTML helpers into `src/shared/`. The CSS that `public/index.html` and `adminLayout()` each inline becomes `public/style.css`.
2. **Make login site-wide.** `/login` and `/logout` replace `/admin/login` and `/admin/logout`, and the notes admin moves to `/blog/admin`. The session cookie keeps its name, so nobody is logged out.
3. **Move the blog to `/blog`.** Feed at `/blog`, RSS at `/blog/feed.xml`. 301s from `/feed.xml` and `/?note=<id>` keep the existing RSS link and subscribers working; RSS guids stay the same so readers don't re-show posts.
4. **Home page.** `/` renders the site name and a short list (blog, ow) in the same monospace 65ch column.

The blog's database (`notes-db`, table `notes`, `schema.sql`) stays exactly as it is. Overwatch data goes in its own D1 database from phase 1, so the two never share a schema or a migration history.

Done when:

- [ ] The existing post renders at `/blog`, and its old `/?note=` link redirects to it.
- [ ] `/feed.xml` redirects to `/blog/feed.xml`.
- [ ] `/` lists blog and ow.

## Phase 1 — Base functionality

Goal: you can stop using the sheet. Status: done (PRs \#2–#10), plus W/L in completeness (#11) and a habit-vs-wins analysis on item pages (#12).

1. **Schema and seed** — create the ow-db D1 database (wrangler d1 create ow-db), bind it as OW_DB with migrations in migrations/ow, then a first migration for the five phase-1 tables and a seed migration loading the 31 maps, 54 heroes and 5 seasons from the sheet's `[X] Information` tab.
2. **Routing and auth** — the `/ow` branch in `worker.js`; public GETs, and every POST behind `isAuthenticated()`.
3. **Log a match** — one keyboard-first form for a desktop browser, built for the 30 seconds between games (tab order follows the fields, Enter saves):
    - Date defaults to today; queue, stack size and hero default to your last entry.
    - Map is a type-to-filter field; the hero list is grouped by role.
    - **One focus per match.** Picking a hero preselects its active focus item (or the all-heroes one). You can switch it or log with no focus, but the form has one slot, never two.
    - Correct/total as +/− steppers with a live ratio, so you can count during the match.
    - Result is a quiet W/L/D toggle, stored for stats only.
    - The "play differently" note is a multi-line field.
4. **Match list** — newest first, filterable by date range, hero, map, queue. No result column and no win/loss colors; rows show map, hero, focus item and its ratio. Edit and delete when logged in.
5. **Practice items** — create and edit with success/failure definitions, direction, goal %, min attempts (default 10), and hero or role scope.
6. **Schedule (spaced repetition)** — computed from counted games, never stored. *Learning*: two separate play days with the item, ≥ 1 counted game each and ≥ 5 between them, pooled at or above the goal; first review 7 days later. *Review*: the first counted game on or after the due date, graded easy (≥ +15 points) ×3.5, good ×2.5, hard (≥ −10) ×1.2, else a lapse back to learning. Mature from a 21-day interval. Due hero items surface only when that hero is picked. Built as a pure function with `node --test` tests ([PR \#9](https://github.com/hb-robo/hayden.cool/pull/9)); 5b wires it in and drops `status` and `min_attempts`.
7. **Item detail page** — the `[Analysis] Practice` table: date, correct, total, daily %, 2-day %, goal.
8. **Import** — parse the sheet's Game Data CSV, map names to ids, and report any unmatched map or hero before writing.

Done when:

- [ ] 30 imported games and per-item totals match the sheet (e.g. the Wuyang wave item shows 177/245 across 4 playdays).
- [ ] "Don't wave into crowds at full HP" computes as complete on 11/20, matching the sheet's status.
- [ ] Inserting a match with two focus items is impossible, and a focus with correct \> total is rejected by the database.
- [ ] Logging a new game takes under 30 seconds in a desktop browser without touching the mouse.
- [ ] Every `/ow` page loads logged out; every POST without the session redirects to login.

## Phase 2 — Review loop (Anki-style)

Goal: lessons written after a game come back before the next game where they matter, scheduled by the same rules as practice items, and without writing the same lesson twice. Decided 2026-11-30.

- **Cards are hero-dependent.** Each card belongs to the hero you played: a *map card* (your hero on a map), a *matchup card* (your hero vs an enemy hero), or a *general card*. Like hero items, cards for heroes you're not playing stay out of sight.
- **One line per lesson.** The "play differently" box becomes add-a-line rows; the first field of each row (filtered as you type) tags it as a map, an enemy hero, or general.
- **Optional vs field.** Type-to-filter enemy heroes on the log form, so matchup cards can surface and be graded (a slice of Phase 4's comps, pulled forward).
- **Past cards before writing.** Once hero and map (and vs) are filled in, the form lists your existing cards for them. A lesson that's already there gets marked **again** instead of written twice; repeating a lesson counts as a miss on that card.
- **Grading, on the item scheduler.** Each card shown for a game is graded *applied* (good), *partly* (hard), *missed* (lapse), or *didn't come up* (no review). Learning: applied on two separate play days. Any past game can be graded later.
- **No promotion.** Cards are too situational to become practice items.
- **Completeness.** A game is complete with a result, counts if focused, and at least one \*\*map or matchup\*\* card for it: a new map/matchup lesson from that game, or a resurfaced map/matchup card graded (any grade) or marked again. General lessons are welcome but never count on their own. The card part can't live in a generated column (those see only their own row), so it moves to a view; the stored values are copied as-is. No exception for older games: they're incomplete until cards are attached, through the old-notes review or grading.
- **Old notes.** A one-time review page splits the existing notes by line and prefix into suggested cards to accept, edit, merge or skip; prefixes like "Soldier/Sierra:" or "Vs. Dive:" need a person to decide.

Proposed PRs, in order:

1. **Schema and shared scheduler.** `cards`, `card_reviews` and the vs heroes for a match; the interval logic (grades, growth, maturity, lapse) pulled out of `schedule.js` and shared by items and cards, with tests.
2. **Lessons in the log form.** Add-a-line lessons, the vs field, the past-cards panel with "again", and the completeness change (a migration, non-destructive like 0007).
3. **Grading.** Grade the cards a game surfaced, on the log form and on any past game's page.
4. **Card pages.** `/ow/cards` (due, learning, scheduled, by hero) and a page per card with its history.
5. **Old notes review.** The one-time page that turns existing notes into cards.

## Phase 3 — Analytics

Goal: match the Summary and Analysis tabs, then add the cuts the sheet can't do because it has no results.

Parity with the sheet:

- Activity windows (7, 14, 30, 90 days, season, all time): days played, games, median games per playday, average playdays per week.
- Playday heatmap (cal-heatmap) and the last-10-games strip.
- Role, hero, mode and stack breakdowns, filterable by season or date range.
- Practice item trend: daily % and 2-day % against the goal line.

Results stay out of lists: no W/L column and no red/green rows. A match's own detail page shows its result as plain text; everywhere else results show up only in aggregates, always next to a game count:

- Win rate by hero, map and mode type, with games played beside each rate so a 3–0 hero doesn't read like a main.
- Time deltas: each hero's last 30 days against the 30 before, and a rolling 20-game line per role.
- Focus vs result: win rate in games where the focus hit its goal vs games where it didn't — a rough check on whether the habit matters.
- Per-map page: every card and note written for it, plus your record there.

Implementation note: keep each stat as a SQL view or query function with a test fixture built from the imported 30 games, so the numbers are checked against the sheet once, not eyeballed.

## Phase 4 — Richer match context

Goal: record why a game went the way it did, so stats can exclude or explain outliers. Each item is a column or child row, added only when you'd actually fill it in.

| Field | Shape | Why it matters |
| --- | --- | --- |
| Leavers | count per team + timing (before fight 1, mid, late) | Exclude ruined games from win rate and practice % |
| Enemy and ally comps | `match_heroes` rows with side | Cards and win rate by matchup (e.g. vs Orisa) |
| Hero swaps | several `is_mine` rows, first one = main | Your notes often hinge on a swap |
| Rank tier | enum per role | Track progress alongside habits |
| Mental state | 1–5 before the game | Spot tilt sessions; suggest stopping after N losses |
| Replay code | text | Jump straight to VOD review |
| Session | auto-grouped by a gap of over 45 min | Per-session stats instead of per-day |

Since every page is public, the sheet's "screenshot this page and send it to Tale" step becomes sending a link to `/ow`.

## Migration from the sheet

Export Game Data and Practice Items as CSV, run the phase-1 importer, and keep the sheet read-only as a fallback until the parity checks pass.

1. Export the two tabs from Google Sheets as CSV (File → Download → CSV, one tab at a time).
2. Import practice items first, then games; the importer resolves each game's item by its title text.
3. Convert the flags: `6v6?` and `QP?` become `queue`; `Stack?` FALSE becomes `stack_size = 1`. TRUE has no group size in the sheet, so default it to 2 and flag the row.
4. Leave `result` null for imported games.
5. Compare totals against the Summary tab: 30 games, 7 playdays, and each item's correct/total.

## Open questions

- Paths (`hayden.cool/ow`) or real subdomains (`ow.hayden.cool`)? This plan assumes paths. Subdomains mean routing on `url.hostname`, adding each hostname as a Custom Domain on the Worker, and changing the cookie: a `__Host-` cookie is pinned to one hostname, so it becomes `__Secure-session` with `Domain=hayden.cool` to keep one login across both.
- Should anything stay off the public pages, such as the phase 4 mental-state rating?
