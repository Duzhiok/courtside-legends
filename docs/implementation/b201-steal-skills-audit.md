# B201 / Task A — steal-skill eligibility audit (read-only; no rule changed)

Script: `node scripts/measure/steal-skill-paths-audit.mjs` (real roster, the game's own `seasonToCard`, `canRetainSkill`, `unmetAthleticGates`; population 1980+, 40+ gp, 15+ mpg = 11,384 player-seasons; plus 3,200 generated prospects).

## What the rules do today (read from the code)
| skill | real engine effect (readers) | stat bar | body / age retention gate |
|---|---|---|---|
| `thief` | `skillStealBonus` +0.022, `skillDefenderTovBonus` +0.008, unlocks the active "press the ball" | awakening: steal >= 62 | age <= 36, speed >= 66, athleticism >= 58 |
| `glove` | `skillStealBonus` +0.015, tov +0.008, `isMobileChaser`; Payton-type signature | no awakening rule; tree node needs steal >= 50 | age <= 35, speed >= 68, athleticism >= 60 |
| `lockdown` | `skillStealBonus` +0.010, tov +0.012, unlocks the same active "press the ball" | awakening: defense >= 66 | no speed/athleticism gate (age cutoff only) |

## Two questions kept apart
"Qualifies" = the skill's own stat bar is met. "Producer" = his real season steals per 36 reach the awakening evidence bar (thief/glove 2.0, lockdown 1.5; fouls are not in the roster, so lockdown's producer count is an upper bound).

| | stat qualifies | shut out by body/age | producers | producers shut out |
|---|---|---|---|---|
| thief | 2837 | 488 (17%), 482 of them by speed; 336 are 208cm+ | 591 | **37 (6%)** |
| glove (tree gate 50) | 6504 | 3260 (50%), 3212 by speed | 662 | **113 (17%)** |
| lockdown | 1766 | 2 (0%) | 619 | 1 |

The headline 17% is mostly NOT people who really steal: of the 488 thieves shut out, 451 do not reach 2.0 steals/36. The speed line mostly stops inflated steal *ratings* (steal >= 62 with 1.2 spg), not real stealers.

## Candidate second paths (counted only)
For thief, shut-out producers 37; every candidate frees mostly non-producers and covers at most 30% of the real ones:
- anticipation (steal>=72 & defense>=65, no speed floor): frees 75, 11 producers (precision 15%, covers 30%).
- body + technique (200cm+ & defense>=70 & steal>=62): frees 195, 11 producers (6%, 30%).
- perimeter pressure (defense>=72 & speed>=55 & steal>=62): frees 71, 5 producers (7%, 14%).
For glove they are worse (precision 5-13%, cover 6-12%). Lockdown: nothing to free.

Speed-floor sweep (only people the SPEED line alone shuts out): thief 66 -> 64/62/60/56 frees 57/124/183/240, producers 12%/11%/10%/11%; glove 68 -> 66/64/62/58 frees 846/1391/1561/1818, producers 5%/4%/4%/4%. Among people who already qualify, 21% (thief) are producers; a lower floor admits groups at 4-12%, i.e. mostly players who do not steal in reality.

## Findings
1. **No gate or second path picks real stealers better than chance.** Neither a lower speed floor nor any of the three paths is supported by the data. Recommendation: **change no rule** (consistent with "do not flatten the speed gate").
2. **The one real hole is small and already has a road:** elite slow defenders who truly steal (Hakeem Olajuwon 1989: steal 96, defense 96, speed 44, 2.5/36; 20 thief-producers at 208cm+ in total). `lockdown` has no body gate and gives the same "press the ball" ask, so they can earn that move. What they cannot hold is the +0.022 thief bonus itself.
3. **Glove: the tree offers it at steal 50, but half of those who qualify cannot keep it** (speed 68 / athleticism 60). Nothing is lost: `prepare` refuses with `retain` and leaves the fragment balance untouched (verified on a slow 211cm card), and the tree row says why. But the player only finds out after looking at a locked row. That is a presentation gap, not a rule gap -> added to B200 scope: show a skill's body requirement BEFORE any fragment goes in ("know before you learn").
4. Generated heroes are fine: 3,200 prospects, thief 680 / glove 910 / lockdown 1586 can qualify and keep; 169 of the 1,220 bigs (208cm+) keep thief (their derived speed is higher than a historical centre's).

## Caveats (what this does NOT show)
- "Producer" uses the season average, not the game-level awakening evidence (3 of the last 5 games + a 3-steal game). It is a proxy, not a simulated awakening; nothing was run through the engine.
- Lockdown's "<= 3 fouls" half is unchecked (no per-game fouls in the roster).
- Hand-curated signatures of real stars bypass the speed gate by design, so named stars like Payton/Stockton already show as retained.
- This audit proposes no minimal playable slice: the evidence does not justify one. Reopen only if a different measure (e.g. real-engine awakening rates by archetype) shows a population being locked out.
