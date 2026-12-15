# Coach Personality 2.0: A0 audit, measured, and the first slice

Status 2026-12-04: **A2/A3 built** (data + six dials in the engine's automatic coaching); owner rulings of 2026-12-04 applied (see "What was built" at the end). Autonomous offence/defence, timeouts and the all-modes wiring of Reborn / hosted league are the next slices.

Owner brief (2026-12-03): a coach should decide *how* a team is coached (rotation, who gets the ball, pace, risk), independently of how *good* he is.
Nothing here is built yet. Everything below was read from the code or measured (`scripts/measure/coach-rotation-s0.mjs`, `coach-real-rotation.mjs`).

## What exists

**20 coaches (19 people: Phil Jackson is there twice) and 8 assistants.** There is no generator of fictional coaches (`starterPool` is only a flag).
11 are named historical coaches (Jackson x2, Kerr, Rivers, Thibodeau, Popovich, D'Antoni, Spoelstra, Nurse, Malone, Budenholzer); 9 are generic "unknown" staff
(Rookie Head Coach Lin, Video Analyst Kim, G League Callen...) that differ only by their four buffs and a high `playerAutonomy`.
Reborn has its own four seeded archetypes (`reborn/agency.js` COACH_ARCHETYPES: disciplinarian, open, tactician, stubborn) for teams with no coach on record, used **only** by the agency/decision layer.

**Fields on a coach:** `buffs {offense, defense, morale, stamina}`, `specialTactics`, `preferred` tags, `fame`, `playerAutonomy`, `sparkPotential`, text (`style`, `specialty`, `note`, `record`).

**Which of them really move the engine (read in `sim.js`):**

| field | real effect |
|---|---|
| `buffs.offense` | shot-hunting intensity (`offenseHuntLevel`) |
| `buffs.defense` | defensive press (`defensePressLevel`) |
| `buffs.stamina` | three buckets of fatigue load (x1.12 below 0, x0.92 above 4); **plus a hard-coded string test** `coach.style.includes("防守") \|\| coach.id.includes("thibs")` (sim.js ~793) that adds +2 fatigue a quarter |
| `buffs.morale` | team morale |
| `playerAutonomy`, `sparkPotential` | how freely stars and high-growth players take the ball (`pickBallHandler`) |
| `specialTactics` | the playbook, and **the first one is the CPU's tactic** (`tactics[0]` in `wrapTeam`) |
| `preferred` | system fit of the lineup |
| `style`, `specialty`, `note`, `record` | display only |

**What no coach changes today** (all constants in `autoRotateByMinutes`, `cpuAutoSub`, `garbageTimeSubs`, `forceOutFouled`, `maybeCpuManage`): rotation depth, minute targets (they come from the player's role), how tired is too tired (fatigue 52/62/78, hard cap target+2/+3), foul caution (only the 6th foul sits a man), garbage time (a flat 20-point margin), timeouts, rookie trust, the CPU's tempo, clutch choice.

## Measured: same rosters, same seeds, only the home coach differs (`coach-rotation-s0.mjs`, 2016, 120 games each, both sides auto-coached)

| coach | top-5 min | 6th man | men >= 10 min | possessions | points |
|---|---|---|---|---|---|
| Thibodeau | 31.0 | 20.5 | 9.5 | 94 | 84.6 |
| Popovich | 31.0 | 20.7 | 9.4 | 99 | 92.5 |
| D'Antoni | 30.9 | 20.4 | 9.5 | 103 | 95.7 |
| Kerr | 30.9 | 20.8 | 9.5 | 104 | 99.3 |
| Jackson (1996) | 31.0 | 20.5 | 9.5 | 97 | 91.9 |
| Rookie Lin | 30.8 | 20.7 | 9.5 | 106 | 98.5 |

**The rotation is the same under every coach.** What differs (pace, points) is the buffs and the first tactic, i.e. *strength*, not *style*. Worse, the one place Thibodeau is modelled
(stamina -6) means his team **tires faster but is substituted by the same rules**: it pays the cost of a heavy-minutes coach and never gets the heavy minutes.

## Measured: what the real minutes say (`coach-real-rotation.mjs`, from `roster.json`, each coach's own team-season against that league)

| coach | top-1 mpg (league) | top-5 mpg (league) | deep >=15 mpg (league) | 3PA/FGA (league) |
|---|---|---|---|---|
| Thibodeau 2011 CHI | **39.1 (36.6)** | 32.8 (32.2) | 9 (9.8) | 21.5% (22.0%) |
| Jackson 2000 LAL | 40.0 (37.9) | 31.8 (32.3) | 9 (9.3) | 15.3% (16.7%) |
| Popovich 2003 SAS | 39.3 (39.0) | 31.8 (32.8) | 9 (9.4) | 20.2% (18.2%) |
| Rivers 2008 BOS | 35.9 (37.5) | 31.8 (32.7) | 8 (9.1) | 25.2% (22.2%) |
| Kerr 2016 GSW | 34.7 (34.8) | 31.9 (30.6) | 9 (9.8) | **36.7% (28.3%)** |
| D'Antoni 2018 HOU | 35.4 (33.9) | 32.0 (30.3) | 9 (10.0) | **50.2% (33.7%)** |
| Spoelstra 2020 MIA | 33.8 (34.0) | 31.7 (30.4) | 9 (10.1) | 40.6% (38.1%) |

Three honest readings for the design:
1. **Real rotation styles differ by little**: the top-5 mean is within about 1 minute of the league, the deep rotation by about one man. The signal is in the **first core player's minutes** (Thibodeau +2.5, Jackson 2000 +2.1, Rivers -1.6) and in **shot mix** (D'Antoni +16 points of 3PA share, Kerr +8).
   If Thibodeau's starters played 39 minutes each the game would be *more* than history says. That can be a product choice (stylise), but it should be a labelled choice, not an accident.
2. The profile can be **documented from the repo's own data** for the 11 named coaches (minutes, shot mix), with the 9 generic staff inferred and marked as such. The brief's "do not invent history" is satisfiable.
3. Pace and defence have no real minutes-style data in `roster.json` (no possessions column); those dimensions stay inferred.

## Where it plugs in: one place

Every mode builds its sides through `wrapTeam` (sim.js 3133-3221: `composeStaff(team.coach, team.assistant)`), so a profile attached there reaches every mode that passes a coach. Checked paths:

| path | coach reaches the sim? |
|---|---|
| Gold Challenge, My Team, Career, season (`app.js`, `engine/season.js`) | yes (`team.coach`, filled by `ensureTeamStaff`) |
| `data/hostedPlay.js` (offline hosted league) | **no**: your squad and the opponent are both `{name, players, starterIds}` (no `coach` anywhere in the file) |
| **Reborn own games** (`reborn/season.js`) and **Reborn league games** (`reborn/league.js`) | **no**: they pass `{name, players, starterIds}` only, so the sim's coach is null (balanced tactic, zero buffs). The team's coach exists only in the agency layer (`teamCoach`) |
| 3v3, tournament (`tournamentSim.js`), tryout, clutch controller, `careerEconomy`, video analyst | no coach passed (not individually read: `new GameSim({` sites listed by grep, none names a coach) |

So "all modes use one decision system" needs two things: the profile in `wrapTeam`, and **every quiet-sim caller that has no coach (Reborn own and league games, the hosted league) handing its team a coach** (an engine-visible change for them: their numbers move; each needs its own measurement). Gold/My Team/Career/season already carry one.

## Controls: mostly there

`autoOffense`, `autoDefense`, `autoRotation` are already three separate switches (sim.js 234-263), plus `timeoutTier` (B27) for the timeout assistant. Fast sim with autopilot off uses `cpuAutoSub` on your side ("light auto-coach").
So the owner's four controls already map: offense, defense, rotation, and timeout/clutch (timeoutTier). The profile only has to be **read only through the same switches**: `autoRotation` on means the rotation part of the profile applies, off means a human's.

## Proposal (nothing decided; marked where the owner must decide)

**CoachProfile**: data, `js/data/coachStyle.js`, keyed by coach id, 0-100 per dimension, neutral = 50, with `source` ("data": measured from roster.json, "inferred": a template) and a short note. Not on `sim.js`, no per-coach branches.
Dimensions (first slice only; the rest of the brief's fifteen wait for real levers):

| dimension | what it changes | neutral equals today |
|---|---|---|
| `coreLoad` | the best player's minute target (+/- about 2.5 min, from the data) | his role's target |
| `depth` | how many men get the 10-minute rotation (+/- about 1) | `fitMinuteBudget` as is |
| `fatigueTolerance` | the fatigue thresholds of the substitution rules (52/62/78) | the constants |
| `foulCaution` | sits a starter at 4 fouls early / lets him play on | only the 6th foul |
| `rookieTrust` | minute share of the young and the unproven | the role's target |
| `garbageMargin` | the blowout margin that clears the starters | 20 |

**Invariant that makes it safe: every dimension at 50 must give the bit-for-bit game that `main` gives today.** One golden test on a fixed seed proves it, and the rest of the project's focused tests keep their meaning.
The `thibs` string test is replaced by `fatigueTolerance` (his stamina buff stays as strength), so Thibodeau finally gets the heavy minutes that his fatigue cost was already paying for.

**Not in the first slice** (no real engine lever yet, will not be shown as working): pace/shot mix (needs a lever; the data shows it is the biggest real difference, so it is the *second* slice: a profile-chosen default tempo and tactic order instead of `tactics[0]`), pick-and-roll vs iso preference, clutch policy, timeout appetite.

**Fictional rookie coaches**: seeded from the team/season (as `teamCoach` already does for four archetypes), a profile drawn around the template, ability independent of it. Needs the generator first (today there is none).

## Decisions the owner has to make

1. **Stylise or document?** Real data says rotations differ by little; if "Thibodeau plays his stars 39" is the product, say how far past history we go (proposal: documented value x1 in the first release, a visible "style intensity" later).
2. **Reborn gets the real coach in the sim?** It changes Reborn games (Reborn now plays with a coach-less sim). Proposal: yes, behind the neutral invariant, measured on its own.
3. Do the 9 generic staff keep their "high autonomy" identity, or are they reworked into the template archetypes? (Proposal: keep, add profiles as `inferred`.)
4. First slice size: the six dimensions above, or only `coreLoad` + `fatigueTolerance` + `foulCaution`?

## Slice 1 shipped (B186, 2026-12-04): CoachStyle with coreLoad + fatigueTolerance

The owner had not answered the four questions; the slice took the proposal's conservative default for each, all reversible:
1. **Stylise or document?** Documented, x1 of the data. Nothing past history.
2. **Reborn gets the real coach in the sim?** Not in this slice (it changes Reborn games and needs its own measurement). Reborn teams have no coach in the sim, so they are neutral and unchanged.
3. **Generic staff?** Keep as is. They have no style entry, so they are neutral (a test pins this for every coach without data).
4. **Slice size?** Two dimensions, not three. `foulCaution` is left out on purpose: the engine has no foul-trouble rule (a man sits only at the sixth foul), and no data could set any coach's value, so a dial nobody turns would be YAGNI. It waits for a real lever.

**Named `style`, not `profile`**: `js/career/coachProfile.js` already exists and means the career profile of a player who coaches. (I overwrote its test file while writing mine, caught it from `git status` showing M instead of ??, and restored it; the rename removes the collision for good.)

**Code**: `js/data/coachStyle.js` (data and helpers), `applyCoreLoad` in `js/engine/gameplan.js`, two reads in `js/engine/sim.js` (`wrapTeam` after `fitMinuteBudget`; `cpuAutoSub`'s two fatigue lines). The `id.includes("thibs")` string test is gone: it was redundant (his style, 防守铁血, already contains 防守), so removing it changes nothing.

**The numbers are the data**: the first core player's minutes against his league that season (`coach-real-rotation.mjs`), eleven named coaches. `coreLoad = 50 + 20 x delta` (Thibodeau +2.5 reads 100, Rivers -1.6 reads 18); `fatigueTolerance = 50 + 10 x delta`, the same evidence at half weight, and labelled so. `coreLoad` moves the best player's minute target by `(coreLoad - 50) / 50 x 2.5` minutes (never past his stamina ceiling + 3, never pulling a higher target down, floor 8); `fatigueTolerance` moves the CPU substitution thresholds (52 / 62 / 78) by up to +/- 10 points and the performance floor by up to +/- 0.04. **Targets are whole minutes**, so a coach whose data is under half a minute (Popovich +0.3, Kerr -0.1, Spoelstra -0.2, Nurse +0.2, Phil 1996 -0.4) is in the target effectively neutral. That is what the data says, not a bug.

**The invariant held**: engine fingerprint (`engine-fingerprint.mjs`, fixed seeds) `5d86787509018959` before and after, bit for bit. 7 unit tests; 5 mutants all caught (no ceiling/floor, coreLoad never applied, substitution ignores tolerance, floor the wrong way, an unstyled coach that is not neutral).

**Measured, same rosters and seeds, only the home coach differs** (`coach-rotation-s0.mjs 2016 100`; neutral control = Rookie Head Coach Lin, first core player's minutes): Thibodeau **35.6** vs 33.6 (+2.0; target +2.5), D'Antoni 34.7 (+1.1; target +1.5), Rivers **32.8** (-0.8; target -1.6), Popovich / Kerr / Jackson 1996 33.6-33.7 (neutral, as above). The rotation depth (men >= 10 min) stays 9.2-9.5 under every coach: that is the next lever, not this one. Rivers realises half his target because the substitution rule, not the target, ends many of those minutes; the target is the pull, fatigue is the brake.

**Not done**: pace / shot mix (the data's biggest real difference: D'Antoni 50% threes against a 34% league; needs a lever, the planned second slice), rotation depth, foul caution, the fictional-coach generator, Reborn and the hosted league handing their teams a coach, any UI that shows a coach's style.

## What was built (A2/A3, 2026-12-04, B188)

Owner rulings applied: history is the base but not the ceiling (a labelled style offset is allowed), all six dials in the first slice, the Thibodeau string rule removed, measured values kept apart from design values.

- **Data** `js/data/coachStyle.js`: one entry per coach id (all 20). A named coach has `measured` (his team-season vs his league, from `roster.json`), a modest `style` offset (at most 20) and `inferred` values for the dials the repo has no data for. `design = fromMeasured(measured) + style`. `provenance(id, dial)` says `measured`, `measured+style` or `inferred`. The nine generic coaches keep their ability and autonomy and get a personality template (developer, disciplinarian, steward, ball-movement, talent-eye, analyst, veteran, physical), all `inferred`.
- **Behaviour** `js/engine/coachBehavior.js` (pure, one dial -> one number): `shapeMinutes` (core load, depth, rookie trust move the per-game minute targets; the rotation bench absorbs it, so a team's minutes stay one budget), `fatigueShift`, `foulLimit`, `garbageMargin`.
- **Engine** `sim.js`, small and shared by every mode that passes a coach: `wrapTeam` reshapes minute targets and carries `side.profile`; `cpuAutoSub` / `autoRotateByMinutes` / `autoSubsByFatigue` add `fatigueShift`; `protectFouls` (new, called from `cpuAutoSub` and `autoSubsByFatigue`, so only where the engine already coaches a side) sits a man in early foul trouble for the rest of the quarter and never in the last two minutes; `isGarbageTime` reads the coach's margin.
- **Control boundary:** a human's manual rotation is untouched (the new code is reachable only through the paths that already belong to the engine: the CPU, a quiet sim's light auto-coach, and a human's auto-rotation). A Reborn hero's own minute target is never shaped (`rebornClone`): his minutes are his coach-trust contract, not a coach's mood.
- **Removed (approved behaviour change, recorded here):** the `style.includes("防守") || id.includes("thibs")` rule that added 2 fatigue to the floor each quarter. Only Thibodeau matched it. His fatigue now comes from what his dials do: the star plays more, and the engine's own fatigue rules do the rest. His stamina buff (-6) is kept: not yet measured as a double count, so not touched.

**Neutral is exact.** Three fixed-seed 6-game checksums recorded on `main` before the change (no coach, a coach with no profile, no autopilot) are asserted in `tests/coachPersonality.test.js` and did not move. A coach without a profile plays the old game.

**Measured** (`scripts/measure/coach-rotation-s0.mjs`, same rosters and seeds, only the home coach differs, 2016, 120 games each, both sides auto-coached):

| coach | star min | top-5 min | 6th man | men >= 10 | age<=22 min | wins |
|---|---|---|---|---|---|---|
| Thibodeau | 35.9 | 32.7 | 19.5 | 9.2 | 69.8 | 85 |
| D'Antoni | 34.8 | 31.9 | 19.6 | 9.3 | 70.5 | 67 |
| Popovich | 33.6 | 30.8 | 20.6 | 9.5 | 70.9 | 79 |
| Jackson (1996) | 33.5 | 31.0 | 20.7 | 9.5 | 70.1 | 80 |
| Kerr | 33.3 | 30.6 | 20.6 | 9.5 | 72.8 | 72 |
| Rookie Lin (developer) | 32.5 | 30.0 | 20.9 | 9.6 | 72.6 | 64 |

Before (A0 table): top-5 minutes 30.8-31.0 under every coach (the star's own minutes were not recorded then). Now the top-5 spans 2.7 minutes (30.0-32.7) and the star 3.4 (32.5-35.9) (history: Thibodeau +2.5 over the league; the engine gives him +2.4 over the 33.5 near-neutral Jackson), and the short-rotation coaches (Thibodeau, D'Antoni) play a shorter bench. No coach is better everywhere: the developer (Lin) wins less (64) because his star sits more, which is the trade the brief asks for; whether that is the right price is for the experience pass, not for this table (a win count is also strength: buffs are unchanged).
Not claimed: that wins differ because of the personality alone. Buffs and tactics are untouched and travel with the coach.

**Not built yet:** autonomous offence and defence tendencies, timeout appetite, in-game adjustments; the shot mix lever (the largest real difference: D'Antoni 50% threes vs league 34%); Reborn's own games and league games, and the hosted league, still pass no coach to the engine, so none of this reaches them until that wiring is done and measured on its own.

## Reborn, Reborn league and hosted league: the coach reaches the engine (A4, 2026-12-04, B189)

Before: `new GameSim` in Reborn's own games (`season.js`), Reborn's CPU games (`league.js`) and the hosted league (`hostedPlay.js`) passed **no coach**, so no coach buff, tactic or personality ever played there. Now:

- `agency.gameCoach(teamId, year)`: the real coach on record, else the club's seeded archetype (the same `teamCoach` the Takeover decisions already used). Only 4 of 174 sampled team-seasons have a real coach (1996 CHI, 2008 BOS, 2016 GSW, 2023 DEN); the rest are archetypes. So the four archetypes (`disciplinarian`, `open`, `tactician`, `stubborn`) now carry a six-dial personality too (`ARCHETYPE_STYLES`, all `inferred`).
- `playGame(..., { coaches })` and `simLeagueGame({ coaches })`: `true` (default) = every club's coach, `false` = the old coach-less game, a function `(teamId, year) => coach` = the caller's own (measurement). `agency.coachResolver` is the one place that reads it.
- Hosted league: the squad plays under the coach the player **hired** (`account.coachId`, a management decision), a real opponent team-season under its coach on record or seeded archetype (`opponentCoach`).
- Not wired: `reborn/tryout.js` (a try-out is not a coached game), live My Team/Career games (they already pass a coach).
- Control and contract: a Reborn hero (`card.rebornClone`) is never reshaped by the personality: his minute target is his coach-trust contract. Tested at engine level, and with a mutation that removes the protection.

**Measured** (`scripts/measure/reborn-coach-s0.mjs`, three arms on the same seeds and rosters: OFF = no coaches; COACH = coaches with the personality stripped, i.e. buffs/tactics/autonomy only; FULL = coaches with personality):

- *Hero seasons* (12 custom rookies on different clubs, 1996 start, a full 82-game season each): minutes per game 24.8 / 24.5 / 25.2, coach-trust target 17.9 / 17.3 / 17.6, points 7.2 / 6.8 / 7.1, trust at season end 63 / 61 / 67, team wins 56.9 / 57.1 / 56.4. Means do not move. The per-hero change in minutes is 0.9 sd just from having a coach and 1.4 from the personality; trust moves 9-12 sd either way, which is chaos (one different game changes the 82 that follow), not a coach effect. Trust, role, promises and autonomy still decide the hero's minutes.
- *League* (season 1997, every CPU game, 4 seeds): points per team-game 86.2 / 85.7 / 85.8, mean margin 18.3 / 17.9 / 17.8, sd of team wins 12.8 / 12.4 / 12.3. The league keeps its shape. (A first single-seed run showed sd 12.6 -> 14.6; four seeds show that was noise, so the standing number is the four-seed mean.) Which individual teams gain or lose wins is not stable between arms (15 of 29 teams move by more than 4 wins from adding a coach at all): do not read a team's record change as a coach effect.
- *Hosted league* (`scripts/measure/hosted-coach-s0.mjs`, LAL 2001 best ten, 400 seeded games vs real team-seasons, same seeds): no coach 83.8% win / +15.6 margin, Rivers 81.5 / +16.0, Kerr 79.8 / +13.3, Thibodeau 90.5 / +23.0, D'Antoni 79.8 / +12.9, Lin 83.8 / +16.1. This is new: before, the hired coach did nothing in hosted games.

**A finding that needs a decision (not changed):** minutes are strength. With the personality stripped every coach gives his star 33.5-33.7 minutes; with it, the same fixed games (150 each, 2016) give Thibodeau 35.9 (wins 99 -> 107), D'Antoni 34.9 (78 -> 87), Rivers 32.7 (99 -> 93), Lin 32.6 (89 -> 85). Each is within about 4 points of noise, but all four move the same way as the star's minutes: in a single game the engine's fatigue does not cost a heavily-used star as much as the better player gains. A core-load-100 coach is therefore worth roughly +5 points of win rate on the same roster; a coach who spreads the load is worth about -3. The brief said no coach should be universally strongest and that heavy use must meet natural fatigue, not an artificial penalty. Options, none applied: (a) accept it: a coach's value is partly how he spends his stars, and the coach market already prices by `fame`; (b) strengthen the engine's own fatigue curve in the last quarter (shared engine, wide blast radius); (c) add the real cost the single game does not see: heavy minutes raise injury and next-game fatigue odds (a season-level mechanism, which Reborn and Career have, hosted league does not). The measurement script (`UNSTYLED=1 node scripts/measure/coach-rotation-s0.mjs 2016 150` vs without) reproduces the table.

## A5 audit: who is actually coached in-game (2026-12-04, B194) - read-only, nothing changed

The brief asks for coach personality in autonomous offence, defence and timeouts. Reading the engine first:

- `managedOffensePlan`, `managedDefense` and `maybeManagedCoach` (the assistant's timeouts, tier table `timeoutTiers.js`) all act on `this.you()` only. The other side gets only `cpuAutoSub` (substitutions) and its fixed `tactics[0]`. There is no in-game tactical adjustment for the CPU side at all.
- Every CPU-vs-CPU path (`simLeagueGame`, hosted league, the Reborn opponent) sets `youSide: "home"` (or the hero's side) and calls `autoCoach`, so **one club per game is coached in-game and the other is not**.

**Measured** (`scripts/measure/auto-side-s0.mjs`, 500 games of a seeded 1997 schedule, same seeds, real rosters, each club under its own coach):

| who is coached in-game | home win% | home margin | points per team |
|---|---|---|---|
| home (today) | 59.6 | +4.1 | 86.3 |
| nobody | 51.6 | -0.2 | 92.1 |
| the road club | 43.6 | -2.3 | 86.2 |

Reading it: a coached side is worth about 8 points of win rate, and the coaching also takes about 6 points off the total score (it is mostly defensive matchups and the late-game tactic switches). The league's 59.6% home win rate looks like the real NBA's but is produced entirely by the home club being the coached one: with nobody coached the home club wins 51.6%, so the engine models almost no true home court. In Reborn the hero's club is always the coached side, home or away, and the 12 hero rookies' random clubs won 56.9 of 82 on average (69%, a league average is 41): this asymmetry is at least part of why. In the hosted league the player's squad is always home and always the coached side (83.8% in the B189 measurement).

Consequence for personality: an offence/defence/timeout dial can only move the coached side today, so on the CPU club it would do nothing, and on the hero's club it would hand the player's team a second edge. Building those dials first would be the wrong order. **Not changed.** The prerequisite is a product decision (see the board entry B190): make the in-game management symmetric (a `side` argument instead of `you()`; a shared-engine change that moves every CPU opponent's strength in Reborn, the hosted league and wherever else `autoCoach` is used) and then add a real home-court effect if the 60% home rate is wanted.

## A5 audit: offence and defence tendencies, read-only (2026-12-04, B194)

Question: which levers does the engine already have for "how a coach plays", and how much of each survives the automatic coaching? Measured with `scripts/measure/tactic-levers-s0.mjs` (a coach whose only special tactic is T, no buffs, no personality; 2016, 100 fixed-seed games each, same rosters and opponents; shared builder `scripts/measure/lib/coachGames.mjs`).

| tactic | threeRate | pace | 3PA/FGA | possessions | points | tactic standing at the buzzer |
|---|---|---|---|---|---|---|
| balanced | 1.00 | 1.00 | 27.2% | 102 | 91.9 | balanced 100 |
| pace_space | 1.30 | 1.15 | 27.6% | 105 | 97.1 | balanced 55 / pace_space 45 |
| five_out | 1.22 | 1.08 | 26.6% | 103 | 94.7 | five_out 52 / balanced 48 |
| smallball | 1.25 | 1.12 | 26.8% | 103 | 98.3 | balanced 56 / smallball 44 |
| motion | 1.10 | 1.05 | 28.1% | 102 | 95.8 | balanced 70 / motion 30 |
| grind | 0.90 | 0.88 | 27.0% | 96 | 87.5 | grind 100 |
| corner, transition, post_up, paint_attack, twin_towers | 0.72-1.18 | 0.90-1.18 | 26.9-27.5% | 99-103 | 91.6-94.9 | **balanced 100 (never engaged)** |

Findings:

1. **Pace is a working lever; shot mix is not, and should not become a dial.** Possessions move 96 -> 105 with the tactic, but the three-point share stays 26.6-28.1% whatever `threeRate` says. That is by design, not a bug: `sim.js` anchors each shooter's final three-point share to his own real 3PA share (`THREE_SHARE_ANCHOR`), and `tacticPull` damps the tactic further. The real D'Antoni 2018 Rockets' 50% threes is therefore mostly the roster (it was a roster of real high-volume shooters), not the coach alone. A "shot mix" personality dial would fight a deliberate calibration and misattribute roster to coach: not built.
2. **Five coaches' own tactics are dead under the autopilot.** `managedOffensePlan` swaps the standing tactic only among the candidate lists written in its branches (`pace_space`, `smallball`, `five_out`, `motion`, `pnr_spam`, `iso_heavy`, `grind`, `princeton`, `triangle`, `horns`, `balanced`). `corner`, `transition`, `post_up`, `paint_attack`, `twin_towers` (and `flex`, `crash_boards`, `second_chance`, by reading) appear in no list, so a coach whose identity is one of them plays "balanced" for the whole game in every auto-coached mode (CPU, hosted, quick sim, Reborn league). The neutral branch (`motion`, `pnr_spam`, `balanced`, `horns`) is also the same for every coach: a coach's own special tactics only matter when the situation branch happens to name them.
3. **Defence has one hidden coin:** `managedDefense` follows `suggestDefenseScheme` but turns a `bump` advice into `focus` 60% of the time, for every coach alike. That constant is the only per-coach-free defensive "aggression" in the autopilot and a candidate dial; not yet measured, so not proposed as a number.
4. **Timeouts:** the only appetite is the engine's own (`timeoutTier`); no data, no dial yet.

Proposed next slice (needs no new product decision; all three use controls that already exist), in order of evidence:
(a) *own-tactics-first*: in the autopilot's neutral branches, a coach's own special tactics are tried first, and the five dead tactics get a branch where they make sense (corner/transition/post_up/paint_attack/twin_towers by roster: wing shooters, athletic open floor, a real post scorer, a rim-heavy lineup, two bigs). Fixes finding 2 and gives every coach his identity back, measured by the same table (tactic standing at the buzzer, possessions, points) and by Reborn's three-arm test;
(b) *tempo lean*: the starting tempo (push / normal / grind) from the coach's pace tactics (there is no real pace data in `roster.json`, so it would be `inferred` and labelled so), since pace is the lever that survives;
(c) *bump rate*: the 40% coin becomes a defensive-aggression dial, once measured.


## A5 shipped (B202, 2026-12-04): the autopilot's own tactics, the pace gear, the defence dial, and fatigue

Three slices of the approved A5, plus the fatigue audit (balance B). One engine recalibration, so one re-pick of the seed-pinned tests.

### (a) Own offensive tactics (`js/engine/tacticChoice.js`)
`managedOffensePlan` still lists what the situation asks for, best first; `chooseTactic` picks among them with the situation (list position), the coach (his own special tactics, his first a little more), the lineup (can these five run it: a hard gate for `corner`, `transition`, `post_up`, `paint_attack`, `twin_towers`, `five_out`, `pace_space`, `smallball`, through the engine's own `lineupFit`), the opponent (a soft rim, a slow team) and a little stickiness. A coach's own system is in his pool even when the situation does not list it. `corner`, `transition`, `post_up`, `paint_attack`, `twin_towers` were never chosen by the autopilot before; now they are, when the lineup can run them. Shaq + Duncan + Rodman under D'Antoni is not forced into spacing: `pace_space` fails the gate. 7 + 5 tests, 6 core mutations caught.
Test expectations that encoded the old choice changed on purpose (`jumboCounter.test.js`): no shooters = no spacing system; a coach with no spacing tactic keeps his own; with nothing to answer, the first signature he can run.

### (b) Pace: the gear is for the moment, the system carries the pace (`coachBehavior.js`, `coachStyle.js`)
`tempoLean` (50 = neutral; a seventh, derived dial, not in `DIMENSIONS`) is **inferred** from the mean pace multiplier of the coach's own special tactics: the repo has no per-coach pace data. D'Antoni 76, Video-analyst 82, Kerr 71; Thibodeau 31, Overseas 15; archetypes: open 71, disciplinarian 14. It matches the A0 possession table (Thibodeau slowest, Kerr/D'Antoni fastest).
What it moves: a fast coach slows the game only with a bigger lead (`leadSlowMargin`: 8 to 14); a slow coach pushes in a late chase only when behind by more (`chasePushDeficit`: 1 to 4); a coach with a profile takes back a push or grind the autopilot itself set once the moment passes (a human's tempo is never taken back; a coach without a profile keeps the engine's old sticky tempo). Neutral is exact. 5 tests, mutations caught (the two surviving were equivalent: a redundant guard and a redundant provenance line, since removed).
**Rejected, measured:** starting a game in push/grind from the lean. The gears are x1.32 / x0.7 (and costs), about six times the real coach-to-coach pace spread, and the lean is derived from the same tactic paces, so it would count the data twice: D'Antoni went from 108 to 121 possessions (real: about +5% over the league). The starting pace is the pace of the system he stands on, which A makes live. With A + B the possession table is Thibodeau 95, Phil 99, Popovich 101, Rivers 103, Lin 106, Kerr 107, D'Antoni 108.
Shot mix stays untouched: team three-point share moves only through who plays and which system runs, never through a per-player rate.

### (c) Defence aggression: wired, measured, deliberately NOT assigned to any coach
`defenseAggression` (`bumpRate`: the chance an advised "deny the post" is played, was a flat 0.4; `doubleThresholds`: the points / heat at which the managed side doubles, was 22 / 2) is exact at neutral and tested. `scripts/measure/defense-aggression-s0.mjs`, 600 games, dial 0 vs 100: schemes played change a lot (focus 13.3 to 7.2 per game, double 4.0 to 8.4, bump 1.2 to 4.6); points allowed 89.6 to 88.2 (-1.4), opponent 3P% -1.0 point, wins +9/600; **fouls, steals, forced turnovers and fatigue do not move**. A gain without a cost would make "aggressive" simply better, which is the ranking the personality work must not create. No coach carries it until the engine gives doubling a cost (fouls, fatigue, or an open man elsewhere): **owner decision**. `defensePressLevel` (the coach's `buffs.defense`) is his ability, a separate lever, and is untouched.

### Balance B: fatigue (audit and the first change)
Audit (`scripts/measure/fatigue-curve-s0.mjs`, time-weighted over every possession): a star who plays 35.7 minutes averages fatigue **17** of 100, spends 4% of his floor time past 60 and **0% past 80**, and his performance multiplier is 1.000 in every quarter. The curve (soft tax from about 60, hard from about 80) never touches him: the auto-sub thresholds put him on the bench first, the bench recovers a man in 8-14 minutes, and a quarter break gives back 15 and halftime 35, so fatigue peaks in Q2 (29) and is 7 by Q3.
Value of a minute (`scripts/measure/minutes-gradient-s0.mjs`, 900 games, the two best players +0/+3/+6 minutes on their target): win rate 59.1% to 63.0%, margin +2.5. Extra star minutes were nearly free.
Candidates measured: recovery constants (named in `FATIGUE_TUNING`; the heavy setting 15/5/x1.8 flattens the gradient but moves league scoring +1.4 and makes everyone tired, rejected) and **wear** (kept): a tax on the minutes a man has actually played in this game beyond 24, heavier for soft legs than iron lungs, zero for the bench and a normal rotation, no coach named. `wearPerMin` 0.007 (cap 15%): the gradient falls from +2.5 to +1.7 margin (win-rate gain 3.9 to 2.8 points), league scoring unchanged (90.5 vs 90.3), star minutes unchanged. 0.012 gave +1.8, so more is not better.
**The finding:** in-game fatigue cannot be the main brake on a star's minutes. A tired star still beats the player who replaces him (a 20-point OVR gap), so cancelling the value of his minutes would take a 25% or larger drop, a fourth-quarter cliff. What really limits a star's minutes in basketball is **cross-game fatigue and injury**: phase C, already planned, following the in-game schedule, not real time. Wear 0.007 is the honest in-game part and is on; it is symmetric across all teams (the same rule for the CPU) so it moves nothing league-wide and only costs the coach who plays his stars long.

### Validation
Full suite 5267/5267. ESLint clean. Browser: `retirement-ui.mjs` plays real Reborn games on the new engine (desktop and mobile, no page errors). The engine change shifts seeded games, so these were re-picked or re-recorded, assertions unchanged: `tests/fixtures/simGolden.json`, the three neutral checksums in `coachPersonality.test.js`, `rebornTitleExchange` (tx-113, tx-62), `rebornHonors` (tx-17, tx-7), `rebornFragmentQa` (qa-multi-14), `rebornSurge` (surge-t2), `rebornFranchises` (franchise-check-3: the old seed's hero team scored 62 before and 50 after, a borderline floor), and the chase-possession sample in `paceFit` (60 to 90 games to clear its own 300-sample floor).

## Phase C audit: cross-game fatigue and injury (B203, 2026-12-04) - read-only, nothing changed

**What exists.** One in-game injury roll (`maybeInGameInjury`, sim.js) and one between-round roll (`rollAdvancementInjuries`, `data/intangibles.js`, which also counts `injuredGames` down). Both were written for the advancement ("晋级制") modes and the sim comment says so. Nothing else in the repo counts an injury down, and there is **no fatigue that survives the final whistle**: every game starts at fatigue 0.

**Which modes can be hurt at all** (every `new GameSim` call site, by its `injuries:` flag):

| Mode | Injuries | Between games | Calendar |
|---|---|---|---|
| Career live games, tournaments (`app.js` `injuryMode`), CPU bracket matches (`careerEconomy.simulateCpuMatch`) | on | heal one game per round (`rollAdvancementInjuries`) | rounds, not days |
| My Team season | **off in practice**: `rules.injuries: true` is a label nothing reads | none | `engine/season.js` has a real `dayIndex` schedule |
| Reborn (own games, league), hosted league, Gold Challenge, tryout, hometown, 3v3, video analyst | off | none | Reborn `day` per game; the league has a day schedule too |

Reborn does not simulate injuries: `reborn/availability.js` replays the games a teammate really missed from the data (`gp`), so absences there are history, not rolls, and must stay that way for the hero's story.

**Measured with injuries switched on** (`scripts/measure/injury-rate-s0.mjs`, 400 games per arm, both sides): 0.27 injuries per game (both teams), so about 11 per team-season, mean 1.03 games out, 3% serious (2 games). The home star is hurt 0.022 per game (about 1.8 per 82 games, about 2 games missed). With the two best players on +6 minutes of target (a real +3 minutes) it is 0.028: hazard per minute rises about 16%, only through the `fatigue * 0.00006` term. Against the +3.9 points of win rate that four extra star minutes buy, the added risk times a one-game absence is worth about 0.002 points: **three orders of magnitude too small to matter.** The injury that exists cannot be the brake either.

**What is missing, in one line:** a per-player workload that carries from one game day to the next, and an injury whose chance follows it and whose absence is long enough to hurt.

**Proposal (nothing built).**
1. A pure `js/engine/workload.js`, no sim import, no clock: `load` per player as recent minutes decayed by **game days** (the schedule's own day index, never real time); `restDays` between a team's games; `startFatigue(load, restDays, stamina, age)` for the first possession; `hazardScale(load)` on top of the existing `inGameInjuryChance`; an absence drawn from a short-heavy distribution (most 1-3 games, a few long) from the seeded stream, so a reload agrees.
2. The state lives on the card the schedule already keeps (`injuredGames` is already there), one small `workload` field beside it, settled at one point per finished game, idempotent by `gameId`.
3. First vertical slice: the hosted league and My Team season (both have a day schedule, a persistent roster and a coach who matters; My Team's `rules.injuries` flag finally becomes real). Same rule for the CPU sides, so nothing becomes a coach-only penalty.
4. Reborn keeps `availability.js` (history). A hero absence stays a story event, never a roll that takes the player's minutes away without his say; this needs your decision.
5. Measure before any number is final: win-rate gradient of star minutes (`minutes-gradient-s0.mjs`) should flatten to about +1 point per extra minute-pair, star availability should land near real (about 85-92% of games for a heavy-minute star), and league scoring and standings spread must not move. The coach archetypes are re-measured after.

**Decisions the owner has to make:** (1) injuries in the league modes at all: on for hosted league and My Team season, yes or no; (2) the length distribution (real NBA: a median of a few games, a long tail of months) versus a short one so a season is not shredded; (3) whether Reborn's hero may be hurt by roll, or stays history-only; (4) Gold Challenge and tournaments: keep one-off (no carry-over) or give them a calendar.

## Phase C, first slice shipped (B206, 2026-12-04): My Team season carries fatigue and injuries from game day to game day

**Defaults I took where the four owner questions were still open** (all reversible; each is one line): (1) injuries on for the **My Team season** only; (2) absences with a long tail but a cap; (3) Reborn untouched, its hero stays history-only (`availability.js`); (4) Gold Challenge, tournaments, tryouts, hometown, 3v3 unchanged (one-off games).
**Why not the hosted league first, as proposed:** its "day" is a real calendar day (`settledDay` against `today`), so recovery would be real-time waiting, which the brief rules out, and its squad is the player's own collection cards, so a roll would injure a collectible. My Team season has a real `dayIndex` schedule and plays on clones of the collection ("cloned from the collection here"), so neither problem exists. The hosted league needs the owner's call on both before it can follow.

**What was built.**
- `js/engine/workload.js` (pure, no sim import, no clock): `load` = recent minutes decayed 0.7 per **game day**; `startFatigue` (0 for a normal rhythm of about 34 minutes every other day; a back-to-back after heavy minutes starts at 5-30, softer legs and men over 30 more); `injuryHazard` (1 at or below the baseline, up to 1.8); `absenceGames` (seeded: 55% 1-2 games, 28% 3-7, 12% 8-20, 5% 21-45; one band up half the time for a fragile body, halved for an iron body, capped at 35% of the season).
- `sim.js`: `wrapTeam` starts a man at `startFatigue` (default 0, so every other mode is bit-for-bit what it was); the in-game injury chance is multiplied by `injuryHazard` (default 1). `fatigueResist` is exported so the schedule can read the same stamina rating the engine does.
- `engine/season.js`: `seasonHasWorkload(st)` = `st.myTeam.rules.injuries === true` (the flag that was a label until now). `liveTeam` hands each man his legs and hazard; `simScheduledGame` runs the sim with `injuries` on; `settleWorkload` (called from `applyGameResult`, the one settle point already guarded by `_statsApplied`) heals a man who was out by one team game, gives a man hurt tonight his seeded length (`hashSeed(seed|injury|home|away|day|id)`, the same after a reload), and adds his minutes to his load (regular season only; the playoffs heal and hurt but do not decay a load). The same rule for every team in the league, the user's included. `app.js`'s `injuryMode` includes a My Team season, so the live game rolls injuries too.
- State: a small `workload: { load, day }` beside the `injuredGames` the cards already carry; old saves have none and read as zero.

**Measured** (`scripts/measure/workload-season-s0.mjs`, 24 whole 82-game seasons per arm on the real engine, the user team's two best players on +0 / +6 minutes of target):

| | win % at +0 -> +6 | star games played | star minutes | league pts/team |
|---|---|---|---|---|
| workload off | 56.9 -> 59.9 (+3.0) | 100% | 29.3 -> 33.2 | 88.6 / 88.7 |
| workload on | 56.7 -> 56.5 (-0.2) | 89% / 88% | 28.9 -> 32.8 | 88.1 / 88.2 |

The value of a star's extra minutes goes from +3.0 points of win rate to about zero, a normal team does not get weaker (56.9 vs 56.7), the star plays 88-89% of games (real: about 85-92%), the user team has about one man out at any time (real: 8-12% of player-games), and league scoring moves 0.5. The proposal aimed at "about +1 per extra minute pair"; this lands at zero, so heavy minutes are now neutral, not punished: no coach archetype becomes universally weak, and none universally strong.
Honest limits: 24 seasons give a win-rate error of about 1 point, so "about zero" is "between -1 and +1"; one league year (2016), one user roster per seed.

**Tests** (`tests/workload.test.js`, 9): the pure numbers (decay, rhythm vs back-to-back, stamina and age, caps, the length distribution, seeded), the engine (starting fatigue, hazard raises injuries), a plain season untouched (no field, nobody hurt) vs a My Team season carrying state (same seed, same season), the settle point on a hand-built night (heals one game, seeded length, minutes become load), the playoffs (heal and hurt, no load), and `liveTeam` handing over the legs. 9 mutations, 3 of which first survived because the season tests were too loose; the three precise tests above were added for them and kill them.
**Validation:** full suite green except the project's own `clamp` dedupe guard, which caught a local `clamp` in `workload.js` (now imported); then 14/14. Browser: the app loads with no page errors; in the page a My Team-style season ran with loads on 383 cards and 13 men hurt at the end, and a JSON round-trip (what the save does) came back byte-identical and handed the next game its tired legs. `scripts/qa/my-team-season.mjs` (the UI flow) fails on **origin/main without these changes too** (the start button is not found after the first-run guide), so it is out of date and was not used; I did not touch it.
**Shipped after:** the hub line. `js/ui/seasonAvailabilityView.js` (pure) draws under the next-game card, only for a season that carries workload, who is out with the games left (longest first) and who starts on heavy legs (fatigue at the tip >= 8; an injured man is not listed twice); `app.js` `paintAvailability` mounts it into `#season-next-availability`; `tests/seasonAvailability.test.js` (4: other seasons say nothing, order, no double listing, escaping). Browser: desktop and mobile, no page errors, no overflow, the block sits in the next-game card; the English strings were not rendered in a browser (only the Chinese path was), and the hub call itself is three lines I did not exercise through the stale My Team UI flow. Full suite 5348/5348.
**Not done:** hosted league; Reborn; tournaments. Next, if the owner agrees: re-measure the coach archetypes on a workload season (this is where `coreLoad` and `fatigueTolerance` finally cost something), then the hosted league once its two questions are answered.

### Phase C, archetypes re-measured on a workload season (B206, same day)
`scripts/measure/workload-season-s0.mjs ... <coach>`: the user team coached by one coach, 12 whole 82-game seasons, workload on, the same rosters and seeds for every coach. The pair that isolates personality from ability is the same coach with his personality removed (`unstyled:<id>`: same `buffs` and tactics, no profile). The coach rows against a no-ability "neutral" coach (46.3%) are mostly ability: Thibodeau 71.8%, Popovich 65.8%, the overseas coach 63.3% (their `buffs.defense` and tactics), and say nothing about personality.

| coach | win% styled / unstyled | delta | star minutes | star games played |
|---|---|---|---|---|
| Thibodeau | 71.8 / 68.6 | +3.2 | 31.8 / 28.9 | 92% / 94% |
| Popovich | 65.8 / 68.8 | -3.0 | 28.8 / 28.7 | 93% / 96% |
| D'Antoni | 47.2 / 41.1 | +6.1 | 30.4 / 28.8 | 90% / 96% |
| Kerr | 52.6 / 53.6 | -1.0 | 28.4 / 28.8 | 94% / 88% |
| Rookie coach Lin | 52.5 / 51.0 | +1.5 | 27.3 / 28.9 | 96% / 95% |
| Overseas coach | 63.3 / 62.5 | +0.8 | 29.6 / 28.9 | 93% / 94% |

Each cell carries about 3-5 points of standard error, so every delta is inside the noise (mean +1.3, mixed signs): **no personality makes a coach measurably stronger or weaker**, which is the line the work must not cross. What does read: star minutes order the coaches as designed (31.8 > 30.4 > 29.6 > 28.8 > 28.4 > 27.3), and the heavy-star coaches (Thibodeau 92%, D'Antoni 90%) are the ones whose star is hurt a little more often than the rested-star ones (Popovich 93%, Rookie 96%): the cost lands where the personality sends the minutes. One league year, one roster per seed, 12 seasons: this shows "no detectable ranking", not "exactly zero".

### The My Team season browser gate works again (B206)
`scripts/qa/my-team-season.mjs` was failing on origin/main before any of this (it was not the Phase C change). Three script-side causes, none a product bug: (1) the first-run guide dialog covered every click on a fresh profile (now `cls_guide_first_run_v1=seen` through `addInitScript`); (2) the account seed read `PLAYERS` before the lazy card build had run, and then destructured it, so it kept the old empty array that `loadPlayers()` replaces (`export let PLAYERS` is re-assigned: read it from the module namespace after `loadPlayers()` + `playersReady()`), which seeded 0 cards and made the lineup page show "no cards" and no start buttons; (3) the seed lacked `onboardingDone` / `welcomeGranted` that the other seeds carry. One new assertion: after a really played game the saved cards carry a `workload` and `rules.injuries` is true. Result: 106/106, desktop and mobile, the whole flow (start, play, reload, continue, finish a 20-game season, awards, report, another season, abandon, other accounts untouched). This is the first end-to-end run of workload through the real UI.

## A5 (c) closed: a double team now costs the side that plays it, and the aggression dial is assigned (B208, 2026-12-04)

**The finding from the first audit stood:** a double only paid. The doubled man lost 0.14 of his open chance and 0.03 of his make chance; his four teammates were not touched; so the aggression dial (more doubles, more denied posts) was a free gain, and no coach could carry it.

**The cost** (`sim.js` `DOUBLE_TEAM = { leakOpen: 0.05, leakMake: 0.012 }`, exported so scripts can sweep it): while the defence has doubled `plan.targetId`, every OTHER shooter gets `leakOpen` added to his open chance and `leakMake` to his make chance, each scaled by the shot-taker's own offence (`doubleLeakScale`: 80 = 1x, 60 = 0.33x, 95+ = 1.5x; leaving a bad shooter alone is cheap). Only a double does it (a focus or a bump plan does not).

**How the size was picked** (`defense-aggression-s0.mjs` with `LEAK=open,make`, `double-cost-s0.mjs`; fixed seeds, home defence aggression 0 / 50 / 100):

| cost (open / make) | opp points, dial 0 -> 100 | wins of 300, dial 0 -> 100 |
|---|---|---|
| 0 / 0 (before) | 90.5 -> 89.1 | 175 -> 184 |
| 0.04 / 0.01 flat | 91.0 -> 91.3 | 175 -> 171 |
| 0.08 / 0.02 flat | 91.0 -> 92.9 | 174 -> 161 |
| 0.12 / 0.03 flat | 92.2 -> 94.4 | 167 -> 160 |
| **0.05 / 0.012 scaled (shipped), 500 games** | **89.6 -> 90.1** | **292 -> 294** |

The shipped value is where the dial's effect on points allowed goes to about zero (+0.5, standard error about 0.55), so aggression is **style, not strength**: doubles per game go 4.1 -> 8.8, denied posts 1.2 -> 4.5, shadowing 13.3 -> 7.1, and nobody's defence gets better or worse for choosing it. League scoring: 2016 90.0 -> 90.7 points per team (standard error about 0.4), 1996 unchanged at 92.2.
**What did not work, honestly:** I tried to make a double worth it against a superstar and not against a balanced team (`double-cost-s0.mjs`, doubling the opponent's best man all game, split in thirds by his strength). With no cost it paid the same everywhere (-2.7 points against the strongest-star third, -2.5 against the weakest); with a flat cost, or a cost scaled by the shooter, it was neutral-to-bad everywhere and the thirds did not separate, because a superstar's team also has good shooters left alone. So a context-dependent double is not something this lever gives; the cost only removes the free gain. The scale's own shape (`doubleLeakScale`) is not pinned by a unit test, only that the cost exists and where it applies.

**The dial, assigned (inferred, labelled, never measured: the repo has no defence-scheme data per coach):** Thibodeau 75, Doc Rivers 65, the overseas coach 70, the college coach 60, D'Antoni 40, Budenholzer 35; archetypes: disciplinarian 60, stubborn 55, open 40, tactician neutral. Every other coach stays neutral, so their games are unchanged except through the cost above.
**What it moved in the rest of the suite:** `autopilot:false` (no managed defence, so no doubles) did not move; the two checksums that run a managed defence in `coachPersonality.test.js` were re-pinned (2841269014 -> 2189559513, 3392308862 -> 3216173532), and these seed-pinned real-engine tests were re-picked, as their comments already say to after any engine recalibration, without loosening an assertion: `rebornSurge` 9 (surge-t3 -> surge-t4), `rebornAgency` end to end (agency-e2e-3 -> agency-e2e-6), `rebornFragmentQa` (qa-multi-14 -> qa-multi-17), `rebornTitleExchange` (tx-113 -> tx-17 for the three title tests; the title-without-a-minute test tx-62 -> tx-640, the first title-dnp seed in tx 241-720: there is none in 1-240), and `rebornMinutes` 7 (its seed prefix mm -> mmb; that assertion sat at a margin of 2.6 against a threshold of 3 before the change, so it was already borderline).
**Tests:** `coachDefense.test.js` (the assignment and its labels; the cost exists, only a double triggers it, the doubled man still pays, the make half, and the cost at zero gives the old free double back; `calcMakeProb` draws from `Math.random` inside, so the test fixes the stream before every call) with 5 mutations caught.

## B210: coach personality in every mode, the manual-control boundary, and the hosted league (2026-12-05)

**All-mode wiring, measured, not read** (`scripts/measure/coach-wiring-audit.mjs`: a counter on the engine's own decision points while one real game runs through each mode's own entry point):

| mode | profile (home/away) | switches left on | managed tactic / defence calls | CPU-sub calls (fatigue, fouls, garbage time) |
|---|---|---|---|---|
| hosted league | yes / yes | all three | 15 / 61 | 3 / 35 |
| Reborn league (CPU vs CPU) | yes / yes | all three | 32 / 87 | 3 / 49 |
| Reborn own game | yes / yes | all three | 386 / 959 | 73 / 552 |
| cup (CPU vs CPU) | yes / yes | all three | 31 / 80 | 3 / 52 |
| Career bracket CPU vs CPU | yes / yes | **none** -> all three (fixed) | 0 / 0 -> 17 / 64 | 56 / 56 -> 3 / 41 |
| season: My Team quick sim | yes / yes | none | 0 / 0 | 54 / 51 |
| season: a CPU-vs-CPU night | yes / yes | none | 0 / 0 | 52 / 52 |

What it says: every side in every mode carries a profile, so the **rotation** dials (core load, depth, fatigue tolerance, foul caution, garbage time) act everywhere. The **managed tactic, tempo and defence** (own tactics, `tempoLean`, `defenseAggression`) exist only for the side the engine treats as "you": the opponent of every game is the engine's CPU side with its static tactic. That is how the engine is built, not a mode that forgot. The one real inconsistency was `careerEconomy.simulateCpuMatch` (a Career bracket's CPU-vs-CPU game), the only CPU-vs-CPU path without automatic coaching: fixed. A season's quick sim (My Team and the CPU nights) deliberately stays rotation-only: the player's own chosen tactic is his manual control there, and giving every club in a season a managed defence is a league-wide balance change that needs its own measurement.

**The control boundary** (`tests/coachManualControl.test.js`, whole live games with Thibodeau, the loudest personality, on the user's side): with every switch off, no managed offence, defence, fatigue sub or garbage-time sub runs for the user's side, and the tactic, tempo and defence scheme the player set are what he finishes with; each switch owns exactly one channel (rotation alone never touches tactics or defence, offence alone never subs, defence alone never changes the offence), and the switch that is on really runs; a manual tempo survives the coach being handed the offence. 3 of 4 mutations caught; the fourth removes only the outer `isAutopilotOn` guard of `maybeManagedCoach`, whose branches each carry their own switch, so it changes nothing observable except a "morale shout" that is not a personality decision.

**B208 debt paid:** `doubleLeakScale` is exported and pinned (an 80 is the unit, monotone, floor 0.2, ceiling 1.5, a card with no ratings reads as 50), and through the engine: a good shooter left alone gains more than a bad one in both the open chance and the make chance, an 80 gains exactly the base cost (so it is paid once, not once per defender), asking twice changes nothing, the doubled man never receives it. 5 mutations caught (flattened scale, ceiling, floor, either half ignoring the scale).

**Hosted league.**
- *What it was:* coaches reached the engine already (B189) and every dial acts, but the player could see none of it: a settled day stored wins, gold, XP and one key game; a game returned only win/score. The hired coach has no screen in this panel (he comes from the account's `coachId`), and nothing in the report said how he had used the squad.
- *Report:* each game returns who played how long and scored (`usageOf`); a day row keeps `use: { cardId: [minutes, points] }` (about 10 entries a day, 20 days kept); `usageSummary` is the pure reader. The welcome-back card gets the full line ("<coach>'s rotation (minutes a game): A 34.8 · B 34.3 · C 34.2; 9 men average 10+ minutes"), one weight quieter than the record; each log row gets the short form ("Core Kobe 34.9 min · 9-man rotation"). A day with no paid games now says "weekly rewards used up, results still count" (the reward rules are untouched).
- *The legs are the league's own:* `account.hosted.workload` (`{ cardId: { load, day } }`, `engine/workload.js` unchanged and reused), game days via `hostedGameDay` (an unbroken count, so days spent away decay the load like rest days), the settler owns the table and hands it to `playGame`, which applies `startFatigue` to a **copy** of the card. No card is written (tested: no field of any pool card changes), another mode never sees it. Hosted league still has **no injuries**. Calendar days, the collection squad and every reward rule are unchanged.
- *What the measurement found (`hosted-usage-s0.mjs`, LAL 2001 best ten, settled through the real `settleHosted`, 560 games a cell, same seeds):*
  - Cross-game legs are **nearly inert here, at any gap**. Gap 2 (the rhythm `workload.js` is calibrated on) changes nothing, to the decimal; at gap 1 (every game a back-to-back, 20 a day) the busiest man loses only 0.4-0.7 minutes and win% moves by -3.4 .. +2.5, inside the noise. The bite in My Team came from injuries and the real schedule's back-to-backs, which is the separate injury audit. Shipped at `HOSTED_GAME_GAP = 1.5` (a back-to-back and a day off alternating) as a small nudge; it can be removed without touching anything else if it is judged dead weight.
  - **Personality moves nobody's win rate up** (same coach with and without his personality, ability held constant, paired seeds): Thibodeau -0.5, Popovich -0.5, D'Antoni -0.7, Doc Rivers -3.8, Kerr -0.2, rookie coach -3.0 (standard error of a difference about 2). Style, not strength, as designed.
  - **Visibly different minutes: only Thibodeau.** His core plays 40.2 minutes against 38.8 plain and he uses 9 men instead of 10; D'Antoni +0.9; everyone else is within 1 minute. The large win-rate gaps between hired coaches (Thibodeau 88, a rookie coach 82, D'Antoni 74 with this squad) are **coach ability** (buffs, special tactics), not personality, which is the value of hiring.
  - So the minutes line alone does not make most coaches recognisable. Pace, offence chosen, defence chosen and the cost of a heavy core are the other things a report could show (see B212); nothing here amplifies a dial to widen the gap.

**What was not done on purpose:** no coach was given more tactical or defensive reach on the opponent's side; My Team's season quick sim was not switched to managed defence; hosted league injuries stay off; Gold Challenge's coach value belongs to the B207 economy work, and only the usage-in-reports half of it is covered here.

## B210 follow-up: coach fit on different squads (2026-12-05)

**Question:** with ability held constant, does a personality help on the squads it suits and cost on the ones it does not, and does any personality win everywhere? Method: `scripts/measure/coach-fit-s0.mjs` (squads from `lib/fitSquads.mjs`, real cards of nine seasons, one strength band; the hosted-league game; the SAME coach with and without his personality, same seeded opponents; 240 games a cell; one standard error of a cell is about 2-3 points). Then `coach-ablation-s0.mjs` (which part of the personality moves the cell) and `coach-dial-sweep-s0.mjs` (one dial 0/50/100, everything else neutral). The ablation uses `STYLE_ENTRIES` (exported) and an optional `entry.tempoLean` pin in `coachStyle.js`; no shipped entry uses either and the game never writes to them.

**dWin of the personality (styled - plain, points of win%), five squads** (`s` = a cell above 90% or below 10%, no room to show anything):

| squad | Thibodeau | Popovich | D'Antoni | Doc Rivers | Kerr |
|---|---|---|---|---|---|
| stars + weak bench | -2.1 | -2.1 | -2.9 | -0.4 | **-11.3** |
| deep, even | -2.5 | +3.3 | -0.8 s | -1.3 | +2.1 |
| veterans (30+) | -2.1 s | -2.5 s | -3.3 | -0.4 | +3.3 |
| shooters | -5.8 | +5.4 | **-10.4** | +4.6 | +1.3 |
| defenders | -1.3 | +2.1 | +2.1 | -2.9 | -0.8 |
| mean, unsaturated | -2.9 | +2.2 | -3.6 | -0.1 | -1.1 |

**Not run: the young squad.** The pool has only 6 cards of age <= 24 in the 60-72 band (ages are estimated from career spans, the old stars are the ones with long careers), so it was skipped honestly rather than padded; it needs its own band.

**What it says**
1. **No personality wins everywhere.** The best mean is +2.2 (Popovich) and the worst -3.6, inside what noise and a few real misfits produce. Nobody is strictly better on every squad, nobody strictly worse than plain except by small margins.
2. **Misfit costs are real and in the right direction.** Kerr (deep, fast) -7.7 on the star-heavy/weak-bench squad (ablation: rotation -5.3, tempo -4.0); D'Antoni (short rotation) -9.7 on the flat shooters squad (rotation -7.3, tempo -3.3, defence +4.0); Popovich's deep rotation gains +3 to +5 on the flat squads.
3. **D'Antoni on SHOOTERS is not a bug, it is a wrong assumption of mine.** His fast offence and his short rotation are different things: the shooters squad is a flat ten with no star, which is exactly where a short, tired-legs rotation is wasteful. The profile is behaving as designed; the product description "D'Antoni = shooters" confused his offence with his rotation habit. For B213 (Coach Comparison) the rotation habit and the offence style must be described separately.
4. **Short-rotation / core-heavy coaches have no squad where they clearly win.** On the cliff squad they should gain and do not (D'Antoni rotation +0.0, Thibodeau -1.3). The single-dial sweeps (doc-2008 ability, 300 games a cell, SE 2.7) show why it is small, not absent: `coreLoad` 0->100 raises the busiest man 33.4 -> 36.8 minutes and wins +3.7 on the cliff squad (about one point a minute, the same return as the earlier +3.9 for +4 minutes); `depth` 0->100 returns +0.7 there and -1.7 on the flat squad (depth has no positive return, only a misfit cost); `fatigueTolerance` 0->100 is +6.7 on the cliff squad with no change in minutes (it moves WHEN a tired man is subbed) but 50->100 adds only +0.3; `foulCaution` 100 is -2.7 and `rookieTrust` is 0. So the expected niche for a core-heavy coach is about +1 to +4 points, below what 240-300 games can resolve (a cell needs roughly 1500+ games to see it).

**What was decided not to do:** no dial was retuned and none amplified (owner's rule: do not widen differences by turning parameters up). **Open, for the owner:** (a) accept that core-heavy personalities are style with a small niche, as measured; (b) re-measure the core-heavy niche with 1500+ games a cell before touching anything; (c) split D'Antoni's entry so his offence-driven tempo and his rotation habit are stated separately in the comparison view (B213) - a description change, not a parameter change.

### Correction after the 1500-game re-measurement (2026-12-05) - the section above overstated both the misfits and the fits

The 240-game table was re-run at **1500 games a cell** (one standard error of a cell about 1.3; of a paired difference about 1.5-1.8). The extremes of the small run were the cells that got picked for the story, and they moved toward zero (a winner's curse): a 240-300 game cell cannot support a claim about a 3-point effect.

| cell (personality, styled - plain) | 240 games | 1500 games |
|---|---|---|
| Kerr x stars + weak bench | -11.3 | **-3.9** |
| D'Antoni x shooters | -10.4 | **-3.2** |
| Thibodeau x shooters | -5.8 | -3.2 |
| Popovich x shooters | +5.4 | **-2.3** |
| Popovich x deep, even | +3.3 | -1.3 |
| Popovich x defenders | +2.1 | +1.1 |
| Kerr x deep, even | +2.1 | -3.3 |
| Kerr x shooters / defenders | +1.3 / -0.8 | 0.0 / 0.0 |
| Thibodeau x stars + weak bench | -2.1 | -1.0 |
| D'Antoni x stars + weak bench | -2.9 | -4.3 |
| young squad (600 games): Thibodeau / Popovich / D'Antoni / Doc / Kerr | not run | -3.2 / -0.5 / +0.5 / -0.7 / -2.7 |

Ablation at 1500 on the cliff squad: Thibodeau full -1.0 (rotation +0.7, tempo -1.9, defence -3.7); D'Antoni full -4.3 (rotation -1.8, tempo -4.4, defence -3.3). `coreLoad` 0 -> 100 on the cliff squad: +1.4 (was +3.7 at 300), about 0.4 of a point per minute; superstars +1.1 (saturated at 94%); flat squad +0.1.

**What stands:**
1. No personality wins anywhere that has been measured: every cell is between -4.3 and +1.1. Style, not strength, holds more strongly than the first table said.
2. A personality has a small **cost** on some squads (about -3 to -4 on the worst cells, around two standard errors), not the -10 to -11 first reported.
3. **There is no squad where a personality clearly pays.** The strongest positive cell at 1500 is +1.1, inside the noise. The owner's wish that different coaches be better on the squads that suit them is **not met by the engine as it is**, and turning the dials up would not meet it (the single-dial returns are about one point for three minutes of core use, and depth has none).

**What is withdrawn:** the claim that D'Antoni's shooters result "is not a bug but my confusing offence with rotation habit": the ablation that supported it (rotation -7.3 of -9.7) was a 300-game result, and at 1500 the whole cell is -3.2. Describing a coach's offence style and rotation habit separately in the comparison view (B213) is still the right way to present two different things, but it does not explain a large effect, because there is none. The earlier "fatigueTolerance 0 -> 100 is +6.7" was also a 300-game number and is not relied on.

**What this means for the design question** (for the owner; nothing was changed): the engine returns very little for any rotation choice (managed substitutions already stay near a sensible plan, in-game fatigue already caps a star), so personalities make **recognisable minutes, not winning niches**. Giving each coach a squad he wins on needs a mechanism that actually rewards the style (for example, a short rotation paying off only when the bench is truly weak, or a deep one only when the starters are tired), which is an engine change, not a dial change, and should be its own proposal with its own measurement. Until then the honest product statement is: coaches differ in how they play and what they cost, a great coach is a better coach (ability), and a coach's personality is not a build you can win with.
**Method note for future measurements:** a fit claim needs at least 1500 games a cell (the cost is about a minute a cell here). Quote the standard error next to every number, and re-run the cells you are about to build a story on before building it.

## B212 slice 1: the coach report shows what the squad actually did (2026-12-05)

**Inventory first (read-only):** the engine had **no** record of what a side did: the end-of-game snapshot has the score, the box, the final tactic and the final defence plan, nothing about how the game went. Pace is derivable from the box; "which offence did it run" and "how many doubles" were not recorded anywhere, so they could not be shown without inventing them.

**What was added:** `GameSim.tally[side] = { poss, tactics: { id: possessions }, doubles, schemes }`, incremented in `_resolvePossession` (no random draw, no log; a fixed-seed game is bit-for-bit the same, tested). `poss` and `tactics` are counted for the attacking side, `schemes` and `doubles` for the defending side.
- **A scheme asked for is not a double sent.** In one fixed game a managed D'Antoni asked for the double on 105 of the opponent's possessions and actually sent 17 (a double only happens when the ball is with the target); the report uses `doubles`.
- Hosted league: each game returns `style = { poss, tactics, doubles }`; a day row keeps `sty = { g, poss, dbl, tac }`; `styleSummary(days)` gives pace per game, the doubles a game and the tactics by share; `styleLineHtml` writes one quiet line under the usage line: *"pace 91 possessions a game · main offence: Grind It Out 100% · 10.6 doubles a game"*. A tactic under 15% of the possessions is not a habit and is left out; doubles are mentioned only from half a double a game. Old days without it show nothing.

**What the real numbers already say (same Lakers squad, seed 5, hosted league):** no coach: `balanced` all night; Thibodeau: `grind` all night (83 possessions); D'Antoni: `iso_heavy` on 84 of 102 possessions and `pace_space` on 18. **D'Antoni's own spacing offence is not what a Shaq-and-Kobe squad runs under him**: A5's lineup-fit gates keep a roster that cannot execute it off that system, and the report now shows it. That is the design working (and the first time a player can see it).

**Tests:** `tests/gameTally.test.js` (2), `tests/hostedStyle.test.js` (4). 9 mutations: the 8 real ones caught (possessions, doubles, the wrong side credited, pace and doubles not summed in the day row, the habit threshold, the doubles threshold, the report using the opponent's doubles); one is the equivalent control and survives, as it should. Two assertions that were vacuous on first writing were found by reviewing them against the mutations and replaced (a tactic that the `slice(0, 2)` already hid, a `doubles <= asked` check that a counter stuck at zero also satisfies). Real browser, desktop and mobile: 68 checks pass, including the line's text and its weight (400 against the record's 600).

**Not done, on purpose:** per-quarter pace, core fatigue at the end, defence schemes other than the double (the schemes tally exists but is not shown: the player's own defence is mostly "focus", which says little), and any other mode's report (Reborn, My Team, Gold Challenge): the same tally is there for them to read, each needs its own screen decision.

## B213: coach style in the market and the coaching seat (2026-12-05)

**What it is:** a description of what a coach is like to play for, read from the data the engine already uses, each fact tagged with where it comes from. **Style, not strength**: after the 1500-game fit measurements (above) nothing here says a coach "suits" a roster, and there is no score or ranking. Every block ends with "Style changes who plays and how fast, not how strong the team is."

- `js/ui/coachStyleView.js`: `styleFacts(coach)` -> `null` or `{ history, traits }`; `coachStyleHtml(coach, lang)`. No second scoring system: it reads `coachStyleFor` (the dials the engine acts on), `provenance` and the entry's `measured` block.
- **Historical:** a coach with a real team-season shows it as it is: *"2011 CHI, measured: first man 39.1 min a game (league 36.6), 9 men at 10+ (league 9.8)"*.
- **Traits:** a dial at least 15 from neutral becomes a plain phrase (leans on his stars / spreads the minutes, deep or short rotation, plays fast or slow, aggressive or conservative defence, keeps tired men in / rests starters early, trusts or keeps rookies on the bench), at most five, the strongest first. Each carries its source: *measured* (only core load and depth, only where roster data exists), *measured + designed* (the designed offset on top), *inferred* (a style line, no data), *designed* (defense aggression), *from his tactics* (tempo, derived from the pace of the tactics he owns). A coach with no lean says so ("no strong lean, rotates by the book"), also one with a history and nothing to say.
- **Where:** the Gold Challenge / Career coach market card (`coachMarketCardHtml`, Chinese like the rest of the card) and the My Team coaching seat (`coachSection`, now exported, in the player's language). Both read the same function.
- **Real wording on real coaches (all 20):** 19 have at least one lean, 1 (the promoted assistant) none. Thibodeau reads: leans on his stars *(measured)*, short rotation *(measured + designed)*, aggressive defence *(designed)*, keeps tired men in *(inferred)*, rookies on the bench *(inferred)*.

**Tests:** `tests/coachStyleView.test.js` (6): exact numbers and tags for Thibodeau, a measured tag only where roster data exists for that dial (every coach), no wording that says fit or stronger (every coach, both languages), no-lean cases and missing coaches, the market card and the seat. 9 mutations, all caught, including the seat's wiring that the first version of the tests missed (the seat had no test at all; `coachSection` was exported so it could be tested). Real browser, desktop and mobile: the coaching seat shows the block with source tags and the note, no overflow, no page errors (`scripts/qa/coach-intelligence.mjs`); the market card shows it on real offers and hiring still works (`scripts/qa/career-coach-hire.mjs`).

**Two QA scripts that had gone stale were repaired on the way, for causes unrelated to this change:** both were blocked by the first-run guide dialog; `coach-intelligence` additionally needed a saved starting five (the panel only shows for one), the player pool loaded before the clubhouse draws (it draws once), and its default port was wrong.

**Not done:** a side-by-side comparison of two coaches (this is the card-level description; a compare view can reuse `styleFacts`), the hosted league's coach picker (that screen has no coach choice at all, the coach comes from the account), and Reborn's coach display.

## B212 slice 2: Reborn's game report (2026-12-06)

The same engine counts (`GameSim.tally`) now reach the mode where the player sees one man's game: Reborn's report ends with *"How the team played: pace 94 possessions · main offence: Grind It Out 100% · 3 doubles"* (zh: *球队今晚的打法：节奏 94 回合 · 主要进攻：… · 包夹 3 次*). It is the hero's own side (`sim.youSide`, not always home), counted per possession, never estimated.

- **Shared, not copied:** `js/engine/tally.js` (`styleOf(sim, side)`, `sharesOf(counts)`) replaces the helper that lived in `hostedPlay.js` and the share arithmetic in `hostedLeague.js`; `js/ui/styleLine.js` builds the line for both the hosted league (per game, over days) and Reborn (one game, "94 possessions", not "per game"). The hosted league's 37 tests pass unchanged.
- **Reborn:** `report.team` is set in `playGame` (one line in `season.js`), rendered by `js/ui/reborn/teamStyleView.js` through one line in `rebornReportHtml`, like every other feedback block there. A report saved before this has no `team` and shows nothing; so does one with no possessions.
- **Same rules as the hosted line:** a tactic under 15% of the possessions is not a habit; doubles are mentioned once there is one to speak of (the same 0.5 threshold: over a summary that is a double every other game, for a single game it means any double at all, so a game with none says nothing). No claim about strength.
- **Tests:** `tests/rebornTeamStyle.test.js` (5), driven by real Reborn games with the `GameSim` each one used captured so the report is compared with the engine's own tally of the hero's side, and the other side's tally differs in most games so the check can tell the sides apart. 9 mutations, all caught (always-home side, no field, per-game wording, hook removed, aliasing the live counter, wrong sort, one-off tactic as a habit, empty team, doubles always mentioned). Real browser (`scripts/qa/custom-player.mjs`, a real game, desktop and mobile): the line shows with real numbers, fits the page, no page errors.

**Not done:** My Team and Gold Challenge reports (they can read the same counts; their report screens are separate), per-quarter pace, end-of-game core fatigue, the non-double defensive schemes.

## B188 leftover measured (2026-12-15): Thibodeau's stamina -6 — a penalty, mostly erased, and not his alone

The open B188 question was whether Thibodeau's `buffs.stamina = -6` (on his card since the initial
commit, long before Personality 2.0) double-counts the heavy-starter-minutes trait the profile now
models directly (coreLoad/depth reshape target minutes; `fatigueTolerance` 85 lets his men stay on
tired). Read the code first: -6 is a **penalty**, not a bonus. Its only engine consumer is
`applyPossessionFatigue` in `js/engine/sim.js`:
`load = off.coach.buffs.stamina < 0 ? 1.12 : > 4 ? 0.92 : 1`, multiplying the fatigue burn of
**both** teams' on-court men on that possession, keyed to the *offensive* team's coach. Thibodeau is
the only coach with stamina < 0, so he alone trips the 1.12 branch — and on his offensive
possessions the opponent burns 12% faster too. (The > 4 branch is the common one: most named
coaches sit at 5-8 and give both teams 0.92 on their possessions.)

Where it can act at all: wherever a coach object reaches `GameSim`. Two erasers matter. On the
managed ("you") side with auto-offense on (hosted/quick-sim), `managedOffensePlan` rewrites the
buffs through `applyPhilosophy` (stam -2..4 by game state) at breaks, so the -6 survives only
until the first rewrite. `applyPhilosophy` only touches the managed side, so a CPU Thibodeau keeps
-6 all game; a human-coached game starts at the coach's own buffs (app.js seeds the philosophy
sliders from them), so -6 lives until the player moves a slider.

Measurement (`scripts/measure/b188-thibs-stamina.mjs`, raw output beside it; 2016 rosters, n=240
paired seeds per arm, only the home coach differs; arms: thibs as-is, thibs0 = identical clone with
stamina 0, rookie baseline, D'Antoni for short-rotation scale; fatigue sampled after every step
because end-of-game fatigue is ~0 after break recovery):

- Neutralization is clean: `targetMinutes` identical thibs vs thibs0 in all 240 games both regimes
  (same profile id), and star/top-5 minutes move by <= 0.11 min (CI includes 0). The -6 is
  fatigue-only; it does not touch the rotation Personality 2.0 shapes.
- Isolated -6 effect (paired thibs - thibs0): on-court fatigue +0.29±0.15 (auto) / +0.58±0.20
  (manual) on a ~13.5 base; Q4 fatigue +0.08±0.28 / +0.47±0.38; performance multiplier unchanged
  (courtPerf +0.000±0.000, q4Perf -0.001±0.001 manual). Points/win deltas are inside their CIs in
  the manual regime and noisy in auto (paired seeds diverge once outcomes differ) — no measurable
  efficiency or win cost at this n.
- The spillover is larger than the own-team effect: opponent on-court fatigue +0.49±0.21 (auto) /
  +0.77±0.22 (manual). As implemented, -6 is closer to a game-wide fatigue-rate knob that happens
  to be attached to Thibodeau's card than to "his starters pay a toll".
- Scale against the trait itself (thibs - rookie): star minutes +3.10±0.21, top-5 +2.61±0.20,
  on-court fatigue +2.08±0.29, courtPerf -0.002, q4Perf -0.005. Personality 2.0's minutes already
  produce ~4-7x the fatigue exposure the -6 adds, and the wear term in `fatiguePerfMult` prices
  the extra minutes directly. That is the double-count, and it is small: the -6 adds roughly a
  seventh to a quarter on top of the fatigue the profile itself creates, with no measurable
  performance effect because fatigue levels sit far below the soft threshold (~60) on average.

Options for the owner (nothing changed): (1) keep -6 as flavour — measured cost is negligible and
it is the card's identity ("starters pay a heavy toll"); (2) remove it (stamina 0-2 like other
defensive coaches) since Personality 2.0 + wear already charge for the minutes — cleanest
single-source-of-truth, tiny balance delta; (3) fold it into Personality 2.0 properly, i.e. make
the load multiplier own-team-only and key it to a profile dial instead of a buff threshold — the
only option that makes the toll actually fall on his starters, but it is a behaviour change
needing its own measurement. Recommendation: (2) or (1); (3) only if the toll is wanted as a real
mechanic rather than card flavour. Note the > 4 -> 0.92 branch for other coaches was out of
scope and is untouched by all three options as stated.
