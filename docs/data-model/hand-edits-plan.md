# Remove hand edits of upstream facts: plan

2026-12-30. Step 1 is built; the rest is only planned. Checked against migrations through 0096.

An upstream fact is a value the site copies from OverFast or from Blizzard's patch notes. Today an admin can override some of them, for example a hero's role. Each override is a row in `ow_fact_edits`, and the syncs skip that field until the admin ticks "use synced".

**Decision: remove overrides completely.** An admin can edit only what no sync writes.

## Why

An override makes sense only if an admin is faster or more reliable than the source. OverFast's code (read 2026-12-30) shows what the source is:

| Data | Where OverFast gets it |
|---|---|
| Heroes, roles, sub-roles, portraits, abilities, perks, Stadium powers, story | Blizzard's website |
| Maps, their modes and `uses` | `maps.csv`, edited by OverFast's maintainers |
| Game modes | `gamemodes.csv`, edited by OverFast's maintainers |
| Hit points | `heroes.csv`, edited by OverFast's maintainers |

- **Blizzard's data:** Blizzard is the authority on its own roles and abilities. OverFast caches its pages for up to a day and the sync runs every 3 hours, so an override gains about a day at most, unless Blizzard updates its own site late (not measured).
- **The CSV files:** an admin could be faster here, but the file affects every OverFast user, so the fix belongs there.
- **An admin's typing** is the likeliest source of a mistake, and an override makes that mistake permanent.

Overrides also cause problems of their own. Each was reproduced with the real sync and editor code on an in-memory database:

1. An override hides later upstream changes, and nothing reports the difference.
2. "Use synced" removes the lock but leaves the typed value, for weeks in the case of abilities and perks.
3. Saving an ability without changing it locks its description if the text has a line break.
4. Handing back a mistaken role edit leaves the wrong role in the hero's history, so games from those days count toward it.

## If upstream is wrong

1. Report it to OverFast, or open a pull request for its CSV files.
2. If it can't wait, add an exception in the sync code with a comment that says why. `SKIP_MODES` in `src/data/ow/overfast/catalog-maps.ts` is the existing example. Unlike an override, it is visible, reviewed and in Git.

## What an admin can edit afterwards

| Table | Editable | Read-only |
|---|---|---|
| Heroes | short name, nicknames, art key | name, role, sub-role |
| Maps | short name, nicknames, art key, parts | name, main mode |
| Modes | art key | name, retired |
| Abilities | slot, dates | name, description, icon |
| Perks | dates | name, tier, description, icon |
| Stadium powers | dates | name, description, icon |
| Ranks | name | image |
| Rank divisions | nothing | image |
| Seasons | name; start date if the season has no "Season N" patch | start date if it has one: edit the patch's date |

Queue formats, situations, role and sub-role names, hero groups, map groups and patches don't change.

An admin can still add a hero, map, mode, ability or perk before OverFast lists it. Once OverFast lists the same name, its values replace the typed ones. Until then a typing mistake in a read-only field can't be corrected in the editor.

## Steps

One commit each, in this order.

### 1. Make patch edits and deletions stick
A separate bug, needed whatever happens to overrides. A deleted patch comes back at the next sync while it is still in this month's or last month's notes, and a patch whose date is changed is added a second time.

- Migration 0097, additive:
  - `ow_game_patches.from_notes`: 1 once the sync has seen the patch in Blizzard's notes. From then on, changing the release date leaves `version` (the date in the notes) alone, so the sync still recognises the patch.
  - `ow_ignored_patches (version, ignored_by, ignored_at)`: patches from the notes that an admin deleted. The sync skips them. Adding that patch again by hand removes the row.
- An admin can still add a patch ahead of its release and move its date; the sync matches it once its notes appear.

### 2. Look at the overrides in prod
Step 3 discards them, so read them first:

    SELECT table_name, field, row_id, edited_at FROM ow_fact_edits ORDER BY table_name, field;

- For each one, compare the value with OverFast's. If OverFast's is wrong, follow "If upstream is wrong" above before step 3.
- For any `role_id` or `subrole_id` row, also check the hero's `entity_group_members` rows. If the override was a mistake, its period has to be corrected by hand: the sync would only end it, not remove it.

### 3. Make upstream fields read-only and discard the overrides
- `src/data/ow/fact-tables.js`: the read-only columns in the table above become `ro`. Season start depends on the row, so a column can have an `editable(row)` function.
- `src/data/fact-editor.js`: stop recording overrides, including for an ability or perk added by hand. Compare dates to the minute, because the form has no seconds: today, saving a page unchanged cuts the seconds off an ability's dates.
- `src/pages/facts.js`: remove the "by hand" tags, the "use synced" boxes, the "Edited by hand" column and the text about them. Update the introductions in `fact-tables.js` too.
- Migration 0098:
  - delete the `ow_kit_sync` rows of heroes with an overridden ability, perk or Stadium power, so their pages are read again;
  - set the start of each season in the newest era that has a "Season N" patch;
  - delete every row of `ow_fact_edits`.
- OverFast's values return at different times: heroes, maps and modes within 3 hours, abilities and perks within a day, and a rank image when a player with that rank is next refreshed.
- Tests: rewrite the ones in `test/app.test.js` and `test/ow-catalog.test.js` that override a field, so they expect the posted value to be ignored.

### 4. Remove the unused code
- Delete `src/data/hand-edits.ts` and `setSubroleStmts` in `role-groups.js`.
- `hero-kits.ts`, `rank-records.ts` and `patches.ts` write the new value directly, without `keepEdited`.
- `catalog-run.ts`, `catalog-heroes.ts` and `sync-catalog.ts`: remove `handEdits`.
- Correct the comments that mention hand edits.

### 5. Drop the table
- Migration 0099: `DROP TABLE ow_fact_edits`. Remove `OwFactEditRow` from `rows.d.ts` and the entries in `dbml-meta.json`, then run `npm run diagrams`.
- This has to be deployed after step 4 is live. A deploy runs migrations before it replaces the Worker, and the Worker from before step 4 still reads the table.

## For a second game

The same rule applies: a field is either written by a sync or edited by an admin, never both.
