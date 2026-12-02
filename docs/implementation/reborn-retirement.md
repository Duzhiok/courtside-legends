# Reborn retirement (design only, nothing built)

Status: **registered P2, not implemented.** This page is the minimum design so nothing built meanwhile (growth, ageing, Academy, honours) closes a door. Retirement is a **phase of a career, not a game over**.

## What already exists and must be reused, not rebuilt

| Need | Already there |
|---|---|
| season-by-season record | `reborn.timeline` and `reborn.player.seasonLog` (per game: minutes, box line, takeovers, trained weeks) |
| honours, playoff runs, titles | `reborn/honors.js` (`archivePlayoffSeason`, `settlePlayoffSeason`, `mirrorHonorsToAccount`) |
| rivals, jersey swaps, relationships | the rivalry and jersey records already written into the timeline |
| appearance | the frozen `identity.look` snapshot (the Avatar renderer draws it; no second avatar system) |
| ratings and potential at any season | `buildPlayerCard(identity, rows, { growth, season })`, `ageCard`, `player.development` |
| skills | the card's skill list (`SKILL_PACKS`) and the awakening ledger |
| account-level shared state | `syncAccount(reborn)` and the account collection |

## What retirement would add (small)

1. **A choice, never a forced end.** The player retires from the season screen (and may be offered it, never made to). No age forces it: ageing already makes a late career thin, and the stage line says so ("every season is a bonus").
2. **One frozen record**, written once at the choice and read-only after: `reborn.retired = { year, age, peakOvr, peakYear, seasons, card (the last real card, aged), look (the frozen look) }`. Everything else in the career review is **computed from the timeline and honours on demand**, not copied: totals, best season, titles, awards, signature skills, rivals, teams and contracts. One source of truth; no archive that can disagree with the save.
3. **A review screen** (career summary, honours, the card and the look) and a way back to the career selection. Deleting a finished career stays an explicit act, behind a confirm, as today.

## Rules to settle before building (not decided here)

- **Is a retired card allowed in competitive modes?** Needs its own balance rules (a card frozen at which age? peak or last?) and must not enter My Team economy by accident. Default until decided: **no**.
- **Retired hero as an Academy mentor.** The mentor gives **skill transfer and professional development**, not a growth multiplier (see `reborn-growth.md` section 8). Which skills transfer, to whom, and the cost of that are the Academy slice's to design on the existing skill system. The retirement record only has to expose the skills and the career facts.
- **Hall of fame.** A threshold over the computed record (titles, awards, peak OVR, seasons), shown in the review. The thresholds need real distributions from the league's own history, not a guess.
- **Continuing after retiring.** Not allowed in the first version (a retired record is final); a "comeback" is a separate design if ever wanted.

## Constraints

- No second record of a career, no second avatar, no second skill system.
- A save made before retirement exists keeps working: `retired` absent means an active career.
- Historical (real-card) heroes: retirement would be the end of their real career or the player's choice before it, and the card used is the real last card, as for ageing.
