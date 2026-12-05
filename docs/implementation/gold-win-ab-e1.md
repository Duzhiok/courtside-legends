# ⚠ CORRECTION (slice 4, read this first) — the "shop12" numbers below are SUPERSEDED
An independent check (Lychee) found two modelling errors in slices 1-3, both flattering the shop:
1. The real Gold League cabinet has **8** listings (`CAREER_SHOP_SIZE`; 12 is the duel shelf) and the real **skill shelf has 1 pack** (`SKILL_SHOP_SIZE`), not 12.
2. My buyer re-rolled the cabinet on every look. The game keeps ONE cabinet per stage: a bought card leaves it, only a ¤50 refresh re-rolls it.
`gold-win-ab.mjs` is fixed (`shop=shop` = 8 persistent listings, skill shelf 1) and everything shop-related was re-run (8 rosters x 30 games). **`pool` (whole player pool) results are unaffected and stand.** All "shop12" tables and conclusions 3-5 of slice 1, all of slice 2 and the skill rows of slice 3 below are the OLD, too-generous model; the corrected numbers are here (stage 5, ¤2,360 entering; starting-five OVR / win%):

| policy | OVR5 | win% | note |
|---|---|---|---|
| A0 nothing | 67.1 | 2.5% | |
| **A1 best OVR, real 8-cabinet** | **79.6** | **12%** | was 83.4 / 23% with the generous model; whole pool = 96.8 / 74% |
| **A2 best measured impact, real cabinet** | 79.2 | **20%** | stage 3: 31% vs A1 18%; the cabinet is small, so WHO fits matters more than raw OVR |
| A3 weakest starter's position / A4 three role players | 74.1 / 77.1 | 5% / 5% | clearly worse |
| A5 coach tier / A7 coach fit | 67.1 | 4% / 4% | spends ¤0 from stage 3: nothing better to hire |
| A6 / A6s skill (1-pack shelf) | 67.1 | 5% / 3% | +0 to +6 points all through |
| R0 no refresh (rule: wait for fifth+6) | 81.2 | 15% | |
| R3 / R6 / R10 normal ¤50 refreshes | 82.0 / 81.1 / 80.0 | 19% / 10% / 11% | **no gain** |
| star ¤200 (4 extra random OVR>=85): S1 / S2 | 85.7 / 86.0 | 17% / 22% | small |
| **star ¤50: S90 (4 random OVR>=90) / S90x2** | **90.1 / 91.0** | **44% / 58%** | |
| **star ¤50: T4 (4 best affordable) / T4x2** | **93.2 / 92.1** | **64% / 68%** | almost the whole-pool 96.8 / 74% |

## Corrected readings
1. **The real shop is worse than I said.** A buyer in the real cabinet reaches 80 at stage 5, not 83; whole-pool is 97. The gap (about 17 OVR, 62 win points) is the cost of selection, which is the design lever.
2. **There IS a strategy choice in the real shop, and it is not "highest OVR".** Choosing the card by measured impact (A2) beats choosing by OVR (A1) by 7-13 win points in stages 3-5; depth (A4) and weak-spot buys (A3) still lose. (My earlier "no choice, A1 dominates" came from a cabinet so generous that raw OVR always found a star.)
3. **A cheap guaranteed high-band slot almost closes the gap; an expensive one does not.** The same extra four players cost ¤50: stage-5 OVR 90-93 and win 44-68%; at ¤200: 86 and 17-22%. A stage pays only ¤300-560 spendable, so the fee decides. A 90+ costs ¤416+; stage 1 (¤600) cannot afford fee + star, so open the tier from stage 2.
4. **More normal refreshes still do nothing** (R3-R10 within noise of R0).
5. **Skills (1-pack shelf) and coaches buy about nothing next to a player** (skill +0 to +6, coach 0 to +6, A5/A7 stop buying after stage 1). Unchanged in direction, now with the real 1-pack shelf. Not proven: no tactics/takeover calls in the harness; one skill on one starter; no lineup built around a skill.

## Consequence for E2 (proposal, not implemented)
Priced as a cheap (about ¤50) or once-per-stage-free slot that shows the buyer a few cards from the TOP band he can afford, with prices visible first, opened from stage 2. Sizing (how many cards, how high a band, free vs paid) should be read from `shop tier 50` here, not from the superseded numbers. Skills and coaches would need to be stronger or cheaper before "depth / system" are real alternatives.

---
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

---
# Slice 2 — can refreshing close the shop gap? (`shop12` + refresh policies; `node scripts/measure/gold-win-ab.mjs 8 30 shop12 refresh|tier [starFee]`)
Same set-up (8 rosters x 30 games, shop12 = the real 12 listings). Buyer rule: look at the 12; buy the best one that is at least fifth-starter + 6 OVR while refreshes remain (any improvement once they run out); otherwise refresh. R0 = no refresh, R3/R6/R10 = that many normal ¤50 refreshes per stage. Star refresh = **hypothetical** (not a design): pay a fee, get the 12 plus STAR_N = 4 extra players the buyer can still afford after the fee: S90 = 4 random with OVR >= 90, T4 = the 4 highest-OVR affordable, x2 = two such refreshes per stage.

**A measurement lesson, kept on purpose:** the first two runs of this slice were confounded by my own buyer: it bought the first listing that merely entered the starting five and spent the stage's gold before any refresh could matter, so every refresh policy looked as useless as no refresh. The numbers below are from the corrected buyer. Trust starting-five OVR more than win%: win% moves +-10 points between neighbouring policies in later stages (S90x2 < S90 is noise, not signal).

Stage 5 (gold entering ¤2,360), starting-five OVR / win%:
| policy | OVR5 | win% |
|---|---|---|
| A0 nothing | 67.1 | 2.5% |
| R0 real shop, no refresh | 85.0 | 23% |
| R3 / R6 / R10 normal ¤50 refreshes | 84.6 / 85.5 / 84.8 | 25% / 21% / 30% |
| star ¤200: S90 / T4x2 | 86.3 / 87.0 | 31% / 33% |
| **star ¤50: S90 / T4 / T4x2** | **88.3 / 88.3 / 90.0** | **41% / 28% / 45%** |
| A1 whole pool (upper bound) | **96.8** | **74%** |

## What it says
1. **More normal refreshes do not fix the shop.** Ten ¤50 refreshes per stage leave the starting five at the same ~85 (win% within noise). Random re-rolls of 12 listings rarely contain the few top players you can afford.
2. **A guaranteed high band helps, and the FEE decides how much.** With a ¤200 fee a "top four affordable, twice" refresh adds ~+2 OVR over the plain shop; with a ¤50 fee it adds ~+5 (90.0 vs 85.0, win 45% vs 23%). A stage only pays ¤300-560 spendable (income 2 wins, ¤320-560), so ¤200 is 35-65% of it. **The guarantee has to be cheap relative to a stage's income, or it cannot be used.**
3. **It still does not reach the whole-pool buyer** (90 vs 97, 45% vs 74%). Part of the rest is the buyer, who takes a decent listing first and rarely reaches the guarantee; part is that the shop shows only one slice of the pool even after a guarantee. Slice 2 cannot separate the two.
4. **Affordability is a hard floor on any "star" tier.** A 90+ player costs ¤416-732 (p10 ¤416). In stage 1 the whole budget is ¤600, so a star refresh with a ¤200 fee leaves ¤400: it cannot offer an affordable 90+ at all. A top tier can only matter once gold has accumulated (from stage 2 or 3), or the fee has to be a tiny share of income.

## Consequence for E2 (proposal, not implemented)
- Do not size E2 by "more refreshes". Make the **guaranteed tier slot cheap (order of ¤50, not ¤200), or free once per stage**, and guarantee the **top band the buyer can afford** (not a random band), shown with the real prices before paying.
- Unlock the star tier after stage 1 (before that nothing in it is affordable with a fee).
- Still to size: how many guaranteed slots (here 4 of 12), and whether a per-stage free star slot beats a paid one. Needs a buyer that actually looks for the guarantee, and `A6/A7` (skills, coach system) before "depth" and "system" can be called real alternatives.

---
# Slice 3 — skills (A6) and coach-system fit (A7) (`node scripts/measure/gold-win-ab.mjs 8 30 shop12|pool skill`)
- **A6**: install the dearest pack that fits the best starter (hard gates + a free slot, as `app.js` does), up to 2 per stage. **A6s**: the same but the best of up to 12 candidate packs, screened by 4 games each. Shelf: shop12 = 12 random buyable packs, pool = all.
- **A7**: hire the coach whose system fits the CURRENT starting five best (`coachSystemFit` on his default system), price-capped; the engine still picks the tactic itself. (A5 = hire the best coach by tier, from slice 1.)

Win% against that stage's opponent (change vs doing nothing), 8 rosters x 30 games; the same gold is spent either way:
| stage | A0 none | A1 best player (pool) | A1 (real shop) | A5 coach tier | A7 coach fit | A6 dearest skill | A6s screened skill |
|---|---|---|---|---|---|---|---|
| 1 (¤600) | 42% | 80% (+38) | 65% (+24) | 48% (+6) | 46% (+5) | 45-49% (+3 to +7) | 46-48% (+5 to +7) |
| 3 (¤1,320) | 13% | 70% (+57) | 39% (+25) | 12% (-2) | 13% (-1) | 14-16% (+1 to +3) | 17-20% (+4 to +7) |
| 5 (¤2,360) | 3% | 74% (+71) | 23% (+21) | 4% (+1) | 4% (+1) | 4-5% (+1 to +3) | 2-4% (0 to +1) |

## What it says
1. **A skill pack or a coach does not compete with a player at today's prices.** For about the same ¤500 a stage, the best player buy moves win% by +21 to +71 points, a skill by 0 to +7 and a coach by about 0 to +6. The "depth / system / skills" strategies the owner wants are not alternatives to buying stars; they are almost free of effect in this harness.
2. **Coaches stop being a sink after stage 1.** A5 and A7 spend ¤0 from stage 3 on (no affordable coach better than the one already hired): the gold simply sits.
3. **Screening the skill does not change it** (A6s about equal A6): no pack in the shelf is worth ¤360-520 next to a player at that price, not even the one the games pick.
4. **Not proven, and why.** (a) The harness never plays tactics or calls plays, so a coach's value that runs through a human's tactical choices (systems, orders, takeover calls) is not exercised; (b) a skill goes on ONE starter, 2 per stage; its effect is small per pack by design and a 240-game cell cannot see +2 points; (c) a skill's synergy with a lineup that is built around it (rather than installed on the best player) is not tried. So this says "at today's prices and with automatic play they are not worth buying instead of a player", not "they have no value".

## Consequence for the owner's decision
The economy is not short of gold; it is short of **things worth buying other than the best player**. Two honest options (a game-design call, nothing is implemented): make skills and coaches stronger/cheaper so they compete (and then re-run A6/A7), or accept the Gold Challenge as "buy the best player you can find" and put the money into **finding** them (the tiered refresh of slice 2). Doing the second without the first leaves one strategy.

---
# Slice 5 — sizing the guaranteed high-band slot (real 8-card cabinet; `node scripts/measure/gold-win-ab.mjs 8 30 shop size`)
One guaranteed slot per stage: the fee is paid, the cabinet is re-rolled and N random cards of OVR >= 90 the buyer can still afford are added (random band, not "the best N": the more buildable design). Fee F in {0 = once-per-stage free, 50, 100}, N in {2, 4}. Starting-five OVR / win%, 240 games per cell (**trust OVR; win% moves ±10 between neighbours**). R0 = real cabinet, no guarantee.

| stage 5 (¤2,360) | OVR5 | win% |
|---|---|---|
| R0 no guarantee | 81.2 | 15% |
| F0 N2 / N4 (free) | 90.3 / 91.0 | 53% / 53% |
| F50 N2 / N4 | 89.7 / 89.1 | 49% / 43% |
| F100 N2 / N4 | 88.0 / 88.6 | 48% / 48% |
| (slice 4, fee ¤200, N4) | ~86 | ~17-22% |

Stage 2 (the first stage it can matter, ¤920): R0 75.5 -> 77.8-80.2 for every cell.

## Reading
1. **Any cheap guarantee is worth ~+7 to +10 OVR over the plain cabinet** (81 -> 88-91 at stage 5; +2 to +5 at stage 2) and takes a stage-5 team from 15% to 43-53%.
2. **How many cards (2 vs 4) hardly matters** (within ±1 OVR): the buyer buys one or two, so two good cards are enough. Prefer **2** (smaller, clearer UI, less breaking of the ordinary shop's role).
3. **The fee matters monotonically but gently inside ¤0-100** (about 1-2.5 OVR from free to ¤100) and steeply beyond it (¤200 gave ~86). A once-per-stage FREE guarantee is best; ¤50-100 is acceptable; do not go to ¤200.
4. This is one guarantee per stage, with the cabinet's own buyer rule (wait for fifth+6). Several guarantees per stage, a different band (88/92) and a stronger opponent are not tested. A free tier, if given, should still be a visible, priced choice so the player decides what to pay for.

## Proposal for E2 (not implemented; for the owner)
Once per stage, free (or ¤50): "scout the top band" = re-roll the cabinet and add **2** cards of OVR >= 90 the player can afford, prices shown first; available from stage 2. The ordinary refresh stays as is (it measured as no help). Re-run after skills/coaches are changed (the guarantee makes the best-player lane even stronger, so it widens the gap to the other lanes).
