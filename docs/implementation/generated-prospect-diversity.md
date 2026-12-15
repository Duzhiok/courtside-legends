# Generated Prospect Diversity (B236)

Status: **Slices A (the prospect generator, v2), B (potential carried into Career) and C (type-aware career lifecycle) are implemented**, and the combined B+C long-run league acceptance (seasons 1/5/10/20, with attrition/selection) has been run: the distribution is **stable with no drift**, but at the production draft inflow the league is **compressed** against the real yardstick (rotation mean +5.7, sd 3.0 against 6.4, almost no >= 85) — a recorded finding, not tuned away. See "B+C joint long-run league acceptance" below.
Owner decisions (2026-12-11): option A, era-faithful (the class is *not* pinned to OVR 65); attribute specialisation approved; historical cards and saved players untouched; custom-player budgets frozen; the Career potential ceiling and the Career type-aware ageing are separate slices.

Raw output: `prospect-diversity-s0.txt` (legacy v1 vs real rookies), `prospect-diversity-v2.txt` (the same report on the production v2), `prospect-candidate-s1.txt` (held-out evaluation), `prospect-growth-s2.txt`, `prospect-league-s3.txt`, `custom-vs-candidate-s4.txt`, `prospect-potential-b.txt` (slice B before/after), `prospect-ageing-c.txt` (slice C before/after), `prospect-league-bc.txt` (B+C long-run league acceptance).
Scripts: `scripts/measure/` `prospect-diversity-s0.mjs` (`GEN=1|2`), `fit-prospect-model.mjs` (writes `js/data/prospectModel.js`), `prospect-candidate-s1.mjs`, `prospect-growth-s2.mjs`, `prospect-league-s3.mjs`, `custom-vs-candidate-s4.mjs`, `prospect-potential-b.mjs`, `prospect-ageing-c.mjs`, `prospect-league-bc.mjs`; libraries in `scripts/measure/lib/`.

## 1. The yardstick, and two corrections to earlier versions of this document

Every OVR below is **the OVR of the 14 ratings alone** (`lib/prospectMetrics.mjs` `ovr`). `overall()` treats a real card differently from a generated one in three ways that have nothing to do with ratings:
it returns the 2K anchor outright for `ratingSource: "anchor"` (502 of the 1503 real rookies), it blends 35% of `ovr2k` into the formula for **every** real card (all 1503), and it floors the result by the real stat line (`raw`). A generated card has none of these.

- First version of this document compared the displayed OVR of real cards with the formula of generated ones (real rookies "sd 12.1").
- Second version stripped only the anchor (real rookies "sd 9.0, modern rotation 69.2 with 17% stars"). The 35% blend was still in the real cards.
- **Final:** real debut rookies OVR **mean 54.1, sd 7.3, p10 / p50 / p90 = 45 / 53 / 64**; real rotation seasons 59.0 / 7.8; modern (2015-2024) rotation seasons **mean 64.3, sd 6.4, only 7% at OVR >= 75**.

Real rookies = first season in the data, 1986-2024, >= 20 gp, >= 10 mpg (n 1503); positions are the **card's** five. They are a survivor set; correlations among real cards partly come from how `seasonToCard` derives ratings from a stat line.

## 2. Where the generator is used

One generator, three consumers: Reborn fictional identities (the creation screen lists **20** generated prospects with their OVR and the player picks), the Career / My Team draft (top-up of the real debut class, and **every pick after 2024**, where the data ends), and scouting intel (`js/career/gm/scoutingIntel.js`).

## 3. What was wrong with v1 (the generator before B236)

`js/engine/leagueDraft.js` drew each of the 14 ratings independently, uniform 48-78, plus a small position bias; potential = mean of the 14 + 8..23.

| Real rookies | v1 (1800 generated) |
|---|---|
| OVR mean / sd 54.1 / 7.3 | 64.7 / **3.0** (p10-p90 61-69) |
| Within-player range 57.7; peaks >= 15 above his own mean 2.9, holes 2.4 | 31.8; 0.75 / 0.75 |
| Mean absolute correlation between ratings 0.37 | **0.07** |
| Height -> rebound 0.75, weight -> strength 0.89 | 0.36, 0.45 |
| Rookie three-point rating 1980s -> 2020s: 32 -> 72 | 62 -> 63 (flat in every era) |
| Ability bar met: rim_protector / glass_cleaner / dime_dropper / clutch_killer / lockdown: 4 / 15 / 9 / 13 / 7% | 34 / 70 / 65 / 78 / 50% |
| Potential - OVR: realised +4y mean 5.6 (p10 -3, p90 15), +9y 5.5 (survivors) | 14.8, never below 8 |
| Draft ladder (1st / 5th / 15th / 30th of 30): 69 / 61 / 55 / 49 | 71 / 68 / 65 / 59 |

By position, v1's point guard rebounds like a center (64, real 20) and its center shoots threes like a guard (53, real 31). Its draft ladder is nearly flat: **a 30th pick is almost a 5th pick**.

## 4. Generator v2 (production)

`js/engine/prospectGenerator.js` (`PROSPECT_GENERATOR = 2`, `LEGACY_GENERATOR = 1`), `js/engine/prospectSampler.js` (the draw), `js/data/prospectModel.js` (the fitted numbers, 9.8 KB, **generated** by `scripts/measure/fit-prospect-model.mjs` and reproduced byte-for-byte by it), `js/data/bodyRange.js` (the body range shared with the custom builder), `js/engine/draftRandom.js` (the draft's seeded random, moved verbatim out of `leagueDraft.js`).

```
x = mean[pos] + era[pos](year) + spread[pos](year) * (L[pos] * z + noise)          z ~ N(0, I_5)
```

- `x` is the 14 Reborn ratings plus `heightCm` and `weightKg`, so body and ability move together (weight -> strength 0.88, height -> rebound 0.75).
- Per position: a mean, a 5-factor loading matrix (84-88% of the variance explained), and an **era curve** (a line, a bend and knees at 2012 and 2018, fitted per position; the spread varies with the era too). Years after 2024 keep the 2024 shape.
- Ratings above the real p97 are softly compressed towards the real maximum (`softTop`) so the right tail stays a tail instead of piling up at 99. Ratings are clamped 20-99; the body to the custom builder's range.
- **No "special player" multiplier.** An earlier prototype added one (20% of prospects with factors x1.8) to reproduce the real right tail. With the corrected yardstick and the era-varying spread the plain model already matches it, and the multiplier overshoots (`DEFAULT_TAIL = null`; `TAIL_P` / `TAIL_K` re-test it).
- Types are **regions of factor space**, not a list. The project's `ARCHETYPES` (`js/reborn/customPlayer.js`) only *name* what comes out in the measurements; there is still one set of archetype definitions.
- Deterministic: the same `seed|generated-<year>-<index>` stream as v1 draws position, name and age **first**, so a prospect id is the same young man in both versions; only his ratings and body differ.
- Scouting `potential` was v1's rule (current OVR + 8..23) computed from the **formula OVR**; slice B calibrated it (below).

### Versioning (what keeps old saves and drawn classes unchanged)

- A new draft records `draft.generator = 2`; round 2 is drawn later with the generator of the draft it belongs to, and **a draft saved without the field draws with v1** (bit-for-bit; `tests/prospectGenerator.test.js`).
- v1 was verified against the code at the previous `HEAD` in a clean worktree: **160 classes** (8 years x 5 seeds x 4 sizes), identical.
- Reborn stores the chosen card in `identity.generated`; a saved run never asks the generator again. A new run's creation screen and random draw use v2.
- A career that has not yet reached its next draft will draw it with v2 (a class that does not exist yet is not an existing player). Scouting intel read before an upgrade and the draft after it can differ for the same prospect id; that is the only visible seam.
- Historical cards, saved heroes, drawn drafts, the B201 skill gates and the custom-player budgets are untouched.

## 5. Results

### Against all the real rookies it was fitted on (`prospect-diversity-v2.txt`)

| | real rookies | **v2** | v1 |
|---|---|---|---|
| OVR mean / sd (p10 / p50 / p90) | 54.1 / 7.3 (45 / 53 / 64) | **55.8 / 7.3 (46 / 56 / 65)** | 64.7 / 3.0 |
| Within-player range | 57.7 | **56.3** | 31.8 |
| Peaks / holes (>= 15 off his own mean) | 2.92 / 2.42 | **2.84 / 2.55** | 0.75 / 0.75 |
| Mean absolute correlation | 0.37 | **0.35** | 0.07 |
| Height -> rebound, weight -> strength | 0.75, 0.89 | **0.75, 0.88** | 0.36, 0.45 |
| Rookie three-point rating, by decade (1980s to 2020s) | 32 / 38 / 44 / 58 / 72 | **32 / 41 / 45 / 68 / 70** (years 1986 / 96 / 2006 / 16 / 24) | 62 / 63 / 63 / 63 / 63 |
| Rookie OVR, by decade | 52 / 52 / 51 / 55 / 61 | **54 / 53 / 52 / 58 / 62** | 65 everywhere |
| Ability bar met (rim / glass / dime / clutch / lockdown) | 4 / 15 / 9 / 13 / 7% | **5 / 22 / 14 / 18 / 13%** | 34 / 70 / 65 / 78 / 50% |

### Held-out (fitted on the even rookies, judged on the odd ones; `prospect-candidate-s1.txt`)

| | real | v2-style model | v1 |
|---|---|---|---|
| OVR mean / sd | 53.9 / 7.2 | 56.1 / 7.4 | 64.7 / 3.0 |
| Best of a class of 30 / p99 | 79 / 71 | 77 / 73 | 73 / 71 |
| **Best of the 20 the creation screen lists** (median, p10-p90) | 68 (63-72) | **70 (65-74)** | **70 (69-72)** |
| Draft ladder, 1st / 5th / 15th / 30th | 69 / 61 / 55 / 49 | **69 / 63 / 56 / 43** | 71 / 68 / 65 / 59 |
| Archetype mix: all-rounder / playmaker / rebounder / sniper | 23 / 18 / 16 / 15% | 18 / 21 / 17 / 15% | 36 / 14 / 9 / 9% |

- **The hero a player picks is as strong as today's** (best of 20: 70 against 70), with a wider spread and real differences between the candidates. Only a *random* draw gets weaker (median 65 -> 56), which is what a real rookie is.
- **The draft has a real shape again**: a steep top, a long tail. The 30th is below the real 49 because the real column counts only rookies who played at least 10 mpg (a floor).
- Known residuals: ability-bar rates are still 1.3-2x the real rookies' for lockdown, clutch_killer, dime_dropper and glass_cleaner (v1: 5-10x); and the three-point rating of power forwards and centers in single eras is noisy (45 or fewer real rookies per position per era; PF 2012-19 real 54 against 68 in the held-out fit).

### Growth survives (`prospect-growth-s2.txt`): 60 heroes per generator, 10 seasons through the real Reborn pipeline

The season log is a stat line derived from each card (a rebounder rebounds), an assumption of the measurement (`lib/growthCareer.mjs`). Real reference: gain +4y mean 5.6 (p10 -3, p90 15), +9y 5.5.

| | v1 | **v2** |
|---|---|---|
| OVR year 1 -> 5 -> 10 (rotation, trains / starter, AUTO) | 64.3 -> 70.5 -> 71.0 / 71.4 | **54.4 -> 61.1 -> 61.8 / 62.1** |
| Gain after 4 / 9 years | 6.3 / 6.8-7.2 | **6.7 / 7.3-7.6** |
| Within-player range, year 1 -> 10 | 30.9 -> 38.5 / 34.6 | **55.0 -> 65.4 / 61.4** |
| Rank of his own attributes kept (Spearman) | 0.89 / 0.90 | **0.93 / 0.95** |
| Same archetype at the end | 65 / 67% | 67 / 78% |
| Share of the ceiling room used by year 10 | 49 / 52% | 52 / 54% |

Specialisation survives and sharpens. The spread of outcomes (p10-p90 about 5 points after four years against the real -3 to +15) is narrow for **both** generators: it is the development budget of `development.js` (one budget by age, one profile for everybody), not the generator. Potential barely binds a Reborn hero (about half the room is used in ten years).

### The Career league path (`prospect-league-s3.txt`): the reason slices B and C exist

A generated rookie in the Career league is a rating-only card with **no potential and no ceilings** (the draft clones `prospect.player`; the scouting `potential` never reaches the card), and every summer `advancePlayerOneYear` -> `declineWithoutHistory` (`js/engine/develop.js`) treats him alike: up to 25, +1..+3 to scoring, three, mid, paint, defense, iq and pass, +0.5 to speed and stamina, nothing to rebound, strength, steal, block or clutch; no ceiling.

2400 prospects per generator (draft years 2026, 2031), 15 summers through that function:

| | v1 | **v2** | real rotation seasons 2015-2024 |
|---|---|---|---|
| Cohort mean OVR, years 1 / 5 / 8 / 11 / 15 | 64.6 / 69.9 / 71.2 / 71.1 / 69.5 | **62.0 / 67.2 / 68.5 / 68.4 / 66.8** | 64.3 |
| Cohort sd (year 1 / 8) | 3.0 / 3.4 | **6.1 / 6.3** | 6.4 |
| Stars (>= 75), years 5 / 8 / 11 | 7 / 17 / 18% | **11 / 17 / 17%** | **7%** |
| Within-player range, years 1 / 8 / 15 | 31.9 / 36.2 / 49.2 | **54.2 / 59.2 / 64.6** | |
| Own-attribute rank kept, years 3 / 8 / 11 / 15 | 0.96 / 0.87 / 0.82 / 0.64 | **0.98 / 0.96 / 0.93 / 0.79** | |

- v2 gives the Career league the real **shape** (a spread of 6.3 against the real 6.4; v1's 3.4 is a flat league where everyone is about a 71).
- **Both generators inflate the league's level and its stars**: peak 68.5 (v2) / 71.2 (v1) against 64.3, and 17% stars against 7% (the real column is the better half of a league, so the true gap is larger). The cause is the unbounded growth rule: every generated player gains about +7 OVR by year 8 and nothing caps or reverses it. This is **not** caused by v2; v2 inherits it and v1 has it worse.
- The same rule moves every center's three-point rating from 58 to 67 and every point guard's from 75 to 85 while rebound and strength stay frozen: type-blind growth erodes specialisation slowly (rank kept 0.79 by year 15).
- These two numbers (peak mean, star share) are the acceptance targets of slices B and C.

### Slice B: potential into Career (`prospect-potential-b.txt`; `prospect-potential-b.mjs`)

The real anchor, same yardstick and population: peak-minus-debut **mean 6.7, sd 6.6, p25 0 (25% never beat their debut), p50 5, p75 11, p90 16, p97 22**; realised gain +4y 5.6, +9y 5.5; room shrinks with debut OVR (OLS room = 13.03 − 0.116 × debut; debut 50–54 mean 8.1, 65–69 mean 4.2). The old draw (current + 8..23, mean room 15.5, potential mean 77.4 on a modern class) promised every prospect a star's growth.

What shipped: the v2 potential room is drawn from that measured quantile distribution, scaled by the OLS headroom (`calibratedPotentialRoom`, `js/engine/prospectGenerator.js`); the generated card is stamped at generation with per-attribute `ceilings` (`ceilingsFromPotential`, moved to `js/data/prospectCard.js` so the engine does not import reborn — that import would cycle through customPlayer → identity → leagueDraft), so the draft clone carries them onto the Career card; `attributeCeiling` already honoured `ceilings`, and `declineWithoutHistory` now caps growth at them (decline untouched; no-ceilings cards bit-for-bit). Historical prospects in a v2 draft get the same calibrated scout potential on the formula-OVR scale (so the CPU's potential term compares like with like) but no ceilings and an untouched card. v1 drafts keep the legacy rule bit-for-bit (the golden hash still passes); an already-drawn class in an old save has no ceilings on its stored prospects and drafts exactly as before — the only seam is a v2 draft drawn before slice B whose round-2 pool is drawn after it (calibrated potential + ceilings, as with slice A's generator seam). A new Reborn run's hero potential is the same calibrated draw (a saved run keeps its stored potential) — so a random-draw hero can now arrive with room 0 and never grow, as a quarter of real rookies never beat their debut; whether the hero (as opposed to the CPU league) wants a room floor is an owner follow-up, not decided here.

Same cohort, seeds and yardstick as the league path above (2400 prospects, draft years 2026/2031, 15 summers):

| | before B | **after B** | real rotation 2015–2024 |
|---|---|---|---|
| Drawn room (potential − current), mean / sd / p50 | 15.5 / 4.6 / 15 | **5.8 / 5.9 / 4** | peak−debut 6.7 / 6.6 / 5 (all-era debuts; a modern class sits at OVR 62, where the OLS room is 5.8) |
| Drafted cards carrying ceilings | 0/2400 | **2400/2400** (ceilings OVR − current mean 5.8) | |
| Cohort mean OVR, years 1 / 5 / 8 / 11 / 15 | 62.0 / 67.2 / 68.5 / 68.4 / 66.8 | **62.0 / 64.7 / 64.9 / 64.4 / 62.0** | 64.3 |
| Cohort sd (year 8) | 6.3 | **6.6** | 6.4 |
| Stars (>= 75), years 5 / 8 / 11 | 11 / 17 / 17% | **5 / 6 / 6%** | **7%** |

Slice B alone moves both acceptance numbers materially to the target's neighbourhood (peak mean 68.5 → 64.9 against 64.3; stars 17% → 6% against 7%) — but this cohort is every drafted man with no attrition or selection, not a rotation, so the combined B+C acceptance (seasons 1/5/10/20 of a Career league: distribution, position talent, rotation entry, specialisation, ageing by type) is **not** claimed; slice C (type-aware ageing) is still what fixes the type-blind growth shape. Known follow-ups not in slice B: `js/engine/draftPickValue.js` still prices picks off the old potential scale (its own expected-prospect model, current + ~12); the user-team training-plan modifier (`developmentModifier`) does not check ceilings (in-season XP via `attributeCeiling` does).

### Slice C: type-aware Career ageing (`prospect-ageing-c.txt`; `prospect-ageing-c.mjs`)

What shipped: `declineWithoutHistory` (`js/engine/develop.js`) now ages a **ceilinged** card by type; a card without ceilings (historical players past their real cards, old saves, already-drawn classes) keeps the old arithmetic bit-for-bit (the slice-B golden still passes). Growth to 24 concentrates in the man's own specialisation (an attribute far above his own mean grows fast, a hole barely moves; athletic classes grow slower and taper from 23), the late classes (body/craft/mind/shooting) keep filling their ceilings to 29, and from 25 decline follows the measured Reborn per-attribute curves (`js/reborn/aging.js`: wind/engine/legs first and furthest, shooting/craft/mind holding into the thirties), level-scaled — the curves were measured on rotation players, so applied flat a 45 speed would crater like a 90; scaled, what a man built his game on is what he loses and a hole floors out. Ceilings cap growth exactly as in slice B and never touch decline. A custom-player card also carries ceilings, so a custom hero on a Career roster ages the same way; that is intended, not a seam.

Same cohort, seeds and yardstick as slice B (2400 prospects, 15 summers), before = slice B arithmetic:

| | before C (= after B) | **after C** | real rotation 2015–2024 |
|---|---|---|---|
| Peak cohort mean OVR | 64.9 (y7) | **64.5 (y6)** | 64.3 |
| Stars (>= 75), years 5 / 8 / 11 | 5 / 6 / 6% | **5 / 5 / 2%** | 7% |
| Cohort sd, year 8 | 6.6 | **6.4** | 6.4 |
| Cohort mean OVR, years 11 / 15 | 64.4 / 62.0 | **62.6 / 59.1** | |
| Own-attribute rank kept, years 8 / 15 | 0.98 / 0.86 | **0.99 / 0.93** | |
| Growth y1→y5, own top-3 vs bottom-3 attributes | +3.4 / +0.5 | **+4.5 / +0.0** | |
| Athletic attributes (spd/stm/stl/reb), y5 → y15 | 60.5 → 48.0 | **60.8 → 51.5** | |
| Skill attributes (3pt/iq/pass/mid), y5 → y15 | 64.7 → 65.6 | **63.7 → 61.8** | |
| Drop peak → y15, athletic- vs skill-leaning tercile | 3.0 / 2.9 (both 95% kept) | **5.8 / 5.1 (91% / 92% kept)** | |

Honest trade-offs: decline is now real from 27, so late-career level and late stars fall (y11 stars 6% → 2%, y15 mean 62.0 → 59.1) — the old rule grew a veteran's iq/pass/mid every summer and never declined rebound/block/defense/scoring at all. Against the real 7% (a selected rotation; this cohort has no attrition) the star share at peak years holds (5% at y5/y8) and the peak mean moves toward the real 64.3, but a generated league's prime-age star density is thinner than slice B's. The type differentiation is large at attribute level (athletic family −9.3 from y5 to y15 against skill family −1.9; a synthetic athletic vs skill man at 32 loses 11.5 vs 4.8 family points in four summers) and modest at OVR level (drop 5.8 vs 5.1), because OVR averages the families and the shared skill-class attributes dominate its decline; before C the two terciles were indistinguishable (95% kept each). Flat (unscaled) curves were measured first and rejected: both terciles kept 86% and the y15 mean fell to 55.5. Still not claimed: the combined B+C long-run league acceptance (seasons 1/5/10/20 with attrition, rotation entry, position talent) — the cohort has no selection, so career-length differentiation in a real league (athletic men cut earlier) is not measured here.

### B+C joint long-run league acceptance (`prospect-league-bc.txt`; `prospect-league-bc.mjs`)

The slice B/C cohorts had no attrition or selection, so they could not say whether a generated *league* holds its distribution. This run can: 20 independent leagues, 15 warm-up summers then seasons 1-20, production path throughout (generator v2 + ceilings + type-aware `declineWithoutHistory` via `advancePlayerOneYear`), same formula-OVR yardstick. The league model is explicit and simple: cap 450 (30 teams x 15, assumed size), **inflow 60/yr** because the production Career draft is 2 rounds and round 2 draws a *fresh full pool*, not the round-1 leftovers (`advanceDraftRoundIfNeeded`) — so the league receives two full classes a year. Selection: after each draft keep the top-450 by OVR, cut the rest; hard retirement at 40; no contracts, position quotas, injuries or minutes model. "Rotation" = top 270 by OVR (30 x 9), the generated analogue of the real >= 15 mpg set. The initial league is generated cohorts only, as in every earlier B236 script; the warm-up stock is 94% of season 1 and 0% by season 20 (inflow share 6% -> 32% -> 64% -> 100% at seasons 1/5/10/20), and at inflow 60 the cap binds throughout warm-up, so season 1 is already steady state, not a rookie league.

| rotation (top 270), pooled 20 leagues | season 1 | season 5 | season 10 | season 20 | real rotation 2015-2024 |
|---|---|---|---|---|---|
| Mean OVR | 69.9 | 69.9 | 69.9 | **70.0** | **64.3** |
| sd | 3.0 | 3.0 | 3.0 | **3.0** | **6.4** |
| Stars (>= 75) | 8.5% | 8.5% | 8.8% | **8.6%** | **7.0%** |
| >= 85 | 0.00% | 0.02% | 0.00% | **0.00%** | **0.19%** |
| p90 / max | 74 / 83 | 74 / 85 | 74 / 83 | 74 / 84 | 73 / 88 |
| Mean age (>= 33 share) | 26.8 (8%) | 27.1 (11%) | 26.9 (10%) | 27.0 (10%) | |

Full league (450) at season 20: mean 67.6, sd 3.8, >= 75 5.2%, mean age 28.0, >= 33 21%. Per-league spread is small (full-league mean +- 0.25 sd across leagues), so this is not seed noise.

**Verdict, in two parts.** (1) *No drift*: seasons 1/5/10/20 are the same distribution in every variant — B+C neither inflates nor deflates over time, and the initial stock washing out changes nothing. That part of the acceptance passes. (2) *The level and shape are compressed against real*: rotation mean +5.7 above the real 64.3 with sd 3.0 against 6.4 — the floor is far higher and the ceiling lower (max 83-85 across 20 leagues against real 88; >= 85 essentially never happens). Star share is the one number near target (8.6% against 7.0%). The mechanism is selection arithmetic, not ageing: 60 fresh full-distribution prospects a year competing for 450 spots with perfect-OVR cuts truncates both tails every summer, and the second round being a second full class (where a real second round is the tail of one class) doubles the elite inflow. Sensitivity confirms the lever is inflow, not roster size: cap 360/540 at inflow 60 barely moves the rotation (69.8-70.0, stars 8.6-8.7%); inflow 30 (one round) gives rotation 67.1 / sd 3.8 / stars 4.6% — closer in mean, now a star drought, and an old league (full-league mean age 29.1, >= 33 31%, median exit 37) because 30/yr into 450 spots arithmetically forces ~15-year careers.

Position talent at season 20 (rotation): means PG 70.4 / C 70.3 / SG 69.8 / SF 69.6 / PF 69.4 — no position is starved — but PGs are over-represented in the rotation (81 per league against C 32, PF 51, SF 57, SG 49) and carry the most stars (12% >= 75 against PF 6%), consistent with the generator drawing positions uniformly while PG/C ratings run slightly hotter.

Limitations, honestly: perfect-information OVR selection with no contract protection cuts most draftees the summer they arrive (median exit age 22 at inflow 60), which no real or in-game roster process does — the in-game league has contracts, team needs and a user team, so its realised level will sit below this measurement's; what transfers is the *stability* and the *compression direction*, not the exact +5.7. No production parameter was changed to make this pass; whether to act on the compression (round-2 pool shape, inflow, ceilings, or nothing — a compressed league may play fine) is an owner/balance decision, recorded here as a finding with magnitude.

### Hero room floor (owner 2026-12-15; `heroRoom.test.js`, `prospect-growth-s2.txt`)

Slice B's calibrated potential is right for the league and was wrong for the man the player picks: the headroom shrinks with OVR, so the **best of the 20 listed has the least room** (v1: mean 13, never below 7; v2 after B: mean 5, **40-45% with <= 2 points**), and the creation list did not show potential at all. Through the real Reborn pipeline that meant a ten-year gain of +3.7 against the real survivors' +5.5, and 15% of heroes with no gain in five years.

Decision (owner: both): `withHeroRoom` (`js/reborn/identity.js`) lifts a **chosen or randomly drawn Reborn hero's** ceilings to at least current OVR + `HERO_ROOM_FLOOR` (6; a real rookie's median gain is +5), and the creation list shows each rookie's potential range **as the run will hold it** (list == run, tested). Not touched: the league's drafted cards (still the real distribution, with its 25% who never beat their debut), custom heroes (their own ceilings), old saves (the identity stores the card). Idempotent.

| 10 seasons, 60 heroes, real Reborn growth | before the floor | **after** | real survivors |
|---|---|---|---|
| gain at year 5 / year 10 | 4.4 / 3.7 | **5.8 / 5.3** | 5.6 / 5.5 |
| heroes with no gain at year 5 | 15% | **0%** | |
| ceiling room, share used | 6.8, 14% | 8.4, 63% | |
| rating range y1 -> y10, own-attribute rank kept | 55 -> 62, 0.98 | 55 -> 64.6, 0.97 | |

### Custom-player budget fairness (`custom-vs-candidate-s4.txt`) — measured, **no budget changed**

Percentile of the custom player's OVR (1996 start, the eight archetypes) among real 1994-98 debut rookies (median 50, p90 60) / v1 / v2:

| Origin (OVR over archetypes) | real | v1 (median 65) | v2 (median 53) |
|---|---|---|---|
| Undrafted (52-62) | p61-p92 | p0-p17 | p42-p92 |
| Rookie (57-66); all-rounder 64 | p80-p97; **p95** | p0-p59; p38 | p69-p97; **p95** |
| Top prospect (60-68) | p87-p98 | p5-p83 | p86-p99 |
| Generational (65-73) | p96-p100 | p50-p100 | p96-p100 |

- An ordinary custom rookie has always been a **top-5% debut rookie**; v1's inflated class hid it ("about the median" was true only against v1). Budgets stay frozen (owner decision); the product no longer claims the ordinary custom rookie equals the real rookie median.
- What decides whether the origins are right is the **first-season experience**, not the percentile. Measured below.

### First-season experience (`prospect-first-season-s5.txt`; `prospect-first-season-s5.mjs`)

The first 8 games of a 1996 start through the real Reborn pipeline (real GameSim, coach, trust, rotation). **Descriptive, small samples** (8 classes of 20 per generator; 2 seeds x 4 archetypes per custom origin): read the pattern, not the second digit. Not yet measured: games to the rotation and to a start, skill use, fragments, first-season growth.

| Hero | opening trust | min / game | DNP (<= 1 min) | games >= 15 min | pts / game | trust after 8 games |
|---|---|---|---|---|---|---|
| v1: best of the 20 listed (OVR 70) | 25 | 19.8 | 0% | 75% | 5.1 | 42 |
| v1: median of the 20 (64) | 25 | 23.2 | 2% | 88% | 5.8 | 45 |
| **v2: best of the 20 (65)** | 25 | **23.6** | 3% | 88% | 6.3 | 45 |
| **v2: median of the 20 (52)** | 25 | **4.3** | **33%** | **0%** | 1.6 | **22** |
| custom undrafted | 25 | 7.3 | 23% | 13% | 2.6 | 26 |
| custom rookie | 35 | 22.8 | 6% | 88% | 6.7 | 49 |
| custom top prospect | 40 | 23.8 | 0% | 88% | 8.4 | 56 |
| custom generational | 50 | 26.3 | 0% | 100% | 8.9 | 67 |

- **Choosing the best of the 20 plays like today**; a **median** v2 rookie is a real rookie: a third of the games he does not play, and the coach's trust slips. This is what a random draw now means (the owner-approved cost of option A). The creation screen lists OVR for every prospect, so a player who wants minutes can see who gets them.
- **The custom origins line up with it**: undrafted = the median real rookie (garbage time, 23% DNP, trust flat), rookie = the best of 20 (a rotation man from game 1), top prospect and generational above. The budgets give an experience ladder, not an unfair shortcut, so **no budget change is justified by this measurement**; the 95th-percentile OVR of the ordinary custom rookie is the same thing as "the best of the 20 listed" (a best of 20 is itself about the 95th percentile of a class).
- Among custom heroes the **rebounder** archetype gets visibly fewer minutes at rookie and top-prospect level (15 and 18 against 23-28 for the others): a hypothesis is that the coach's trust and minutes follow the scoring line, but this is not established. Two seeds; worth a closer look together with the active-skills work, not decided here.

## 6. Slices

| Slice | Content | Status |
|---|---|---|
| **A** | v2 generator in production (Reborn creation, Career/My Team draft; scouting intel is the 1996 board of real prospects and is unaffected), version flag, tests, 7 mutations caught | **implemented** |
| **B** | Potential into Career: calibrate the potential draw (today's rule gives every prospect >= 8 of room; real rookies gain +5.6 in four years), carry it to the card as `ceilings`, honour it in `attributeCeiling` and the CPU league's yearly development | **implemented** (peak mean 68.5 → 64.9, stars 17% → 6% on the §5 cohort; see "Slice B" above) |
| **C** | Career lifecycle: a type-aware `declineWithoutHistory` reusing the Reborn per-attribute ageing curves (`js/reborn/aging.js`), long-run league validation | **implemented** (peak mean 64.9 → 64.5, rank kept y15 0.86 → 0.93, type split separates; long-run league validation run: stable, compressed; see "B+C joint long-run league acceptance" above) |

Acceptance of B and C (run 2026-12-14, `prospect-league-bc.txt`): seasons 1, 5, 10 and 20 of a Career league (several seeds): league OVR distribution, talent by position, number of stars (**target: close to the real 7% of rotation players, not 17%**), rookies entering the rotation and the starting lineup, potential realised, specialisation (rank kept, archetype mix; no convergence to all-rounders), age and career length, awakening-skill eligibility and rarity; no decline of league talent once the historical players retire, no inflation of generated careers, no position permanently short of good players, and athletic vs skill players ageing differently.

## 7. Future product direction (not implemented, no button)

A "grassroots" career start whose strength is close to the **real** median rookie (weak, hard to break through), next to the existing origins; to be decided after human playtesting.
