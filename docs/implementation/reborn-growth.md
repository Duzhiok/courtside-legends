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
| maintenance | 27+ | 80% on the BODY the curve says is going (stamina, speed, strength, rebounding, steals: the wind, engine, legs and body classes of `aging.js`), weighted by how fast; plus it holds back 30% of next season's slide of those, free of price (section 9) |
| change your game | 27+ | 70% on craft: three, mid, pass, iq, clutch (an athlete becoming a technician) |

A lock takes its share of what is left after training. A plan that does not apply (nothing picked, too young, unknown) is the automatic split, and the result says which plan ran. Price, ceilings and the budget are unchanged: a plan decides WHERE, never how many or how far.

Mentor and rehab options from the product sketch are NOT shown: they are not built, and a button that does nothing is worse than none.

## 8. Boosts from outside the player's own season (rules for the Academy / mentor slice)

`combineGrowthBoosts({ academy, mentor, coach, rehab })` is the only place outside boosts that ADD growth points combine: each source adds a bonus (capped alone: academy 0.20, mentor 0.15, coach 0.20, rehab 0.10), the total multiplier is capped at 1.4, an unknown source (gold, furniture) is ignored and a negative bonus does nothing; its result goes to `developOffseason({ multiplier })`, which scales the BUDGET and is never an input to a ceiling. **It is not wired to any source, and a source is not to be wired to it just because it exists.** The rulings decide which knob each source may touch:

| Source | What it is for | The knob in Reborn (not built) | Not allowed |
|---|---|---|---|
| Academy equipment | training efficiency and time | how much of a week's training is completed (the `trained` share that feeds the budget and the focus share), or less time per session | raising potential, adding permanent attribute points directly |
| Legendary mentor | skill transfer, professional development | skills through the existing skill system (awakening ledger), a focus on specific abilities | a growth multiplier (its cap above is the smallest on purpose) |
| Coach | opportunity and tactical guidance | training weeks and chances to earn a skill or a role | points |
| Rehab | slow the decline, recover | the `MAINTENANCE_RELIEF` share (section 9), or fewer injury weeks | going past what age is about to take |
| Furniture | decoration | nothing | anything |
| Living conditions | training only | the same `trained` knob as equipment, never a match effect | affecting games directly |

`combineGrowthBoosts` stays as the bound for any source that really does add points (none is decided yet); the table above is the rule.

**My Team Academy and Reborn growth are two modes with two sets of rules.** My Team has its own training camps and tier budgets (`data/trainingRules.js`, `data/growthPaths.js`, card stars) that write ratings on collection cards; Reborn growth writes a hero's growth ledger. They share only the ratings-to-game path (`followRatings`, section 10). An Academy facility used in My Team must not be read by Reborn with the same number, and no second permanent-growth system is to be built for either: Reborn's is the growth ledger and the summer, My Team's is its existing camps.

## 9. Veterans and the life cycle

**Stages** reuse the project's own phases (`careerArc.js` `careerPhase`: rookie to 22, rising to 25, prime to 29, veteran to 34, late career after), and the preview names the stage and what it is about; the age bands are labels, not rules.

**Per-attribute curves** (`reborn/aging.js`, eight classes fitted to the real data, see `reborn-aging.md`): stamina falls first and furthest, speed has its big drop at 29-30 and then a milder slide, rebounding and steals follow the engine, strength holds until 31, the three until 32, IQ is the last to go. Age never raises a rating: a veteran's IQ or shooting only grows if he trains and plays for it. The curves apply only to heroes without real later cards; a real card is never touched.

**Can an athlete become a technician? Yes, by choosing it.** `scripts/measure/veteran-career.mjs`: a hero built on speed 88, stamina 84 and the rim (three 46, mid 52, pass 52, iq 58), from 24, the same athletic season log every year, so only his choices differ. OVR / body average (speed, stamina, rebound, steal) / craft average (three, mid, pass, iq):

| from 29 | age 33 | age 36 | age 38 |
|---|---|---|---|
| nothing special, AUTO | 68 / 71 / 60 | 63 / 65 / 57 | 60 / 61 / 55 |
| maintenance | 68 / 74 / 60 | 64 / 70 / 57 | 61 / **68** / 55 |
| transition, AUTO | 69 / 69 / 63 | 64 / 61 / 61 | 60 / 55 / 60 |
| transition, trains | 69 / 69 / 69 | 64 / 61 / 67 | 61 / 55 / **66** |
| benched from 31 | 67 / 70 / 60 | 62 / 63 / 57 | 59 / 58 / 55 |

- **Transition turns an athlete into a technician** (craft 62 to 66 while the body slides to 55) at the same OVR; training is what makes the craft really grow (AUTO transition only slows its fall). The automatic split never does this for him: a veteran's IQ does not grow by itself.
- **Maintenance slows the body's decline, it does not stop it, and it hardly moves OVR** (61 against 60 at 38): scoring, paint and defence slide too and maintenance does not touch them. Three honest findings behind that: (1) a veteran's budget is 3-5 points a summer and the body loses about 10 a year, so points alone could not do it (the first version of maintenance was worth +1 body point in nine years); (2) the automatic split already puts most of a body-heavy man's points into the body (ageing pull plus his own play), so the plan matters mostly when his play points elsewhere; (3) so maintenance also holds back `MAINTENANCE_RELIEF` (30%) of the NEXT season's slide of the body, free of price, only what the curve is about to take, scaled by how much he played, never past a ceiling: +7 body points by 38. It never makes an old man better than he was.
- **What maintenance really buys is minutes, not OVR.** The engine caps a man's target minutes by his stamina (`data/playerMinutes.js` `staminaMinuteCap`: 80+ carries 36, 70+ 32, 60+ 28, 50+ 24, below 20), and the hero's minutes are budgeted through it (`reborn/minutes.js`). The same careers, stamina / the minutes it carries (the measure script now logs 30 a night or what his legs allow, so an old man is not credited with minutes he could not play; the OVR table above moved by one cell):

| from 29 | age 30 | age 33 | age 36 | age 38 |
|---|---|---|---|---|
| nothing special, AUTO | 79 / 32 | 71 / 32 | 63 / 28 | 58 / 24 |
| maintenance | 81 / 36 | 75 / 32 | 69 / 28 | 66 / **28** |
| transition | 79 / 32 | 69 / 28 | 58 / 24 | 51 / **24** |

  So the three choices are three different old men: the maintained one keeps his workload (28 minutes at 38), the changed-game one is a technician who carries 24 and has to be efficient (he cannot be a 30-minute star), and the one who did nothing sits between. **"Reducing high-consumption play" needs no new lever**: the minutes cap and the stamina every active move costs (`activeSkills.js`, 5 each) already make a veteran's load smaller as his legs go. What was missing was telling him: the summer preview of a veteran now says "Next season: stamina about 58, enough to carry about 24 minutes a night" (`developOffseason().legs`, the stamina after what was bought and held and the year's slide, through the engine's own `staminaMinuteCap`; tested equal to the real next-season card across three bracket-crossing cases).
- Sitting on the bench from 31 costs about 3 body points and 1 OVR by 38 against playing, a small penalty (the slide is mostly age).
- Not done: rehab as a growth boost source (section 8); extending a career in OVR terms (the numbers above say it is not extended much, by design).

**Registered, not built (P2)**: retirement, career review, hall of fame, a retired custom hero as an Academy mentor. See `docs/implementation/reborn-retirement.md` for the minimal design, so nothing built meanwhile blocks it.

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

## 11. Talent differences for a custom hero (PROPOSAL, nothing built, needs a product decision)

Today two heroes with the same origin differ only by how the player built them; the origin sets the budgets (`190/215/260/340` potential), age sets the pace, play sets the direction. "Talent" would be the one thing that says **how this particular body develops**, chosen at creation, and visible in the career. The rule for every option: **it moves timing or price, never the ceiling** (potential stays a hard cap and a talent is never free OVR), and it reuses a curve that already exists, so it adds no second growth engine.

| Option | What it changes | Reuses | Cost to the player | Measured / expected |
|---|---|---|---|---|
| A. **Career clock**: early / balanced / late bloomer (-2 / 0 / +2 years) | when the budget and the decline curve apply: an early bloomer is treated as 2 years older by `developmentBudget` and `agingStep` | `DEV_BUDGET` by age, the 8 ageing classes | the early one peaks sooner and slides sooner; the late one is slow at 20-23 and holds longer | a shift of the clock is the same as starting two years older or younger at the same ratings, so it is already measurable with `veteran-career.mjs` (start age 22 vs 24); no new numbers to tune |
| B. **Durability**: sturdy / normal / brittle (-20% / 0 / +20% of every ageing step) | how fast the body falls once it falls | `agingStep` scaled in one place | sturdy costs a potential point or two at creation, brittle gives some back | stays inside the measured curves (+-20% of 3.8 a year is +-0.8) |
| C. **Workhorse or natural**: training-led vs play-led growth | the weight of trained weeks against games in `effort` (`TRAINING_SHARE`) | `trainedShare`, `PRACTICE_FLOOR` | a workhorse who does not train grows less, a natural who does not play grows less | needs a measured pair (starter/trains vs starter/AUTO) to be sure it is not a free win |
| D. **Gifted craft**: one class of abilities has a cheaper step (`stepCost` -1 on, say, shooting) | price of one class | `stepCost` | the price of every other class stays; the gifted class still stops at its ceiling | risky: it is the one that can quietly break the budget table, so last and only with a measured matrix |

**Recommendation: A and B first, as one choice of two small dials in the builder (and the profile shows them), D and C only after a measurement.** A is the most readable to a player ("late bloomer") and costs nothing to implement beyond passing one number where the age is read; B is the lifecycle's natural partner (it is what a veteran feels). Neither can break a ceiling, and each is testable by the same career script. What is not decided: whether the talent is free to pick (then every player takes the best one, which argues for pairing each with a drawback as above), whether a sandbox hero may take any, and whether a historical hero ever has one (default: no, he has his real career).

