# Evaluation and decision: ow_game_formats and ow_map_parts (2026-12-24)
Written as an evaluation, then built the same day as migration 0081 at Hayden's request (steps A and B together, formats too). Prompted by Hayden: Escort and Hybrid maps have sections (1st, 2nd, 3rd) as well as attack/defense, and "OT" only means heroes were swapped in round clutch time, not overtime of the match.

## What exists today
- `ow_map_parts` holds every sub-division of a map in one list per map (ow2.js `parts`):
  - Control: three named sub-maps per map (Busan: Downtown, Sanctuary, MEKA Base).
  - Escort and Hybrid: `Attack`, `Defense`, `OT`, copied onto every map of the mode.
  - Stadium: `R1` to `R7` on every map.
- A hero pick links to parts through `ow_pick_parts`. A cue scopes to one part through `item_scope` slot `part` (0078). Goal credit splits by parts played.
- `ow_game_formats` has three rows: `5v5_role`, `6v6_open`, `6v6_role`. Queue type is already in there, so it is not a gap.

## Parts: what is wrong
1. **Four different things share one list.** A stage of a map (Control sub-map), a side (Attack/Defense), a round (Stadium) and a situation (OT). Code decides which to show by checking the mode (the quick log offers rounds only for Stadium).
2. **Sides are copied per map.** Every Escort and Hybrid map has its own Attack, Defense and OT rows although a side is not a place on a map. A cue for "when defending" cannot span maps without a group.
3. **OT is not a place.** It marks "I swapped heroes in clutch time on this round". As a part it reads like a map segment, and it takes the slot where the real segments (sections) should be.
4. **Escort and Hybrid sections are missing.** Nothing says "second section", so a cue cannot be scoped to it and the goal-credit split cannot use it.

## What 0081 does (recommendation as built)
**Step A, additive: sections.** Add a `kind` column to `ow_map_parts` (`stage` for Control sub-maps and the new Escort/Hybrid sections, `round` for Stadium), and add rows "1st", "2nd", "3rd" to every Escort and Hybrid map (the 0073 entity triggers make them entities for free). Hayden says three sections on both modes (Hybrid's first being the capture point); check each map before seeding, since the 2026 map reworks (Busan, Paraiso, Eichenwalde) may have changed layouts. No data moves, no rebuild.

**Step B, data move: sides and OT out of map parts.** Create a game-wide lookup of three rows, `attack`, `defense`, `overtime` (the situation a hero was played in), linked from picks the way `ow_pick_parts` is, and registered as entities (kinds `side` and `moment`) with a game slot for cue scope. Then:
- convert each existing `ow_pick_parts` link to an Attack/Defense/OT part into the matching new link;
- convert cue scopes (`item_scope` slot `part`, kind `part`) the same way;
- only after both counts match, delete the old per-map Attack/Defense/OT part rows and their entities.

Risks: step B touches played history and cue scopes, so it needs the Time Travel bookmark, a local workerd run, and a before/after count of picks and scopes per part (no data loss). It also changes the quick log and cue picker, which is why it is separate from the data work. Which modes have sides stays in the game module (Escort and Hybrid only).

Rejected: keep OT as a part and just add sections. Cheaper, but a hero played "1st + Attack + OT" then needs three part links of three kinds with no way to tell them apart in queries.

## Formats: small cleanup, low priority
- Each row mixes team size and queue type in its slug, and code reads the slug: `summary.js` filters with `slug LIKE '5v5%'`, and the badge parses the name.
- Add `team_size` (integer) and `queue` (`role` or `open`) to `ow_game_formats`, backfill the three rows, and filter on them. These are OW-table columns, so the stop rule does not apply.
- Formats come and go (Season 6 runs a four-week 6v6 role queue test in competitive). No change needed: a match stores the format it was played in, so history survives a format being retired.
- Not recommended: a validity range per format, or splitting into two tables. Three rows do not justify it.

## Seasons note (built in 0080)
OverFast's player summary reports `competitive.pc.season = 26` while Blizzard calls the current one Season 6. The old count continued under the new name, probably offset by 20. Unverified for earlier seasons, so it is not stored; rank snapshots are not joined to seasons yet.

## Decisions and side effects of the build
- Every Escort and Hybrid map (17) has three sections (confirmed by Hayden), added as parts `1st`, `2nd`, `3rd` (kind `stage`). Stadium rounds are kind `round`.
- Attack, Defense and OT are now three game-wide `ow_situations` rows. The old per-map rows were deleted only after every pick link and cue scope was repointed and the counts matched (the migration aborts otherwise).
- The app still offers them per map: `loadRef` lists the situations after each map's own parts for the modes in `ow2.situations.modes`, so the quick log and cue form look the same apart from the three extra chips. A cue still needs a map picked to name a part; a cue for "Defense" on any map is a later UI change the data model now allows.
- **Goal credit changed on purpose.** It used to split a game over every logged part, so "ATT, DEF, OT" meant three equal thirds. It now splits over combinations of stages and sides, and ignores OT (a swap marks a hero but is not a stretch of the game). Games logged with OT will credit a little differently.
- Formats: `team_size` and `queue` columns, backfilled; the format filter reads `team_size`.
