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

## Limits

* Modest: 18% -> 14%. Prospects still almost never chase titles or mentor (age-driven bases); that is realism, not a bug.
* UNCALIBRATED spread (14). Chosen to be about the size of the existing per-dimension jitter.
* NOT measured: what it does to a DRAFTED generated man's later renewal price, who he picks in free agency, and the leaver rate once such men are on rosters for years. Those read `playerNeeds` and will differ
  from before for generated men only. The leaver script above cannot see it. A multi-season league run with generated classes is the missing measurement.
* This is only the data. The interview (what a scout can learn from asking) is not built; it is the next slice and now has something to read.
