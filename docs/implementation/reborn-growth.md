# Reborn growth: measured bottlenecks, offseason development, ratings that reach the game

Status: **first playable slice shipped** (G1-G5 as approved: growth for ordinary, high-potential and undrafted rookies; potential as a ceiling, not a promise; rising price; builds develop through what they do; the automatic path grows too; ageing and veteran maintenance inside the same rules). Not done is listed at the end.

## 1. What was wrong, in the order it was found

| # | Bottleneck | Evidence |
|---|---|---|
| B0 | **Ratings did not reach the game.** `GameSim` shoots from `threeFg/midFg/paintFg/ft` and defends, rebounds and handles from the sub-attributes (`offReb`, `defReb`, `perimDef`, `interiorDef`, `handle`, `catchShoot`, `offDribble`), all derived ONCE when the card is made. `buildPlayerCard` changed only the 14 ratings. | `scripts/measure/stale-derived.mjs`, 240-600 paired games, one role player, +15 on a rating group: **rebound** today -0.00 +-0.09 boards a game, synced +0.69 +-0.11. **shooting** FG% 44.9 -> 46.2 today (+1.3 points, through the `paint` skill term only), synced 51.2 (+6.3). Steals and blocks read the ratings directly (+1.4 / +0.9 either way). Training rebounding changed nothing in a game; training shooting changed a fifth of what it should. Ageing had the same hole. |
| B1 | Per-season level cap (4/3/2/1/0 by age band), +1 per level, flat price. XP is NOT the limit (a full year earns about 5800 XP at 1200 a level for a youth; the cap stops it at 4). | `career/balance.js`, `career/playerGrowth.js`; about 29 points in a career. |
| B2 | A fictional rookie's **potential was dropped**: the generator has `potential` (current +5..+23, mean +14) but the hero keeps only the card, so his ceiling was the 99 wall and potential meant nothing. | `generatedProspects(...)` wrappers vs `identity.generated`. |
| B3 | Half of a season's growth carried into "next year's real card" even for heroes with no real card (fixed in the ageing slice, `02f1ca8b`). | `GROWTH_CARRYOVER`. |
| B4 | Nothing grew a hero from what he did, so an automatic (never-trains) hero had no growth path of his own. | none existed |
| B5 | Custom potential budgets (100/130/190/250 points) capped the story: undrafted +7 OVR, rookie +9, so an undrafted hero could never become a starter. | `scripts/measure/growth-career.mjs` |

## 2. The target (real data, not taste)

`scripts/measure/growth-targets.mjs`: 657 rookies who debuted 1987-2016 and stayed 7+ seasons, thirds by rookie OVR. Survivor bias is real and stated (those who lasted developed better than those who left, the right reference class for a hero who keeps playing); "best of years 2-9" is biased up by the noise of taking a maximum.

| rookie OVR | n | mean gain at career year 3 / 5 / 7 | best of years 2-9: p10 / p25 / p50 / p75 / p90 |
|---|---|---|---|
| low (47) | 206 | +8.1 / +11.0 / +11.3 | 7 / 9 / 17 / 27 / 30 |
| mid (54) | 219 | +7.0 / +9.3 / +9.5 | 3 / 8 / 17 / 23 / 29 |
| high (68) | 232 | +4.2 / +5.9 / +4.8 | 0 / 5 / 10 / 16 / 21 |

## 3. What changed

1. **`followRatings`** (`data/prospectCard.js`): the derived fields move by the CHANGE in the ratings, with the generator's own fitted slopes (`ZONE_FIT`, now one table that `completeProspectCard` also uses). A real player's quirks are kept (a 60-rated three who shoots 41% stays 41% plus the movement). Called by `buildPlayerCard`, the single funnel for training, growth and ageing.
2. **Potential is kept**: `identity.potential` for a fictional hero (random draw and chosen), and `ceilingsFromPotential` turns it into per-attribute ceilings (strengths first, the body's own caps respected, deterministic); a save with no potential gets the draft's rule of thumb, current + 12. A custom hero already had ceilings.
3. **Offseason development** (`reborn/development.js`) for heroes with no real next card. Budget in points by age (26 / 22 / 15 / 9 / 5 / 4 / 3 for <=21 / 23 / 25 / 27 / 29 / 32 / older) x how much he **played** (minutes, game score, availability; a hero who never plays still gets 30%) x how much he **trained** (up to +35%) x a bounded multiplier (section 8). The points are **shared out in whole points** (largest remainder) between: the training focus (45% of the points times how much he trained), the summer plan's lock (section 7), and the season's weights: his real box score against a typical rotation player (a rebounder buys rebounding, a passer passing), his own strengths, and a little of everything; from 28 what is ageing pulls harder (`AGEING_PULL`). Each attribute spends its own share at its own price (`stepCost`: 1 to 70, 2 to 85, 3 to 95, 4 above); a step it cannot yet afford is **banked** (whole points, `player.development.bank`) and carried to the next summer; a share whose attribute is at its ceiling moves to the open attributes by the weights. **Potential is a hard ceiling**; nothing buys past it.
4. **Preview = application.** `seasonDevelopment` is pure; the contract card previews exactly what the rollover applies, and the new season recalls it. Stored as `player.development` (aggregates only).
5. **Custom potential budgets** raised to 190 / 215 / 260 / 340 (undrafted / rookie / top prospect / generational), from 100 / 130 / 190 / 250, to match what real rookies and the generator's own prospects reach (+14 to +22). Four numbers in `customPlayer.js ORIGINS`; revert them if the product wants stingier potential.

## 4. Measured result (`scripts/measure/growth-career.mjs`, real machinery, synthetic season logs, all-round custom hero from 19)

| origin (start OVR) | profile | y1 | y3 | y5 | y7 | y9 | gain at 5 | peak gain | cap |
|---|---|---|---|---|---|---|---|---|---|
| undrafted (59) | starter, trains | 59 | 65 | 69 | 72 | 72 | **+10** (target +11) | +13 | 72 |
| | starter, AUTO | 59 | 63 | 67 | 70 | 71 | +8 | +12 | |
| | never plays | 59 | 60 | 60 | 61 | 61 | +1 | +2 | |
| rookie (64) | starter, trains | 64 | 69 | 73 | 74 | 75 | **+9** (target +9) | +11 | 79 |
| | rotation, trains | 64 | 68 | 72 | 73 | 74 | +8 | +10 | |
| | bench, trains | 64 | 66 | 68 | 70 | 71 | +4 | +7 | |
| | starter, AUTO | 64 | 68 | 71 | 73 | 75 | +7 | +11 | |
| top prospect (67) | starter, trains | 67 | 71 | 74 | 77 | 78 | **+7** (target +6) | +11 | 85 |
| generational (71) | starter, trains | 71 | 74 | 77 | 80 | 81 | +6 | +10 | 90 |

- Five-year gains land on the real-data means. Poor development (bench, never plays) lands in the real p10-p25. Growth now ends at the potential ceiling or the age wall, not at a level cap.
- **The automatic path is a real path**: a starter who never opens training gets about 80% of the trained hero's growth. Training buys control over where the points go and about 20% more points, not the ability to grow at all.
- Late career (rookie, 20 seasons): starter who trains 71 at 33, 68 at 35, 62 at 38; one who never plays 61 / 58 / 52. Playing and training keep a veteran about 10 OVR above one who does not (maintenance works; it does not stop ageing).

## 5. Not done, or deliberately not changed

- **The p90 tail** (+21 to +30) is not reachable yet. Today "excellent" development is about +12 to +14. Academy facilities, mentors and the coach plug in through `combineGrowthBoosts` (section 8), not through a second rule, and are the Academy/mentor slice.
- **Build flattening (corrected).** The first version of this document said price flattens specialists because cheap weak attributes outbid expensive strong ones. Measured against the old algorithm that was only partly true: a passing guard (pass 85, rebound 40) over six summers on the automatic split gained pass +10 / rebound +8 (old greedy) and pass +8 / rebound +7 (shares), the max-min spread 59 and 57 from 55. Price is not the main force; the weights' `breadth` and behaviour terms are. What actually keeps a specialist a specialist is the player's choice: with skill work on pass and iq the same guard gains pass +12 (to his ceiling), iq +15, rebound +5. So the automatic split stays "balanced by design", and specialising is a decision the summer plan puts in the player's hands. Tunable if the default should be pointier: `MIX` (behaviour .5 / strength .3 / breadth .2).
- In-season XP levels (+1 each, capped per season) are unchanged; they remain the immediate, visible reward of a good game.
- Historical heroes with a real next card still follow the real card (no summer); past their real career they follow this system.
- Behaviour uses the season log (points, boards, assists, steals, blocks, takeovers, minutes); three-point volume and rim attempts are not logged, so a shooter's points are split by his own strengths.
- No retirement (registered, section 9); no Academy/mentor wiring; derived-field effects were measured for rebounding and shooting, steals/blocks were already direct.
- Existing saves are not migrated: the next rollover uses the new rules.

## 6. Reproduce

`node scripts/measure/growth-targets.mjs 7` (the target), `node scripts/measure/stale-derived.mjs 240 15 glass|shoot|defend` (B0), `node scripts/measure/growth-career.mjs [origin] [archetype] [seasons]` (the career curves), `node scripts/measure/dev-explain.mjs reborn.json` (why one hero bought what he bought), `node scripts/qa/growth-ui.mjs` (desktop + mobile browser: season, settle, preview, summer plan, rollover, recall).

## 7. The summer plan (the player's say over where the points go)

Default is **balanced (automatic)**: the season decides. In the contract card, before the rollover, the player may choose (`player.offseasonPlan`, cleared at every rollover: a new summer, a new choice; the preview updates at once and the rollover applies exactly it):

| Plan | Applies | What it does |
|---|---|---|
| balanced (auto) | always | the weights decide: box score, strengths, breadth, ageing |
| skill work | always | 60% of the points locked on the 1-3 abilities he picks |
| body work | always | 60% on speed, strength, stamina |
| maintenance | 27+ | 80% on what `aging.js` says is going (weighted by how fast) |
| change your game | 27+ | 70% on craft: three, mid, pass, iq, clutch (an athlete becoming a technician) |

A lock takes its share of what is left after training. A plan that does not apply (nothing picked, too young, unknown) is the automatic split, and the result says which plan ran. Price, ceilings and the budget are unchanged: a plan decides WHERE, never how many or how far.

Mentor and rehab options from the product sketch are NOT shown: they are not built, and a button that does nothing is worse than none.

## 8. Boosts from outside the player's own season (contract for the Academy / mentor slice)

`combineGrowthBoosts({ academy, mentor, coach, rehab })` is the only place outside boosts combine: each source adds a bonus to the points (capped alone: academy 0.20, mentor 0.15, coach 0.20, rehab 0.10), the total multiplier is capped at 1.4, an unknown source (gold, furniture) is ignored and a negative bonus does nothing. Its result goes to `developOffseason({ multiplier })`. The multiplier scales the BUDGET and is never an input to a ceiling, so no boost can buy past potential. Not wired to any source yet.

How this maps onto the rulings already made: facilities raise training efficiency (a bonus on the points, capped), never the ceiling; furniture is decoration (not a source at all); living conditions affect training only; mentors are mainly **skill transfer and professional development**, so their growth bonus is deliberately the smallest of the three and the real value is skills (the Academy/mentor slice should hang those off the existing skill system, not off this function).

## 9. Veterans and the life cycle

- A veteran's own points are pulled toward what is ageing (`AGEING_PULL`), his plan can lock most of them there (maintenance) or move the game to craft (change your game); both only from 27.
- Measured (rookie hero, 20 seasons): a starter who trains is 71 / 68 / 62 at 33 / 35 / 38; one who never plays 60 / 57 / 51. Maintenance slows ageing, it does not stop it.
- **Registered, not built (P2):** retirement as a phase rather than a game over, career review, hall of fame, and a retired custom hero becoming a mentor in the Academy. The life-cycle phases (rookie, growth, prime, veteran, after the career) are the intended structure; today nothing ends a career.

## 10. Audit of the other paths that change ratings (B0 scope)

Every writer of a card's ratings was found with a search for rating assignments and checked for whether the percentages and sub-attributes the engine reads follow. Confirmed defects were fixed with the same `followRatings`; creation-time code was left alone.

| Path | Verdict |
|---|---|
| My Team: stars (+1 to every rating per star, up to +5), growth path, training camp bonus (`applyCardMods`) | **defect, fixed**: a five-star card rated better but shot the same |
| Career offseason: carried growth and development plans (`developLeagueRosters`) | **defect, fixed** |
| Career ageing without a later real card (`declineWithoutHistory`) | **defect, fixed** |
| Career in-season growth (`app.js`, `applyRatingChanges`) | **defect, fixed** (covered by lint, the import graph and the browser smoke, not a unit test: it lives in the app's global state) |
| The physical-boost skill (+10% speed, strength, stamina, rebound, block; `applySkillAttributeBoosts`) | **defect, fixed** |
| Ratings built at card creation (`careerArc`, `ratings2k`, draft classes) | not a defect: the derived fields are made from the same data |
| GM scouting intel, duel mode ratings, intangibles | not game ratings of the main engine |

Effect size is the Reborn measurement of section 1 (+15 rebound: +0.69 boards a game; +15 shooting: +6.3 points of field-goal percentage, one fifth of that before): a five-star My Team card is +5 on every rating, so it now shoots and rebounds like one; Career growth counts in a game as much as it shows on the card. The size of the My Team effect itself was not measured in My Team games. **Balance note for My Team / Gold Challenge:** upgraded cards are now a little stronger on the floor than before; this was not re-measured in My Team games.
