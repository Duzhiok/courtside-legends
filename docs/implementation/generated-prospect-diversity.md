# Generated Prospect Diversity (B236)

Status: **Phase 0 (audit) and Phase 1 (design) done, Phase 2 (candidate measurement) started on the generator itself.** No production code changed.
Growth/draft/league-level Phase 2 checks are still open (see the end). One owner decision is needed before production parameters (location, below).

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
- **Era:** a smooth quadratic in the year (`t = (year - 2005) / 20`, clamped to 1986-2024) added to the means, shared by all positions. Years after the data keep the 2024 shape. (Buckets were tried first: about 15 rookies per position and five years is too few.)
- **Types are regions of factor space, not a list.** The project's `ARCHETYPES` (`js/reborn/customPlayer.js`) are used only to *name* what comes out (cosine of a man's deviation from the class mean with each archetype's centred weights; below 0.35 means all-rounder). So there is still one set of archetype definitions.
- **Specials:** with probability 0.2 the factors are scaled by 1.8: a few are much better and much worse than the class. Fitted to the real right tail (best of 30: 85 real, 85 candidate; p99 75 real, 77 candidate), not hand-set. This is a shape parameter and is the least principled number in the model.
- **Rating clamp** 20-99, ratings rounded, body rounded. The derived engine fields still come from `completeProspectCard`, unchanged.
- **Size:** 5 positions x (16 means + 16x5 loadings + 16 noise) + 32 era coefficients, about 600 numbers, 4 KB at one decimal.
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
| OVR mean / sd | 56.0 / 9.0 | 55.2 / 8.0 | 64.7 / 3.0 |
| OVR p10 / p50 / p90 | 45 / 55 / 69 | 45 / 55 / 65 | 61 / 65 / 69 |
| Best of a 30-prospect class / p99 | 85 / 75 | 85 / 77 | 73 / 71 |
| Within-player range | 58.1 | 56.1 | 31.8 |
| Peaks / holes (>= 15 off his own mean) | 2.9 / 2.4 | 2.8 / 2.5 | 0.75 / 0.75 |
| Mean abs attribute correlation | 0.37 | 0.37 | 0.07 |
| Height -> rebound, weight -> strength | 0.75, 0.89 | 0.74, 0.88 | 0.36, 0.45 |
| PG rebound / C three / C speed | 20 / 31 / 47 | 25 / 35 / 46 | 64 / 53 / 56 |
| Rookie three-point rating 1986 -> 2024 | 31 -> 72 (decades) | 34 -> 67 | 62 -> 63 |
| Rookie OVR by era (formula) 1980s / 90s / 00s / 10s / 20s | 53 / 53 / 51 / 59 / 66 | 53 / 52 / 55 / 56 / 60 | 65 everywhere |
| Ability bar: rim_protector / dime_dropper / lockdown / clutch_killer / thief | 4 / 9 / 6 / 12 / 8 % | 5 / 13 / 9 / 19 / 11 % | 34 / 65 / 50 / 78 / 21 % |
| Archetype mix: all-rounder | 23% | 20% | 36% |
| **Best of the 20 the creation screen lists** (median / p10 / p90) | 72 / 68 / 78 | **71 / 65 / 79** | **70 / 69 / 72** |

What is still off: OVR sd 8.0 against 9.0 (the upper middle, p90 65 against 69); the 2020s OVR rise (60 against 66: the quadratic era curve does not follow the late acceleration); clutch_killer and dream_shake a little high.

### The one decision: where the class sits (location)

The model's own location is era-faithful (median OVR about 55). Today's class sits at 65. Moving the candidate to a median of 65 keeps the shape (sd 8.0, range 57) **but moves the skill bars with it**:

| Ability bar met | real rookies | A: era-faithful (median 55) | B: pinned to 65 (+9.6 on every attribute) |
|---|---|---|---|
| clutch_killer | 12% | 19% | **78%** |
| lockdown | 6% | 9% | **33%** |
| thief | 8% | 11% | **28%** |
| glass_cleaner | 15% | 23% | 33% |

The bars are absolute thresholds, so lifting the whole class lifts everyone over them: **B recreates the "skills for everybody" problem through the back door.** Strength and skill rarity cannot both be kept by shifting.

- **A (recommended):** era-faithful. Skill rarity matches real rookies. The creation screen lists **20** prospects with their OVR and the player picks, so the *chosen* hero's strength barely moves: best of 20 has a median of **71** (today's: 70), with a wider spread (p10 65 - p90 79 against today's 69-72). Only the *random* draw (the Reborn "random rookie") drops, from a median 65 to 55: what a real rookie is. A weak random draw is a harder start by design; a player who wants a strong hero picks one.
- **B:** same strength as today for a random draw, skills nearly as cheap as today, and the *chosen* hero gets much stronger: best of 20 has a median of **79** (real rookies 72, today 70).
- (C, not measured: pin the median partway, e.g. +4, as a compromise. Cheap to measure if A feels too weak.)

This changes how hard the first Reborn seasons are and what a Career draft pick is worth, so it is an owner call, not an engineering one.

## Open for Phase 2

- **Growth survives?** Run `developOffseason` for 5 and 10 years on candidate vs today's prospects: does specialisation persist, do peaks stay peaks, does potential get realised at the real rate (realised gain +4y 6.8, +9y 7.1, with busts at p10)? Calibrate the potential draw here.
- **Draft value and league talent:** top-5 vs 30th pick OVR; 10-15 simulated drafts incl. post-2025; league OVR distribution; position balance.
- **Custom-player budget fairness** against the candidate.
- **Era curve:** try a piecewise/cubic term for the 2015+ acceleration.
- **Careers:** a Reborn season with a candidate hero (A and B), to see the first-season difficulty with real games rather than ratings.
