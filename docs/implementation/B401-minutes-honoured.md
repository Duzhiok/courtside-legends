# B401 follow-up P0: the minutes a manager sets are honoured (2026-12-28)

## The finding

`autoRotateByMinutes` (js/engine/sim.js) picks "the man who is most over his minute budget" with a sort. Its two denominators were **swapped**: a man's minutes were divided by the
*other* man's target. After the opening stint every starter has the same minutes, so the sort reduced to "biggest target first": a man budgeted 10 minutes played on while the
36-minute star was the one looked at first. A low or middling target therefore barely bit; raising one worked (the loop already compared against his own pace). One line fixed it.
The earlier belief "the engine only partly honours targetMinutes, by design" was this bug, not a design.

## Dose-response on real seasons (scripts/measure/gm-minutes-dose.mjs, 3 seeds, 82 games, one top-5 man per club given each target)

| target | 2004 before | 2004 after | 1996 before | 1996 after |
|---|---|---|---|---|
| 8 | 21.3 | 17.0 | 23.6 | 18.1 |
| 12 | 21.2 | 15.9 | 23.5 | 16.0 |
| 16 | 21.2 | 20.0 | 22.4 | 18.5 |
| 20 | 24.2 | 23.7 | 22.8 | 22.2 |
| 24 | 25.7 | 27.3 | 25.1 | 27.6 |
| 28 | 27.4 | 28.8 | 24.8 | 25.4 |
| 36 | 32.0 | 33.0 | 35.1 | 35.2 |

(Real mpg of the steered man. Untouched top-5 men: 23.5 (2004) and 24.5 (1996) before; 21.8 and 25.8 after. Each cell n = 3 to 9 men; the 1996 target 28 row is noisy.)

A starter still plays his opening stint (about 14 to 18 minutes), so a target under that is a floor-limited request, not a bug. Bench-band men (rank 6 to 8) follow the dial
closely (1996, target 8: 10.7 before, 8.5 after; target 12: 13.5 before, 12.3 after). The other top-8 men move by at most about 2 minutes, so the minutes go to the deep bench, not to a rival.

## League-wide, nobody steered (scripts/measure/gm-minutes-league.mjs, 3 seeds per year)

* mpg by rank moves by about 1 or less (1996 rank 1: 29.0 to 29.7; 2004 rank 5: 22.7 to 21.6; 2014 rank 1: 29.7 to 30.1).
* corr(club top-8 overall, win rate) is unchanged: 1996 0.599 to 0.576, 2004 0.264 to 0.266, 2014 0.677 to 0.697. Players still decide the league.
* One visible change: the share of top-5 men who play under 20 minutes went 1.8% to 8.3% (1996), 5.3% to 18.4% (2004), 0.9% to 1.3% (2014). These are men whose club budget
  already said so (a low `targetMinutes` for a top-5 man); the swapped sort was hiding it. Not touched here: if a season should look more like real 5th men, that is the budget
  table in js/data/playerMinutes.js, a separate calibration.

## The promise loop (scripts/measure/gm-role-talk.mjs, 2014, 3 seeds, s1-keep)

Held-back men asked (a real talk) 81% of the time instead of 36%; promises kept 81, broken 5 (was 39 kept, 9 broken). s1-break: median season mpg 12.0.

## Tests

* New: tests/autoRotateOwnTarget.test.js (2 tests; both fail on the old sort, pass on the new).
* Re-pinned with dated notes: tests/fixtures/simGolden.json, tests/coachPersonality.test.js (all three arms moved).
* Re-seeded, assertions unchanged: highlights test 27 (seeds 4 and 6: about one in four seeds has a late go-ahead basket), rebornTakeoverKind test 10 (6 of 10 seed names arm all 10),
  nerveBlade (pooled over three seed bases: bases 1..51 read 1.39 to 2.22x cold-share, mean 1.7x; base 1 alone was 1.39x against a 1.4x bar).

## Not done

Targets under a starter's opening stint (about 14) still cannot be reached; a "do not start him" rule was tried and dropped (not needed for promises, which raise minutes).
