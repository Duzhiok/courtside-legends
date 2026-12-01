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

| class (attributes) | 27-28 | 29-30 | 31-32 | 33-34 | 35+ | reading |
|---|---|---|---|---|---|---|
| engine (stamina, rebound, speed, steal) | -1.3 | -2.5 | -2.5 | -3.0 | -3.0 | goes first and furthest (stamina -4.4 a year at 29-30 in the raw data) |
| skill (scoring, mid, paint, clutch, block, defense) | -0.9 | -1.0 | -1.5 | -2.2 | -2.0 | steady slide |
| craft (three, pass, iq) | 0 | 0 | -0.5 | -1.0 | -1.2 | holds until about 30 |
| body (strength) | 0 | 0 | -0.3 | -1.2 | -1.0 | holds until 31 |

Single attributes are too noisy to use one by one (speed reads -3.0 at 29-30 and -0.3 at 31-32), so the table is the class mean, smoothed. Up to 26 the data shows growth (22 and under: +1 to +4 a year on most ratings, 23-24 about 0 to +1); that part is the growth system's job and is untouched.

## What changed

- `js/reborn/aging.js`: `agingStep`, `agingTotal` (summed, so it never depends on how many rollovers it took), `ageCard` (ratings, age, and the skills a body can no longer carry, through Career's own `pruneAgedSkills`, so a speed skill goes when the legs do and a craft skill stays).
- `buildPlayerCard`: a fictional/custom hero is aged from his start age to the season's age; a historical hero past his real career is his **last real card** aged by the years since (the rejuvenation bug).
- `growthCarryShare` (`reborn/contract.js`) + `carriedDeltas(entry, year, share)`: a hero with a real card next season keeps half; one **without** one keeps **all** of his growth. Career's use of `carriedDeltas` is unchanged (default share).

## Measured result (`scripts/measure/aging-career.mjs`, an all-round rookie from 20, full minutes, balanced training)

| age | 20 | 24 | 27 | 30 | 33 | 35 | 38 |
|---|---|---|---|---|---|---|---|
| OVR, trained | 64 | 65 | 66 | 64 | 61 | 57 | 51 |
| OVR, never trained | 64 | 64 | 64 | 61 | 57 | 53 | 47 |

At 38 the engine ratings average 36 and the craft ratings 60: the player has turned from a body into a brain. 51 is still above a real bench player (OVR 40-50), so a veteran is not worthless. Training offsets about 4 points by 38.

## Open decisions (not made here)

1. **Maintenance for veterans.** The age table gives 0 levels from 33, so a veteran cannot train. "Train and equip your way to a longer career" currently means the gains made at 27-32 persist (now carried in full) and nothing more. Giving 33+ a maintenance level changes a table Career shares; it needs its own decision.
2. **The growth table caps a career.** Levels per season (4, 3, 2, 1, 0 by age band) add up to at most about 29 attribute points over a career, and only three attributes train at a time, so the measured trained all-round hero gained **+2 OVR** by 27 (64 to 66). Potential budgets above that are unreachable, so "an ordinary rookie becoming a 90 OVR star" is impossible by development however high the potential is. Not changed; it is the same question as the existing potential-versus-star observation, now with the mechanism named.
3. **Retirement.** Nothing ends a career; a 45-year-old hero would still play.
4. **Derived percentages.** Ratings age, but shooting percentages on a generated card (`prospectCard.js`) are derived once at creation; the sim reads the ratings directly (`.three`, `.speed`, ... 21 places), so decline does matter in games, but a precise check of percentage-based paths was not done.
5. Existing saves are not migrated: a save keeps playing, and its next rollover simply uses the new rules.
