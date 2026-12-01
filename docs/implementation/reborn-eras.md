# Reborn eras (A5) — how an era is opened

Status: **1995, 1996 and 2001 are open.** Next, one at a time, each only after it passes the gate: 2008, 2016, 1986, 2023.

## The rule

Verify one, open one. An era is a row of `js/reborn/eras.js`. `REBORN_START_YEARS` and `seasonForStartYear` are derived from that table, so nothing is offered that has not passed `scripts/qa/reborn-era.mjs <startYear>`. A start year is the *start* of a season: `2001` = 2001-02 = roster season 2002.

## What was already data-driven (reused, not rebuilt)

| Need | Where it already lives |
|---|---|
| Teams in the league, conference, expansion | `reborn/franchises.js` `leagueLayout(season)` |
| Renames and moves (WSB→WAS 1998, VAN→MEM 2002, CHH→NOH 2003, SEA→OKC 2009, NJN→BRK 2013, CHA lineage) | `reborn/teamCodes.js` `FRANCHISE_CODES` (split out of franchises.js so identity.js can read it without a cycle) |
| Series lengths | `reborn/playoffs.js` `playoffFormat(year)`: first round bo5 through 2002, bo7 after |
| Schedule, league sim, rollover | `reborn/season.js`, `league.js`, `contract.js` (already exercised from 1997 to 2025 by `tests/rebornFranchises.test.js` and `scripts/qa/reborn-multiseason.mjs`) |
| Player pools | `roster.json` (1951–2025), drawn by season |

The proposed contract (`teamIds`, `conference`, `teamAliases`, `regularSeasonGames`, `playoffFormat`, `seriesLength`, `franchiseId`) therefore already exists, split across those modules. No second historical database was created. Divisions are not modelled anywhere in Reborn and were not added; the era note says so.

## What A5 changed

- `eras.js`: the era table (background words, honest limits), replacing the hard-coded `[1995, 1996]` and the copy in `creation.js`.
- `teamCodes.js`: `stableTeamId(code, season)`, the inverse of `rosterCode`. A historical hero's `identity.team` is now the franchise's stable id (2002 `MEM` → `VAN`), otherwise he would have no club in the schedule. Round-trip tested for every franchise 1997–2025.
- `buildPlayerCard`: the fallback for a season beyond a real career was hard-coded to the 1997 row; it is now the row of the season he started in.
- `benchPool`: only players of an actual club. The roster data has a stray `NBA` bucket (50 rows in 2016, 70 in 2023; this is the "31st club"), not a team. Clubs that joined after 1996-97 (the Charlotte expansion team) are still not starting teams, so their players are not offered.

## The gate: `scripts/qa/reborn-era.mjs <startYear> [seeds] [secondSeasonGames]`

For a historical bench player, a fictional rookie and a custom player: create → 82-game season → playoffs → settle → rollover → a second season. Checks: stable franchise id; the schedule only holds that year's clubs; full 82 games; every game real (both teams score, that season's full opposing rosters); first-round series length is the era's; the run ends cleanly; the year moves by one; a fictional or custom hero is a year older; game ids unique. `scripts/qa/reborn-era-ui.mjs <startYear>` is the real-clicks half (desktop + mobile).

**2001: ALL PASS** (1 seed, three kinds, 20 games into 2003). UI: 87 bench players on real clubs, season 2002, a real game, no page errors, desktop and mobile.

## Known limits of 2001 (also shown to the player)

- Uniform rules: no division schedule.
- Club abbreviations are each franchise's fixed id: the Grizzlies show as `VAN`, the Wizards as `WSB`, everywhere (identity, schedule, standings, bracket). Showing that season's code needs a display pass over ~10 spots in five view files (standings, bracket, finals opponent, rivals, play button); registered as its own small task, not mixed into this slice.
- The 2002→2003 first-round change (bo5 → bo7) is covered by the playoff table's own tests; the era script plays one playoff run per start.

## Before opening the next eras

- **2008 / 2016 / 2023**: the league has the Charlotte lineage (`CHR` 2008, `CHA`/`CHO` later). Decide whether a hero may start there (today: no, those players are not offered); then run the gate.
- **2016 / 2023**: nothing else odd in the data beyond the `NBA` bucket (guarded and tested).
- **1986**: only 23 clubs existed. `leagueLayout` assumes the 29 of 1996-97, so 1986 needs a smaller layout, a different schedule size per club and different playoff rules before it can pass the gate. This is the one era that is not just "run the script".
- Experience observation for Muse: real bench players sit at OVR 40–50 (the formula's floor is 40), while the lowest custom start ("undrafted") is OVR ~55–62. Undrafted differs through opening trust, not through raw strength.
