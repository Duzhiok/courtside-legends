# Generated Prospect Diversity (B236)

Status: **Phase 0 (read-only audit) done.** No production code changed. Phase 1 (design) and Phase 2 (candidate measurement) are next.
Raw numbers: `docs/implementation/prospect-diversity-s0.txt`. Script: `scripts/measure/prospect-diversity-s0.mjs`.

## Why this exists

B201's audit found that 54% of generated rookies clear the `thief` ability bar (steal >= 62) against 23% of real rotation players, and that the
generated cards sit at 63-67 on almost every attribute. The owner's reading: the real problem is not "generated rookies are too strong" but
"generated rookies have no character". Two rookies of the same OVR should be able to be two different players.

## Where the generator is used (one generator, three consumers)

| Consumer | Where | How much of it is generated |
|---|---|---|
| Reborn "fictional" identity | `js/reborn/identity.js` `generatedProspects`, `js/ui/reborn/creation.js` | **100%** at every start year: the list is filtered to `generated-*` |
| Career / My Team draft | `js/engine/leagueDraft.js` `createDraftState`, `advanceDraftRoundIfNeeded` | only the top-up when the real debut class is smaller than the pick order; **every pick of a draft year after 2024** (the data ends in 2025) |
| Scouting intel | `js/career/gm/scoutingIntel.js` | same top-up rule |

All three call `rookieClassForYear` -> `generatedProspect(year, index, seed)`. Consequence: a long Career (or Reborn run) past 2025 drafts a league of nothing
but generated players, so the shape of this distribution is the shape of the league's future talent. Changing it is a league-wide change, not a Reborn UI change.

## Root cause (read from the code, then confirmed by the numbers)

`js/engine/leagueDraft.js` `generatedProspect`:

```js
for (const attribute of ATTRIBUTES) {
  const base = randomInt(rng, 48, 78);                       // independent, uniform, same for all 14
  player[attribute] = clamp(base + (positionBias[attribute] || 0), 35, 95);
}
```

and `scoutingFor`: `potential = mean of the 14 attributes + (8..23)`.

1. **Fourteen independent uniform draws.** Mean 63, sd ~8.7 per attribute, no relation between attributes. Averaging 14 independent numbers is why OVR collapses to a narrow band (central limit).
2. **No latent type.** There is no archetype, no "this man is a shooter" that moves several attributes together. A strong three-point rating tells you nothing about his midrange, passing or IQ.
3. **A small position bias.** At most +-13 on a few attributes, against real position gaps of 30-40 (a real PG has rebound 20, the generated PG has 64).
4. **Body and ability are barely linked.** Weight predicts strength at r 0.45 (real 0.89); height predicts rebound at 0.36 (real 0.75). Stamina is not modelled (real rookies 79, generated 63).
5. **Era-blind.** The same distribution for 1986 and 2024.
6. **Potential is unrelated to type**: current mean + U(8,23), so every prospect is guaranteed to have a ceiling at least 8 above where he is.

## What the numbers say

Yardstick **R** = real debut rookies (first season in the data, 1986-2024, >= 20 games and >= 10 mpg: n 1503). **G** = 1800 generated prospects
(5 years x 12 classes x 30). **T** = all real rotation seasons (auxiliary; mixes career stages and has survivor bias).

| Measure | R (real rookies) | G (generated) |
|---|---|---|
| OVR mean / sd | 59.2 / **12.1** (p10 45, p50 55, p90 76) | 64.7 / **3.0** (p10 61, p90 69) |
| Within-player range (max - min of 14) | **57.7** | 31.8 |
| Attributes >= 15 above his own mean (peaks) / <= 15 below (holes) | 2.9 / 2.4 | 0.75 / 0.75 |
| Mean abs correlation between attributes | **0.37** | 0.07 |
| Height -> rebound, weight -> strength | 0.75, 0.89 | 0.36, 0.45 |
| Era: rookie three-point rating, 1980s -> 2020s | 32 -> 72 | 62 -> 63 (flat) |
| Era: rookie OVR, 1980s -> 2020s | 53 -> 74 | 65 -> 65 |
| Ability bar met: rim_protector / dime_dropper / lockdown / clutch_killer / screen_master | 4% / 9% / 7% / 13% / 11% | 34% / 65% / 50% / 78% / 70% |

Plus: by position the generated PG has rebound 64 and block 51 (real 20 and 26), the generated C has three 53 (real 31) and speed 56 (real 46).

### What survives the threshold check

R depends on how much a rookie must have played. Re-run with >= 40 gp / >= 20 mpg (n 575) and >= 60 gp / >= 25 mpg (n 279):

- **Shape conclusions do not move**: OVR sd 10.3-12.1 (G 3.0); within-player range 58-67 (G 32); mean |r| 0.31-0.37 (G 0.07); the generated skill bars stay 2-5x above the real rookies'.
- **The mean does move**, so "generated rookies are too strong" is only true for bench-level rookies: OVR 59 (>= 10 mpg), 65 (>= 20 mpg), 67 (>= 25 mpg) against generated 64.7. Against a rookie who really plays, the generated one is *weaker on average*.

So the problem is the **shape** (variance, structure, position, era), not the mean. Lowering generated OVR would be wrong; the owner's constraint stands.

## What this audit does not show

- **Correlations among real cards are partly an artefact of how a card is derived from a stat line** (`seasonToCard`): iq~clutch 0.82 is two ratings built from related inputs, not necessarily two skills that travel together in a person. The real number is a guide to "structure exists", not a target to copy.
- **R is a survivor set**: a rookie who was cut after 8 games is not in it. The real distribution of *prospects* is wider than R.
- **The era move in real cards (rookie OVR 53 -> 74) is partly how cards are normalised per season**, not only how rookies changed. Era-aware generation needs a rule for *which* of those two things it follows; that is a Phase 1 question.
- Real rookies have no "potential" in the data. `historicalProspect` uses the same formula as the generator. The only real reference for potential is what a rookie became (below), which is survivors only.
- Custom Player budgets (`js/reborn/customPlayer.js`) were not re-measured here; the player chooses the shape there. Comparing the budget fairness is Phase 2.

## Potential

Real rookies (same man, later season, survivors only): OVR change +4 years mean 7.7 (p10 -3, p50 6, p90 22, n 825); +9 years mean 9.6 (p10 -6, p50 7, p90 27, n 454).
Generated `potential - OVR`: mean 14.8, p10 8, p50 15, p90 22, **never below 8**. The generator has no busts and no late bloomers by construction. "Potential is a
ceiling, not a promise" holds in `js/reborn/development.js`, but the ceiling handed out is always generous.

## Constraints carried into Phase 1 (from the owner's ruling)

Do not lower OVR to fix flatness; do not touch historical cards, existing saves or the B201 gates; reuse archetypes, `overall`, body and the growth/potential
machinery (no second attribute system); keep fixed-seed determinism; no archetype that dominates; allow rare geniuses and specials; era-aware; potential
generated apart from current ability; keep breakouts, transformations and busts possible.

Two compatibility facts Phase 1 has to respect:

- **Determinism across saves.** An existing save re-derives its generated hero from `(seed, year, index)`. A new generator changes who `generated-1996-7` is. Saves must keep their stored card (`identity.generated` already stores the card), and the Career draft must not re-roll an already-drawn class. Needs an explicit version switch for newly created runs/classes.
- **Draft order is index-based**: the class is `historical + generated[index]`; the RNG stream per prospect is `seededRandom(seed|prospectId)`, so a new generator can keep the same ids and change only the card.

## Next

- **Phase 1 (design):** a latent-type generator: draw a type (position-conditioned archetype mix, with an "all-round" and rare "special" bucket), draw the type's attribute centres and spreads from the real-rookie data (era-bucketed), couple body to ability, draw potential separately from the type and the draw, keep OVR distribution as an *output* to be compared with R rather than a target to hit.
- **Phase 2 (measurement):** candidate vs current on OVR shape, diversity, skill-bar rates, draft value (top-5 vs 30th pick), 5/10-year growth (does specialisation survive `developOffseason`), league talent over 10-15 simulated drafts incl. post-2025, custom-player budget fairness.
