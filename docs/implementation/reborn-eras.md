# Reborn eras (A5) — how an era is opened

Status: **1986, 1995, 1996, 2001, 2008, 2016 and 2023 are open** (each passed the gate below). Long term: a "classic eras" entry for new players and a free-year entry over every verified season; the data covers 1951–2025 and only the verification stops a season from being offered.

## The rule

Verify one, open one. An era is a row of `js/reborn/eras.js`; `REBORN_START_YEARS` and `seasonForStartYear` are derived from it, so nothing is offered that has not passed `scripts/qa/reborn-era.mjs <startYear>` (the engine half) and `scripts/qa/reborn-era-ui.mjs <startYear>` (real clicks, desktop and mobile). A start year is the *start* of a season: `2008` = 2008-09 = roster season 2009.

## Three names for a club (kept apart on purpose)

| What | Where | Used by |
|---|---|---|
| **Stable team id** (the franchise of 1996-97: `WSB`, `VAN`, `CHH`, ...) | `reborn/teamCodes.js` `REBORN_TEAM_IDS` | engine, save, schedule, game ids, rivalry records |
| **Roster code** of the season (`WAS`, `MEM`, `NOH`, `CHR`, `CHO`, ...) | `teamCodes.js` `FRANCHISE_CODES`, `rosterCode`, `stableTeamId` | looking up rosters in `roster.json` |
| **Display** abbreviation and name of the season | `reborn/clubLabel.js` `clubCode`, `clubName` | everything a player reads |

Saves are never rewritten: identity stays the stable id. Display is a pure function of (stable id, season). Its table covers only the seven franchises that moved or were renamed (`WSB`, `VAN`, `CHH`, `SEA`, `NJN`, `CHA`), everything else is its id and the nickname from `data/franchises.js`. The roster data's own team names are not used for those clubs: they are wrong in places (the 2005–2013 Bobcats are labelled "Hornets", New Orleans is "黄蜂/鹈鹕" for ten years).

**Charlotte / New Orleans** (checked against the roster data, not against memory): `CHH` is the original Charlotte Hornets (CHH to 2002), the New Orleans club from 2003 (NOH, NOK 2006–07, NOH 2008–13, NOP from 2014). `CHA` is the expansion club: Bobcats 2005–2014, Hornets from 2015. The data's own codes for that club are `CHA`, `CHR` (2008–10), `CHA`, `CHO`; the player sees the club's abbreviation `CHA`. Heroes from every one of these clubs can be picked (the bench pool and the camp teams use the league of THAT season), and the era gate creates a CHA hero and a CHH/NOH/NOP hero and plays them.

## What was already data-driven (reused, not rebuilt)

Teams and conferences `reborn/franchises.js` `leagueLayout(season)`; series lengths `reborn/playoffs.js` `playoffFormat(year)` (first round bo5 through 2002); schedule, league sim, rollover `reborn/season.js`, `league.js`, `contract.js`; players `roster.json`. No second historical database exists. Divisions are not modelled anywhere in Reborn and were not added; every era note says so.

## What A5 changed

- `eras.js`: the era table (words in both languages, honest limits).
- `teamCodes.js` / `clubLabel.js`: the stable-id inverse and the display layer above; the display function is used by the home identity line, the game button and report, the standings, the bracket, the Finals line, the trade screen, fast-forward text, honours text and the creation lists (the shared bracket component already took a `label` function).
- `benchPool` offers only players of an actual club of that season's league. The roster data has a stray `NBA` bucket (50 rows in 2016, 70 in 2023): that is the "31st club", not a team.
- `leagueLayout` knows when the 1996-97 franchises were founded (`FOUNDING_SEASONS`): the league of 1985–88 has 23 clubs, 25 in 1989 (CHH, MIA), 27 in 1990 (MIN, ORL), 29 from 1996 (TOR, VAN) — the same counts `historicalSeasons.js` records; the schedule generator already took the club lists as parameters. The conference split follows the 1996-97 alignment (1986: 11 East, 12 West).
- `buildPlayerCard` falls back to the season he started in (it was hard-coded to 1997).
- **Data horizon**: the roster data ends at 2025 (`ROSTER_DATA_LAST_SEASON`, tested against the data). A career that plays past it keeps meeting that last real league instead of empty teams; a career that starts in 2023 reaches it in its third season. Opponents then do not age or change.

## The gate

`reborn-era.mjs`: for a historical bench player, a Charlotte-lineage hero and a New Orleans-lineage hero (when the era has them), a fictional rookie and a custom player: create → 82-game season → playoffs → settle → rollover → a second season. It checks the franchise id, that the league has as many clubs as the history records, that the schedule only holds that league's clubs, a full 82 games, every game real (both teams score, that season's full opposing rosters), the era's first-round series length, that the standings and bracket show the season's abbreviations, a clean end of the run, the year moving by one, a fictional or custom hero one year older, unique game ids. `reborn-era-ui.mjs` checks the chip, the era note, the bench list (real clubs, no stable id that differs from the season's abbreviation), a real game and the season screen, with no page errors.

Verified: **1986, 2001, 2008, 2016, 2023** engine gate ALL PASS; UI ALL PASS for all of them (and 1995/1996 unchanged). Unit data tests cover every league 1986–2025 (club count, a full roster per club, nothing but the NBA bucket) and schedules for 23, 25, 27 and 29 clubs.

## Known limits (shown to the player where they matter)

- Uniform rules in every era: no division schedule; no Play-In in 2023 (said in its note); the 2002→2003 first-round change (bo5 → bo7) is the playoff table's, tested there.
- Rivals panel shows the recorded roster code of the rival's club (`CHR` and `CHO` appear there for the Bobcats/Hornets years, not `CHA`).
- A 1985 start (KCK→SAC, SDC→LAC code changes) is not offered: `FRANCHISE_CODES` starts at 1997 for those; add the leading steps if that era is ever wanted.
- After 2025 the league repeats 2025.
- Experience observation for Muse, unchanged: real bench players sit at OVR 40–50 (floor 40) while the lowest custom start is OVR ~55–62; a start differs through opening trust, not raw strength.
