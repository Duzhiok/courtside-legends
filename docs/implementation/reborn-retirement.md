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

## Hall of Fame thresholds — S0 measurement (2026-12-04, B184)

Measuring only — no thresholds set here. Script: `scripts/measure/hall-of-fame-s0.mjs`
(`--real` = real history, fast; `--hero <key>` = one hero career; `--merge` = hero report;
`--all` = everything). Deterministic: the real-history run is byte-identical across two runs
(checksum `987092298`); hero careers are seeded from the hero seed — a 1-season hof-r1 re-run
is byte-identical across two runs (checksum `2945035` both), and the six-hero merge is
byte-identical across two runs (checksum `144828406`).

### What the record actually computes (audit, read-only)

- `legacyRecord` (`js/reborn/retirement.js:101-155`): `seasonsPlayed` = number of season lines;
  `totals` = `careerTotals` — a pure sum over the log, "regular season + playoffs: a point is
  a point" (`js/reborn/milestones.js:54-60`) — plus `playoffGames`; `ovr.peak`/`peakYear` over
  `seasonSnapshots` only (the closing season's real card per rollover); `honors` = the run's
  `champion:<year>` / `finalist:<year>` entries (`js/reborn/honors.js:94`); `unknown` always
  includes `"awards"` (`retirement.js:109`) and `"ovrBefore"` when a season has no snapshot (`:110`).
- The coach already has a Hall-of-Fame-flavoured scale that this must not collide with:
  `legacyScore` = titles×12 + max(0, winPct−.5)×100 + min(seasons, 30)×0.5 + max(0, reputation)×0.25
  (`js/career/legacy.js:33-41`, `js/career/balance.js:218-227`); tiers 15/35/55/80 with the top
  tier labelled “名人堂级教头” (`legacy.js:17-23`) and a `hallOfFame` flag (`legacy.js:75`).
  That is a **coach** scale. The player HoF is a threshold over a player record, not a score,
  and must not reuse the tier or the “名人堂” wording in a conflicting way.
- The milestones design already names a rung “Hall of Fame candidacy”: “5,000+ career pts and/or
  multiple titles”, “beyond the 5-season window for everyone (0/3 at 5,000); lifetime chase, not
  priced here” (`docs/implementation/milestones-design.md:138`, table `:114`). S0 shows that line
  is a candidacy line, not an induction bar (see below).
- The reputation-points design owns the wording split: account level Lv.50 is already
  “名人堂候选” (`js/data/accountLevel.js:72-83`), RP is the account-level long line and legacyScore
  is the coach line — the player HoF is a third object, a career-record threshold
  (`docs/implementation/reputation-points-design.md:9,42-43,55`). Do not let its thresholds re-use
  “名人堂” wording in a conflicting way; RP Q5 is where the division of labour is decided.

### (a) Real history — every real person in `js/data/roster.json`

23,448 player-seasons, 4,393 persons, 1951–2025. Career pts = Σ gp×ppg (ppg is rounded to
1 decimal, so approximate — spot-check: Jordan measures 32,299 vs 32,292 real; LeBron 42,181;
Kobe 33,633). Peak OVR = `overall(cardForRow(row))`, the same OVR the game shows: 17,444 rows
formula-derived from the stat line, 5,996 2K-anchored landmark seasons, 8 twilight.
Titles = seasons 1976–2025 where the row's team is that season's `championId`
(`js/data/historicalSeasons.js`); titles before 1976 are unmeasurable from this source.

| | n | mean | p10 | p25 | p50 | p75 | p90 | p95 | p99 | max |
|---|---|---|---|---|---|---|---|---|---|---|
| seasons played | 4,393 | 5.3 | 1 | 2 | 4 | 8 | 12 | 14 | 18 | 22 |
| career pts (RS) | 4,393 | 3,074 | 32 | 137 | 903 | 4,118 | 9,280 | 13,264 | 20,715 | 42,181 |
| peak OVR | 4,393 | 59.8 | 40 | 46 | 57 | 72 | 79 | 83 | 91 | 100 |
| titles (1976+) | 4,393 | 0.2 | 0 | 0 | 0 | 0 | 1 | 1 | 3 | 7 |

Long careers (10+ seasons, n=917): pts p50 8,442 / p90 17,382; peak OVR p50 72 / p90 85 / p99 97;
titles p50 0 / p90 2 / p99 5. Cutoffs (all persons): pts≥5,000 21.4%, pts≥10,000 8.9%,
pts≥20,000 1.1%; peak OVR≥85 4.4%, ≥90 1.3%, ≥95 0.6%; titles≥1 10.4%, ≥2 2.8%, ≥3 1.3%.

### (b) Simulated heroes — 6 real careers to retirement

6 careers, 8-season cap, trust evolving naturally, weekly shooting training. 3 random-destiny
heroes (bench-pool draw, start trust 25) and 3 custom age-19 rookies (scorer / playmaker /
allround, start trust 25). Careers cut at 8 seasons by measurement rule — totals are a lower
bound on a longer career.

| hero | kind | hero | start | peak OVR | RS pts | total pts | titles | finals |
|---|---|---|---|---|---|---|---|---|
| hof-r1 | random | Elijah Reed, SG, NYK 1997 | 63 | 67 (2001) | 142 | 153 | 0 | 1 |
| hof-r2 | random | Stephen Howard, SF, UTA 1997 | 49 | 49 (1997) | 465 | 550 | 4 | 0 |
| hof-r3 | random | Ben Davis, SF, PHO 1997 | 40 | 40 (1997) | 424 | 451 | 1 | 1 |
| hof-c1 | custom/scorer | SG, WSB 2002 | 66 | 73 (2009) | 11,680 | 12,377 | 0 | 0 |
| hof-c2 | custom/playmaker | PG, CHH 2002 | 61 | 70 (2009) | 1,321 | 1,503 | 0 | 1 |
| hof-c3 | custom/allround | SF, POR 2002 | 64 | 74 (2009) | 8,144 | 8,646 | 0 | 0 |

- hof-r1: retire OVR 66, age 29; OVR by year 63,64,65,66,67,67,67,66; pts by year
  14,30,4,18,5,36,6,29; 66 playoff games; teams NYK only.
- hof-r2: retire OVR 40, age 32; OVR by year 49,40,40,40,40,40,40,40; pts by year
  138,57,63,44,23,27,51,60; 74 playoff games; teams UTA only.
- hof-r3: retire OVR 40, age 30; OVR by year 40,40,40,40,40,40,40,40; pts by year
  49,56,85,16,80,37,52,49; 36 playoff games; teams PHO only.
- hof-c1: retire OVR 73, age 26; OVR by year 66,67,68,69,70,72,72,73; pts by year
  1145,1469,1351,1454,1384,1688,1602,1587; 39 playoff games; teams WSB only.
- hof-c2: retire OVR 70, age 26; OVR by year 62,63,64,65,67,68,69,70; pts by year
  102,50,42,58,494,213,155,207; 96 playoff games; teams CHH only.
- hof-c3: retire OVR 74, age 26; OVR by year 64,66,68,70,71,73,73,74; pts by year
  797,872,994,1236,1211,1036,982,1016; 38 playoff games; teams POR only.

Distributions (n=6): RS career pts mean 3,696 / p50 1,321 / max 11,680; peak OVR mean 62.2 /
p50 70 / max 74; titles mean 0.8 / p50 0 / max 4. 8th-seed win totals observed across
fully-simmed seasons: min 32 (skip line is 30 wins; margin = 2). Seasons skipped by the rule:
0; missed playoffs after a full sim: 8.

Two kinds, reported apart, never averaged together:

- **Random heroes score almost nothing.** RS 142–465 pts in 8 seasons; none comes near 5,000.
  The milestones S0's 1,640 pts / 5 seasons mixed trust-80 starters and does not describe them.
  The sim gives a 63-OVR rookie almost no touches even as a starter (hof-r1 started 82 games at
  ~26 mpg and scored 14 points all season).
- **Custom rookies are the path that can actually score.** Scorer 11,680 (past 5,000 in ~3.5
  seasons, past 10,000 in ~7); allround 8,144 (past 5,000 in ~5); playmaker 1,321 — scoring is
  not the playmaker's line, and no candidate shape below measures assists, so a playmaker's
  career value is invisible to every shape here.
- **The combined median means nothing on its own.** Median hero scores 165.1 RS pts/season; at
  that rate 5,000 pts takes 30.3 seasons, 10,000 takes 60.6 — but that median mixes a
  17.8-pts/season bench player with a 1,460-pts/season scorer. Use the per-kind numbers above.
- **Titles are team outcomes, and the sim's top teams run away with the league.** The 1997 Jazz
  won 80 regular-season games, and hof-r2 — a 40-OVR deep-bench player (trust 4–17, peak OVR
  49, RS 465 pts) — won 4 titles in 8 seasons. hof-r3 won 1 title with 424 RS pts. 2 of 3
  random heroes won a title while scoring ~450 points in 8 seasons. Any titles-first shape
  inherits this: a title does not prove the hero mattered.
- **S2 is unmeasurable in heroes by construction.** The 8-season cap means the 10-season floor
  in S2a/S2c can never be met, and no hero's peak OVR exceeded 74 — so the 0/6 for S2a/b/c
  says nothing about the shapes, only about the cap and the ceilings. The real-history column
  is the only S2 evidence.

### (c) Candidate shapes — qualification rate

Heroes use regular-season pts, comparable to real history (the game's `totals.pts` adds
playoff points; both are reported in (b)).

| shape | all real (n=4,393) | real 5+ seasons (n=1,930) | real 10+ seasons (n=917) | heroes (n=6) |
|---|---|---|---|---|
| S1 milestones: pts≥5,000 OR titles≥2 | 22.3% | 50.6% | 82.3% | 50.0% (3/6) |
| S2a peak≥90 AND seasons≥10 | 0.9% | 2.1% | 4.5% | 0.0% (0/6) |
| S2b peak≥88 AND seasons≥8 | 1.6% | 3.7% | 6.4% | 0.0% (0/6) |
| S2c peak≥85 AND seasons≥10 | 2.9% | 6.5% | 13.7% | 0.0% (0/6) |
| S3a titles-first: titles≥2 | 2.8% | 6.4% | 10.8% | 16.7% (1/6) |
| S3b titles-first: titles≥1 | 10.4% | 19.4% | 26.6% | 33.3% (2/6) |
| S3c titles-first: titles≥3 | 1.3% | 3.1% | 6.1% | 16.7% (1/6) |

Reading: S1 as an induction bar would enshrine 22.3% of everyone who ever played — it is a
candidacy line, as the milestones design calls it. S2/S3 shapes land at 1–3% of all real
players, the rarity a Hall of Fame implies. In heroes S1 is 50% (3/6) — the scorer and the
allround via points, and hof-r2 via 4 titles as a 40-OVR bench player, which is the weak point
of a titles-inclusive candidacy line. S3a in heroes is 16.7% (hof-r2 only); S3b 33.3% (r2 +
r3). S2 is 0/6 in heroes for the construction reasons above, not because the shapes are strict.

### Honest gaps

- Titles only measurable 1976–2025 (50 seasons). A pre-1976 hero's titles are unknown, never zero.
- No awards data anywhere: no MVP / All-Star / All-NBA field exists in any roster row, and
  Reborn records awards as `unknown` too. The design's “awards” input to the HoF threshold
  cannot be measured from league history and cannot be read from a retired record.
- Career pts are gp×ppg with 1-decimal ppg (error ≈ ±0.05 pts/game/season; Jordan +7 on 32,292).
- Peak OVR is a mix: 25.6% of rows are 2K-anchored, 74.4% formula-derived from the stat line.
  A fringe season's OVR is a formula number, not a scouted rating.
- One row per person-season: mid-season trades are invisible; a title is credited to the team
  listed on that season's row.
- Real-history pts are regular-season only; the game's `careerTotals` adds playoff points.
  Cross-population comparisons here use RS-only pts for heroes.
- Simulated heroes: N=6, 8-season cap by measurement rule (the design sets no forced
  retirement age), so career totals are a lower bound on a longer career and the data cannot
  speak past 8 seasons. Titles are team outcomes — a hero can win one with 0 playoff minutes.
  Random-destiny heroes are fringe players by construction (the bench-pool draw): the probe
  hero Elijah Reed, a generated SG on NYK 1997, started 82 games at 26 mpg and scored 14
  points all season — the sim gives a 63-OVR rookie almost no touches even as a starter, so
  random-hero career totals sit far below the milestones S0's 1,640 pts / 5 seasons (which
  mixed trust-80 starters). The custom age-19 rookies are the path that can actually score;
  report the two kinds apart, never averaged together.
- No real Hall of Fame membership list exists in the repo. The real distribution is “everyone
  who ever played”; HoF rarity is picked by the owner against that tail, not read off a label.
- 8th-seed skip margin from the full run: min 32 wins (skip line 30, margin 2); 0 seasons
  skipped by the rule, 8 missed playoffs after a full sim. Determinism: 1-season hof-r1
  byte-identical across two runs; six-hero merge byte-identical across two runs.

### Q1–Q8 for the owner (thresholds, tiers, naming — NOT decided here)

- **Q1 — shape:** S1 (candidacy, 22.3% of all real players), S2 (peak-OVR + seasons, 0.9–2.9%),
  S3 (titles-first, 1.3–2.8%), or a composite (e.g. pts OR titles with a peak-OVR floor)?
- **Q2 — tiers:** one bar, or candidacy vs induction? The milestones design already uses
  “Hall of Fame candidacy” as a rung name — does the HoF threshold reuse that name or sit above it?
- **Q3 — peak OVR floor:** 85 / 88 / 90? (Real: ≥90 is 1.3% of players; ≥85 is 4.4%.)
- **Q4 — points:** regular-season only, or the game's `totals.pts` (RS + playoffs)? The two
  differ by a playoff run's points, and the review shows `totals.pts`.
- **Q5 — seasons floor:** 8 / 10 / 15? Real 10+ season players are 20.9% of all players; the
  8-season measurement cap means hero data cannot speak past 8 seasons.
- **Q6 — titles window:** count 1976+ only, or treat pre-1976 heroes as unmeasurable (never
  penalise a pre-1976 hero for missing title data)?
- **Q7 — awards:** the design lists awards as a HoF input, but neither real history nor Reborn
  records any — drop awards from the threshold, or build an awards system first (separate design)?
- **Q8 — naming and mount:** the coach scale already has a “hall-of-fame” tier (“名人堂级教头”),
  account Lv.50 is “名人堂候选”, RP Q5 owns the wording split — what is the player HoF called,
  and where is it shown (review only, or the collection room too)?
