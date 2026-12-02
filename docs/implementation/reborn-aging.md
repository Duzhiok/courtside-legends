# Reborn aging and growth carry (audit, measured design, first slice)

Status: **shipped as a first slice** (decline for heroes without real later cards + the growth carry fix). Open decisions are at the end.

## Audit: what was there

- `declineWithoutHistory` (`js/engine/develop.js`) is **not Reborn's**. It belongs to the Career league rosters (`advancePlayerOneYear`). Reborn never calls it.
- Reborn changes a hero's card at rollover only through `nextSeasonCard` -> `buildPlayerCard`:
  - **historical hero with a real next row**: that real card (real decline is already in the data) plus carried growth.
  - **fictional / custom hero**: the *original generated card*, `age + N`, plus carried growth. **No decline at all**; at 33+ the growth table gives 0 levels, so he simply stops.
  - **historical hero past the end of his real career**: *not* "the last real card" as a comment claimed, but the card of the season he **started** in, with the age frozen: a 1996 bench player whose real career ended in 2000 came back in 2001 as his 1996 self.
- **Growth did not accumulate** for fictional/custom heroes. `GROWTH_CARRYOVER = 0.5` means "half of a season's gain is carried into next year's *real card*". They have no real card: every season is rebuilt from the same base plus half of last season's deltas, whose fixed point is one season's gain. A trained, full-minutes custom rookie ended his career about **+1 per trained attribute** above where he started. This also explains why potential ceilings were practically unreachable and why an ordinary rookie could not grow into a star.

## Measured: what real careers do

`scripts/measure/aging-curves.mjs`: 8127 pairs of consecutive seasons of rotation players (>= 15 mpg and >= 30 games in both), 1986-2025, mean change of each rating by age.
**Caveats, stated not corrected:** the roster rows carry no age, only 39 players have a known birth year, so age is the project's own estimate (20 + years since his first season in the data); a rookie is really 19-23, which blurs the buckets by about a year. Survivor bias: men who stayed in the rotation declined less than men who left, which is the right reference class for a hero who keeps playing.

| class (attributes) | 27-28 | 29-30 | 31-32 | 33-34 | 35+ | raw data it was fitted to (same bands) |
|---|---|---|---|---|---|---|
| wind (stamina) | -1.4 | -3.6 | -3.0 | -3.8 | -3.6 | -1.4 / -4.4 / -2.5 / -4.3 / -4.0 |
| engine (rebound, steal) | -1.3 | -2.5 | -2.5 | -3.0 | -3.0 | rebound -2.0 / -2.7 / -2.6 / -4.7 / -4.0, steal -1.4 / -2.7 / -2.5 / -2.6 / -1.1 |
| legs (speed) | -0.4 | -2.2 | -1.4 | -1.5 | -1.0 | -0.2 / **-3.0** / -0.3 / -1.6 / -1.0 (explosion goes first, then a milder slide) |
| skill (scoring, mid, paint, clutch, block, defense) | -0.9 | -1.0 | -1.5 | -2.2 | -2.0 | steady slide |
| body (strength) | 0 | 0 | -0.3 | -1.2 | -1.0 | holds until 31 |
| craft (pass) | 0 | 0 | -0.5 | -1.0 | -1.2 | -0.1 / +1.1 / -0.9 / -1.3 / -1.1 |
| mind (iq) | 0 | 0 | -0.3 | -0.8 | -0.8 | -0.3 / +1.3 / -1.0 / -0.9 / -0.6 (the last to go) |
| shooting (three) | 0 | 0 | 0 | -0.5 | -0.8 | +0.7 / +0.2 / +0.3 / -0.6 / -0.8 (held to 32) |

**The first version had four classes** (engine, skill, craft, body) and put speed with stamina and the three with passing and IQ. The raw data says otherwise: from 33 stamina falls about 3.8 a year and speed about 1.3, the three does not move until 32, IQ outlasts passing. The table now has the eight classes the data supports (the measure script prints the model under the data so a drift is visible). A step is never positive: age never raises a rating, a veteran's IQ or shooting only grows if he trains and plays for it.

Single attributes are too noisy to use one by one (speed reads -3.0 at 29-30 and -0.3 at 31-32), so the table is the class mean, smoothed. Up to 26 the data shows growth (22 and under: +1 to +4 a year on most ratings, 23-24 about 0 to +1); that part is the growth system's job and is untouched.

## What changed

- `js/reborn/aging.js`: `agingStep`, `agingTotal` (summed, so it never depends on how many rollovers it took), `ageCard` (ratings, age, and the skills a body can no longer carry, through Career's own `pruneAgedSkills`, so a speed skill goes when the legs do and a craft skill stays).
- `buildPlayerCard`: a fictional/custom hero is aged from his start age to the season's age; a historical hero past his real career is his **last real card** aged by the years since (the rejuvenation bug).
- `growthCarryShare` (`reborn/contract.js`) + `carriedDeltas(entry, year, share)`: a hero with a real card next season keeps half; one **without** one keeps **all** of his growth. Career's use of `carriedDeltas` is unchanged (default share).

## Measured result (`scripts/measure/aging-career.mjs`, an all-round rookie from 20, full minutes, balanced training)

| age | 20 | 24 | 27 | 30 | 33 | 35 | 38 |
|---|---|---|---|---|---|---|---|
| OVR, trained | 64 | 65 | 66 | 64 | 61 | 57 | 52 |
| OVR, never trained | 64 | 64 | 64 | 61 | 57 | 54 | 48 |

At 38 the engine ratings average 36 and the craft ratings 60: the player has turned from a body into a brain. 51 is still above a real bench player (OVR 40-50), so a veteran is not worthless. Training offsets about 4 points by 38.

## Open decisions (superseded by docs/implementation/reborn-growth.md)

1. ~~Maintenance for veterans~~ and 2. ~~the growth table caps a career~~: both are handled by the offseason development slice (a veteran's points are pulled toward what is ageing; growth is bounded by potential and age, not a level cap).
3. **Retirement.** Nothing ends a career; a 45-year-old hero would still play.
4. ~~Derived percentages~~: measured and fixed in the growth slice (`followRatings`): ageing and training now reach the percentages and sub-attributes the engine reads.
5. Existing saves are not migrated: a save keeps playing, and its next rollover simply uses the new rules.
