# Milestones / historical standing — one-page design (exploration plan §3 step 5, #13 里程碑/历史地位)

- **Status:** APPROVED WITH DECISIONS, 2026-12-02 (owner, P0). Q1–Q8 decided — see "Owner rulings — 2026-12-02" below. Implementation proceeds; no further per-item product confirmation needed. Rules + UI only; no rating/trust/game effect (the same line `honors.js` draws: "honours and history only").

## 0. The gap (read from code, not assumed)

The player career records what happened but never tells the hero what it *meant*.

- **Honours exist, milestones do not.** `js/reborn/honors.js` settles exactly two things per season — a title (`champion:<year>`) or a Finals loss (`finalist:<year>`) — plus one timeline line and a playoff-stat derivation from the season log. Nothing marks a first start, a first 20-point game, a 1,000th point, or a 100th game. The timeline has only four event types (`season_start`, `rivalry`, `playoffs`, `contract`); the account legacy log only mirrors championships, Finals losses and rivalry games.
- **The coach career already has the whole pattern.** `js/career/legacy.js` (`buildLegacy` + `legacyScore` + `LEGACY_TIERS`, hall-of-fame tier included, "the flag the future Hall-of-Fame speech (roadmap F3) keys off") summarises a whole coaching career from stints alone — pure and derived, no second copy. The player career has no equivalent: no career totals, no standing score, no tier. That asymmetry is the gap.
- **Everything a milestone needs is already in the log.** A `seasonLog` entry (`js/reborn/season.js:710`) carries year, game, gameId, started, opp, home, min, pts, reb, ast, stl, blk, tov, pf, fgm, fga, gs, trust, takeovers, role, won, and `po: { round, series, n }` for playoff games. Career totals are a sum; firsts are a scan in order; single-game marks are a filter. No new field needs recording, and no old save is missing anything a milestone would read — a short log just honestly shows fewer milestones.
- **What is NOT derivable, and stays out of v1.** Awards: there is no All-Star / MVP / DPOY anywhere in the player career (grep over `js/reborn/*.js` finds none), so no milestone may claim one. Playoff milestones (first playoff game, first series win, first title) are derivable from the same log via `playoffStats`/`settlePlayoffSeason`, but S0 measures regular-season play only — the playoff harness is a separate run (Q6).
- **#13 is upstream, not downstream.** Plan §2 makes #12 (media/fame) depend on #13 — it reuses honors, seasonLog, rivalry — so milestones are the feedstock for fame, not a consumer of it.

## 1. Shape: three tiers, derived at settle time, shown in the museum

- **Tier 1 — firsts (once each).** First game with minutes, first points, first assist, first start, first win, first double-double (any two of pts/reb/ast ≥ 10), first triple-double, first playoff game. A first is the scan hitting it: the milestone records the game it happened in (year, game, opp), so the museum line can say "第 3 场对 …".
- **Tier 2 — single-game / single-season marks.** Single game (owner Q2 first-version thresholds): points 5 / 10 / 15 / 20 / 30 / 40 / 50, rebounds 5 / 10 / 15 / 20, assists 3 / 5 / 10 / 15, steals 2 / 3 / 5, blocks 2 / 3 / 5. Repeats count: the museum shows "30+ 分 ×4" with the first game, not four identical lines. Single-season marks (1,000-point season, 500 rebounds / assists, 82 games, 50 team wins) are a later slice — S0 showed none of them fires in a first season, and no owner threshold was set for them.
- **Tier 3 — career totals + standing.** Career games 10 / 50 / 100 / 250 / 500 / 1000; career points 100 / 500 / 1000 / 2500 / 5000 / 10000 / 20000 (owner Q2). Standing is an independent player evaluation system (owner Q3 — do not mirror the coach's `legacyScore` formula directly) and stays a later slice; this slice ships no standing score or tier.
- **Settle like honors, but per game, not per season close.** New `js/reborn/milestones.js`: `careerTotals(reborn)` (pure sum over `seasonLog`), `milestonesFor(reborn)` (pure derive: firsts + single-game marks + career totals + team achievements), `settleMilestones(reborn)` (idempotent append + timeline events, mirroring `settlePlayoffSeason`). It runs after every game (`playGame`, and again in `playPlayoffGame` once the bracket and honours are settled, so a series win / title is visible), and the report carries what fired tonight — the player hears about his first start in the post-game report, never in a season review. Fully-derived-at-render was considered and rejected: the timeline is append-only, and a milestone's "when" is part of its meaning.
- **Mount: the post-game report first, the timeline second, the museum third.** Milestones render as lines in the post-game report (`rebornReportHtml`), as a section on the Reborn career screen (`milestonesPanelHtml`, grouped by tier) plus timeline events in `reborn.timeline.events`, and as idempotent copies in the account legacy log (`mirrorMilestonesToAccount`), which the honours museum (`legacyMuseumView.js`) reads as `milestone` headlines. All three read the same records — one source of truth, like honors.js. No new screen in v1.

## 2. What a milestone must NOT promise

- **No award it cannot verify.** No All-Star, MVP, or All-NBA line until such an award exists in the player career. A milestone only ever says what the log says.
- **No competitive effect.** A 10,000th point changes no rating, no trust, no minutes, no game — same as a championship honour today. If a later slice wants milestones to feed #12 fame, that is a new design, not a side effect of this one.
- **No retroactive invention.** Milestones fire only from games in the log. An old save with a partial log shows fewer milestones; nothing is back-filled from memory or from `seasonHistory` (which keeps only the playoff outcome, not the lines).
- **No career end assumed.** No retirement rule exists in `js/reborn` (grep finds only rivalry dormancy mentioning "retired"), so v1 states reachability as "seasons needed at the measured rate" (S0) and never as "he will get there in year N". If the owner later adds a career end, the thresholds get a second pass.

## 3. What this design does NOT do

- No awards system (All-Star / MVP / DPOY) — that is a new feature, not a milestone display.
- No change to `honors.js`, `seasonLog`, `seasonHistory`, `legacyScore`, or the trust ladder. The milestone module reads them; it does not retune them.
- No new save fields beyond one idempotent record per milestone (`reborn.milestones`, mirroring `reborn.honors`); milestones themselves are derived and are not stored twice.
- Playoff milestones ARE in v1 (owner Q6): first playoffs, first series win, first title — the real, derivable ones, settled in `playPlayoffGame` after the bracket and honours.
- The experiment switch is `?exp=milestones` (owner Q8); the default path (switch off) behaves exactly as before, proven by a fixed-seed real-game fingerprint test.

## 4. Owner questions (decide before implementation)

- **Q1.** Three tiers (firsts / single-game & single-season / career totals + standing) — approve the set? Or should v1 ship firsts + career totals only?
- **Q2.** Proposed thresholds (§1) — approve? (S0 measures how often each fires and how many seasons each career total needs; the thresholds are the main tuning knob.)
- **Q3.** Standing: mirror the coach's `legacyScore` formula and tier shape (with player-flavoured labels), or a separate player-only scale? Is "Hall of Fame" the top tier name?
- **Q4.** Storage: idempotent settle at season close (honors pattern, stored + timeline event) — approve? Or fully derived at render with no stored record?
- **Q5.** Mount: museum section + timeline events in v1 (§1) — approve? Or also a "latest milestone" line on the season review / player card?
- **Q6.** Playoff milestones (first playoff game, first series win, first title as a milestone) in v1, or regular-season only first (playoff harness measured separately)?
- **Q7.** Old saves: show only what their partial log supports, nothing back-filled (§2) — approve?
- **Q8.** Ship behind `?exp=milestones` until measured, or straight to main?

## 5. Slices (for later runs, in order)

- **S0 — measure first (no production code).** New `scripts/measure/milestones-s0.mjs`: play full real seasons (`playGame`, real GameSim — the `reborn-fragments-season.mjs` harness) at trust 25 (fringe) and trust 80 (starter), and read each real `seasonLog` for: which firsts fire and when, how often each single-game mark fires, per-season totals, and seasons-needed for each career-total threshold at the measured rate. If a proposed threshold never fires for the heroes who should reach it (or fires in game 1 for everyone), the threshold in Q2 is wrong — retune the threshold, not the log. Log to the goal `hidden_files/`.
- **S1 — rules module. SHIPPED 2026-12-02 (first playable slice).** `js/reborn/milestones.js`: `careerTotals(reborn)` (pure sum over `seasonLog`), `milestonesFor(reborn)` (pure derive: firsts + single-game marks + career totals + team achievements), `settleMilestones(reborn)` (idempotent append + timeline events, mirroring `settlePlayoffSeason`; called per game from `playGame`, and again from `playPlayoffGame` after the bracket/honours settle). Standing is NOT in this module — later slice, independent evaluation per Q3.
- **S2 — UI. SHIPPED 2026-12-02 (first playable slice).** Post-game report lines (`rebornReportHtml`, `describeMilestones`), career-timeline lines (`careerTimelineHtml` + `milestoneTimelineLine`), milestones panel on the Reborn screen (`milestonesPanelHtml`, grouped by tier, behind `?exp=milestones`), account-legacy mirror (`mirrorMilestonesToAccount`, `milestone` headline type in `legacyMuseumView.js`). `L()` copy, zh + en. No new screen.
- **S3 — tests + QA. TESTS SHIPPED 2026-12-02 (first playable slice).** `tests/rebornMilestones.test.js` (12 tests): firsts fire on the right game and only once, repeats aggregate, idempotent settle (run twice, same record; reload settles nothing twice), old saves with partial logs show fewer, settle touches milestones + timeline only, playoff achievements (title only after the honour exists), account mirror idempotent, report/timeline/panel read the same records, real-game default-path fingerprint (off = bit-for-bit, on = milestones only). Browser QA on desktop + phone (museum section, timeline line, post-game report) still to do on the Mac — no Chromium on this VM.
- **S4 — standing. S0 MEASURED 2026-12-03 (this run).** Scale proposal in §7; implementation waits on the owner approving the tier conditions. Rules + UI only, same mounts as S2, behind `?exp=milestones` (or its own switch — owner's call with the tier approval); no rating/trust/game effect, same line as milestones.

## 6. S0 results (measured 2026-12-02, Lychee; `scripts/measure/milestones-s0.mjs`, 6 full real seasons)

6 seasons, 3 fixed seeds (ms-s1…s3) × trust 25 (fringe) / trust 80 (starter), real `playGame` + GameSim, 82 games each, 492 games total; checksum 60733, two runs identical. Logs in the goal `hidden_files/` (`milestones-s0-run1.log`, `milestones-s0-run2.log`). **The headline: no scoring milestone fires at all in a first season, at either trust level.**

- **Scoring rate is tiny, and trust barely moves it.** Trust 25: 132.7 pts/season, 68.0 played games/season, 1.8 ppg; trust 80: 226.0 pts/season, 71.7 played, 3.0 ppg. Best single game across all 492 games: **17 points** (per-season maxima 7 / 7 / 11 at trust 25; 16 / 7 / 17 at trust 80). Minutes and role are not the binding constraint in season 1 — the hero's OVR/usage is.
- **Firsts that fire:** played (game ~1–1.7), win (~1.3–1.7), start (game 1 at trust 80, 3/3; never at trust 25, 0/3). **Firsts that never fire:** 20-point game, double-double, triple-double — 0/6 seasons each.
- **Single-game marks: all zero, all 6 seasons.** 20/30/40/50 points, 15 rebounds, 15 assists, 5 steals, 5 blocks, double-doubles, triple-doubles — 0.0 per season, every one. The proposed Tier-2 scoring marks would leave the milestones section empty of scoring for a whole season.
- **Single-season marks: none fire.** Best season 237 pts (trust 25) / 427 pts (trust 80) — the 1,000-point season fires 0/6; best rebounds 122 / 135 and assists 55 / 59 — the 500 marks fire 0/6. Team wins (context for the proposed 50-win mark) vary by team, 32–76 per season; the 50-win mark fires in 2/6 seasons — team-dependent, not hero-dependent.
- **Career totals — seasons needed at the rookie rate:** 100 games ≈ 1.4–1.5 seasons; 250 games ≈ 3.5–3.7; 500 games ≈ 7.0–7.4; 1,000 pts ≈ 4.4–7.5; 2,500 pts ≈ 11.1–18.8; 5,000 pts ≈ 22.1–37.7; 10,000 pts ≈ 44.2–75.4; 1,000 reb ≈ 10.0–12.5; 1,000 ast ≈ 21.9–28.3. Only games-played and 1,000 points sit inside a plausible career at this rate.
- **Q2 implication (owner's call, not decided here):** the proposed thresholds are a late-career chase, not a first-season feature. Retune candidates: (a) lower the first rungs — a "first 10-point game" Tier-1 first and a 15-point Tier-2 mark, which the measured maxima (7–17) suggest are actually reachable; (b) keep the 20/30/40 marks and accept that scoring milestones stay empty until the hero develops — but that needs the developed-hero rate measured first (see limitation); (c) make v1's early milestones firsts + games-played totals, with scoring marks as the long chase. Do not retune by inventing a higher scoring rate — the log is the log.
- **S0 limitation, stated plainly:** first-season heroes only — a developed hero's scoring rate after seasons of training/OVR growth is **unmeasured**, so every threshold above the rookie rate is a guess until that run exists. Playoff milestones are also unmeasured (this harness plays no playoff games; design Q6).

## 7. Standing S0 results (measured 2026-12-03, Lychee; `scripts/measure/standing-s0.mjs`, 30 full real seasons)

6 hero-runs (3 seeds ms-s1..s3 × trust 25/80), 5 consecutive seasons each
(playGame + the app's own season-end sequence: settleContract, then
rolloverSeason). Logs in the goal `hidden_files/`
(`standing-s0-2026-12-03-run1.log`, `-run2.log`). Checksum 874871, two runs identical.

### The headline: starting trust washes out after one season, and careers are bimodal

- **Trust converges, so the two arms are one trajectory per seed.** From
  season 2 on, the same seed's trust-25 and trust-80 arms play
  byte-identical seasons (same season points, OVR, trust, contract
  outcome — e.g. ms-s3 seasons 2–5 are identical in both arms); only the
  season-1 gap persists in the career totals (career games gap 3.6,
  career points gap 93.3, exactly the season-1 gap, through season 5).
  This confirms the #9 S0 convergence finding ("季末信任与起步几乎无
  关"). Effective sample is 3 heroes, not 6 — and starting trust is not
  a standing input.
- **Two of three heroes never break out; one does, then collapses, then
  comes back.** ms-s1 (UTA) and ms-s2 (BOS): OVR 44 → 41–43 over five
  seasons, ~1–3 ppg every season, cut 5/5 seasons, ending at 288 games /
  474 pts and 239 games / 214 pts. ms-s3 (LAC): OVR 52 → 58, rotation
  by season 2 (9.4 ppg), 13.9 ppg in season 3 — then trust 69 → 16 and
  a cut in season 4 (5.3 ppg in 61 games) — then starter at trust 99
  with 21.5 ppg in season 5 (1,761 pts), ending at 383 games / 4,233
  pts. Mean OVR across all heroes is flat (~46–49) all five seasons:
  growth is minutes-gated, not a rising tide.
- **Being cut is the norm, not the exception.** 12 cut / 3 resign per
  arm over 15 season-ends (80% cut); all 3 resigns belong to the one
  breakout hero (his seasons 2, 3, 5). The fringe heroes were cut every
  season and kept playing — in this harness on the same team
  (rolloverSeason keeps teamId; the app's tryout/free-agency move is a
  UI path, not modelled here), so "cut" seasons are visible in the
  numbers, not hidden.

### What each rung actually takes (per arm, 3 heroes)

| Rung | After S1 | After S2 | After S3 | After S4 | After S5 |
|---|---|---|---|---|---|
| 100 career games | 0/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| 250 career games | 0/3 | 0/3 | 0/3 | 2/3 | 2/3 |
| 500 career games | 0/3 | 0/3 | 0/3 | 0/3 | 0/3 |
| 500 career pts | 0/3 | 1/3 | 1/3 | 1/3 | 1/3 (2/3 in the trust-80 arm) |
| 1,000 career pts | 0/3 | 1/3 | 1/3 | 1/3 | 1/3 |
| 2,500 career pts | 0/3 | 0/3 | 0/3 | 0/3 | 1/3 |
| 5,000 career pts | 0/3 | 0/3 | 0/3 | 0/3 | 0/3 |

Career means after 5 seasons: 303 games / 1,640 pts (range 214–4,233);
milestones 18.3 (range 13–26; breakout hero 26, fringe heroes 13–19).
Firsts: 4–5 per hero (the 5th is first-start, only in the trust-80
arm). The 1,000-point season and 500-rebound/assist single-season marks
stay at 0/6 heroes' seasons except the breakout hero's later years —
same shape as the milestones S0, just later.

### Proposed standing scale (proposal for the owner, NOT decided here)

Shape (Q3): highest tier whose conditions are all met; conditions built
only from signals already derived today (`careerTotals`,
`milestonesFor`, honours titles once the playoff harness exists). No new
score, no `legacyScore` mirror. Mount: museum + career panel, the same
mounts as milestones (Q5).

| Owner ladder rung | Proposed condition | Who reaches it, when |
|---|---|---|
| First steps （起步） | 10 career games / first milestones | everyone, season 1 |
| Foothold （立足） | 100 career games | 3/3 by season 2 |
| Breakout （冒头） | 250 career games | 2/3 by season 4–5 |
| Star （明星） | 1,000 career pts | 1/3 (the breakout hero), by season 2 |
| Legend （传奇） | 2,500 career pts + a title | pts 1/3 by season 5; title unmeasured, proposed not priced |
| Hall of Fame candidacy | 5,000+ career pts and/or multiple titles | beyond the 5-season window for everyone (0/3 at 5,000); lifetime chase, not priced here |

Why games carry the low rungs and points carry the high ones: games are
the universal currency (everyone reaches 100 by season 2, 250 by
season 4–5), points are the separator (only the breakout hero passes
1,000 in five seasons). A points-only scale would leave fringe heroes
with nothing to show for five seasons of showing up; a games-only scale
would call a 214-point career a "star".

### Limitations, stated plainly

- n=3 heroes (the trust arms collapse to one trajectory per seed after
  season 1); all three are random-destiny heroes, no custom/star
  archetype.
- No playoffs/titles measured — the regular-season harness plays no
  playoff games; title frequency needs the playoff harness (design Q6),
  so any title condition in the scale is proposed, not priced.
- Cut heroes stay on the same team (no tryout/free-agency movement);
  in the app a cut hero's path differs, so the "cut 5/5 and kept
  playing" shape is a harness shape.
- 5 seasons only: 500 games and 5,000/10,000 points are beyond the
  measured window for everyone — their reachability is extrapolated
  from the breakout hero's rate, not measured.
- Trust is volatile season to season (69 → 16 → 99 for the breakout
  hero): standing must not read single-season trust, only career
  totals and milestones.

### §5 slice note to add

- **S4 — standing. S0 MEASURED 2026-12-03 (this run).** Scale proposal
  in §7; implementation waits on the owner approving the tier
  conditions. Rules + UI only, same mounts as S2, behind
  `?exp=milestones` (or its own switch — owner's call with the tier
  approval); no rating/trust/game effect, same line as milestones.

## Owner rulings — 2026-12-02

Owner (Zhi Du) approved all seven Reborn designs in one message, 2026-12-02 21:37 CST. This doc: **APPROVED, P0**. Implementation proceeds without further per-item product confirmation. Shared principles: different Builds and career stages get different basketball experiences, not more buttons/panels/numbers; automated tests prove correctness, real play proves value; do not re-run S0 or block a playable slice on a bigger sample; every new slice ships behind its `?exp=` switch with the default path compatible.

### Q1–Q8 decisions

| Q | Decision |
|---|---|
| Q1 Three tiers | Approved — firsts / single-game & single-season / career totals + standing. |
| Q2 Thresholds | Rookie-reachable low rungs added; high-end records kept. First-version thresholds (product numbers, not measured trigger rates): scoring 5 / 10 / 15 / 20 / 30 / 40 / 50; rebounds 5 / 10 / 15 / 20; assists 3 / 5 / 10 / 15; steals 2 / 3 / 5; blocks 2 / 3 / 5; career games 10 / 50 / 100 / 250 / 500 / 1000; career points 100 / 500 / 1000 / 2500 / 5000 / 10000 / 20000; team achievements — first win, first playoffs, first series win, first title. |
| Q3 Standing | Independent player evaluation system — do not mirror the coach's formula directly. |
| Q4 Settle | Idempotent record, with immediate feedback right after the game — never wait for season end. (Do not tell the player in the season review that he made his first start in game 3.) |
| Q5 Display | Post-game report + timeline + honors museum. |
| Q6 Playoffs | Playoff achievements in v1 — the real, derivable ones. |
| Q7 Old saves | Derive from real logs only, nothing back-filled. |
| Q8 Experiment switch | `?exp=milestones`; may default on after verification. |

### Coverage (owner)

Milestones must cover the whole career life, not only stars — S0's 492 games topped out at 17 points in a single game, so the old 20/30/40/50-only scoring ladder would stay empty for a rookie season:

- First steps: first appearance, first points, first assist, first start.
- Foothold: 10-point game, 5 rebounds, 5 assists, first double-double, consecutive rotation games.
- Breakout: 20/30-point games, first triple-double, first playoffs.
- Star: 40/50 points, 1,000-point season, major career records.
- Legend: career totals, titles, historical standing, Hall of Fame candidacy.

### Boundaries (owner)

- Milestones never grant permanent attributes and never change game results.
- No invented awards.
- Future use: data source for media prestige, Hall of Fame, and the retirement file.
