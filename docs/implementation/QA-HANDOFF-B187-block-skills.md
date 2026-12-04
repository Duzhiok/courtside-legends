# QA handoff — B187: block skills lose their minimum speed (`96a70a08`)

What changed: `rim_protector`, `not_in_my_house`, `block_artist` no longer need `minSpeed` (`js/data/skills.js`). Age cap, block floor and athleticism gate are unchanged. `ROSTER_SCHEMA` 73 -> 74.
What was measured: real-team calibration (6 matchups x 40 games) barely moves (blocks 5.0 -> 5.0, points +0.22). What was NOT measured: anything on cards that have no hand-written signature skills (Reborn / career / draft pool) — that is where the change lands, and it is the point of this pass.

## 1. Cache (browser, once)
- Open the game with an existing profile (old cards in IndexedDB). Expect the cards to rebuild once (schema 74), no console errors, no stale-card behaviour.

## 2. Who gets the skills now (Reborn / career hero)
For each case record: height, block, speed, age, and whether the three skills show on the card, in the skill tree (`?exp=skilltree`) and in the "why not" text.
| case | expect |
|---|---|
| custom hero 210cm+, block 85+, speed ~40, age 25 | all three skills available (before: `block_artist`, `not_in_my_house` blocked by speed) |
| same hero, block 60 | `rim_protector` not available (stat floor), reason names the block value |
| same hero, age 38 | none; reason is the age, never speed |
| 190cm guard, block 85 (unusual) | follows the same rule; no speed reason shown |
| big with steal 90, speed 45 | `thief` still blocked, reason names speed (steal skills were NOT changed) |
Check the reason texts never mention speed for the three block skills.

## 3. Real games — no drift
- Play 3 Reborn games with a 210cm+ high-block hero and 3 with a normal guard: blocks per 36 for the hero should be plausible (roughly 2-3.5 at block 80+, the real table in `scripts/measure/gamesim-calibration.mjs` output), not 5+. A guard's blocks must not change.
- Quick sim check: `node scripts/measure/gamesim-calibration.mjs 40` should still print blocks ~4.9-5.1 per team and the 80-100 block bin near the real column.

## 4. Regressions to look at
- Skill tree: nodes for the three skills move from "growing/capped" to "ready" for bigs; the price and the fragment spend still work; skill preparation (B185) text no longer says the body can't keep them for these bigs.
- Awakening: a big with elite block can now be offered these skills by the season epiphany; no duplicate award on re-settle.
- Old saves: a Reborn career saved before the change loads; skills already owned stay owned.

## Known limits
- Steal skills (`thief`, `glove`) keep their speed gate on purpose.
- `tests/rebornTacticalStatus` tilt test is a thin 16-game sample; if it flips, re-pick the seed prefix, it is noise (see the note in the test).
