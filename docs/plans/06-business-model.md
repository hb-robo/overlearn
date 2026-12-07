# Overlearn business model

> Snapshot of the living doc at https://claude.ai/artifact/K1CFVVkq4RXimeehLTUd81 (updated 2026-12-06). Diagrams, charts and screenshots stay in the live doc.

Dec 4, 2026 · Hayden

Overlearn can earn about $790 a month by the end of 2029 with 100 paying coaches across four hero-based games. Coaches pay a flat monthly fee in tiers by student count, and students and solo players use it free. Players can give through a $15 supporter year or a Ko-fi tip, and that covers about the hosting bill. Costs stay near $5 to $20 a month, so the tool covers its own costs from the first paying coach. It never needs growth to survive, and that is what keeps it healthy over time.

Every figure here is an estimate. The pilot with OnceToldTale is the first real data.

## Pricing

Coaches pay. Students and solo players never have to. Every paid plan is also sold yearly at 10 months' price, because the fixed fee on each charge takes a big share of small monthly charges.

| Plan | Who | Price | Limit |
| --- | --- | --- | --- |
| Solo | Any player | Free | Own practice, plus 1 student |
| Coach | Coach | $5 a month | Up to 5 students |
| Studio | Coach | $12 a month | Up to 20 students |
| Academy | Coach group | $25 a month | Up to 60 students, several coaches |
| Supporter | Any player | $15 a year | Small extras only, like themes |
| Ko-fi tip | Anyone | Any amount | Unlocks nothing |

- **Decided:** coaches pay per coach, in tiers that grow with the student list, and kept cheap. The supporter year is $15 with small perks, in the Anki spirit where people give because it helped. Tips go through Ko-fi. Payments go through Stripe Managed Payments, with the business based in the US.
- **Not decided:** the tier prices and limits above, to be set later.
- **Academy needs a coach-group feature** (several coaches under one account) before it can be sold.
- **Payments:** Decided: Stripe Managed Payments (about 6.4% + 30¢ a charge). It acts as the seller of record and handles EU and UK VAT. Paddle and Lemon Squeezy charge 5% + 50¢. Plain Stripe is cheaper, but you register for and file VAT yourself.
- **Ko-fi:** connect PayPal so tips stay out of the Stripe account that bills coaches. A tip must unlock nothing, or it becomes a sale with tax rules.
- **Out:** ads, selling data, outside investors, and students paying coaches through Overlearn (that would make it a marketplace).

## Unit assumptions

Each paying coach nets about $7.60 a month, and each active player about 0.8¢. Coaches bring in about 95% of the money.

| Input | Value | Basis |
| --- | --- | --- |
| Coach plan mix | 60% Coach, 30% Studio, 10% Academy | Guess; check against the pilot |
| Paying yearly | Half of coaches | Guess |
| Net per coach | $7.60 a month | $9.10 average list price, less the yearly discount and Stripe Managed Payments fees |
| Supporter rate | 0.5% of active players | Low end of comparable tools (below) |
| Tip rate | 0.3% of active players, about $8 a year each | Guess |
| Net per active player | 0.8¢ a month | Supporters plus tips, after fees |
| Hosting | $5 a month, up to $20 at 6,000 players | Cloudflare plan |

How often users give elsewhere, from lowest to highest:

- **Tips with nothing unlocked:** the Templater plugin for Obsidian has 6 sponsors for 3.9 million downloads, about 0.0013%.
- **Freemium apps:** 2 to 5% is the commonly quoted range for paid features.
- **Duolingo:** 9.0% of monthly users pay, with heavy pressure to upgrade.

Overlearn counts active players and asks gently, so it should land near the low end of that range.

## Game order and triggers

Add games in order of overlap with the players and coaches you already have, so each one brings people over from the last. The niche for now is hero shooters. A new game opens only when all three of these hold, and no second game is seeded before then (decided 4 Dec 2026):

- **Retention:** at least 70% of paid coaches who joined 3 or more months ago are still paying.
- **Size:** total paid coaches across all games reach the number shown for that game below.
- **A founding coach:** at least one coach in the new game has agreed to use it from day one on a locked-in rate.
1. **Overwatch:** the pilot, then paid launch.
2. **Marvel Rivals**, at 10 paid coaches. It has the most overlap with Overwatch and is nearly free to add, since many coaches coach both.
    - Expected: Q3 2027.
3. **Deadlock**, at 25 coaches, once its game module is written (heroes, lanes as positions, and laning, mid game and late game as parts of its one map); the game-generic schema built on 4 Dec 2026 already fits it. Its many new learners grow the free tier.
    - Expected: Q1 2028.
4. **Valorant**, at 50 coaches. It's the biggest coaching market in this group, but has less overlap and more competing tools.
    - Expected: Q4 2028.
5. **Rainbow Six Siege**, at 90 coaches. Operators and attack/defense sides fit easily after Valorant.
    - Expected: Q4 2029.
6. **League of Legends and Dota 2**, at 150 coaches, once Deadlock shows that match phases work.
    - Expected: after 2029.

## Projection, 2027 to 2029

The pilot runs free in early 2027, and paid plans launch in April. Each new game adds a coaching base as the triggers above are met.

End-of-quarter counts (the live doc shows these as a chart):

| Quarter | OW | Rivals | Deadlock | Valorant | Siege | Total coaches | Active players | Monthly net |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2027 Q2 | 8 | | | | | 8 | 150 | $57 |
| 2027 Q3 | 12 | 2 | | | | 14 | 350 | $104 |
| 2027 Q4 | 16 | 6 | | | | 22 | 700 | $168 |
| 2028 Q1 | 18 | 9 | 3 | | | 30 | 1,200 | $228 |
| 2028 Q2 | 20 | 11 | 7 | | | 38 | 1,700 | $292 |
| 2028 Q3 | 22 | 13 | 11 | | | 46 | 2,200 | $357 |
| 2028 Q4 | 24 | 14 | 14 | 3 | | 55 | 2,800 | $430 |
| 2029 Q1 | 25 | 15 | 16 | 10 | | 66 | 3,600 | $510 |
| 2029 Q2 | 26 | 16 | 18 | 18 | | 78 | 4,500 | $609 |
| 2029 Q3 | 27 | 17 | 19 | 25 | | 88 | 5,300 | $691 |
| 2029 Q4 | 28 | 17 | 20 | 32 | 3 | 100 | 6,000 | $788 |

Added up by year, that's about $740 in 2027 (April to December), $3,500 in 2028, and $7,300 in 2029. If coaches sign up half as fast, each game launches about two quarters later and the totals roughly halve. The model still covers its own costs every quarter.

## Community

Overlearn has no open community coaching, where any player could coach or review a stranger. That would make it the marketplace ruled out above: someone would have to judge the quality of advice between strangers and moderate who reviews whose replays. It also only works with many active users, and the pilot has one player.

Two narrower forms can come after the pilot, because each keeps someone accountable for quality:

- **Shared cue library:** players and coaches can publish cues for others to copy, and every copy credits the cue's author (for example, a known player's tech list). This gives most of the value of a community with no live coaching. It is already on the long-term list.
- **Peer review inside a coach's group:** students on one coach's roster can grade each other's replays. The coach sees and can correct those reviews, so the coach stays accountable for what students are told.

Neither changes pricing. The cue library stays free for everyone. Peer review comes with the coach plans, so it can make Studio and Academy worth more to coaches with larger rosters.

- **Decided (6 Dec 2026):** no open community coaching. After the pilot, add the shared cue library with author credit, then peer review inside a coach's group.

## Risks and what to check

The projection depends most on how many coaches keep paying, and the pilot is the first real test of that.

- **Coach retention:** coaches stop paying when they stop coaching. A 70% three-month rate is a guess.
- **Plan mix:** if most coaches stay on the $5 plan, net per coach falls toward $4.50, and every total drops by about 40%.
- **Academy timing:** until the coach-group feature ships, Academy can't be sold. Its 10% share then shifts down to Studio, which lowers income a little.
- **One person's time:** each new game needs reference data loaded, patches tracked, and a founding coach found. The triggers exist so games are only added once the current ones run without constant attention.
- **Player giving:** it could reasonably be anywhere from half to double the assumption, but it moves the totals by less than 10%.

- [ ] After the pilot: replace the plan-mix and retention guesses with real numbers.
- [ ] Decide the tier prices and limits.
- [ ] Turn on Stripe Managed Payments in the Stripe account before building billing (US-based, so it is supported).

## Sources

- [Stripe Managed Payments pricing](https://support.stripe.com/questions/managed-payments-pricing)
- [Paddle pricing](https://www.paddle.com/pricing)
- [Templater sponsor thread](https://forum.obsidian.md/t/the-open-source-sponsor-problem-templater-has-3-9m-downloads-and-6-active-sponsors/112828)
- [Open-source business models research](https://devon.md/research/oss-business-models/)
- [Duolingo Q3 2025 shareholder letter](https://www.sec.gov/Archives/edgar/data/1562088/000162828025049514/q3fy25duolingo9-30x25share.htm)
