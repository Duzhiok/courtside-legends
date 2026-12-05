# Gold Challenge economy — measurement (product review P0-4; read-only, no price or reward changed)

Script: `node scripts/measure/gold-challenge-economy.mjs`. Inputs are the game's own numbers: `playerPrice` (`intangibles.js`), `careerResultReward` (`careerEconomy.js`), the 32 -> 16 -> 8 -> 4 -> final ladder (`careerBracket.js`), `skillPackShopPrice`, `careerCoachPrice`, refresh costs (`app.js`). 23,448 real player-seasons priced.

**Modelled, not simulated:** the ladder. In a 4-team pod a surviving path is ~2 wins per stage; the final is first to 2. "Stumble" = one extra loss in every stage. No win rate is measured here (see "Not measured").

## Prices by overall band (¤)
| OVR | n | p10 | median | p90 | max |
|---|---|---|---|---|---|
| <70 | 15400 | 70 | 97 | 171 | 605 |
| 70-74 | 4116 | 94 | 179 | 388 | 679 |
| 75-79 | 2463 | 118 | 178 | 418 | 692 |
| 80-84 | 698 | 172 | 281 | 437 | 723 |
| 85-89 | 533 | 284 | 444 | 609 | 732 |
| 90-94 | 161 | 416 | 542 | 649 | 732 |
| 95+ | 77 | 525 | 647 | 657 | 731 |

## Income
Start ¤600 (and a full 8-man random roster). Win = 120 + 40 x round (r1 ¤160 ... r5 ¤320), loss ¤40, title 400 + 100 x round = ¤900.
Whole run, all wins: ¤600 + ¤2,400 games + ¤900 title = **¤3,900** (one loss per stage: ¤4,100). Gold on hand entering each stage if nothing was spent: 32->16 ¤600, 16->8 ¤920, 8->4 ¤1,320, 4->2 ¤1,800, final ¤2,360. **Gold carries to the next tier** (`beginCareerChallengeTier`: `gold: prev.gold`), and tiers 2/3 start at 16 and 8 teams.

## What the gold reaches (clean run)
- Entering stage 1 (¤600): 74% of 85+ players are affordable, 45% of 90+, 21% of 95+.
- **From stage 2 (¤920) on, 100% of the pool is affordable**: the most expensive player in the game costs ¤732.
- Wins to pay for one player from zero (median / p90 of the band), at the stage's win reward: 85-89 3/4 at r1 and 2/2 at r5; 90-94 4/5 at r1, 2/3 at r5; 95+ 5/5 at r1, 3/3 at r5.

## Sinks other than players
Skill packs: 99, ¤70 x1, ¤130 x14, ¤220 x27, ¤360 x29, ¤520 x28. Coaches: 20, ¤35 / median ¤380 / max ¤460. Refresh: player market ¤50 (free under 8 players), coach ¤30, skill shop ¤25; five player-market refreshes in a stage = ¤250 = 52% of a mid-run stage's income.

## Findings
1. **The price scale is compressed at the top.** Every 90+ player costs ¤416-732; a 95+ median (¤647) is only 1.5x an 85-89 median (¤444). Price follows estimated salary against the league, not impact (by design in `playerPrice`), so the very best are barely scarcer than good players.
2. **Money binds in the first stage only.** After one stage nothing in the pool is out of reach. A title run earns about ¤3,000 in games (plus ¤900 for the title) against a most-expensive player of ¤732: that is ~4 of the very best, or 2 stars + a coach + 3-4 skill packs. The brake from stage 2 on is the shop (12 random listings no dearer than 1.35x your gold; one person once per roster) and the roster slots, not gold.
3. **Late gold has sinks, but they are few and mid-sized**: a coach, skill packs (<= ¤520) and refreshes. Because gold carries over, by tier 2 a clean run can hold ¤3,000+ with the same ¤732 ceiling.
4. Rewards scale up with the round, prices do not: the same star is 5 wins at r1 and 3 at r5.

## Not measured (the missing half)
- **Win probability per ¤.** Whether buying the best affordable player each stage changes the chance to win the next one, and by how much. Without it, "a title should buy X" cannot be signed. Proposed next measurement: play the real engine, roster A (start) vs roster B (buys best affordable each stage) against the stage's opponents, N seeded runs.
- The real number of games per stage (pod paths), the real round numbering in tiers 2/3, what a sale returns, and how often the shop actually lists what you could afford.

## Decisions for the owner (options only, nothing implemented)
1. What should a title buy? Today it is roughly ¤3,000 of purchasing power (about 4 elite players, or 2 stars + coach + packs).
2. Should the top of the price scale stretch (price by impact above ~90) so the best are scarce, or is "money is not the constraint after stage 1" the intended feel?
3. Should late gold get a bigger sink (price tiers above ¤520, or something to spend ¤1,000+ on), or should win rewards flatten (e.g. cap at round 3)?
