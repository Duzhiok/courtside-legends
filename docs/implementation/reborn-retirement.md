# Reborn retirement

Status: **R1-R3 first playable slice built (2026-12-04, B184)**; R4 (mentor, coach, memorial card use) is an interface only. See "What was built" at the end.
Original status line: registered P2. This page is the minimum design so nothing built meanwhile (growth, ageing, Academy, honours) closes a door. Retirement is a **phase of a career, not a game over**.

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

## What was built (R1-R3, 2026-12-04)

- `js/reborn/retirement.js` (pure): `retireCareer`, `legacyRecord`, `seasonLines`, `teamsByYear`, `recordSeasonSnapshot`, `mirrorRetirementToAccount`, `legendsOf`.
- `js/ui/reborn/legacyView.js`: the review (`retirementHtml`) and the collection room (`legendsRoomHtml`); wired in `rebornView.js` (a Retire button with a confirm, a read-only retired run, "start a new career", the room on the creation screen).
- Tests `tests/rebornRetirement.test.js` (real pipeline: create, play, roll over, play, retire); browser `scripts/qa/retirement-ui.mjs` (desktop zh + mobile en).

**One deviation from the design above, and why.** The design said the review is computed on demand from the timeline. That cannot hold: there is **one** run slot (`root.reborn`), and the brief requires a new career without deleting the old hero, so the timeline is gone the moment a new run starts. The record is therefore computed **once, at the choice, from the run's own sources**, then frozen on the run (`reborn.retired`) and copied to the account (`account.rebornLegends`, deduped by `retired:<seed>`). It cannot disagree with a source that no longer exists.

**Honest gaps, shown as such in the record (`unknown`) and on screen:**
- Individual awards: Reborn has no award system, so "not recorded", never "none".
- Per-season OVR before this build: the growth ledger is cumulative, so an old season's card cannot be rebuilt without crediting it with later growth. From now on the rollover writes `player.seasonSnapshots[year]` (OVR + 14 ratings of the closing season's real card); a save from before lists those seasons in `ovr.unknownSeasons`, and the peak compares recorded seasons only.
- Teams come from the start team plus every `season_start` that moved him.

**Rules kept:** idempotent (`retireCareer` on a retired run returns it unchanged; the account copy is added once; a lost account write is healed on the next open); account isolation (the copy lives on the account); old saves (no `retired` = active); `rules.sandbox` kept as `sandbox: true`; the memorial card is `competitive: false` and a test asserts that only `retirement.js` touches `rebornLegends`, so no competitive mode can read it. Growth and ageing rules are untouched (the rollover only adds the snapshot). No forced retirement age.

**R4 interface for the next slices** (not built): the record exposes `skills`, `awakened`, `mentor`, `cards.peak` / `cards.retire`, `identity`, `look`. An Academy mentor or a coach career reads those; nothing else is needed from retirement.
