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
3. **Offseason development** (`reborn/development.js`) for heroes with no real next card. Budget in points by age (26 / 22 / 15 / 9 / 5 / 4 / 3 for <=21 / 23 / 25 / 27 / 29 / 32 / older) x how much he **played** (minutes, game score, availability; a hero who never plays still gets 30%) x how much he **trained** (up to +35%) x a multiplier hook. The points are **spent** by the training focus (45% of the points times how much he trained), the season's real box score (a rebounder buys rebounding, a passer passing), his own strengths, and a little of everything; from 28 the pool is pulled toward what is ageing. **Price** is the builder's own `stepCost` (1 to 70, 2 to 85, 3 to 95, 4 above). **Potential is a hard ceiling**; nothing buys past it.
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

- **The p90 tail** (+21 to +30) is not reachable yet. It needs the multipliers the budget already has a hook for: Academy facilities, mentors, coach development perk. Today "excellent" development is about +12 to +14. Wiring those multipliers is the Academy/mentor slice and should use `developOffseason({ multiplier })`, not a second rule.
- **Price flattens specialists a little**: a 71 passer pays 2 a point while a 62 rebounder pays 1, so a passing guard whose box score is boards buys boards (observed on a real run: `scripts/measure/dev-explain.mjs`). It is the designed price at work and it matches his actual play, but it pulls weak attributes up faster than strong ones. Tunable via `MIX` or a steeper `stepCost`.
- In-season XP levels (+1 each, capped per season) are unchanged; they remain the immediate, visible reward of a good game.
- Historical heroes with a real next card still follow the real card (no summer); past their real career they follow this system.
- Behaviour uses the season log (points, boards, assists, steals, blocks, takeovers, minutes); three-point volume and rim attempts are not logged, so a shooter's points are split by his own strengths.
- No retirement; no Academy/mentor wiring; derived-field effects were measured for rebounding and shooting, steals/blocks were already direct.
- Existing saves are not migrated: the next rollover uses the new rules.

## 6. Reproduce

`node scripts/measure/growth-targets.mjs 7` (the target), `node scripts/measure/stale-derived.mjs 240 15 glass|shoot|defend` (B0), `node scripts/measure/growth-career.mjs [origin] [archetype] [seasons]` (the career curves), `node scripts/measure/dev-explain.mjs reborn.json` (why one hero bought what he bought), `node scripts/qa/growth-ui.mjs` (desktop + mobile browser: season, settle, preview, rollover, recall).
