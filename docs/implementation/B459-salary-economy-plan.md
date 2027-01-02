# B459 — Salary economy: plan, era measurement, candidate caps

2026-12-28 · Code Puppy. Owner decisions (2026-12-28): era-scaled cap (measure first), CPU and user under the same rules (CPU must be given the means to manage its payroll first), renewals may exceed the soft cap but never the hard cap, draftees count toward payroll but a legal pick is never blocked by the cap. `7058b37e` (direction-only hard-cap check for trades) accepted.
Companion: `B459-salary-cap-audit.md` (the read-only audit this builds on).

## Slices

| # | Slice | Status |
|---|---|---|
| 1 | Era distribution audit, long-run baseline, candidate era caps | **this document** (measurement only, no rule changed) |
| 2 | CPU payroll management at the renewal (waive / dump trades / draft-time waive: not done) | **renewal part delivered** (see below) |
| 3 | CPU free-agent bids checked against the real cap (`FA_TUNING` untouched) | not started, **only after 2** |
| 4 | Renewal exception (soft cap only) | **delivered for the user's club** (see below) |
| 5 | Rookie contracts counted | **already true; audited, measured and pinned by tests, no production change** (see below) |
| 6 | One source of truth for payroll legality | **delivered** (signing rule, trade direction rule, staff hire; renewal was already one source) - see below; one finding left for the Owner |
| 7 | Full multi-season economy validation (5/10/20 seasons) | **measured** (1 league per era x 20 summers, slices 2-6 all on) - see below; one open finding: late-career deflation and an empty market |

## What the measurement says (slice 1)

Scripts (read-only, seeded, rerunnable): `scripts/measure/b459-era-cap-candidates.mjs` (era distribution + candidate caps), `scripts/measure/b459-payroll-summers.mjs <seeds> <summers> <years>` (real seasons and real summers).

### The unit

There is no real historical salary in the data (0 of 23,448 rows). Every salary is the game's own estimate (`estimateMarketContract` -> `playerPrice`), a multiple of the era's league-average salary turned into the game's unit. The price formula already has era steps of its own: x0.72 before 1980, x0.85 before 1995, x1.06 from 2018, and absolute scoring thresholds (ppg > 12, >= 22, >= 27) that make modern scoring lines cost more. The cap, by contrast, is one constant (2000) for every year.

### Opening distribution by era (one real league per sampled year, 12-man rosters)

| year | clubs | club payroll P10 / P50 / P90 | 15-man P50 | median salary: star (top 2) / starter / rotation / bench | richest man |
|---|---|---|---|---|---|
| 1980 | 22 | 1860 / 2026 / 2310 | 2275 | 344 / 204 / 100 / 73 | 518 |
| 1992 | 27 | 1796 / 2053 / 2198 | 2302 | 349 / 159 / 98 / 72 | 525 |
| 1996 | 29 | 2007 / 2216 / 2604 | 2465 | 409 / 185 / 115 / 86 | 617 |
| 2004 | 29 | 1950 / 2164 / 2436 | 2413 | 391 / 175 / 114 / 86 | 608 |
| 2012 | 30 | 1802 / 2097 / 2374 | 2346 | 299 / 170 / 114 / 85 | 679 |
| 2020 | 30 | 2077 / 2614 / 2964 | 2863 | 440 / 189 / 127 / 115 | 728 |
| 2023 | 30 | 2468 / 2765 / 2983 | 3014 | 490 / 202 / 126 / 99 | 731 |

("15-man" = opening + 3 x 83: after one real summer a club carries 15 men, see the audit; a draftee averages 81-83 on the rookie scale.)

The price level has two steps, both traceable to the price formula: **1992 -> 1996 (+7%)** where the x0.85 factor ends at 1995, and **2016 -> 2020 (+20%)**, the x1.06 from 2018 plus scoring inflation.

### Candidate caps

Target (a design choice, change it if you disagree): the median club at 15 men sits at 1.05 x the cap. The apron keeps the ratio the game ships (1.15 x cap; the CPU line adds 0.025 x cap).

| | formula | median 15-man club / cap, across 23 sampled years 1980-2023 |
|---|---|---|
| F0 | constant 2000 (shipped) | **1.09 - 1.51** (2023: 1.51; 1980-94: 1.09-1.15) |
| F1 | exact per year (median / 1.05) | 1.05 (by construction; not usable: it needs the league's own payrolls) |
| F2 | anchors at 1980/90/2000/10/20/23, linear between | 0.96 - 1.09 |
| **F3** | **one constant per price era: 2160 (before 1995), 2330 (1995-2017), 2700 (2018+)** | **0.97 - 1.12** |

F3 is as good as the anchor table (F2), has three numbers instead of six, and its two steps sit exactly where the price formula's own steps are, so a career crossing 1995 or 2018 sees the cap move by the same amount as prices. The weak spots: it is a step (a career that crosses 2018 gets +16% cap in one year, and the same men are priced +6% plus the ppg-driven rise at the same time), and 2023 still sits at 1.12.

Share of clubs able to sign a median free agent under the cap (12-man, user rule): F0 3-63% depending on year (**3% in 2018-2023, 7% in 1996**), F3 40-93% (lowest 2023, 40%). So F0 locks the free market closed from 1996 on, and F3 opens it without making the cap meaningless: 59-91% of 15-man clubs are still over the soft cap and 4-37% over the apron (the apron share is highest in 2023, 37%).

**Recommendation for slice 1 (to implement as part of 6, not alone):** F3 with `cap = [2160, 2330, 2700]` by era of the season year, `apron = round10(1.15 x cap)` (2480, 2680, 3100), CPU line `apron + round10(0.025 x cap)`. Not applied: the numbers above are a one-league-per-year measurement of the opening state, before the CPU can manage a payroll; they should be re-checked once slice 2 exists (CPU clubs that shed money will pull the median down and the right target may be 1.0, not 1.05).
Not done on purpose: raising 2300/2350, or any change to a player's salary.

## Design for slices 2-6 (to be built, not yet)

### One source of truth (slice 6)

New module `js/engine/salaryRules.js`, the only place that knows the cap numbers and the legality questions, used by every caller:
- `salaryLimits(year)` -> `{ cap, apron, cpuLine }` (era table above).
- `payrollAfter(team, { takesIn, sendsOut })` and the direction rule that already exists twice (`userCapBlocksTrade` / `cpuCapBlocksTrade` become one function with a side parameter).
- One legality function per operation, all reading `salaryLimits`: `tradeAllowed`, `signingAllowed` (the soft-cap/minimum-deal/apron rule of `capRefusal`/`signFreeAgent`), `renewalAllowed`, `draftSigningAllowed`.
Callers that today restate the constants: `seasonMarket.js` (`signFreeAgent`, `executeTrade`, `executeThreeTeamTrade`, staff hire), `tradeProposals.js` (3 filters), `freeAgency.js` (`capRefusal`), `careerFreeAgency.js` (`roomToLimit`), `tradeComparison.js`, `seasonDraft.js` and `app.js` (My Team's own draft; **out of scope**: different economy).

### Renewal exception (slice 4)
Rule in one line: a club may re-sign its OWN expiring man over the soft cap, but never past the hard cap. If the re-signing would pass the hard cap, he walks (CPU) or the user is told and must clear room. This needs no new money: it reuses `renewedContract`. The bounds that keep it from being an infinite-stars loophole are the hard cap itself, plus (to measure) a limit on how many men a club can keep over the cap in one summer. Value of the limit: to be measured, not assumed.

### Rookie contracts (slice 5)
Draftees already get a rookie-scale contract (`rookieContractForPick`, 190 down to 45 by pick) and it is on the payroll like any salary, but nothing checks the club's position against a legal limit and the draft never refuses. Rule: a draftee is always signed (the pick is never blocked by the cap), his salary counts toward payroll from that moment, and if that puts the club over the hard cap the club must shed salary before it can add anything else (the direction rule handles trades; signings are refused until under). Rookie scale: keep the existing pick-based scale (CPU and user already share it); check no free-salary asset (the `_seasonFree` zero-salary flag is the existing exception and must not apply to draftees).

### CPU payroll management (slice 2) — the order is the point
Before any CPU is constrained it must be able to: (1) let a man walk instead of renewing him when the club is over the hard cap, picking who by value per salary, age and the club's situation; (2) waive the worst value-per-salary man when over the hard cap after the draft; (3) make salary-dump trades (already allowed in both directions now); (4) when drafting at 15, waive by value per salary rather than OVR - age x 0.25. Six management styles (contender / rebuilding / frugal / star-driven / development / stable) are a later layer and are NOT part of this slice.
Only then (slice 3) are CPU free-agent bids checked against the real cap, using the same `signingAllowed` as the user.

## Long-run baseline (current game, before any change): 1 league per era x 20 real summers

Script: `scripts/measure/b459-payroll-summers.mjs 1 20 <year>` (seed 0, the real draft each summer, the real contract rollover). Median club payroll as a multiple of the shipped cap (2000); "over hard" = above the CPU line 2350.

| start | opening | summer 1 | 3 | 5 | 10 | 15 | 20 |
|---|---|---|---|---|---|---|---|
| 1996 median x cap | 1.09 | 1.21 | 1.28 | 1.29 | 1.29 | 1.06 | **0.83** |
| 1996 over hard | 21% | 66% | 86% | 86% | 69% | 31% | 0% |
| 2004 median x cap | 1.07 | 1.19 | 1.24 | 1.27 | 1.22 | 1.01 | **0.89** |
| 2004 over hard | 17% | 55% | 66% | 76% | 62% | 10% | 0% |
| 2014 median x cap | 1.06 | 1.15 | 1.16 | 1.16 | 1.17 | 1.05 | **0.92** |
| 2014 over hard | 23% | 43% | 43% | 47% | 47% | 10% | 0% |
| 2023 median x cap | 1.40 | 1.51 | 1.46 | 1.46 | 1.43 | 1.11 | **0.89** |
| 2023 over hard | 90% | 93% | 87% | 87% | 80% | 37% | 0% |

Findings (each is one league, so read them as a pattern, not a rate):
1. **Payroll inflation is a plateau, not a runaway.** It rises over summers 1-2 (roster 12 -> 15) and then sits flat (1.2-1.3 x the cap for 1996-2014; 1.45 for 2023) until about summer 10. Retained men do get dearer, +0.2 to +10% a summer (mean ratio 1.00 in summer 1, 1.04-1.11 by summers 10-20), but it is not what moves the median.
2. **After summer 10 the league's payroll falls**, to 0.83-0.92 x the cap by summer 20, with 0% of clubs over the hard line. Draftees cost the rookie scale (`rookieContractForPick`: pick 1 = 190, minus 5 a pick, floor 45; the 81-83 in the table is the mean over a 2-round class); leavers cost 100-176 on average and retire; the generated draft classes replace them. A draftee's price follows his PICK, not his ceiling, so a late pick with a star's potential is a cheap asset for as long as his deal runs: the thing Decision 4 calls a permanent free salary asset, to be checked in slice 5 against how long a rookie deal lasts and what the renewal then costs.
3. **The free-agent pool is thin and drains.** 0-20 men after a summer (typically 1-7), best man 54-95 OVR; at summers 15-20 it is often empty (best OVR 0). Caveat: this script runs the summer, not the free-agency window's settlement, so "pool" is the pool the window would start from; **CPU signing counts are not measured here** (every "new face" in the table is a draftee: 58 = 2 x 29 clubs, 60 = 2 x 30). The window's settlement must be measured in the "after" run.
4. **Team strength spread** (sd of the mean OVR of a club's top 8) stays 1.6-3.6; the 2014 league widens to 3.6 around summers 3-5 and narrows to 1.8-1.9 at the end, so the league tends to flatten over 20 summers. Thin rosters (< 13 men) are 0-17% of clubs, no collapse.
5. **The fixed cap is wrong in both directions over a career**: 2023 starts at 1.40 x the cap (90% over the hard line from day one) and 20 summers later the same league sits at 0.89. An era cap fixes the first, only a payroll mechanism fixes the second.

Measured but not yet possible: `high-value men who go unsigned for years` (needs the window's CPU settlement), trades by CPU (the CPU does none on its own in this flow; the user-facing proposals are the only trade AI), CPU waives (the draft waives only at exactly 15 men).

Limits: one league per era, seed 0; no free-agency settlement; cards past the end of the dataset's real careers become generated, so summers 15-20 mix real and generated men.

## Slice 2 (renewal part): what a CPU club does when its re-signings would pass its payroll line

**Before:** every CPU man who "stays" (his character says so) re-signed at the market price, whatever the club's payroll was. Nothing but a man's own character ever cut a CPU payroll.
**Now** (`js/modes/cpuPayroll.js` the pure rule, `careerContracts.js` `letPayrollWalk` the wiring, contract-rule careers only, CPU clubs only; the user's club is untouched): when a CPU club's projected payroll (today's payroll, each stayer's old salary swapped for what he re-signs at) is over the CPU line (`SEASON_APRON + CPU_APRON_SLACK`, still the fixed 2350), the stayer with the lowest rating per unit of salary asked walks, one at a time, until the club is back under the line. Never one of the club's five best; never below 13 men who stay (men already leaving by character count as gone, found by the first measurement: without it clubs under 13 men rose from 0% to 23%).
The line is still the fixed 2350 on purpose: slice 6 puts the era table behind it for every rule at once.

Tests: `tests/cpuPayroll.test.js` (6, the rule), `tests/cpuPayrollRollover.test.js` (5, the wiring, CPU only, user untouched, leavers count). Mutation: 4/4 on the rule (line check, ordering, core guard, minimum) and 4/4 on the wiring (call removed, applied to the user too, line off, leavers not subtracted); baselines green first, each caught by an assertion. Full suite 7474 tests, 7473 pass, 0 fail, 1 skipped; lint clean.

Measured, same four leagues and seeds as the baseline, 20 real summers (`b459-payroll-summers.mjs 1 20 <year>`):

| league, summer 5 | median club payroll x cap, before -> after | clubs over the CPU line, before -> after | free-agent pool after the summer, before -> after | clubs under 13 men | strength sd |
|---|---|---|---|---|---|
| 1996 | 1.29 -> 1.15 | 86% -> 28% | 1 -> 29 men | 0% -> 0% | 2.85 -> 2.60 |
| 2004 | 1.27 -> 1.14 | 76% -> 24% | 1 -> 27 | 0% -> 0% | 2.63 -> 2.71 |
| 2014 | 1.16 -> 1.13 | 47% -> 23% | 4 -> 29 | 3% -> 7% | 3.59 -> 3.08 |
| 2023 | 1.46 -> 1.18 | 87% -> 53% | 2 -> 39 | 0% -> 3% | 2.50 -> 2.10 |

The effect holds through summers 3-15 (1996 over the line: 86/86/69/31 -> 38/28/17/10 at summers 3/5/10/15). At summer 20 both are ~0.83-0.92 (the payroll deflation of the baseline is not touched by this). 2023 is still 47% over the line at summer 10 because its prices sit above any fixed 2350: that is the era cap's job, not this rule's.
What it costs: the free-agent pool goes from a handful to 26-44 men after a summer (best man 62-93), men the clubs let go; **who signs them is slice 3**: the free-agent window's CPU bids still ignore payroll, so a rich club can buy back what it just let go. That is the next thing to measure, not something this slice claims to have fixed. Thin rosters (< 13) are 3-17% in several summers, comparable to the baseline's 0-17% (single league per era, so differences of a few points are noise).
**Not done in slice 2:** CPU waives (the draft still waives only at exactly 15 men, by OVR and age), CPU salary-dump trades, a cap-aware draft. Each is a separate lever; the renewal was the one with a measured effect on payroll, so it came first.

## Slice 3 (measured, NOT shipped): a CPU club's signing may not take it past the CPU line -- and a correction to the slice 2 numbers

**What was tried:** in `cpuOffers`, skip a CPU club when `payroll + his price > CPU_PAYROLL_LINE` (the same hard line its trades and renewals use; the soft-cap half was left out because 93% of CPU clubs sit over the fixed soft cap). Written, tested (3 new tests, 2 old B400 tests flipped, the window note reworded), then **reverted**: the measurement said not to ship it.

**How it was measured:** `b459-payroll-summers.mjs <seeds> <summers> <year> 0 window` now also settles the real free-agent window (`resolveFreeAgency`, no user offers) after each summer and reads the state after it. One league per era, 8 summers, same seeds; arm A = before slice 2 (`09801bb6`), B = slice 2 (`ab672d1b`), C = slice 2 + the line in `cpuOffers`.

| league / summer | arm | median payroll x cap | clubs over the CPU line | clubs < 13 men | strength sd | men left in the pool after the window (best OVR) | CPU signings in the window |
|---|---|---|---|---|---|---|---|
| 1996 / 1 | A | 1.21 | 66% | 0% | 2.39 | 1 (54) | 0 |
| 1996 / 1 | B | 1.19 | 62% | 3% | 2.33 | 10 (54) | 2 |
| 1996 / 1 | C | 1.19 | 62% | 3% | 2.26 | 11 (59) | 1 |
| 1996 / 5 | A | 1.30 | 90% | 0% | 2.76 | 0 | 0 |
| 1996 / 5 | B | 1.18 | 52% | 0% | 3.03 | 33 (60) | 4 |
| 1996 / 5 | C | 1.17 | 34% | 0% | 2.79 | 34 (61) | 1 |
| 2023 / 1 | A | 1.52 | 93% | 3% | 1.84 | 2 (73) | 2 |
| 2023 / 1 | B | 1.47 | 93% | 3% | 1.71 | 11 (77) | 6 |
| 2023 / 1 | C | 1.46 | 90% | 3% | 1.44 | 15 (**95**) | 2 |
| 2023 / 5 | A | 1.51 | 90% | 0% | 2.54 | 2 (76) | 1 |
| 2023 / 5 | B | 1.31 | 73% | 3% | 2.38 | 37 (77) | 5 |
| 2023 / 5 | C | 1.24 | 63% | 7% | 1.86 | 43 (87) | 0 |

**Findings.**
1. **The line in the window is not shippable with the fixed cap.** In 2023 it leaves a 95-rated man unsigned in summer 1 (nobody can afford him), and the CPU signs 0-2 men a summer. In 1996 it does lower payrolls further (over the line at summer 5: 52% -> 34%) but only by signing even fewer men. The era cap (slice 6) has to come first: it is what makes the line mean the same thing in 1996 and 2023.
2. **Correction to the slice 2 report.** The "free-agent pool after the summer: 1 -> 29 men" I reported was read BEFORE the window settles. After it, the pool really is 0-4 men without slice 2 (A) and **29-37 with it (B)**: the clubs that let a man walk over payroll mostly do not get a taker, because a CPU club only bids for a man who would be one of its best four (`FA_TUNING.rotationRank`, tuned by B400 for the user's competition, not touched) and the CPU signs only 2-10 men a summer. The men stay on the shelf unsigned (best 54-77 OVR in B). Payroll and roster health are fine (see slice 2); what slice 2 added is a standing pool of unemployed mid-rated veterans. That is a fact about the shipped slice 2, not about slice 3.
3. Strength spread (sd) is not a safe signal here: C's 2023 sd falls 2.54 -> 1.86 partly because stars sit unsigned.

**Next (needs a decision from the Owner):** a placement step for the pool, so that a man a CPU club let go for payroll reason lands somewhere or is explicitly retired/moved to a minimum market, instead of idling. Candidate levers, each separately measurable: (a) a second CPU pass after the window, clubs with a roster spot and room under the line sign the best man they can afford regardless of rotation rank; (b) the era cap first (slice 6), then re-run this table; (c) a smaller walk rule (fewer men walked). Not chosen yet.

What did ship with this: `CPU_PAYROLL_LINE` in `seasonMarket.js` as the one source for the CPU line (trades and renewals both read it; behaviour unchanged), and the `window` switch of the measurement script.

## Slice 3b (measured, NOT shipped): a late CPU pass for the men nobody bid for

**Tried:** after the main window pass, the men left unsigned are offered, best first, to CPU clubs with a roster spot and room under the CPU line, ignoring his place in their rotation (`cpuOffers` with a looser `rank` and a `line`); same `scoreOffer`/`decide` floor, never back to the club that let him go, and B400's rule of one signing per club per window kept (two existing tests guard it; my first version broke it and they caught it). Arm D, same seeds as A/B, 1996 and 2023, 8 summers.

| league / summer | B (slice 2) pool after window, CPU signings | D (late pass) pool, CPU signings | clubs over the CPU line B -> D |
|---|---|---|---|
| 1996 / 1 | 10, 2 | 6, 6 | 62% -> 62% |
| 1996 / 3 | 29, 5 | 26, 7 | 48% -> 45% |
| 1996 / 5 | 33, 4 | 35, 7 | 52% -> 48% |
| 2023 / 1 | 11, 6 | 11, 6 | 93% -> 93% |
| 2023 / 3 | 36, 10 | 33, 10 | 77% -> 90% |
| 2023 / 5 | 37, 5 | 35, 7 | 73% -> 83% |

**Finding: it does not move the pool** (35 vs 33 at 1996 summer 5), and in 2023 it leaves more clubs over the line. The binding limit is the window's one-signing-per-club rule: ~29 clubs, so at most ~29 signings against 40+ men looking for a club each summer, not who is allowed to bid. Reverted; nothing of it is in the code.

**What is actually true now:** slice 2 leaves a standing pool of ~30 mid-rated men (best 54-77 OVR) after the window, 26-37 at summers 3 and 5; later summers were not measured with the window, so whether it keeps growing is unknown. They are not lost to the game: the user can sign any of them at his asking price on the Free Market tab, which is arguably a feature (a real market has unsigned veterans). Whether that is acceptable is a product call for the Owner. If it is not, the levers left are (b) the era cap first and re-measure, or (c) walk fewer men (a stricter `payrollWalks`); lifting the one-signing-per-club rule is a B400 design change and is not proposed here.

## Slice 6 pre-test (measured, throwaway): does the era cap fix the window? Yes.

**How:** before touching ~15 production files, the cap and apron were made environment-driven in a THROWAWAY worktree (never committed) and the same 8-summer, real-window measurement was run with F3 (1996: cap 2160, apron 2480; 2023: cap 2700, apron 3100; CPU line = apron + 50 as today). Arm E = era cap only (renewals and trades read the new line; free-agent bids still ignore payroll). Arm F = E + the slice 3 rule (a CPU club does not bid past the line). B = the shipped slice 2 on the fixed cap, for reference. One league per era, same seeds, 1996 and 2023.

| league / summer | arm | median payroll x its own cap | over the soft cap | over the CPU line | < 13 men | strength sd | pool after the window (best OVR) | CPU signings |
|---|---|---|---|---|---|---|---|---|
| 1996 / 3 | B | 1.17 | 93% | 48% | 0% | 2.69 | 29 (59) | 5 |
| 1996 / 3 | E | 1.14 | 90% | 31% | 0% | 2.85 | 14 (59) | 3 |
| 1996 / 3 | F | 1.14 | 97% | 24% | 0% | 2.38 | 16 (72) | 1 |
| 1996 / 5 | B | 1.18 | 93% | 52% | 0% | 3.03 | 33 (60) | 4 |
| 1996 / 5 | E | 1.15 | 93% | 38% | 0% | 3.19 | 21 (61) | 3 |
| 1996 / 5 | F | 1.15 | 93% | 17% | 0% | 2.69 | 21 (63) | 1 |
| 2023 / 3 | B | 1.38 | 100% | 77% | 3% | 1.92 | 36 (76) | 10 |
| 2023 / 3 | E | 1.06 | 70% | 17% | 3% | 2.14 | 9 (78) | 6 |
| 2023 / 3 | F | 1.11 | 77% | 3% | 0% | 1.70 | 10 (78) | 3 |
| 2023 / 5 | B | 1.31 | 97% | 73% | 3% | 2.38 | 37 (77) | 5 |
| 2023 / 5 | E | 1.09 | 67% | 17% | 3% | 2.54 | 17 (76) | 2 |
| 2023 / 5 | F | 1.13 | 80% | 0% | 0% | 2.12 | 13 (77) | 3 |

**Reading it.**
- 2023 is where it matters: over the CPU line 73-93% -> 17% (E) -> 0-10% (F); the pool after the window 11-37 -> 3-17; the best man left in the pool is 74-78, like the pre-slice-2 baseline (73-78), not the 95 that slice 3 stranded on the fixed cap. Soft-cap crowding also eases (97-100% over -> 67-80%).
- 1996 improves less (the fixed cap suited it better): line 48-52% -> 31-38% (E) -> 17-24% (F); pool 29-33 -> 14-21.
- With the era cap, slice 3's rule (F) no longer starves the window: CPU signings are 1-3 a summer (E: 2-6), over-the-line clubs 0-24%, rosters healthy, the strength spread not collapsing. Its marginal effect over E is modest in 2023 (17% -> 3%/0%) and larger in 1996 (31-38% -> 17-24%).
- What is NOT solved: a residual pool of 13-21 men at summer 5 (pre-slice-2: 0-2). The one-signing-per-club rule still caps the window at ~29 signings; the era cap roughly halves the number of men needing a club, it does not remove the cap on signings.
- Limits: one league per era, two eras only, 8 summers; the cap values are the F3 proposal (target median 1.05 x cap), not an Owner decision; user-side effects (his soft cap and trade rules under the new numbers) were not measured here.

**Note (added when pushing):** slices 6a and 6b (`salaryRules.js`, the era cap wired for franchise careers) were delivered by another session while this pre-test ran, so the table above is the evidence for that decision, not a proposal for a future one; its numbers come from a hard-coded throwaway, not from the shipped `salaryLimits`.

**Consequence for the plan (as written before that):** the right order is slice 6 (one `salaryLimits(season)` source with the era table, scoped to contract-rule careers so My Team / Gold Challenge / Reborn economies are untouched), then slice 3's line in the window, then re-measure all four eras.

## Slice 3 re-measured on the SHIPPED era cap (6b): not shipped

**Tried:** `cpuOffers` skips a CPU club when its payroll plus his price would pass `salaryLimits(season).cpuLine` (so the era line, not the fixed 2350). Code, 4 focused tests (a club over the line, inclusive boundary, era vs legacy line, the real window) and three mutations (filter removed, `>=`, fixed line: all caught) were written and pass; then measured against the untouched 6b main. 1996 / 2004 / 2014 / 2023, one league each, same seeds, 8 summers, real window, limits read per moment from `salaryLimits`.

| era / summer | over the CPU line, 6b -> +filter | pool after the window, 6b -> +filter (best OVR) | CPU signings | strength sd |
|---|---|---|---|---|
| 1996 / 3 | 17% -> 10% | 4 -> 5 (57 -> 72) | 2 -> 0 | 2.86 -> 2.47 |
| 1996 / 5 | 17% -> 0% | 10 -> 9 (61 -> 68) | 2 -> 0 | 3.42 -> 2.98 |
| 2004 / 3 | 10% -> 3% | 7 -> 5 (53 -> 78) | 2 -> 1 | 2.44 -> 2.03 |
| 2004 / 5 | 17% -> 10% | 7 -> 8 (61 -> 78) | 2 -> 0 | 3.15 -> 2.69 |
| 2014 / 3 | 10% -> 0% | 14 -> 16 (76 -> 78) | 12 -> 8 | 2.82 -> 2.89 |
| 2014 / 5 | 0% -> 0% | 2 -> 2 (71 -> 73) | 3 -> 5 | 3.13 -> 3.13 |
| 2023 / 3 | 17% -> 0% | 7 -> 11 (76 -> 78) | 8 -> 2 | 2.21 -> 1.72 |
| 2023 / 5 | 13% -> 3% | 12 -> 8 (79 -> 76) | 1 -> 1 | 2.62 -> 2.24 |

**Reading it.**
- The era cap alone already did the job: on 6b, 0-17% of clubs are over the CPU line after a summer (the fixed-cap run was 48-93%), and the pool after the window is 2-14 men (fixed cap: 29-37).
- The filter trims that by 1-5 clubs of 30 (one cell = 3%), a difference the size of the noise of one league per era. It does not shrink the pool (the thing slice 3 was for), it reduces CPU signings in most cells, and in 1996 and 2004 it leaves 68-78 OVR men unsigned where the control had 53-61.
- Strength spread is lower in 6 of 8 cells, higher in 1 (2014/3) and equal in 1 (more parity), which is a real but side effect, not the aim of this rule, and one league per era cannot separate it from noise.
- Verdict: the rule does not earn its complexity on top of the era cap. Nothing shipped; the code and tests were reverted (they are not in the repo). `cpuOffers` stays as it was: a CPU club's payroll is no limit on a bid.
- Limits: one league per era, 8 summers, the table shows summers 3 and 5 of the 8; a multi-league run could show a small real effect. Not proposed unless the Owner wants the last few over-the-line clubs gone.

**Where B459 stands after this:** slice 1 (price anchor), 2 (renewals), 6a/6b (era cap) shipped; slice 3 (bids) and 3b (late pass) measured and rejected. What is left is the residual pool of 2-14 men after the window (fixed cap: 29-37) which is acceptable as a market of unsigned veterans, and the untouched parts of the plan (CPU waiving, salary-dump trades, draft management), none of which has a measured need yet.

## Slice 4: the user's club may re-sign past the SOFT cap, not past the HARD cap

**Before:** only CPU clubs were held to anything at the renewal (slice 2, the CPU line). The user's own expiring men were re-signed whatever the payroll was, so a club sitting at the hard cap could be pushed past it by its own renewals.

**How big is that hole (measured first, `scripts/measure/b459-payroll-summers.mjs`, new "renewal bump" lines; 4 eras x 2 leagues x 3 summers, the league's own era hard cap as the unit):** small. One man's renewal raises his price by at most 2.7-4.9% of the hard cap (P99 2.6-3.2%); a club's total raise in one summer is P50 0.6-1.0%, P90 2.5-3.5%, max 4.6-6.8% of the hard cap, and 0-3% of clubs exceed 5%. No big tail (a rookie-scale star is not re-signed at a shocking price). So a user who sits exactly at the hard cap can go over it by at most about 7% in one summer, i.e. two role players' money. Ordinary league clubs are nowhere near it (2014: P95 payroll is 0.83 of the hard cap), so the league as a whole does not move: a 2014 league, 1 seed x 2 summers, prints the **identical** payroll table before and after.

**Rule (Owner-approved 2026-12-28, the same machinery the CPU uses):** the club's payroll is projected AFTER the re-signings (today's payroll, each stayer's old salary swapped for what he re-signs at). Over the soft cap is fine. Past the HARD cap (`salaryLimits(season).apron`) the worst rating-per-salary men among the stayers are not re-signed and go to free agency, until the projection is back under it. Differences from the CPU: the line is the hard cap (the CPU's is 50 above it), and the price is the one the man's character asks (`stance.markup`), which is what the panel shows.
- **Not absolute, on purpose:** the five best men are never let go, and a club is never taken below 13. A club that is over the hard cap on its core alone stays over it; the rule removes the marginal men, not the stars.
- **The user is told, and can fix it:** the contracts panel shows such a man as `data-contract-state="payroll"` ("Re-signing him would take the payroll past the hard cap (X): he leaves ... What you can do: clear payroll room by trading or waiving someone, and he stays"), before the season ends; the panel recomputes each time, so clearing room brings him back. The result list of the next offseason says why he left.
- **One source:** `userEntries(career)` in `careerContracts.js` is read by both the panel (`contractBoard`) and the rollover (`startRollover`), so they cannot disagree (tested). `letPayrollWalk` got two optional parameters (`line`, `priced`); their defaults are the CPU's, so a CPU club is bit-identical (tested, mutation M6).
- **Tests** (`cpuPayrollRollover.test.js`, `contractsHtml.test.js`): user far over the hard cap lets the same two men go; a projection between the soft and the hard cap keeps everyone; the user is held to 3220 while a CPU club with the same numbers is held to 3290; panel and rollover agree; the man's own price counts for the user and not for a CPU club; the shipped (non-era) caps; both languages of the panel and of the result line. Mutations that the tests catch: no walk for the user, the CPU line instead of the hard cap, price ignored, the panel or the rollover skipping the rule, a changed CPU default, and the corrupt-roster guard (a test of the existing corrupt-input suite found it missing).
- **Not done / limits:** not seen in a real browser (the card is an existing one with one more state and two lines); no human has seen it. The fixture league puts all the money in expiring men, so it exaggerates the effect; the measured real effect is the small one above. Slices 5 (rookie contracts counted) and the legality-function half of 6 (`signingAllowed` etc.) are still open.

## Slice 5: rookie contracts are counted (audit: nothing was missing; now pinned)

**Audit.** Every part of the slice-5 rule already held: a draftee is always signed (`selectDraftProspect` has no cap check, Owner: the pick is never blocked); his pick-scale salary (`rookieContractForPick`, 190 down to 45) is written to `salary` and counted by `playerSalary` from that moment; the free-zero exception `_seasonFree` belongs to My Team's opening gift and never reaches a draft-pool card; and "over the hard cap means shed before adding" is the existing refusal of signings (`capRefusal`, `apron`), the trade direction rule, and now the renewals (slices 2 and 4) - which see the rookies because the draft runs before `startRollover` (`completeCareerOffseason`). So there was no gap to build for, only nothing watching the chain.

**What the draft does to payrolls (measured, `b459-payroll-summers.mjs`, new `draft` line; 4 eras x 2 leagues x 3 summers = 174-180 club-drafts per era; payroll the moment the rookies sign, against the era hard cap; the expiring men are still on the books at that moment, so this is a temporary peak):**
- it adds P10 about 0 / P50 3.4-4.5% / P90 6.7-8.2% / max 7.3-8.8% of the hard cap per club (net of a waived man);
- clubs already over the hard cap before it: 14% / 6% / 9% / 8% (1996 / 2004 / 2014 / 2023); pushed over BY the draft: 11% / 5% / 8% / 6%; over after: 24% / 11% / 17% / 13%.
- The 1996 peak is the highest because old-era caps are tighter for the same rookie scale (190 is a bigger share of a cap of 2000 than of 3220); the rookie scale is not era-scaled, which is a possible later calibration, not a bug: the peak dissolves at the summer's renewals (the rule of slices 2/4 lets the marginal men go, as measured there).
- **Tests added** (`leagueDraft.test.js`, `cpuPayrollRollover.test.js`): a club already past the hard cap still drafts him; his salary is exactly his pick's scale salary and on the payroll at once; he is not free; a rookie on the books makes the rollover let a man go that it would not have; he himself never leaves. Mutations caught: rookie salary 0, rookie flagged free, payroll ignoring rookies.
- **Not done:** the user is not told at the draft that the pick puts the club past the hard cap (the consequence shows at the contracts panel and in refused signings). Whether that needs a notice is a playtest question. The rookie scale is not era-scaled (see above). Slice 6's legality function is still open.

## Slice 6: one source of truth for payroll legality

**What was written out more than once, and is one function now** (`js/engine/salaryRules.js`, which already owned `salaryLimits(season)`):
- **The signing rule** (never past the hard cap; at or over the soft cap only a deal of `MINIMUM_DEAL` = 90 or less): `signingRefusal(payroll, salary, limits)` -> `"apron" | "cap" | null`. It was restated in `signFreeAgent` (a literal `90`), in `capRefusal` (`FA_TUNING.smallDeal`, whose own comment said "signFreeAgent's own rule"), and in the market screen that decides which sign buttons are enabled (a third literal `90`). All three read it now; `FA_TUNING.smallDeal` is gone. The refusal texts are unchanged word for word (only the 90 is the constant).
- **The trade direction rule** (a line blocks a trade that RAISES the payroll and ends above it, never one that cuts it): `capBlocksTrade(payroll, takesIn, sendsOut, line)`; `userCapBlocksTrade` (hard cap) and `cpuCapBlocksTrade` (CPU line) are one-line wrappers over it and are still exported from `seasonMarket.js`, so no caller changed.
- **Staff hires:** the screen restated the engine's `canAffordStaffDelta` for the coach and assistant buttons; it calls that function now (exported).

**Deliberately not built** (the plan's list was longer than the code needs):
- `renewalAllowed`: renewal already has one source, `letPayrollWalk`/`payrollWalks` (slices 2 and 4), read by both the panel and the rollover.
- `draftSigningAllowed`: the draft has no rule by design (slice 5: a pick is never refused), so a function that always says yes would be an empty abstraction.
- `roomToLimit` in `careerFreeAgency.js` is a number shown on screen (hard cap minus payroll minus the price), not a legality decision.
- My Team's own draft and `app.js` (`SEASON_SALARY_CAP`): a different economy, out of scope as planned.

**Behaviour is unchanged, and it is shown, not claimed.** `eraCapWiring.test.js` keeps the old wording of the rule as the reference and runs `signFreeAgent`, `capRefusal` and `signingRefusal` over 17 payrolls x 7 prices x (era caps, shipped caps), every boundary included, and the three must give the same answer as the old wording (and the same kind of message); the direction rule the same way over payroll x direction grids. `seasonMarketView.test.js` checks that across a payroll sweep each sign button is enabled exactly when `signFreeAgent` would accept that signing (both states occur). Mutations caught: hard cap `>=`, soft cap `>`, the minimum deal 100, the screen ignoring the rule, `capRefusal` skipping it, the direction rule `>=`, the CPU held to the hard cap. Full suite 7549: 7548 pass, 0 fail, 1 skipped. A 2014 league (1 seed x 2 summers, the real draft, rollover and free agency) prints the same payroll table before and after.

### Finding for the Owner (not changed, not merged): the salary-match exception in three-team trades looks inverted
Two-team trades (`executeTrade`) and the per-leg check of three-team trades (`executeThreeTeamTrade`, `cpuAccepts`) both have `needsSpace = payroll > softCap && salOut < salIn`, used as "the salary band does not apply if the club needs space". In the two-team trade `salIn/salOut` are the USER's side, so the condition reads "the CPU is over the soft cap and SHEDS salary": a sensible dump exemption. In the three-team leg they are the LEG CLUB's own side, so the same text reads "the club is over the soft cap and ABSORBS more than it sends" - and that is exactly the case the band (`salIn <= salOut * 1.25 + 40`) exists to refuse. Whenever the band fails, the exception is true for any club over the soft cap, and nearly every CPU club is. So in three-team trades a CPU club over the soft cap never applies the salary-match band; only the hard-cap direction rule still stops it. Not fixed here: merging the two lines would either keep the bug in a shared function or change three-team trades silently, and the consequence for trade acceptance has not been measured. Suggested: a one-line fix to `salOut > salIn` in the leg (a club sheds), plus a measurement of how many three-team trades it turns down.
- **Limits:** the screen's button logic is covered by the market view test, not by a real browser; no human has seen it.

## Slice 7: the long-run baseline again, on the shipped economy (slices 2, 4, 5, 6 on; 3 was measured and not shipped)

**How:** `node scripts/measure/b459-payroll-summers.mjs 1 20 <year> 0 window`, the exact command of the baseline table, 1996 / 2004 / 2014 / 2023, seed 0, 20 real summers each (the real season, draft, contract rollover and the free-agent window, no user offers). **The script had a trap that this run fixed:** its "x cap", "over cap", "over apron" and "over hard" columns were read against the fixed 2000/2300/2350 whatever the season, which under the era cap (2160 / 2320 / 2800) would make every 2023 club look over the line. It now reads each moment against that season's own `salaryLimits` and prints payroll in units of the season's own cap (so it lines up with the baseline's table). The old "CPU hard line 2350" in the header is stale text; the numbers under it are era-relative. Absolute payrolls are unchanged by this: the 1996 summer-20 median is 0.72 of its own cap 2320 = 0.83 of 2000, the baseline's 0.83.

**Median club payroll, x its own cap (baseline, fixed cap, in brackets) | clubs over the CPU line (baseline):**

| start | opening | summer 1 | 3 | 5 | 10 | 15 | 20 |
|---|---|---|---|---|---|---|---|
| 1996 median | 0.94 (1.09) | 1.05 (1.21) | 1.08 (1.28) | 1.10 (1.29) | 1.08 (1.29) | 0.92 (1.06) | **0.72** (0.83) |
| 1996 over line | 0% (21%) | 3% (66%) | 17% (86%) | 17% (86%) | 21% (69%) | 0% (31%) | 0% (0%) |
| 2004 median | 0.92 (1.07) | 1.02 (1.19) | 1.04 (1.24) | 1.08 (1.27) | 1.07 (1.22) | 0.72 (1.01) | **0.66** (0.89) |
| 2004 over line | 0% (17%) | 7% (55%) | 10% (66%) | 17% (76%) | 7% (62%) | 3% (10%) | 0% (0%) |
| 2014 median | 0.92 (1.06) | 1.01 (1.15) | 1.04 (1.16) | 0.88 (1.16) | 0.91 (1.17) | 0.78 (1.05) | **0.63** (0.92) |
| 2014 over line | 0% (23%) | 7% (43%) | 10% (43%) | 0% (47%) | 0% (47%) | 0% (10%) | 0% (0%) |
| 2023 median | 1.00 (1.40) | 1.07 (1.51) | 1.04 (1.46) | 1.07 (1.46) | 1.07 (1.43) | 0.85 (1.11) | **0.62** (0.89) |
| 2023 over line | 0% (90%) | 7% (93%) | 17% (87%) | 13% (87%) | 3% (80%) | 0% (37%) | 0% (0%) |

**What holds (the aims of slices 2-6):**
1. **The crowding is gone.** Summers 1-10: 0-21% of clubs over the CPU line (baseline 43-93%), medians on a plateau of 1.0-1.1 x the cap in every era, 2023 no longer starts at 1.40. 2023 (the era the fixed cap broke) is now the same shape as 1996.
2. **The window works and the pool is small.** After the window the pool is 0-15 men (median ~5; baseline 0-20 with the fixed cap, slice 2 alone 29-37); CPU clubs sign 0-12 a summer; best man left 53-79 OVR, no stranded star. Rosters: clubs under 13 men are 0-13% in any one summer (3 clubs of 30 at worst).
3. **Strength does not collapse.** sd of a club's top-8 OVR stays 1.6-3.4 (2023 widens from 1.6 to 3.3 by summer 10, then back to 2.3).
4. **Renewal and draft numbers match the earlier slices** (2023, 20 summers, 1813 renewals): a club's total raise in one summer P50/P90/max = 1.3% / 3.5% / 5.2% of the hard cap, one man's raise max 3.9%; the draft adds P50 1.4% / P90 5.7% / max 7.3%, 11% of club-drafts start over the hard cap and 4% are pushed over by the draft (14% after) - the same temporary bump slice 5 reported, absorbed by the next rollover.

**What is still open (not caused by these slices, not fixed by them): late-career deflation and an empty market.**
- From summer ~12 the league's payroll falls to 0.56-0.92 x its cap at summer 15 and **0.62-0.72 at summer 20, in every era**, with 0% of clubs over anything. In absolute terms it is the same level as the baseline (so slices 2-6 did not cause it, and did not touch it); against the era cap it looks deeper because the cap is higher.
- Why, from the table: the men who leave cost 120-168 on average, and the men who come in (draftees) 81-94; retained men get dearer only +3-11% a summer. Every departure is replaced by a cheap rookie, so payroll drifts down and nothing pushes it back up.
- **The free market is empty** at summers 15-20 (pool 0, best OVR 0) in 1996, 2014, 2023 (and 1-0 in 2004), so at that point a user has nobody to sign and nothing to spend room on; a user's cap room is large then. The baseline had the same empty pool, so this is the generated classes running out of veterans, not the economy rules.
- Whether this matters is a product call: a 20-summer career is rare, and the soft-cap/hard-cap rules simply stop mattering when payrolls are at 0.6-0.7 x the cap. If it matters, the levers are generated-class pricing or an older-man supply; both are outside B459's rules and unmeasured.

**Limits:** one league per era, seed 0 (read it as a pattern, differences of a few points of 30 clubs are noise); the user's club is hands-off in this script, so slice 4's user-renewal rule and the user's own signings are **not** exercised here (they were measured separately in slice 4 and tested); cards past the end of the dataset's real careers are generated, so summers 15-20 are mostly generated men; no browser, no human.
