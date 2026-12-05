# E1 — does gold buy wins? (real-engine A/B, slice 1; read-only, nothing in the game changed)

Script: `node scripts/measure/gold-win-ab.mjs [runs] [games] [pool|shop12]`. This run: 8 start rosters x 30 games per stage per policy (240 games per cell, so about +-3 points of win% noise; differences under ~8 points are not real), injuries off, common random numbers (same roster, same opponent, same game seeds for every policy; only the purchases differ).

## How it is built (all real code)
- Start roster: `makeRandomCareerTeam` (the real Gold League start, ¤600). Stage-k opponent: a real CPU team put through the real `upgradeCpuAdvancers` k-1 times (so it grows exactly as in the game). Games: the real `GameSim`.
- Gold: ¤600, then +2 wins of income per stage (clean run). Unspent gold carries.
- **`shop=pool`**: the buyer sees the whole player pool = perfect information, an UPPER BOUND. **`shop=shop12`**: the buyer sees what the real shop offers once (`buildAffordableShop`, 12 listings, no refresh).
- Policies: A0 nothing | A1 best OVR | A2 best measured impact (top 10 by OVR screened with games) | A3 buy at the weakest starter's position | A4 three role players at budget/3 | A5 best coach. **Not in slice 1:** A6 skills, A7 coach-system fit (their purchase paths live in `app.js`), refresh purchases, the real 4-team pod structure (a stage is 2 wins of income), sales.

## Facts checked in the code (the owner asked for these)
- Sale: a player returns **65%** of `playerPrice` (+ the refund of skills bought for him); the roster may not go under 8. An old coach is refunded **40%** of his price when you hire another. (The A/B ignores sales: it discards the weakest player for nothing, so real upgrade chains are slightly CHEAPER than modelled.)
- Rounds: `round` starts at 1 in every tier and +1 per stage; tier 1 (32 teams) has rounds 1-5, tier 2 (16) 1-4, tier 3 (8) 1-3. So the title pays **¤900 / ¤800 / ¤700** (400 + 100 x last round) and a win in the last tier-3 round pays ¤240, not ¤320. Gold **carries** across tiers (`gold: prev.gold`).

## Result — win% against that stage's opponent (change vs doing nothing)
| stage (gold entering) | A0 none | A1 best OVR | A2 impact | A3 weak spot | A4 3 role players | A5 coach |
|---|---|---|---|---|---|---|
| **pool** 1 (¤600) | 42% | 80% (+38) | 79% | 71% | 73% | 48% |
| 2 (¤920) | 26% | 74% | 75% | 72% | 50% | 31% |
| 3 (¤1,320) | 13% | 70% | 63% | 63% | 26% | 12% |
| 4 (¤1,800) | 7% | 88% | 82% | 69% | 40% | 9% |
| 5 (¤2,360) | 3% | 74% | 79% | 65% | 28% | 4% |
| **shop12** 1 | 42% | 65% (+24) | 68% | 59% | 48% | 48% |
| 2 | 26% | 45% | 46% | 43% | 35% | 31% |
| 3 | 13% | 39% | 34% | 37% | 24% | 12% |
| 4 | 7% | 40% | 35% | 35% | 20% | 9% |
| 5 | 3% | 23% | 16% | 18% | 12% | 4% |

Mean starting-five OVR at stage 5 (start 67): A1 **96.8 with the whole pool, 83.4 through the real shop**, for nearly the same gold spent (¤2,328 vs ¤2,312 over the run).

## What it says
1. **Doing nothing is not an option.** The CPU field upgrades every stage; the untouched roster falls from 42% to 3%. Gold is not optional pocket money, it is how you stay in the bracket.
2. **With full information the gold is MORE than enough.** One "best OVR" buyer turns a 67-OVR start into a 97-OVR starting five using about ¤2,300 and wins 70-88% at every stage. Prices (cap ¤732) do not constrain him: he finds every undervalued player.
3. **The shop, not the price, is the bottleneck.** The same buyer through the real 12-listing shop reaches 83 OVR, not 97, and his win rate falls from 74% to 23% at the last stage. He spends almost the same gold; he just gets far less for it. (So the problem is not unspent gold piling up; it is gold turning into less team. "Rich but cannot buy what you want" is true in the sense of selection, not of money.)
4. **There is no strategy choice today. Buying the best OVR you can afford beats everything else.** Depth (A4, three role players for a third of the budget each) loses 25-45 win points to A1 from stage 3 on. A weak-spot buy (A3) is close to A1 early and slightly worse later. Measured-impact screening (A2) is indistinguishable from A1 inside the noise (its screen only looked at the top 10 by OVR, so it could hardly beat it). The "superstar / depth / system" choice the owner wants to offer is not there yet.
5. **A5 (hire a better coach) buys almost nothing here** (+0 to +6 points for ¤460) for a harness that picks a coach by tier alone with no tactic fit. This is NOT proof that coaches are worthless: coach value runs through tactics and personality, which slice 1 does not exercise (A7).

## Not proven
- Whether a coach or skill purchase has real value at all (A5 in this form, A6 and A7 not run).
- The super-team marginal return: by stage 5 A1 is at ~97 OVR already; the "what does the next ¤1,000 add to a 95-OVR team" question needs a team built that way and a stronger opponent than the stage-5 CPU.
- Real refresh purchases (¤50 each) would let a shop buyer close part of the 14-OVR gap; how much is exactly what E2's tiered refresh must be sized by. Run this script with a refresh policy next.
- Pod structure, sales (65%), injuries and the tier-2/3 opponents (different field, `makeYearChallengeTeam`) are not modelled.

## Consequence for E2 (advanced market), proposed only
The lever that matters is **selection quality**, not price or reward: a tiered refresh with a guaranteed floor (e.g. "at least N players of the top band") would give back some of the 14 OVR the real shop loses. Size N and the price from a `shop12 + refresh` A/B before fixing numbers. And to make "depth" and "system" real alternatives, A4/A5/A7 need to be competitive with A1, which they are not today.
