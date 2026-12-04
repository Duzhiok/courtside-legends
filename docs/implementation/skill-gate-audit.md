# Athletic-gate audit for the defensive signature skills — 2026-12-04

Read-only: no rule changed. `node scripts/measure/skill-gate-audit.mjs`.
Question (owner): why are the great shot-blockers / thieves shut out of their signature moves?

Population: 11,384 real player-seasons (1980+, 40+ GP, 15+ MPG), cards from `seasonToCard`, verdicts from the game's own `canRetainSkill`
(a hand-curated signature of a real star bypasses the speed/athleticism gate, so he shows as retained).

| skill | stat qualifies | shut out | of them 208cm+ | gate that does it |
|---|---|---|---|---|
| rim_protector (block ≥ 68) | 1090 | 406 (37%) | 405 | speed 404 |
| not_in_my_house (block ≥ 78) | 567 | 364 (64%) | 364 | speed 364 |
| block_artist (block ≥ 80) | 475 | 360 (76%) | 360 | speed 360 |
| thief (steal ≥ 62) | 2837 | 488 (17%) | 336 | speed 482 |
| glove (steal ≥ 62) | 2837 | 890 (31%) | 415 | speed 880 |

Named (best block season): Duncan 1998 (block 97, speed 48 vs 50), Eaton 1983 (98, 49/50), Mutombo 1992 (98, 37/50) are shut out of `block_artist`;
Olajuwon 1986 (98, 45/48), Robinson 1990 (43/48), Wallace 2002 (43/48) out of `not_in_my_house`. Only the hand-curated signatures save some of them.
Payton 1996 / Stockton 1989 are fine on `thief` / `glove`.

## Finding
The shut-out are almost all 208cm+ big men and the cause is the **speed** gate (404/406, 364/364, 360/360). A centre's card `speed` is derived low (37–49),
so `minSpeed` 48–50 on a *block* skill excludes the best shot-blockers in history while the move is about timing and length, not foot speed.

Counterfactual second paths (counted, not applied):
- 208cm+ and defense ≥ 68, waiving speed and athleticism, keeping the stat and the age cap: admits 48% / 78% / 83% of the shut-out for rim_protector / not_in_my_house / block_artist.
- Anticipation thief, steal ≥ 72 and defense ≥ 65, no speed floor: admits 15% (thief) / 11% (glove); 61–71 of them 208cm+ (Olajuwon steal 90, Robinson 77, Wallace 77).

## Proposal (a rule change is the owner's call)
Drop `minSpeed` from the three block skills (or add the positional path), keep `maxAge` / `minBlock`. For thief / glove either leave as is or add the anticipation path for bigs with elite steals.

## Also measured while checking skill preparation (B185, already on main)
10 benched trial rookies × 82 real games (harness kept on branch `prep-mine`): fragments earned 3.4 on average; every rookie had 6–11 moves he could already buy at the start
(the tree itself is the first exit) and, buying first, 9/10 bought at least one (avg 1.6). Of 390 tree nodes at the start, 172 were capped by body/age and only **1** by his
potential ceiling, so a potential-ceiling veto on preparation (which B185 does not have) would change almost nothing — not worth touching. One honest wrinkle: a historical hero's
card has no `ceilings` at all, so any text claiming "his potential is enough" would be unfounded for them; B185's text names the real gap instead, which is right.
