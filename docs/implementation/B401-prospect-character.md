# B401 follow-up: a generated prospect gets a GM-layer character (`needsBias`) (2026-12-29)

## Why

B277 rejected "private interview" because (1) most need dimensions had no consumer and (2) a generated prospect has no `personality`/`intangibles`, so every dimension
read the default 50 and two random prospects shared a focus pair 18% of the time. (1) stopped being true with B400-FA1 and the B401 contract wiring.
This fixes the data side of (2).

## What it is, and what it is NOT

`personality` / `intangibles` are read by GameSim (`sim.js`: ego, fiery, calm, tempFocus), chemistry and skills. Giving a prospect those would change games, which
the Owner's constraints rule out without calibration. So the prospect gets a different field:

* `needsBias`: `{ [need]: -14..14 }`, a seeded offset per need except `development` (that one is a fact about age). Derived from the existing `jitter` hash of his own id, stamped
  once at generation (v2 only: a v1 draft is bit-for-bit what it was), so a save round-trip keeps it (`|| 0` stops a rounded `-0` becoming `0` after JSON).
* Only `playerNeeds` reads it (clamped to the spread). Nothing in GameSim, chemistry, skills or the rating draws sees it; `tests/needsBias.test.js` plays the same generated
  men with and without it and the game is byte-identical (the test fails when a real rating is changed in the stripped arm, so it is not vacuous).

## Measured (scripts/measure/gm6-interview.mjs, 1800 generated prospects)

| | before | after |
|---|---|---|
| distinct focus pairs | 17 | 33 |
| biggest single pair | 25% | 17% |
| two random prospects share a pair | 18% | 14% |
| "wants to grow" as a focus | 98% | 89% |

`scripts/measure/contracts-leavers-by-era.mjs` is byte-identical before and after (it measures real eras' historical men; no generated man is in it).

## What it does to the contract rules once he is on a roster (scripts/measure/needs-bias-leavers.mjs, 2000 men, same men with and without)

A man walks over "benched" only if his focus includes development, over "losing" only if it includes championship (contracts.js), and his price moves with financial / loyalty. So the effect on
leaver rates and prices is the effect on those focus shares, by age. No sim is needed: contractStance reads nothing else about his character.

| age | development focus | financial focus | loyalty focus | championship focus |
|---|---|---|---|---|
| 20 | 99.7 -> 93.5 | 52.8 -> 44.0 | 1.4 -> 3.3 | 0.0 -> 0.1 |
| 22 | 87.7 -> 72.1 | 53.1 -> 47.0 | 3.0 -> 8.0 | 0.0 -> 0.1 |
| 24 | 44.4 -> 34.0 | 56.2 -> 52.8 | 12.0 -> 14.8 | 0.0 -> 0.2 |
| 26 | 8.3 -> 7.0 | 57.9 -> 54.9 | 23.8 -> 23.0 | 0.0 -> 0.4 |
| 28 | 0.0 -> 0.0 | 53.3 -> 49.1 | 27.1 -> 25.4 | 0.0 -> 0.1 |

Reading it:
* Direction is toward FEWER walkouts over benching: up to -15 points of young men carry the development focus, so fewer are eligible for the "benched" reason. The absolute leaver effect is bounded by how often
  that reason fires at all (0-1 clubs in 87 club-seasons in the historical measure), so it is small, but it is real and it is one-way.
* Price: money-minded (x1.15) is 4-9 points rarer, loyal (x0.90) up to 5 points commoner, so a generated man is, on average, a little cheaper to re-sign than before.
* A generated man still almost never carries the championship focus (0.0-0.4%), so he never walks over a losing club. That was already true before this change; it is a property of the age-driven base
  for a man with the neutral card, and a separate question (it also means a generated star never asks for reinforcements). Not touched here.
* 63-78% of men get a different focus PAIR; the aggregate shares above move by at most 15 points, so most of the change is who has which second label, which is the point.

## Limits

* Modest: 18% -> 14%. Prospects still almost never chase titles or mentor (age-driven bases); that is realism, not a bug.
* UNCALIBRATED spread (14). Chosen to be about the size of the existing per-dimension jitter.
* The leaver/price effect above is derived from the focus shares, not from a multi-season league run with generated classes. It assumes the contract rules read only the focus, which is what contracts.js does; a
  full league run would also move through roster composition and the free-market weights (factorWeights reads the dims, not just the focus), which this does not capture.
* This is only the data. The interview (what a scout can learn from asking) is not built; it is the next slice and now has something to read.
