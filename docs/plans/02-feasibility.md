# OW Tracker → Habit & Coaching Platform: Feasibility

> Snapshot of the living doc at https://claude.ai/artifact/9FiNAQSc1wXzD3Gc7H8aEn (updated 2026-12-05). Some names here predate the Overlearn brand; "goals" and "cues" are the current terms. Diagrams, charts and screenshots stay in the live doc.

Dec 3, 2026 · Hayden

**Verdict:** worth scaling as a coach–student habit tool, not as another coaching marketplace or stat tracker. (1) The gap is real but paying demand is unproven. (2) The parts are well supported: specific goal-directed practice and self-monitoring of behavior both have meta-analytic backing, though no study tests this exact format in esports. (3) Aim training fits as a second item type with score ladders. (4) Linking works officially for Riot games and Steam/FACEIT. Overwatch has no official rank API, so OW rank must be scraped or self-reported. Reviewed against the [tracker's development plan](https://claude.ai/artifact/FB8WPC8tfYebhiEMGtPQkD).

**Since this review (5 Dec 2026).** The verdict held. The product is now Overlearn ("Practice past correct."), with a repo, staging and prod sites, and a working single-owner app holding the old /ow data. The [data plan](https://claude.ai/artifact/3gn7TLGHrHKsNqXh7K8Se3) and [infrastructure plan](https://claude.ai/artifact/YVx1uNU9xmxQNGCkDL9SsV) are now the reference for schema and hosting, and the [business model](https://claude.ai/artifact/K1CFVVkq4RXimeehLTUd81) for pricing. Decisions that changed the proposals in section 5:

- Cue grades are Missed, Late, Applied, Automatic and Didn't come up. A cue counts as learned after 3 Automatic grades on separate days.
- Each reviewed game adds exactly one lesson: a new cue, a sharpened cue, or a goal when the only trigger is the hero played. The only free text is a note per goal.
- A hero stint logs the map parts it covered (sides, Control sub-maps, Stadium rounds) through a link table. Allies and enemies are not tagged by part.
- Cues are never promoted to goals: their conditions (map, ally, enemy) are outside the player's control. Several cues may share one scope.
- Check-ins are their own table, not columns on a match context row.
- One game-generic schema: each game's heroes, maps, modes and parts are lookup rows. No second game is added until the business model's triggers are met.
- Coaches pay per coach in tiers; students and solo players are free.

## 1. Is there a need?

There is a real gap but no proven paying demand: every existing tool tracks outcomes (rank, K/D, win rate), and none tracks whether a player executed a specific habit. Coaching marketplaces that sold sessions have struggled on unit economics.

| Category | Examples | What it measures | Gap vs. your tracker |
| --- | --- | --- | --- |
| Stat trackers | [Tracker.gg, OP.GG, Counterwatch](https://wecoach.gg/blog/article/the-best-overwatch-2-trackers-in-2026); Overbuff sunset after OW2 | Outcomes scraped from public career profiles | No process goals, no notes, no review loop |
| Coaching marketplaces | [Metafy](https://thebusinessofesports.com/2022/09/23/metafy-cuts-almost-a-quarter-of-its-staff) (cut ~23% of staff in 2022 after a $25M Series A), [ProGuides](https://esportsadvocate.net/2024/04/sources-proguides-will-shut-down-at-the-end-of-may/) (shut down May 2024 under Aim Lab's parent) | Sessions booked | Coaching ends when the session ends; no shared record of what the student practiced |
| AI / VOD coaches | Omnic.ai, Overwolf overlays | Automated replay or stat feedback | Tells you what went wrong, not whether you fixed it next game |

The defensible wedge is the coach–student loop you already run by sending your coach the /ow link: the coach assigns a practice item, the student logs correct/total per game, both see adherence. That sells to coaches (a tool they use every week) rather than competing as another marketplace.

Open question: no survey data on how many players would self-log after each game. A small test (10–20 players from one coach's roster for four weeks, measuring logging retention) is the cheapest way to answer it.

## 2. Is there science behind the format?

Yes for the parts, not yet for the whole: each mechanic in the tracker maps to a well-studied effect, but no study tests this combination in esports. The strongest support is for self-monitoring and goal-specific practice.

| Tracker mechanic | Evidence | What it implies for the platform |
| --- | --- | --- |
| One focus per match, with success/failure definitions | Deliberate practice explained 26% of performance variance in games, more than in music (21%) or sports (18%) ([Macnamara 2014](https://pubmed.ncbi.nlm.nih.gov/24986855/)). A reanalysis keeping only truly goal-directed practice raised the overall figure from 14% to 29% ([Ericsson & Harwell 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6824411)). | Practice helps, but only when the goal is specific. Keep the one-focus rule and require a success definition on shared habits. |
| Counting correct/total each game | 138 studies, 19,951 people: prompted monitoring improves goal attainment, and more frequent monitoring helps more ([Harkin 2016](https://www.apa.org/news/press/releases/2015/10/progress-goals)). Monitoring *behavior* changed behavior; monitoring *outcomes* changed outcomes, not behavior. | Track habit execution, not just rank. This is the core argument against stat-only trackers. |
| Public /ow page, sending it to a coach | The same meta-analysis found recording progress or reporting it publicly had an even larger effect. | Coach and friend visibility is a feature backed by evidence, not just a social extra. |
| Coach-chosen items | In 178 tournament chess players over one year, structured practice predicted Elo gain, and individually tailored practice had more than 3× the effect ([Psych. Reports 2021 chess study](https://link.springer.com/article/10.1007/s12144-021-02326-x)). | Coaches assigning items per player is worth more than a library of generic habits. |
| Goal reached over separate play days | Habits took an average of 66 days to become automatic; missing one opportunity didn't matter, but very inconsistent people never formed the habit ([Lally 2010, UCL](https://www.ucl.ac.uk/news/2009/aug/how-long-does-it-take-form-habit)). | The 2-playday completion rule is optimistic. Show items as "learning" for weeks and use the spaced reviews to check retention. |
| Spaced review of lessons (Phase 2 cards) | Spacing beats massed practice for retention, but most of that evidence is from verbal and factual learning, not in-game decisions (not re-verified for this doc). | Plausible for map and matchup lessons; measure it rather than assume it. |

Two caveats for any public claims. First, a habit's link to win rate is confounded (good days raise both), so the Phase 3 "focus vs result" view should be labeled as a correlation. Second, aim-trainer research mostly measures reliability within the trainer; a 2023 Aim Lab study found experience mattered but attention cues did not, and did not test transfer to games ([Lamers James & O'Connor 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10368276)).

## 3. Integrating aim training and other improvement

Generalize the practice item into a few types that share the same goal, schedule and completion logic; only the input differs. Aim training fits best as a score ladder, because the community already climbs [Voltaic benchmarks](https://blog.voltaic.gg/announcing-the-voltaic-season-5-aiming-benchmarks-beta-for-kovaaks/) (tiered score thresholds on fixed KovaaK's and Aimlabs scenarios).

| Item type | Logged as | Data source | Effort to build |
| --- | --- | --- | --- |
| In-game habit (today) | correct / total per match | Manual, during the game | Done |
| Aim drill | best and average score per scenario, mapped to a benchmark tier | KovaaK's writes run stats to a local folder; Voltaic's [Progress-Sheet-Updater](https://github.com/VoltaicHQ/Progress-Sheet-Updater) watches it and syncs to a sheet. Same pattern: a small desktop uploader POSTs new runs to /ow. Aimlabs: no public API found, so manual or screenshot entry. | Medium (needs a local agent) |
| VOD review | replay code + timestamped notes that become cards | Manual; OW replay codes already planned in Phase 4 | Low |
| Workshop / custom drill | code + reps or score | Manual | Low |
| Mental / routine | yes/no per session (warm-up done, stop after N losses) | Manual; Phase 4 mental rating | Low |

Implementation notes:

- Schema: add a kind column to practice_items and a nullable score column alongside focus_correct/focus_total; the scheduler and the goal % logic stay shared.
- Keep aim drills off matches: they belong to a session or play day, not a game, so log them in their own table keyed by date.
- Don't promise transfer. Aim-trainer scores are reliable within the trainer, but no study we found shows they raise in-game results. Show the aim ladder next to in-game accuracy items so each user can see if their own scores track.

## 4. Linking accounts and showing peak ranks

Possible for some games, but not cleanly for Overwatch: Blizzard has no official Overwatch API or OAuth scope for rank, so OW rank means scraping public career profiles. And no game exposes "peak rank" directly, so the site must store snapshots and keep the maximum itself.

| Game | Prove account ownership | Get current rank | Terms that matter |
| --- | --- | --- | --- |
| Overwatch 2 | Battle.net OAuth (openid) returns account id and BattleTag; scopes exist only for WoW, SC2, D3 ([scope list](https://apis.io/scopes/battle-net/battle-net-scopes/)) | No official API. [OverFast](https://www.github.com/TeKrop/overfast-api) (MIT) scrapes public career pages, cached 1 h; fails if the profile is private | Developers asked Blizzard in Aug 2026 for a rank OAuth scope ([thread](https://us.forums.blizzard.com/en/blizzard/t/request-for-an-oauth-linked-overwatch-competitive-rank-verif/59003)) and for scraping permission ([thread](https://us.forums.blizzard.com/en/blizzard/t/permission-for-automated-overwatch-career-profile-access/59085)); no staff answer seen |
| League of Legends | Riot Sign On, production key only | Official ranked endpoints; production key 500 req/10 s ([docs](https://developer.riotgames.com/docs/lol)) | No MMR or ELO calculators or alternative skill ranks |
| Valorant | Riot Sign On; personal keys not supported, production approval needs a working prototype ([docs](https://developer.riotgames.com/docs/valorant)) | Only act leaderboards and match history; no per-player rank endpoint | Opt-in required; no opponent scouting; [policy](https://support-developer.riotgames.com/hc/en-us/articles/22698769097107-VALORANT) bans MMR/ELO calculators |
| CS2 | Steam OpenID | Premier rating not in the Steam Web API ([forum](https://steamcommunity.com/app/730/discussions/0/4355621251091331466)); [FACEIT Data API](https://docs.faceit.com/docs/data-api/) gives FACEIT ELO and level by API key; [Leetify API](https://leetify.com/blog/leetify-api-developer-guidelines) public | Leetify: attribution required, no rescaling, cache at most 8 h |
| Marvel Rivals | None official | Only unofficial services ([example](https://github.com/externref/marvelrivalsapi)) | Unclear; treat like OW |

Recommended design:

1. Verify identity with OAuth where it exists (Battle.net, Riot, Steam), so a linked account can't be someone else's.
2. Store rank snapshots in a rank_snapshots table (account, role, tier, division, source, seen_at); peak = max per season. Each new snapshot only adds.
3. Label the source on the profile: verified (official API), public profile (scraped), or self-reported. For OW, start with self-reported rank plus a screenshot a coach can confirm, and add OverFast as an optional refresh.
4. Don't compute your own skill rating from rank data; Riot bans it outright, and it invites the same risk elsewhere. Habit adherence scores are fine because they are not a skill rank.

## 5. Fitting OnceToldTale's coaching into the product

Tale's method already has the right structure: each VOD writeup ends in measurable "close conditions" for the next review. Those conditions are almost exactly the tracker's goals. The product's job is to carry a writeup into the student's game log and tell both sides when the student is ready to come back. Sources: [a student writeup](https://publish.obsidian.md/oncetoldtale/Student+Notes/11-November-2026/11.30.2026+Week/Brownie+-+Kiriko+-+Neon+Junction+-+Platinum) and the [tracker template sheet](https://docs.google.com/spreadsheets/d/1fD90R4cnAldQ8lsmtmU8XrhJIYk5E-265txg71VY3Pk/edit?gid=122862562#gid=122862562) (v2.00 alpha), both read only.

What the pedagogy is:

- **Triage.** The summary has 2 primary issues with next steps, 7 secondary issues, and 3 close conditions. Detailed notes follow as themed sections (P1–P8), each a screenshot plus an explanation, grouped by issue, not by timestamp.
- **Measure intention, not outcome.** A close condition has a success definition (Kitsune Rush catches 2+ enemies or an immobile tank), a target (80%), and sometimes "I mostly just want an upward trend". The student can ask to swap a condition. Some are yes/no with proof (text chat off).
- **Teach note-taking.** Each game in the v2.00 sheet gets one note answering "How will you play this MAP & MATCHUP differently next time?" (no complaining, 2 sentences max), plus one practice item with correct/total. An earlier version's example tab graded notes as excellent, OK, or unacceptable. Good notes are specific (hero, matchup, map, point). Bad ones blame teammates, smurfs, ping or balance. Logging off when tilted is praised.
- **Private by default.** Students screenshot the Summary tab for Tale rather than sharing the sheet. v2.00 also drops win/loss from logging and from the Summary, so nothing in the sheet rewards outcomes.

How each piece becomes a product object:

| In Tale's process | In the product | Notes |
| --- | --- | --- |
| Primary issues and close conditions | Assigned goals: success/failure definition, goal %, min attempts | v2.00's Practice Items tab already has these fields (what is counted, success, failure, direction, goal %), and one item per game matches your one-focus rule. |
| "Upward trend is fine" | A trend completion mode: the rolling rate rises over N games, beside the existing goal-% mode | One extra column on practice_items. |
| Yes/no conditions with proof | Checklist item with an image upload | Needs file storage (Cloudflare R2). |
| Secondary issues | Cues (Phase 2 cards), tagged by hero and map, shown before the next relevant game | No counting needed; graded applied/missed. |
| Themed notes P1–Pn with screenshots | Review findings attached to a VOD, each linked to a card or item | The writeup becomes the deliverable page the student keeps. |
| Per-game "play differently" note on map and matchup | A draft cue: the logged map, hero and enemy fill the if; the note becomes the then | The v2.00 prompt is already cue-shaped. A question queue for the coach could still be a paid-tier extra. |
| Notes rubric | Hints on the note field: ask for map, point and matchup; flag blame words (teammate, smurf, ping) | Cheap to build, and it repeats Tale's own feedback. |
| Screenshot the Summary tab | A share link scoped to the student's coach | The student controls who sees it. |

### Goals and cues

A VOD review assigns two kinds of checks, and the app keeps them separate because they come up at different rates and are measured differently.

|  | Goal | Cue |
| --- | --- | --- |
| What it is | A process goal: how you execute, not stats or wins | An if-then plan (implementation intention): if situation X, then do Y |
| Comes up | Every game, many times | Rarely, only in a specific map, matchup or hero context |
| Measured as | A rate (correct/total) over many attempts | One grade per time it appears: missed, late, applied, automatic, or didn't come up |
| Active at once | One per hero played in a game | Many, each hidden until its context appears |
| Scheduling | Goal % over play days, or trend mode | Spaced review, Anki style |
| From Tale's writeups | Close conditions | Secondary issues and themed notes |
| Was called | Practice item (macro check) | Card (micro check) |

Rules that follow:

- Write every cue in if-then form, such as "If I'm Cassidy vs Tracer on Lijiang, then hold flash for her recall." The *if* is its hero/map/matchup tags, which decide when it surfaces. The *then* is what gets graded. A vague note can't be written this way, which enforces the "be specific" rule in Tale's notes rubric.
- Store each cue's source (coach, self, old-notes import), so the pilot can check whether coach-assigned cues stick better than self-written ones.
- Both have research behind them: process goals in sport psychology, and implementation intentions, where a large meta-analysis (Gollwitzer & Sheeran 2006) found a medium-to-large effect on follow-through. That figure is from memory and not re-verified for this doc.

### Scopes: heroes, roles and custom groups

Today's scopes, from the personal tracker: goals are all-heroes, role or hero; cues are hero, hero + map, or hero + enemy hero. Custom groups like "hitscan", "shield tanks" or "speed supports" fit if a role becomes just one kind of hero group.

- **hero_groups** (id, name, owner_id, kind): kind is system (Tank, Damage, Support, seeded), curated (hitscan, shield tanks, maintained by you), or custom (made by a coach or player). **hero_group_members** (group_id, hero_id).
- **Goal scope** becomes one of: all heroes, one hero, or one group. That replaces the separate hero and role columns.
- **Cue scope** has five optional slots: *me* (hero or group), *map*, *part* (a side, sub-map or round; only with a map), *ally* (hero or group), *enemy* (hero or group). "If I'm hitscan vs a shield tank on Control" fills three. The ally slot covers synergy cues in solo queue: "If I'm Vendetta with a Zarya, then ping I'm Going In so she can bubble me before the dive." The log form has a "played with" field next to "played against"; solo players enter only the allies their cues care about, not all four. A lesson whose only slot is *me* is saved as a goal, not a cue, because nothing in the game triggers it.
- **Matching:** a cue shows for a hero row when every filled slot matches. The enemy slot matches if any logged enemy is in the group, so it needs the enemy field from Phase 2. Show the most specific cues first and cap the list (5, say) so the pre-game screen stays short.
- **Coach groups** ship with a curriculum, so a coach's "dive threats" group means the same thing to every student.
- **Reworks:** membership changes with patches (a tank losing its shield). Store valid_from on members so old games keep the grouping they had when played.

### Where the app improves on the sheet

**Win/loss: optional and hidden by default.** Dropping it from v2.00 split the community: some players need it for motivation, while Tale didn't want one Tuesday loss to feel like a 5-game losing streak after 4 losses closed out Monday.

- matches.result stays nullable. A per-user setting "Track results" shows the W/L/D toggle on the log form; it is off unless the player turns it on.
- Results never appear in game lists or as streak strips. They only show as aggregates with the game count beside them (already the Phase 3 rule), and on a match's own page.
- A coach sees results only if the student shares them.

**Several heroes per match.** Players swap between attack and defense on payload maps, and high-ranked tanks swap often. The sheet allows one hero per row.

- Pull Phase 4's match_heroes forward: one row per hero stint (match_id, hero_id, goal_id, ordinal), plus match_hero_parts (match_hero_id, part_id): a stint can cover any set of attack, defense and OT (or sub-maps on Control, rounds on Stadium), all on by default. Two stints can share a part when you swapped mid-attack. Allies and enemies sit in match_others and are not tagged by part. The first stint is the main hero, so existing stats keep working.
- Cues surface for every hero you log, plus the map and enemy heroes. The "if" can be the exact context: "If Tracer on Hollywood attack…".
- One goal per hero stint, not per game. Each match_heroes row carries its own goal_id, and its counts go in goal_results (correct, total, note). Log a hero twice to give attack and defense different goals. You're only on one hero at a time, so you still have one thing to think about at a time. On the form, "+ Swapped hero" adds a row with hero, parts and the hero's current goal; counts are filled in later during the self VOD review. Scheduling and completion sum attempts across rows, so a goal used on both sides still counts once per play day. The player-zero import moved each old match's focus into its first match_heroes row.
- Per-hero stats count a game for each hero played in it, so totals by hero can exceed total games. Label that on the page.

### Mental state: a check-in, not a slider

The research describes no stages of performance anxiety and no single "mental" scale, so the log uses two dimensions and learns each player's own best zone. Being sketched now; open to change after use.

- **Check-in:** one tap on a 5×5 grid, unpleasant ↔ pleasant across and calm ↔ wired up and down, for how you feel right now, logged post-game in the same pass as everything else. Recalling pre-game mood after the result would let the outcome color the answer (retrospective recall is a stated limitation of IZOF studies too), so the app asks about the present instead. Within a session (next game logged within a 30-minute carry-over window, to tune per player), that check-in is also used as the next game's pre-game state; the first game of a session simply has none unless the player taps an optional session-start check-in. Adapted from the 9×9 Affect Grid, a single-item measure of pleasure and arousal that a 284-person study found "moderately valid" but not specific to particular emotions ([Killgore 1998](https://experts.arizona.edu/en/publications/the-affect-grid-a-moderately-valid-nonspecific-measure-of-pleasur/)).
- **Tilt as a spike:** no separate tilt scale. A game is a tilt game when the check-in drops 2+ steps toward unpleasant from the previous one while activation holds or rises. Three responses: (1) one prompt, "What pushed it?" (in my control, partly, not in my control); (2) the game is flagged as a tilt game silently, visible only in review and stats; (3) once the game is saved, the confirmation shows the player's goal rate for games that started from the state they just reported, against their average and with the game count, suggesting a break when it is 10+ points below. Stats are never shown before or beside a check-in, so they can't sway how the player reports their mood; the next log screen shows only the carried-over state. Basis: there is no gold-standard tilt measure; competitive motivation, anger and hours played raised tilt, while experience and adaptive emotion regulation lowered it ([Cregan et al. 2024](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2024.1385242/full)), and telling controllable from uncontrollable causes helped poker players ([Palomäki, via PokerNews](https://www.pokernews.com/news/2013/12/jussi-palomaki-tilt-study-17032.htm)).

  **Carry-over window:** emotion length varies widely. Across 27 emotions, irritation was among the short-lived ones and shame averaged about half an hour, while sadness averaged 120 hours; event importance and rumination explained half the variation ([BPS on Verduyn & Lavrijsen 2014](https://www.bps.org.uk/research-digest/why-sadness-lasts-longer-other-emotions)). Anger outlasted fear, shame and disgust in a 408-student study, where reappraisal and rumination shortened and lengthened episodes ([Brans & Verduyn 2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC3966809)). So: default 30 minutes, then learn each player's own recovery time from how many check-ins it takes to return to their baseline.
- **Personal zone:** with enough games, show goal success rate per grid cell, per Hanin's individual zones of optimal functioning, where the best state differs by person ([Yao & Li 2022](https://www.frontiersin.org/articles/10.3389/fpsyg.2022.764147/full)). Suggest a break when check-ins fall outside it.
- **Schema****, as built:** a checkins table, one row per check-in: phase (coming_in or now), valence and arousal (−2 to 2), in_control (yes, partly, no) and tilt_flag, linked to the match when there is one. It replaces Phase 4's 1–5 mental rating.

Async "return for review" timing:

1. The writeup is published and its close conditions become the student's active goals and cues.
2. The student plays and logs each game against one condition. The app counts attempts the way it does now.
3. A condition is met when it hits its goal over min attempts on 2+ play days, or when trend mode shows a rise.
4. When every condition is met, the student gets "Ready for your next VOD", and the coach's queue moves them to the top.
5. If 14 days or 20 games pass without that, prompt a check-in anyway, so a stuck student gets help instead of stalling. Both numbers are guesses to tune in the pilot.

Tiers: free for students to log and share with one coach. Paid by the coach for the curriculum builder, the readiness queue, and several students; optionally paid by the student for async question answers. A flat subscription avoids the commission model that hurt Metafy.

Pilot pitch to Tale, in short:

- **For him:** close conditions he already writes get tracked automatically, and a queue shows which students are ready, so he stops chasing screenshots.
- **Low switching cost:** his writeups are published markdown with Obsidian callouts (danger = primary, warning = secondary, tip = close conditions). An importer can turn one into items and cards, so he keeps writing in Obsidian.
- **The ask:** 3–5 paid students for 4 weeks, free.
- **What we measure:** share of games logged, close conditions met, days between VODs, and his minutes per review compared with now.

## Suggested platform shape and next steps

Scale in the order the evidence supports: coach-student loop first, sharing second, account linking last.

1. Multi-user. Add users and a user_id on every /ow table; the current single-admin session becomes per-user auth. On D1, that is one migration plus a scoping helper in each query.
2. Coach role. A coach can assign practice items to a student and view their item pages. Sharing a habit means copying a practice item template (title, success/failure definitions, goal %), never sharing someone's data.
3. Pilot. One coach and 10–20 students for four weeks. Measure logging retention (games logged per play day) and item completion. This answers question 1 more cheaply than any market report.
4. Item types (section 3), starting with aim drills entered by hand, then the local uploader if the pilot asks for it.
5. Linked accounts with rank snapshots (section 4), Riot and Steam first, since they have official routes; OW stays self-reported until Blizzard answers or the scraping risk is accepted.

Note for later: a shared cue library. Players with deep knowledge publish cues others can adopt, such as Cassidy roll techs found by a member of Tale's community. Adopting copies the cue into your own schedule with its author and source kept, so adoption counts and "applied" rates can credit and reward the author.

Long term, if the pilot works: coordinated play. Tale evaluates five layers (player micro, player macro, team micro, team macro, comms), which a one-row-per-game sheet can't hold. In the app this is a level field on goals and cues, plus a team that owns shared goals. Each teammate logs the same scrim from their own view, and where their counts disagree, that's what to discuss in the team review.

Comp types for team evaluation, built on hero groups:

- **Define a comp by rules, not hero lists.** comp_types (id, name, owner_id) plus comp_slots (comp_type_id, group_id, min_count). For example, dive = at least 1 dive tank + 1 dive damage + 1 mobile support. Five-hero lineups have too many combinations to list by hand.
- **Classify each lineup.** Logged ally and enemy heroes per phase (attack, defense, round) are checked against every comp type. A lineup can match several types or none ("mixed"). Compute it in a view; the valid_from dates on group members keep old games classified as they were.
- **Use comps in scopes.** The cue enemy slot and team goals accept a comp type: "If we're brawl vs dive, then…". Team stats are cut by our comp × their comp.
- **Logging cost:** this needs all 10 heroes per phase. Fine for scrims with one team logger; too much for solo queue, so keep it team-only.

What would make this a no: if pilot players stop logging within two weeks, the format only works for unusually motivated players like you, and the platform should stay a personal tool you share with your coach.

## Sources

- [Macnamara et al. 2014, deliberate practice meta-analysis](https://pubmed.ncbi.nlm.nih.gov/24986855/)
- [Ericsson & Harwell 2019, reanalysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC6824411)
- [Chess practice and Elo study, 2021](https://link.springer.com/article/10.1007/s12144-021-02326-x)
- [Harkin et al. 2016, monitoring goal progress (APA summary)](https://www.apa.org/news/press/releases/2015/10/progress-goals)
- [Lally et al. 2010, habit formation (UCL summary)](https://www.ucl.ac.uk/news/2009/aug/how-long-does-it-take-form-habit)
- [Lamers James & O'Connor 2023, Aim Lab study](https://pmc.ncbi.nlm.nih.gov/articles/PMC10368276)
- [Voltaic benchmarks](https://blog.voltaic.gg/announcing-the-voltaic-season-5-aiming-benchmarks-beta-for-kovaaks/) and [Progress-Sheet-Updater](https://github.com/VoltaicHQ/Progress-Sheet-Updater)
- [Metafy layoffs, 2022](https://thebusinessofesports.com/2022/09/23/metafy-cuts-almost-a-quarter-of-its-staff) and [ProGuides shutdown, 2024](https://esportsadvocate.net/2024/04/sources-proguides-will-shut-down-at-the-end-of-may/)
- [Best Overwatch 2 trackers in 2026 (WeCoach)](https://wecoach.gg/blog/article/the-best-overwatch-2-trackers-in-2026)
- Blizzard forum: [rank OAuth request](https://us.forums.blizzard.com/en/blizzard/t/request-for-an-oauth-linked-overwatch-competitive-rank-verif/59003), [career profile scraping permission](https://us.forums.blizzard.com/en/blizzard/t/permission-for-automated-overwatch-career-profile-access/59085)
- [OverFast API](https://www.github.com/TeKrop/overfast-api)
- [Battle.net OAuth scopes](https://apis.io/scopes/battle-net/battle-net-scopes/)
- Riot: [Valorant docs](https://developer.riotgames.com/docs/valorant), [Valorant policy](https://support-developer.riotgames.com/hc/en-us/articles/22698769097107-VALORANT), [LoL docs](https://developer.riotgames.com/docs/lol)
- [FACEIT Data API](https://docs.faceit.com/docs/data-api/), [Leetify API guidelines](https://leetify.com/blog/leetify-api-developer-guidelines), [Steam forum on Premier rating](https://steamcommunity.com/app/730/discussions/0/4355621251091331466)
- [Unofficial Marvel Rivals API wrapper](https://github.com/externref/marvelrivalsapi)
