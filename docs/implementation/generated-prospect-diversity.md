# Generated Prospect Diversity (B236)

Status: **Phase 0 (audit), Phase 1 (design) and the generator/growth/draft part of Phase 2 done.** No production code changed. The Career-league path and league-level talent are still unmeasured (end of the document). One owner decision is needed before production parameters (location, below).

Raw numbers: `docs/implementation/prospect-diversity-s0.txt` (today's generator vs real rookies), `docs/implementation/prospect-candidate-s1.txt` (candidate).
Scripts: `scripts/measure/prospect-diversity-s0.mjs`, `prospect-candidate-s1.mjs`, `lib/prospectMetrics.mjs` (the shared yardstick), `lib/prospectModel.mjs` (the candidate model).

## Correction to the first version of this document

**The OVR numbers in the first version mixed two things.** `overall()` returns the 2K anchor (`ovr2k`, `ratingSource: "anchor"`) for a card that has one. 502 of the 1503 real
rookies (every one from 2010 on) do; a generated card never does. So "real OVR vs generated OVR" compared an outside number with a formula. All OVR below is the formula
for every card (`lib/prospectMetrics.mjs` `ovr`). The direction of the finding stands; the size changes:

| Real rookies | as first reported (mixed) | formula for all |
|---|---|---|
| OVR mean / sd | 59.2 / 12.1 | **56.1 / 9.0** |
| p10 / p50 / p90 | 45 / 55 / 76 | 45 / 55 / **69** |
| 2020s debut class OVR | 74 | **66** |
| 4-year realised gain (mean) | 7.7 | 6.8 |

Generated rookies: OVR mean 64.7, **sd 3.0**, p10-p90 61-69. So the generated class is still about **3x too narrow**, not 4x.
Also fixed in the same pass: a real man's position is the **card's** (`card.pos`, the five the game plays with); the roster row only has a coarse SG/SF/C mix (`PG` is 1306 of 23448 rows).

## Where the generator is used (one generator, three consumers)

| Consumer | Where | How much of it is generated |
|---|---|---|
| Reborn "fictional" identity | `js/reborn/identity.js` `generatedProspects`, `js/ui/reborn/creation.js` | **100%** at every start year (the list is filtered to `generated-*`); the screen lists **20** of them with their OVR and the player picks one |
| Career / My Team draft | `js/engine/leagueDraft.js` `createDraftState`, `advanceDraftRoundIfNeeded` | the top-up when the real debut class is smaller than the pick order; **every pick of a draft year after 2024** (the data ends in 2025) |
| Scouting intel | `js/career/gm/scoutingIntel.js` | same top-up rule |

Past 2025 a long Career drafts a league of nothing but generated players, so the shape of this distribution is the shape of the league's future talent.

## Phase 0: root cause

`js/engine/leagueDraft.js` `generatedProspect`: every one of the 14 attributes is `randomInt(48, 78)` (independent, uniform) plus a position bias of at most +-13 on a few attributes;
`scoutingFor`: `potential = mean of the 14 + (8..23)`. Consequences: averaging 14 independent numbers squeezes OVR (central limit); no latent type, so no attributes travel together;
position barely matters; body is barely linked to ability; era-blind; potential unrelated to type and never below +8.

Yardstick **R** = real debut rookies (first season in the data, 1986-2024, >= 20 gp, >= 10 mpg, n 1503). **G** = today's generator (1800 prospects, 5 years x 12 classes x 30).

| Measure | R (real) | G (today's) |
|---|---|---|
| OVR sd (formula) | **9.0** | **3.0** |
| Within-player range (max - min of the 14) | 57.7 | 31.8 |
| Peaks >= 15 above his own mean / holes >= 15 below | 2.9 / 2.4 | 0.75 / 0.75 |
| Mean abs correlation between attributes | 0.37 | 0.07 |
| Height -> rebound, weight -> strength | 0.75, 0.89 | 0.36, 0.45 |
| Rookie three-point rating 1980s -> 2020s | 32 -> 72 | 62 -> 63 |
| Ability bar met: rim_protector / dime_dropper / lockdown / clutch_killer / screen_master | 4% / 9% / 7% / 13% / 11% | 34% / 65% / 50% / 78% / 70% |
| Potential - OVR | realised +4y mean 6.8 (p10 -3, p90 19), survivors | mean 14.8, never below 8 |

By position: today's PG has rebound 64 and block 51 (real 20 and 26); today's C has three 53 (real 31) and speed 56 (real 46).

**Threshold check** (>= 40 gp / >= 20 mpg, n 575; >= 60 gp / >= 25 mpg, n 279): real OVR sd 8.0 and 7.9 (G 3.0); within-player range 64 and 67 (G 32); mean |r| 0.31 and 0.33 (G 0.07);
generated skill bars stay 2-5x the real rookies'. **The shape conclusions do not move; the mean does**: real OVR 56.1 / 61.8 / 64.6 for the three thresholds against 64.7 generated,
so against a rookie who really plays (25 mpg) the generated one is *not* too strong. The problem is shape, not level.

### What the audit does not show

- Correlations among real cards partly come from how a card is derived from a stat line (`seasonToCard`): iq~clutch 0.8 is two ratings built from related inputs. It shows structure exists; it is not a target to copy blindly. (The candidate below does copy it, because the engine's real players have it too; it is a choice, listed in the risks.)
- R is a survivor set (a rookie cut after 8 games is not in it); real stamina for rookies partly reflects minutes played.
- Real rookies carry no potential in the data. The only real reference is what a rookie became (survivors only).

## Phase 1: design

**A latent-factor model of real rookies, fitted offline, sampled deterministically.** Not eight hand-written archetype tables, and not a second attribute system.

```
x = positionMean + eraCurve(year) + L[position] * z + noise        z ~ N(0, I_5), scaled by 1.8 for a "special" (20% of prospects)
```

- **Variables:** the 14 Reborn attributes plus `heightCm` and `weightKg`, so body and ability move together (the model reproduces corr(weight, strength) 0.88, corr(height, rebound) 0.74).
- **Position:** one mean vector and one 5-factor loading matrix per position. The generator keeps drawing the position uniformly, as today (not changed here).
- **Era:** a smooth curve in the year added to the means, **fitted per position**: a line, a bend (`t = (year - 2005) / 20`, clamped to 1986-2024) and a knee at 2012 (rookies keep climbing faster than a quadratic allows after the three-point revolution). Years after the data keep the 2024 shape. Two earlier versions were measured and dropped: coarse buckets (about 15 rookies per position and five years: too few) and a pooled quadratic (2020s OVR 60 against 66 real; with the knee but pooled, guards' three-point rating came out ~7 too high and bigs' ~10 too high in the 1980s-90s).
- **Types are regions of factor space, not a list.** The project's `ARCHETYPES` (`js/reborn/customPlayer.js`) are used only to *name* what comes out (cosine of a man's deviation from the class mean with each archetype's centred weights; below 0.35 means all-rounder). So there is still one set of archetype definitions.
- **Specials:** with probability 0.2 the factors are scaled by 1.8: a few are much better and much worse than the class. Fitted to the real right tail (best of 30: 85 real, 85 candidate; p99 75 real, 77 candidate), not hand-set. This is a shape parameter and is the least principled number in the model.
- **Rating clamp** 20-99, ratings rounded, body rounded. The derived engine fields still come from `completeProspectCard`, unchanged.
- **Size:** 5 positions x (16 means + 16x5 loadings + 16 noise + 16x3 era coefficients), about 800 numbers, 5-6 KB at one decimal.
- **Determinism:** one `seededStream(seed|generated-year-index)` per prospect, as today, so ids stay `generated-<year>-<index>` and only the card changes. Fixed seed -> same class.
- **Potential:** drawn separately from the type: `room = 3 + 22 * u^1.6`, scaled up for the young and down for the already-good. First guess (mean gap 11.6, p10 4, p90 22, never below 2). **Not calibrated**: it has to be tuned against the growth system (Phase 2).
- **Not touched:** historical cards, saved heroes (`identity.generated` stores the card), a Career draft already in progress (`draft.prospects` is stored), the B201 gates, custom-player budgets.

### Compatibility (hard constraints for production)

1. A new generator changes who `generated-1996-7` is. It may only be used for runs/classes created after the switch: a version flag stored with the new run (Reborn) and with the draft class (Career). An existing run keeps its stored card; an already-drawn draft class is never re-rolled.
2. The model file becomes data in `js/data/` plus a small sampler in the engine; the fit script (`scripts/measure`) regenerates it from `roster.json`. No runtime dependency on the roster contents.

## Phase 2 (so far): the candidate on a held-out sample

The model is fitted on the real rookies with an even index (752) and judged on the odd ones (751), so it is not graded on its own training data. 5-factor fit explains 84-89% of the variance per position.

| | real (held out) | candidate | today's |
|---|---|---|---|
| OVR mean / sd | 56.0 / 9.0 | 55.9 / 8.2 | 64.7 / 3.0 |
| OVR p10 / p50 / p90 | 45 / 55 / 69 | 45 / 56 / 66 | 61 / 65 / 69 |
| Best of a 30-prospect class / p99 | 85 / 75 | 85 / 78 | 73 / 71 |
| Within-player range | 58.1 | 56.5 | 31.8 |
| Peaks / holes (>= 15 off his own mean) | 2.9 / 2.4 | 2.9 / 2.6 | 0.75 / 0.75 |
| Mean abs attribute correlation | 0.37 | 0.36 | 0.07 |
| Height -> rebound, weight -> strength | 0.75, 0.89 | 0.74, 0.88 | 0.36, 0.45 |
| PG rebound / C three / C speed | 20 / 31 / 47 | 25 / 36 / 47 | 64 / 53 / 56 |
| Rookie three-point rating 1986 -> 2024 | 31 -> 72 (decades) | 32 -> 73 | 62 -> 63 |
| Rookie OVR by era (formula) 1980s / 90s / 00s / 10s / 20s | 53 / 53 / 51 / 59 / 66 | 52 / 54 / 54 / 56 / 62 | 65 everywhere |
| Ability bar: rim_protector / dime_dropper / lockdown / clutch_killer / thief | 4 / 9 / 6 / 12 / 8 % | 5 / 15 / 11 / 20 / 12 % | 34 / 65 / 50 / 78 / 21 % |
| Archetype mix: all-rounder | 23% | 20% | 36% |
| **Best of the 20 the creation screen lists** (median / p10 / p90) | 72 / 68 / 78 | **72 / 66 / 79** | **70 / 69 / 72** |

What is still off: OVR sd 8.2 against 9.0 (the upper middle, p90 66 against 69); **the 2020s rookie OVR 62 against 66**; clutch_killer 20% and dime_dropper 15% a little high; and **a residual in the early eras**: three-point rating of power forwards 1986-99 is 42 against 26 real (centers 29 against 22), because the per-position curve has about 45 early PFs to learn from. From 2012 on every position is within about 5 (2020-24: PG 75 real / 74, SG 76 / 78, SF 74 / 79, PF 68 / 74, C 59 / 59; section 14 of the output).

### The one decision: where the class sits (location)

The model's own location is era-faithful (median OVR about 55). Today's class sits at 65. Moving the candidate to a median of 65 keeps the shape (sd 8.0, range 57) **but moves the skill bars with it**:

| Ability bar met | real rookies | A: era-faithful (median 55) | B: pinned to 65 (+9.4 on every attribute) |
|---|---|---|---|
| clutch_killer | 12% | 20% | **75%** |
| lockdown | 6% | 11% | **34%** |
| thief | 8% | 11% | **28%** |
| glass_cleaner | 15% | 24% | 33% |

The bars are absolute thresholds, so lifting the whole class lifts everyone over them: **B recreates the "skills for everybody" problem through the back door.** Strength and skill rarity cannot both be kept by shifting.

- **A (recommended):** era-faithful. Skill rarity matches real rookies. The creation screen lists **20** prospects with their OVR and the player picks, so the *chosen* hero's strength barely moves: best of 20 has a median of **72** (today's: 70), with a wider spread (p10 66 - p90 79 against today's 69-72). Only the *random* draw (the Reborn "random rookie") drops, from a median 65 to 55: what a real rookie is. A weak random draw is a harder start by design; a player who wants a strong hero picks one.
- **B:** same strength as today for a random draw, skills nearly as cheap as today, and the *chosen* hero gets much stronger: best of 20 has a median of **80** (real rookies 72, today 70).
- (C, not measured: pin the median partway, e.g. +4, as a compromise. Cheap to measure if A feels too weak.)

This changes how hard the first Reborn seasons are and what a Career draft pick is worth, so it is an owner call, not an engineering one.

## Phase 2: growth and the draft (`prospect-growth-s2.mjs`, `prospect-growth-s2.txt`)

Today's prospects and the candidate (era-faithful), 30 heroes each for the 1996 and the 2016 start, ten seasons through the **real** Reborn pipeline (`applyGameGrowth` per game, `developOffseason` at each rollover, aging and `followRatings`).
The season log is a stat line derived from each card (a rebounder rebounds): an assumption of the measurement, stated in `lib/growthCareer.mjs`. Two profiles: 20 mpg with training, 30 mpg automatic.

| | today's (rotation, trains / starter, AUTO) | candidate (same) | real rookies who stayed |
|---|---|---|---|
| OVR year 1 -> year 5 -> year 10 | 64.9 -> 71.3 -> 72.1 / 64.9 -> 71.2 -> 72.3 | 52.3 -> 58.0 -> 57.7 / 52.3 -> 58.0 -> 58.0 | |
| Gain after 4 years: mean (p10 / p90) | 6.4 (5 / 8) / 6.3 (5 / 7) | 5.8 (4 / 8) / 5.7 (4 / 7) | 6.8 (-3 / 19) |
| Gain after 9 years: mean (p10 / p90) | 7.2 (3 / 11) / 7.4 (4 / 11) | 5.4 (2 / 10) / 5.7 (2 / 10) | 7.1 (-6 / 21) |
| Within-player range, year 1 -> year 10 | 32.0 -> 40.4 / 32.0 -> 37.1 | **57.5 -> 66.0 / 57.5 -> 63.2** | |
| Rank of his own attributes kept (Spearman) | 0.87 / 0.89 | **0.96 / 0.97** | |
| Same archetype at the end | 63% / 68% | 62% / 80% | |
| Share of the ceiling room used by year 10 | 50% / 52% | 51% / 53% | |

- **Specialisation survives, it even sharpens.** The candidate's strengths stay his strengths (rank correlation 0.96-0.97) and the gap between his best and worst attribute widens. Today's prospects are noise at the start, and development rewrites that noise (0.87-0.89).
- **Mean growth is a little low for the candidate** (+5.4 against the real +7.1; real is survivors only, so it is biased up). Today's matches the real mean but starts 13 points higher.
- **The spread of outcomes is narrow for both generators** (p10-p90 about 4-8 after four years, real -3 to +19). This is the growth system (an age-based budget, one profile for everybody), **not the generator**: both do the same. A real career has busts and breakouts mostly because minutes and roles differ; a fixed profile cannot show that. It is a limit of this measurement and a known property of `development.js`, listed, not fixed here.
- **Potential barely binds a hero** (about half the room is used in ten years), so the potential draw matters little for a Reborn hero's development; it still decides the displayed ceiling and the Career draft's view of a prospect. Its calibration therefore stays a first guess.

### The draft ladder (mean OVR of the 1st / 5th / 15th / 30th prospect of a class of 30)

| | 1st / 5th / 15th / 30th |
|---|---|
| Real debut classes (38 years, the best 30 who played) | 74 / 63 / 56 / 51 |
| **Candidate** | **73 / 62 / 55 / 42** |
| Today's | 71 / 68 / 65 / 59 |

Today's ladder is nearly flat: the 30th prospect is a 59 and the 5th a 68, so **a draft pick buys almost nothing**. The candidate has the real shape (a steep top, a long tail). Its 30th is lower than the real 51 because the real column only counts rookies who played at least 10 mpg (a floor); that is a difference in what is being counted, not a defect to fix.

## Phase 2: the Career league path (`prospect-league-s3.mjs`, `prospect-league-s3.txt`)

Found by reading the code, then measured. **In the Career league a generated rookie is a rating-only card with no potential and no ceilings**: the draft clones `prospect.player` (so the scouting `potential` never reaches the card), and every summer
`advancePlayerOneYear` sends a card with no real later season to `declineWithoutHistory` (`js/engine/develop.js`). That rule is the same for every type: up to age 25 it adds +1..+3 to scoring, three, mid, paint, defense, iq and pass and +0.5 to
speed and stamina; rebound, strength, steal, block and clutch do not move; from 26 on, a noisy plateau, then decline; no ceiling. (`attributeCeiling` for the user's own players falls through to the 99 wall for the same reason.) After 2025 every Career draftee is like this.

2400 prospects per generator (draft years 2026 and 2031), 15 summers through the real function:

| | today's | candidate (final era model) | real rotation seasons 2015-2024 (the better half of a league) |
|---|---|---|---|
| Cohort mean OVR, year 1 / 5 / 8 / 11 / 15 | 64.6 / 69.9 / 71.2 / 71.1 / 69.5 | 60.8 / 65.9 / 67.1 / 67.0 / 65.3 | 69.2 |
| Cohort OVR sd (year 1 / year 8) | 3.0 / 3.4 | 7.4 / 7.4 | 6.4 |
| Stars (OVR >= 75), year 5 / 8 / 11 | 7% / 17% / 18% | 12% / 16% / 16% | 17% |
| Scrubs (OVR < 45), year 8 | 0% | 1% | 0% (rotation only) |
| Within-player range, year 1 / 8 / 15 | 31.9 / 36.2 / 49.2 | 57.9 / 61.3 / 64.5 | |
| Own-attribute rank kept (year 3 / 8 / 11 / 15) | 0.96 / 0.87 / 0.82 / 0.64 | 0.99 / 0.96 / 0.93 / 0.81 | |

- **The candidate league has the real shape**: a spread of 7.4 (real modern rotation 6.4) against today's 3.0-3.4, and as many stars as the real modern league (16% against 17%). A league of today's prospects is a **flat league**: everybody is a 71, the 5th and 30th draft picks are the same player, there are no scrubs.
- **The level is not the problem I first suspected.** The candidate's peak (67) sits about 2 below the modern real rotation (69.2) and today's (71.2) about 2 above it; the candidate misses mainly in the era (2020s rookie OVR 62 against 66, section above), not in the shape.
- **The type-blind growth rule is a side effect we inherit, not one B236 creates.** Over the years it moves every center's three-point rating from 60 to 69 and every point guard's from 74 to 82 while rebound and strength stay frozen; today's generator is hit the same way. It is why the rank-kept column falls to 0.81 by year 15. A type-aware `declineWithoutHistory` (and carrying the potential to the card as `ceilings`, which the custom-player code already honours in `attributeCeiling`) is the natural next fix for the Career league; it belongs to B236's later phase, not to the generator.

## Phase 2: custom-player budget fairness (`custom-vs-candidate-s4.mjs`, `custom-vs-candidate-s4.txt`)

The custom origins were priced against today's generated 1996 rookies ("an ordinary rookie all-rounder is about the rookie median"). Percentile of the custom player's formula OVR (1996 start, all eight archetypes) in three populations:

| Origin (OVR range over the archetypes) | real debut rookies 1994-98 (median 50) | today's generated (median 65) | candidate (median 52) |
|---|---|---|---|
| Undrafted (52-62) | p61-p88 | p0-p17 | p48-p90 |
| **Rookie (57-66), all-rounder 64** | p79-p89, **all-rounder p89** | p0-p59, **all-rounder p38** | p72-p95, **all-rounder p93** |
| Top prospect (60-68) | p86-p89 | p5-p83 | p84-p97 |
| Generational (65-73) | p89-p98 | p50-p100 | p94-p99 |

- **The custom origins were always strong against *real* rookies** (an ordinary all-rounder is p89 among 1994-98 debut rookies and was p89 before this work too). The "about the median" calibration held only against today's generated class, which is itself about 15 points above the real 1994-98 rookies (median 65 against 50). Under candidate A the custom player stands where he always stood against reality: **at the top of the class, not the middle**. This is not B236 making custom players stronger; it removes the inflated yardstick that hid it.
- **Nothing is changed.** The standing decision (no origin rebalance until the experience is judged by play) stands. What B236 adds is the number to judge it by: under A, an undrafted custom hero is about a median-to-p90 rookie, a "Rookie" origin is a top-10% rookie, a generational one is a top-1-in-20. If the owner wants the origins to mean "average / good / star" **relative to peers**, the budgets (330 / 400 / 440 / 520) would have to drop; that is a separate, explicit decision.

## What is not measured yet

- **A real-games Reborn season** with a candidate hero (A and B), to see first-season difficulty in games and not in ratings.
- **The potential calibration**, the "specials" parameters, and the 20 mpg floor of the real yardstick.
- **The early-era power-forward / center three-point residual** (above): matters for Reborn 1986-2011 fictional starts, not for post-2025 Career.
- **Position-specific growth** for the Career league (see above).

## Next (needs your location choice, A or B, before anything else)

Production work is **not** started: when A/B is decided, the next step is a version-flagged generator in `js/` (data file + sampler, the fit script regenerating it), then tests (determinism, version flag, old saves and drawn classes untouched, shape bounds) and a browser check of the creation screen. Whether the Career-league growth rule is made type-aware in the same change or as a follow-up is a second, smaller decision for you.
