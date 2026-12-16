# Academy D1: would training equipment amplify the gold -> growth economy?

Status: **read-only measurement, 2026-12-15, Code Puppy.** No game rule, price or constant was changed, and no equipment
exists in the game. The three equipment scenarios below are hypotheticals used to size the question that
`docs/design/ACADEMY-PHASE0-AUDIT.md` section 3 (D1) says must be answered before any equipment ships (AC2/AC3).

Reproduce: `node scripts/measure/academy-d1-equipment.mjs` (about 1 s, deterministic, two runs byte-identical).
It imports the real `trainingRules.js` and runs the real `settleHosted()` with a fake match result, so the real taper and
the real weekly paid-game cap decide the gold.

## Results

**A. Hosted-league gold income** (200 accounts x 8 weeks each, one settle window per week):

| win rate | gold / week | gold / day |
|---|---|---|
| 30% | 136 | 19.5 |
| 50% | 174 | 24.9 |
| 70% | 211 | 30.2 |
| 90% | 250 | 35.7 |

**B. Gold to spend one card's whole growth budget** (`TIER_BUDGETS`, real `xpRequired` ladder, cheapest attribute first,
typical pre-training rating per tier): 1,200-1,420 XP per card, i.e. about **1.6k-2.9k gold** depending on camp length
(elite camps are the cheapest per XP, warm-ups the dearest).

**C. Hypothetical equipment, a squad of 8 "good" cards on full-day camps:**

| scenario | burn / day | days to cap squad | gold to cap squad | hosted (50% win) covers |
|---|---|---|---|---|
| none (2 slots, shipped) | 300 | 53.8 | 16,128 | 8% of burn |
| +1 slot | 450 | 35.8 | 16,128 | 6% |
| +2 slots | 600 | 26.9 | 16,128 | 4% |
| sessions 25% shorter | 400 | 40.3 | 16,128 | 6% |
| +10% XP per session | 300 | 48.9 | 14,662 (91%) | 8% |

## What this says

1. **Slots and shorter sessions change the speed, not the total.** The whole-squad cost is fixed by the budgets and the XP
   ladder (16,128 gold either way); equipment only gets a player there sooner. Growth stays inside `TIER_BUDGETS`
   and `ATTR_CEILING`, so none of these raises a card's ceiling. D1's rule "equipment never bypasses the caps" holds by
   construction for them.
2. **Only an XP-efficiency item changes the exchange rate:** +10% XP makes the same budget 9% cheaper. It still cannot
   raise the cap. If equipment gets a budget-neutral multiplier, this is the one to cap hardest.
3. **Hosted gold cannot fund any of it.** Hosted income is 20-36 gold/day, 6-12% of what the two shipped slots burn on full-day camps (300/day), and less with more slots.
   So the worry in B47 ("offline play -> strength -> gold -> more training, a loop") is closed by the weekly cap, not by
   anything equipment does. Gold for training has to come from other modes.
4. **The older B47 numbers are out of date.** `b47-hosted-league-economy.md` says a hosted day pays 195 (50% win), 65% of
   two full-day camps, and ~279 for a strong squad (93%, "nearly self-funding"). That table ignores the weekly cap. The
   weekly counter counts every taper game that pays anything, XP-only games included, so the 25 paid games run out in
   about a day and a quarter, and hosted pays half of ranked (`PRICE_SHARE` 0.5). Shipped reality is about 25 gold/day at 50%
   win. This script is the current number; the B47 doc was left as written.

## Not measured (so this does not say equipment is safe)

- **Other gold sources** (ranked, My Team season, daily tasks, recycling cards). Point 3 only says hosted cannot fund
  equipment. If those sources pay enough, the faster rate is just faster, which is the only effect left (points 1-2).
- **The item prices.** No equipment has a price, so there is no gold-sink or payback figure. Point 1 says total cost does not change;
  a purchase price is extra gold out and would need its own number.
- **Real play.** Scenarios are arithmetic on the shipped constants, not player behaviour. The budget walk assumes the
  cheapest attribute first (a lower bound on cost) and typical ratings per tier, not measured card pools.
- **Equipment that raises a budget or ceiling.** Excluded on purpose; D1 already forbids it.

## Suggested limits if D1 is approved (an opinion, not a decision; the owner decides)

Prefer slots and session time (speed only). Put a single combined cap on all equipment ("capacity and equipment stack
under one ceiling", the audit's P1) and keep any XP multiplier small, since it is the only lever on cost per point.
