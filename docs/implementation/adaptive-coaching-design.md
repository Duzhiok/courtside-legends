# Coach Personality 3.0 — Adaptive Coaching（自适应执教）

Owner direction, 2026-12-18: personality 2.0 answered "how does this coach use
his own players"; 3.0 answers "how does this coach adjust to the opponent".
First playable slice shipped here: **AC0 audit + AC1 matchup analysis + AC2
dynamic usage**. Second slice, same day: **AC3 per-side defence plans +
bounded cross-match primary defender**, built in the order the AC0 audit
named (per-side plans first, then honoured primary, displaced reassessment,
pregame-vs-switch separation, paired measurement).

## AC0 audit — what the engine actually reads and writes

### Offensive selection and usage (real levers, reused)

- `GameSim._resolvePossession()` (`js/engine/sim.js`) is the shared 5v5 path.
  Ball-handler choice is `pickBallHandler`: a weighted draw over `off.onCourt`
  reading scoring (flattened), pass, IQ, winning impact, coach autonomy/spark,
  ball need, per-player orders (usage/action), fatigue, form, `shotAppetite(p)`
  (the real-volume tendency lever), big-man initiation penalty, FGA soft caps,
  minute-budget penalty, shot gate/aggression, skills, tactic hold/system fit,
  offence focus (×2.05), tactical-status tilt, hunt level and focus plays.
- Kick-out target choice is `kickToTeammate`: weighted by scoring, three/mid
  ratings, `threeTend`, orders, PnR/drive-kick tiers, `shotAppetite`, offence
  focus (×1.5), form and clutch targets.
- Shot zone is `chooseShot` over `threeTend`/`midTend`/`paintTend`/`shotTend`,
  style, orders, tactic/focus and PnR plan. AC2 does **not** touch it, and does
  not touch `calcMakeProb`/`calcOpenness`: no direct FG% buff anywhere.
- Existing focus levers: `offenseFocusId` (your side), `team.gameplan.offenseFocusId`
  (other side), focus plays (`iso_star`, `post_up`, `hunt_mismatch`, …),
  per-player orders, tactical-status tilt, late-game/clutch scripts and player
  decisions. Precedence in possession resolution: player decision > late-game
  script > default gameplan. Reborn requested handler/signature/surge actions
  replace or constrain the draw afterwards — AC2 must not override them.

### PnR handler/screener

- `js/engine/pnrPlan.js` already implements named PnR roles via
  `team.gameplan.pnr`: `screenerId`, after-screen `roll`/`pop`/`slip`/`ghost`,
  off-ball `spot`/`cut`, finish `mid`/`drive`/`fake_kick`. Slip/ghost are not
  real screens and get no screen credit.
- The handler still comes from the general draw/orders/focus; there is no
  separate adaptive PnR-handler selector. AC2 adjusts handler/kick weights
  only and does not build a second PnR system. Adaptive screener choice is a
  later slice (needs its own measurement against the PnR plan levers).

### Defensive assignment — the AC3 blocker, and how it was removed

- `pickDefender(def, baller, plan)` is a **weighted random draw**, not a
  deterministic assignment. It reads defender rating, steal, same-position
  bonus, fatigue, defend/hustle orders, position multipliers, block/height/
  strength vs frontcourt attackers, `defFocus` orders, the assignment table
  (×4.2), explicit focus defender/target (×3.4), and focus/double/bump plan.
- `js/engine/matchups.js` `buildSamePosMatchups` builds a one-to-one table
  (saved/manual first, then same position, then adjacent, then leftovers).
  `GameSim.refreshDefenseAssignments()` rebuilds it **only for the designated
  `you` side** while `autoDefense` is on.
- The blocker was: in `_resolvePossession`, `plan = this.you() === def ? this.defensePlan : null`.
  The CPU/away side had no per-side defence plan, assignment table,
  focus/double/bump state or cross-match state at all. And even on your side,
  the table only weighted the draw — the named primary defender often was not
  the man who ended up guarding the ball.
- AC3 therefore shipped in order: (1) per-side defence plans for home and
  away, kept current through substitutions; (2) deterministic honouring of
  the cross-match primary defender; (3) reassessment of displaced matchups
  before a cross-match is accepted; (4) separation of pregame cross-match
  identity from in-PnR switch; (5) paired measurement of the displaced
  matchup cost. See the AC3 section below.

### Double-team / deny / help / switch / drop / hedge

- Schemes `focus` / `double` / `bump` are real. Double-team cost already
  exists and is reused, not duplicated: target openness −0.14, make −0.03
  (extra lone-wolf penalty), non-target leak `DOUBLE_TEAM = { leakOpen: 0.05,
  leakMake: 0.012 }` scaled by shooter quality.
- Per-player `defFocus` orders (`onball`/`deny`/`allout`/`help`/`switch`/`smart`)
  have real openness/selection effects; they are individual orders, not a team
  coverage system.
- `js/engine/defenseCoverage.js` gives real PnR levers for `switch_all`
  (screen bonus halved, ghost openness +0.06, big-on-guard mismatch ×1.6,
  guard-on-roll-man paint make +0.03) and `zone_drop` (handler mid openness
  +0.05, kick three +0.03, paint make −0.03, paint block ×1.1). These are
  tactic-level modifiers, not identity-tracking defender exchanges.
- No distinct hedge/blitz team-coverage lever exists yet at audit time. A
  future "blitz" must reuse the double-team cost model above. (AC7 below
  ships both, blitz priced by exactly that model.)

### Auto tactics, personality, rotation, fatigue, fouls

- `managedOffensePlan` coaches only the designated side when `autoOffense` is
  on (tactic choice via `chooseTactic`, focus play, tempo, offence focus,
  philosophy dials). `maybeCpuManage` handles CPU timeouts/subs, not full
  tactic adaptation — the known B190 asymmetry stands; AC2 does not silently
  redesign CPU coaching, it gives the CPU coach the same usage lever.
- Personality 2.0 (`js/data/coachStyle.js` + `js/engine/coachBehavior.js`):
  coreLoad/depth/fatigueTolerance/foulCaution/rookieTrust/garbageMargin plus
  inferred tempoLean/defenseAggression. AC6 will differentiate adaptive
  preferences on top of this; this slice does not add ten new dials.
- Fatigue is a live per-game field feeding performance, usage weights, subs
  and openness/make paths. Fouls are live in `stats.pf` with coach
  `foulCaution` protection. AC1 reads both where present; pregame they are
  zero and are not invented.

### Player fields AC1 may read (and what does not exist)

Real fields: `pos`/`playPos`; `scoring`, `three`, `mid`, `paint`,
`catchShoot`, `offDribble`; `pass`, `iq`, `handle`; `defense`, `perimDef`,
`interiorDef`, `steal`, `block`; `speed`, `strength`, `stamina`, `heightCm`,
`weightKg`; `rebound` (+ derived `offReb`/`defReb`); tendencies `shotTend`,
`threeTend`, `midTend`, `paintTend`, `offenseStyle`; live `fatigue`,
`stats.pf`, minutes, form. `deriveSubAttributes` derives handle/perimDef/
interiorDef/catchShoot/offDribble/offReb/defReb from base fields, so generated
and custom players take the same path as historical cards. Height is derived/
estimated for some cards.
**Not present, not invented:** separate post-defence, screen-navigation,
help-defence, closeout-speed or foul-drawing-rate fields. AC1 uses the
existing proxies above and labels them as channels, not as those skills.

### Reports

`GameSim.tally` counts possessions/tactics/schemes/doubles per side and feeds
the B212 coach report. AC2 adds a recorded `adaptivePoss` count per side.
There is no adaptive-adjustment event log yet, so no postgame causal claim is
made; AC9 can build on the tally.

### Control switches and mode coverage

GameSim has three independent switches for the designated side
(`autoOffense`/`autoDefense`/`autoRotation`). AC2 control ownership:

- Your side: adaptive usage only while `autoOffense` is on. Manual offence is
  never re-weighted.
- CPU side in ordinary single-player: the CPU coach may adapt.
- Explicit `adaptiveCoaching: { home, away }` overrides the derivation.
  Two-human online (`server/online-server.mjs`, both seats human, `youSide`
  fixed to home) passes both `false` — neither human is re-weighted until
  per-seat managed switches exist.
- Coach-run fast sims pass both `true`: season scheduled games
  (`js/engine/season.js`), half-court 3v3, hometown challenge. Hosted league,
  tournament CPU games, Reborn league and career fast sims already run with
  `autoCoach`/auto switches, so both sides adapt through the default rule.
- Protected at multiplier 1 inside any plan: manual standing orders
  (`ordersManual`), the named offence focus, the Reborn hero (`rebornClone`)
  and a tactical-status core (`statusTilt`).
- Not covered: Legend Duel 1v1 (`js/duel/duelSim.js`, separate engine) and
  any path that does not construct GameSim. Local two-human play has no
  per-side human/CPU model in GameSim; it inherits the online rule only if
  the caller passes the explicit config.

## AC1 — matchup analysis (`js/engine/adaptiveCoaching.js`)

Pure, deterministic, no RNG, no name rules. `analyzeLineupMatchups(offFive,
defFive)` assigns nominal defenders with the existing same-position table and
scores each attacker on separate channels (−1..1, positive = attacker edge):
perimeter, interior/post, speed, height, strength, shooting space, rim
pressure, defender quality, fatigue, foul risk. `edge` is only the usage
summary, weighted by how the attacker actually plays (tendencies, position,
orders: post/iso/PnR/spot/organize shift channel weights).

## AC2 — dynamic usage

- Multiplier per man, clamped **[0.82, 1.28]**, raw shift capped +25%/−18%,
  normalised around the geometric mean so the coach redistributes a fixed pool
  of touches instead of inflating the team.
- Ability gate: positive shift scales with scoring ability and `shotTend`;
  `defend`/`hustle` orders get **no** positive scorer boost (a Rodman-type
  cannot become the primary scorer from matchup score — his value stays in
  rebounding/screening/second chances, which this slice does not re-weight);
  `organize` is damped so initiation does not become finishing. Normalisation
  cannot smuggle a boost past the gate.
- Applied by multiplying the existing `pickBallHandler` and `kickToTeammate`
  weights, recomputed each possession from the five on the floor (subs,
  fatigue and fouls included). No openness/make/zone change.
- Visible surface: the season-hub opponent scout panel
  (`js/ui/matchupController.js` + `matchupPlanView.js`) shows the top computed
  shifts for the saved five vs their starters, bilingual, with the control
  boundary stated. No causal win claim.

## AC3 — per-side defence plans + cross-match

- **Per-side plans.** `GameSim.refreshDefensePlan(def, off)` runs every
  possession. A manual side returns exactly the pre-AC3 plan (the designated
  side's own `defensePlan`, or `null` for a CPU side that may not adapt) and
  draws no dice, so adaptive-off reproduces the old game. A coach-run side
  gets its own table (`buildSamePosMatchups` on the five actually on the
  floor, so substitutions/fatigue/fouls are already in it) plus bounded
  cross-matches, stored on `defensePlans[side]`. Under `autoDefense` the
  coach-owned table is written back to `defensePlan.assignments` so the board
  and save stay truthful; scheme/target/defender fields are never touched by
  the planner, and while defence is manual `defensePlan` is never written.
- **Control ownership** mirrors AC2 through a parallel `adaptiveDefense`
  flag (same derivation, defence switch): `null` derives (CPU coach may plan;
  your side only while `autoDefense` is on), `false` is off everywhere,
  `{ home, away }` is explicit. A parallel flag rather than reusing
  `adaptiveCoaching` because manual offence and manual defence are separate
  choices, and the measurement must toggle defence alone. Two-human online
  passes both `false` for both flags; season fast sims, half-court 3v3 and
  hometown challenge pass both `true` for both; hosted/tournament/Reborn
  paths inherit through `autoCoach` as with AC2. Saved in the existing sim
  save object (no new storage key); an older save without the field
  re-derives.
- **Manual choices win.** While defence is manual, the saved assignment table
  is locked pair by pair; a named focus defender/target pair is locked in
  every mode; a defender carrying a manual `defFocus` order
  (`ordersManual`, non-`auto`) is never moved onto or off a man. The planner
  cannot steal a locked defender or reassign a locked attacker.
- **Cross-match planner** (`planCrossMatch` in `adaptiveCoaching.js`, pure,
  deterministic, AC1 channels only): at most **2** per side, only a
  non-same-position primary defender onto a real threat
  (`usageAbilityGate ≥ 0.30`) who is winning his nominal matchup
  (edge ≥ 0.08), only when the new defender cuts that edge by ≥ 0.14, and
  only when the threat-weighted net still wins (≥ 0.05) after the displaced
  man — the one the cross-matched defender leaves, now covered by the
  threat's nominal defender — is reassessed, with the displaced man's new
  edge capped at 0.38 so no fresh rout is created elsewhere. A swap that
  loses more on the displaced matchup than it gains never happens. Each
  accepted cross-match records the justifying channel and both matchups'
  before/after edges. On sampled historical starter fives a cross-match
  exists pregame for roughly a fifth of sides — bounded and selective, not a
  new default table.
- **Honouring.** `pickDefender` returns the planned cross-match primary
  deterministically (no dice drawn); every other matchup keeps the existing
  weighted draw, including the ×4.2 assignment-table weight. A player-requested
  press (AS3) can still overrule, and the tally records honour per defender
  pick (`crossTargetPicks`/`crossHonoured`, plus `crossMatchPoss`) so the
  honour rate is measured, not assumed. The effect flows only through who
  the defender is in the existing openness/make/block/steal paths — no direct
  FG%/openness buff, and the double-team cost model is unchanged.
- **Pregame identity vs in-PnR switch.** The cross-match names the primary
  defender before the possession; `defenseCoverage` `switch_all`/`zone_drop`
  modifiers keep their exact meaning on top of whoever that primary is. No
  identity-tracking defender exchange was added to the PnR path.
- **Visible surface:** the season-hub scout panel shows the planned
  cross-match from the saved five vs their starters (who guards whom, the
  channel, who the displaced man falls to), bilingual, with the control
  boundary stated. No causal win claim.

## AC4 — opponent tactics

- **The B190 asymmetry closes.** `managedOffensePlan` used to coach only the
  designated side; `maybeCpuManage` gave the CPU coach timeouts and subs and
  nothing else. The plan body is now `offensePlanFor(team, { light })`, run
  per side: standing system from the coach's own pool via the existing
  `chooseTactic` (situation list from the score — clutch chase, chase, lead,
  jumbo opponent, neutral — his taste, whether these five can run it, the
  opposing five's weak spots through `matchupPush`, stickiness), a short
  focus play, and the ball focus. No new tactic pool, no invented player
  fields, no direct hit-rate/openness bonus: the effect flows through the
  tactic/focus levers the engine already prices.
- **Three levers stay designated-side only, by design:** tempo (documented
  player lever; B4 comeback pace is the CPU's pace brain) — including the
  pace focus plays, which are tempo by another name: a non-managed plan
  never picks `slow_pace` (dropped; the lead-protection system stands) and
  turns `pace_three` into `hunt_mismatch`. Without that exclusion both
  coaches managing pace shrank the whole game (possessions −9.8 both-coaches
  in the first measurement, league scoring −6.5% in `statRegression`); with
  it the calibrated band holds unmoved. The other two: the philosophy
  dials (the assistant rewriting your coach's buffs — a CPU coach's buffs are
  his identity), and the tactical-status hero hold (a Reborn designated-side
  feature). Tempo and dials are gated on the managed assistant
  (`autoOffense`), not merely on being the designated side, so an explicit
  both-true fast sim coaches both sides with the same plan instead of
  handing your team extra levers in league sims. The other side's focus play rides its existing `gameplan` object
  and burns its ttl the same way; resolution reads focus and ball focus per
  side. Coach-feed lines for the other side name his team.
- **Control ownership** parallels AC2/AC3 through `adaptiveTactics` (same
  derivation, offence switch): `null` derives (CPU coach may plan; your side
  only while `autoOffense` is on, where the assistant already owns the plan
  and AC4 does not double-plan), `false` is off everywhere (no dice drawn, so
  adaptive-off reproduces the pre-AC4 game exactly — golden 20/20), and
  `{ home, away }` is explicit. Two-human online passes both `false`; season
  fast sims, half-court 3v3 and hometown challenge pass both `true`. A
  parallel flag rather than reusing `adaptiveCoaching` because the managed
  plan predates the flags and is gated by `autoOffense` alone, and the
  measurement must toggle tactic choice alone. Saved in the existing sim
  save object with the tip-off-planned state (no new storage key); an older
  save re-derives the flag and counts the tip-off plan as made, so resuming
  an old game does not rewrite a system mid-game.
- **B34 holds for the CPU coach too.** Only a current tactic in a swappable
  group (`offense`/`spacing`/`pace_transition`, now exported from
  `tacticChoice.js` as `AUTOPILOT_SWAPPABLE_GROUPS`) may be replaced; a
  defence/rebounding/stance/team-state signature is that coach's call and
  stands. Focus and ball focus still adjust.
- **Cadence is bounded:** one full opponent-aware plan at the first dead
  ball, full plans at quarter breaks and CPU timeouts, and the same light
  check the assistant gets (12% of possessions, and the light plan itself
  only nudges when the score or a jumbo opponent demands it), with
  `chooseTactic` stickiness against flipping. Plan-driven switches are
  tallied per side (`tally.planTacticChanges`) so the cadence is measured,
  not assumed.
- **Visible surface:** the scout panel shows their coach's opening system
  against our saved five, computed by the same neutral-score choice
  (`neutralTacticChoice`, shared between engine and panel) the engine makes
  at the first dead ball, B34 included, bilingual, with the control
  boundary stated. No causal win claim.

## AC5 — in-game adaptation thresholds/cooldown

- **What was thrashing.** Before AC5 every channel recomputed at full
  strength every possession/dead ball. Measured on the AC4 pairs with
  auto-rotation on (the measurement setup below): the applied cross-match
  set changed **20.2 times/game** on the focal side (personnel churn plus
  planner flip-flop as fatigue/fouls moved edges across thresholds), the
  largest applied usage-multiplier jump averaged 0.042/possession with a
  >0.05 jump on **32%** of possessions (substitutions and foul trouble
  teleporting the plan), and a light tactic check could switch the
  standing system a possession after the last switch. AC5 does not change
  what the plans want — AC2/AC3/AC4 targets are untouched — it paces how
  the applied plan may move toward them. Pure helpers and constants live
  in `adaptiveCoaching.js` (`ADAPTATION_DISCIPLINE`); per-side pacing
  state lives in the sim (`sim.adaptation`), saved inside the existing
  sim save object (no new storage key), sanitised on restore, and an
  older save re-derives it from the current plan so resuming never jumps.
- **Control ownership** parallels AC2/AC3/AC4 through `adaptiveDiscipline`.
  A parallel flag rather than reusing a channel flag because discipline
  spans all three channels, which have separate switches, and the
  measurement must toggle pacing alone. It never enables a channel: each
  channel's own flag still decides who may adapt, so a manual side is
  never rewritten and two-human online is untouched (it also passes both
  `false` explicitly); season fast sims, half-court 3v3 and hometown
  challenge pass both `true`. `null` derives on-wherever-a-channel-is-on,
  `false` is off everywhere and draws no dice — discipline-off reproduces
  the pre-AC5 golden games exactly (20/20, both spellings).
- **Usage (AC2): evidence threshold + bounded ramp.** The first plan a
  side computes is its pregame snapshot and stands at full strength.
  Movement past it waits for an evidence clock of 10 own offensive
  possessions, where a deficit beyond 8 adds a possession of evidence per
  point (the score is evidence; leading never unlocks early). Past the
  threshold each applied multiplier moves at most **0.03/possession**
  toward its target; a post-threshold entrant starts halfway to his
  target (the coach scouted him too) and ramps the rest. A protected man
  snaps to 1 immediately and the ability gate caps the applied value just
  as it caps the target, so pacing cannot be ramped around a human order.
  Applied multipliers are not re-normalised mid-ramp; the deviation is
  bounded by the ramp itself.
- **Cross-match (AC3): held set, evidence + cooldown + production.** The
  first set a side computes is its pregame plan and stands. Changing the
  held set needs ≥8 defensive possessions, ≥12 defensive possessions
  since the last change, and — for a threat who would gain a cross-match
  he does not already hold — production evidence: he has scored ≥8, or
  24 defensive possessions have passed (the sample is the evidence), or
  the deficit is ≥10. Dropping a held cross-match or swapping the
  defender on an already-held threat needs no production gate. Personnel
  is not thrash: a held pair whose man leaves the floor or whom a human
  lock now covers drops immediately. Held records keep their
  adoption-time channel/edges, so the surface reports why the coach
  moved, not a re-priced justification. Changes are tallied per side
  (`tally.crossMatchChanges`).
- **Tactics (AC4): integrated with the existing cadence, no second one.**
  Full dead-ball plans (first dead ball, quarter breaks, CPU timeouts,
  managed breaks) are never blocked — adjusting at a dead ball is the
  coach's right — and any plan-driven switch resets a 14-possession
  cooldown. A light check (the existing 12% check, which itself only
  engages when the score or a jumbo opponent demands it) may switch the
  standing system only past 10 own possessions (unless the deficit is
  already ≥12, its own evidence) and outside the cooldown. Focus play
  and ball focus still adjust on light checks (ttl/situation-bounded
  already); B34, the tempo/pace-focus exclusion, philosophy dials and
  the hero lock are untouched. Suppressed light switches are tallied
  (`tally.planTacticSuppressed`). The managed assistant's light checks
  are paced the same way; its full break plans are not.
- **Visible surface:** the scout panel states the pacing rule bilingually
  alongside the AC2/AC3/AC4 sections. No coach-feed lines: pacing is
  silent by design, and `sim.adaptationStateFor(side)` exposes the state
  read-only for AC9's postgame review. No causal win claim.
- **Scoped out, explicitly:** no per-coach pacing personality (AC6 owns
  that, reusing 2.0 fields); no pacing of managed-defence scheme changes
  (`managedDefense` focus/double/bump — a different lever with its own
  cadence, revisit if AC9 evidence shows thrash); no evidence model
  beyond possessions/score/production (opponent shot quality vs
  expectation needs recorded shot-quality facts AC9 can supply).

## AC6 — adaptive personality preferences

- **No new dials.** `adaptivePreferences(profile)` in `adaptiveCoaching.js`
  derives four axes from the existing Personality 2.0 fields only
  (coreLoad/depth/fatigueTolerance/foulCaution/rookieTrust/garbageMargin +
  inferred tempoLean/defenseAggression), and each axis scales one existing
  lever inside hard bounds (`ADAPTIVE_PERSONALITY_BOUNDS`). A neutral or
  missing profile returns the AC2–AC5 baseline exactly (usage scale 1, AC3
  thresholds, `STAY_BONUS` stickiness, AC5 pacing constants), and preferences
  consume no dice, so preferences-off reproduces the pre-AC6 game (verified
  20/20 profiled-coach games, both off spellings, against pre-AC6 hashes;
  the coachless golden fixture is unchanged with preferences on).
  - **Speed** (tempoLean, rookieTrust, low foulCaution, defenseAggression)
    scales the AC5 pacing: evidence thresholds, cooldowns, ramp step
    (0.02–0.04/possession), entrant share, production/deficit gates.
  - **Magnitude** (coreLoad, short rotation, tempoLean, low foulCaution)
    scales the AC2 usage shift by 0.80–1.20, applied before the unchanged
    [0.82, 1.28] clamp and ability gate; protected men stay at exactly 1.
  - **Cross-match willingness** (defenseAggression, low foulCaution, depth,
    tempoLean) moves the AC3 thresholds inside `crossThresholds` bounds
    (nominal edge 0.04–0.12, improvement 0.10–0.18, net gain 0.03–0.07);
    the hard safety caps never move — at most 2 cross-matches, the threat
    gate stays, and the displaced man's new edge never exceeds the AC3
    rout cap 0.38 (a reluctant coach keeps him safer, an eager one only
    reaches the cap).
  - **Stickiness** (foulCaution, slow tempoLean, fatigueTolerance, low
    rookieTrust/garbageMargin) scales the AC4 `chooseTactic` stay bonus
    (0.06–0.18 around the 0.12 baseline) and the tactic pacing constants.
- **Rookie archetypes are distinct, not just weaker.** High rookieTrust and
  depth with a low coreLoad derive fast speed and restless stickiness but
  small usage shifts and only selective cross-matching: the shipped
  rookie/gleague templates read fast/small/selective/restless — he
  experiments early and often, in small doses, instead of committing big.
  An aggressive veteran profile is fast/big/eager; a conservative one is
  patient/small/reluctant/sticky. Thibs reads measured/big/eager/sticky,
  Phil (2000) patient/big/selective/sticky, Kerr fast/standard/selective/
  restless — the axes separate coaches the single "strength" dial would not.
- **Control ownership** parallels AC5 through `adaptivePersonality`: it
  never enables a channel (AC2/AC3/AC4 flags and the managed assistant's
  `autoOffense` gate still decide who may adapt), so a manual side is never
  rewritten; two-human online passes both `false`; season fast sims,
  half-court 3v3 and hometown challenge pass both `true`. Saved in the
  existing sim save object (no new storage key); the preferences themselves
  re-derive from the coach profile, and an older save re-derives the flag.
  No direct hit-rate/openness bonus anywhere; no invented player fields.
- **Visible surface:** the scout panel shows their coach's adaptive style
  (speed/magnitude/cross-matching/stickiness labels from the same axes the
  engine reads), bilingual with no Chinese in the English line, and the
  panel's usage/cross-match/opening-system read-outs now use each coach's
  own preferences, so they stay the plans the engine would run.
- **Scoped out, explicitly:** no personality effect on managed-defence
  scheme choice beyond the existing 2.0 `defenseAggression` levers
  (bumpRate/doubleThresholds already read it); no per-player personality;
  no learning/adaptation of the profile itself over a season (that would
  need recorded evidence — AC9 territory); balance of the axis weights is
  AC10's, not tuned to the measurement below.

## AC7 — PnR coverage/help

- **Choice** (`planPnrCoverage` in `adaptiveCoaching.js`, pure,
  deterministic, no RNG, no name rules, no invented fields): the coach-run
  defence reads the opponent's likely PnR handler (handle / off-dribble /
  pull-up shooting / speed / scoring, a named `pnr` action counts), his
  likely screener (roll: paint/speed/strength; pop: catch-and-shoot/mid),
  the kick-out shooter a blitz or hedge would leave, the handler's passing
  (a great passer punishes a blitz), and the two defenders who would have
  to execute it. Each coverage is scored benefit-minus-cost — switch cancels
  the screen paid in mismatches, drop protects the rim paid in the pull-up
  and kick-out, hedge delays the handler paid in the screener's roll/pop
  window, blitz forces the ball out paid at the double-team price — and the
  best must clear a margin over regular defence, so a weak PnR threat gets
  no set coverage (`none`) and no coverage is free. AC6 personality enters
  only as a bounded willingness shift (±0.03 utility) for hedge/blitz from
  the coach's crossWillingness axis; a neutral profile shifts nothing.
- **Levers.** Switch/drop keep their exact `defenseCoverage.js` meaning
  whether they come from the tactic or the choice. **Hedge** is new there:
  show-and-recover delays the screen (`screenKeep` 0.7, between switch 0.5
  and none 1), pressures the handler's own look (open −0.04), and is paid
  for through the same channels — kicked-out roll/pop/kick-out openness
  +0.045, kicked paint make +0.02, recovering-big block ×0.92 (×1.05 on the
  handler's own drive). A slip/ghost keeps its bonuses, as against a
  switch. **Blitz** has no lever in `defenseCoverage.js` at all: sim.js
  prices it with the exact double-team mechanics — handler open −0.14 /
  make −0.03 (lone-wolf extra included), every other shooter leaks
  `DOUBLE_TEAM` open/make scaled by his offence, and the doubled flag
  drives the same kick appetite and tunnel-vision turnover reads. A blitz
  is never a free double, and it only answers a real screen on a PnR
  possession. No direct make-probability bonus beyond these existing
  coverage/double channels.
- **Control ownership** parallels AC3 through `adaptiveCoverage` (same
  derivation, defence switch): `null` derives (CPU coach may choose; your
  side only while `autoDefense` is on), `false` is off everywhere, and
  `{ home, away }` is explicit. A parallel flag rather than reusing
  `adaptiveDefense` because the measurement must toggle coverage alone; it
  never enables a channel by itself — the choice rides the AC3 per-side
  defence plan, so with `adaptiveDefense` off or a manual side no coverage
  is chosen and the tactic's own switch/drop modifiers are the whole story.
  Two-human online passes both `false`; season fast sims, half-court 3v3
  and hometown challenge pass both `true`. Saved in the existing sim save
  object (no new storage key); an older save re-derives the flag and the
  held coverage. Coverage-off reproduces the pre-AC7 game exactly
  (verified 20/20 profiled-coach games against pre-AC7 hashes, both off
  spellings; choice consumes no dice at all).
- **Manual/system choices win.** A standing `switch_all`/`zone_drop` tactic
  coverage stands (no chosen coverage on top), a named scheme
  (focus/double/bump) stands, and a manual `defFocus` lock on either PnR
  defender vetoes the choice entirely — the human's order is never moved
  by a coverage. The chosen coverage rides the per-side plan
  (`plan.pnrCoverage`) beside the scheme; tally counts coverage possessions
  and changes per side for AC9.
- **Pacing (AC5/AC6 apply).** The first coverage a side computes is its
  pregame plan and stands; changing it needs the same evidence threshold
  and cooldown as a cross-match set change (both are defensive-plan
  changes, and AC6 speed/crossWillingness scale the same constants), and
  adopting a set coverage mid-game needs the PnR handler to have produced
  (dropping to none needs no production gate). Personnel is not thrash: a
  held coverage whose handler/screener threat leaves the floor replans
  immediately. Held state rides the existing adaptation state in the sim
  save, sanitised on restore. Discipline off applies the target exactly.
- **Visible surface:** the scout panel shows their coach's chosen PnR
  coverage against our saved five (same pure planner, his willingness
  included; a standing switch/drop system of his stands instead), the
  handler/screener threat it answers, and the control boundary, bilingual
  with no Chinese in the English line. No coach-feed lines.
- **Scoped out, explicitly:** no identity-tracking defender exchange in the
  PnR path (pregame primary identity stays AC3's, coverage stays a
  modifier — the AC3 separation); no coverage choice against non-PnR
  actions (drive-kick keeps only the tactic drop modifier it already had);
  no per-handler coverage table (one coverage per side per floor, paced);
  balance of the utility weights is AC10's, not tuned to the measurement.

## AC8 — targeted rotation

- **Choice** (`planTargetedRotation` in `adaptiveCoaching.js`, pure,
  deterministic, no RNG, no name rules, no invented fields): a coach-run
  rotation may spend one bounded substitution on a real matchup need
  instead of only following fatigue/minutes. Two needs, both read off the
  AC1 channels against the opposing five. **Defence:** an opposing threat
  (the AC3 real-threat gate) is clearly winning his nominal matchup
  (edge ≥ 0.12) and a bench defender cuts that edge by ≥ 0.18; the man who
  sits is the nominal defender being beaten, and the whole new five is
  re-priced both ways — threat-weighted defensive gain over all five
  opposing matchups (≥ 0.10) minus the offensive cost of the swap, where
  our offence is priced as ability-weighted value (a scorer in a bad
  matchup still produces, so losing him costs more than the edge
  difference alone says). Net must clear 0.08; AC6 crossWillingness shifts
  that bound by at most ±0.02, neutral shifts nothing. **Shooting:** only
  against a real drop signal — the opponent's standing zone/drop system or
  his chosen AC7 coverage, never invented — a bench shooter whose spacing
  skill beats the weakest spacer who may sit by ≥ 14 points checks in,
  offensive gain re-priced over all five matchups and the defensive cost
  charged the same way. No signal, no shooter swap.
- **The existing rotation brain keeps ownership.** Fatigue subs, foul
  protection, garbage-time mass subs, minute-target shaping
  (Personality 2.0 coreLoad/depth/fatigueTolerance/foulCaution/
  rookieTrust/garbageMargin already speak through `targetMinutes` and the
  sub thresholds) all run first and unchanged; AC8 only adds, after them,
  on a deterministic possession cadence. It refuses men the rotation
  rules protect: a protected outgoing man (Reborn hero, tactical-status
  core, manual orders, the named offence focus, a live surge, a human's
  saved matchup table while defence is manual), a core minute load
  (target ≥ 34) never sits for a matchup, and the answer is never a core
  man either (target > 31 — his return is the minute brain's job, not a
  specialist swap), a hero, a hurt/fouled-out/foul-sat man, a 5-foul man,
  a gassed man (fatigue > 60), a man past his minute budget plus slack, a
  deep-bench man outside the rotation (target < 6), or a swap that would
  distort the lineup shape (incoming position more than one step from the
  slot). Garbage time and a close game's last two minutes belong to the
  existing brains and the closing lineup. A bounded hold then stops the
  fatigue/minutes brain auto-restoring the sat man (rested-starter return,
  needy put-back, freshest-bench pick) while the answer guards a threat
  who is still out there; a human substitution is never blocked.
- **Control ownership** parallels the other channels through
  `adaptiveRotation` (same derivation, rotation switch): `null` derives
  (CPU coach may spend; your side only while `autoRotation` is on, so a
  manual rotation is never rewritten), `false` is off everywhere, and
  `{ home, away }` is explicit. A parallel flag rather than reusing a
  channel flag because rotation is its own switch and the measurement
  must toggle it alone. Two-human online passes both `false`; season fast
  sims, half-court 3v3 and hometown challenge pass both `true`. Saved in
  the existing sim save object (no new storage key), with the swap count,
  cooldown and hold riding the AC5 adaptation state; an older save
  re-derives the flag. Rotation-off reproduces the pre-AC8 game exactly
  (verified 20/20 golden games, both off spellings; the check cadence is
  a possession count and the planner draws no dice). The effect flows
  only through who is on the floor — no hit-rate/openness bonus for
  having made the swap.
- **Pacing (AC5/AC6 apply).** A defensive answer waits for the AC5
  evidence sample and the threat's production (the cross-match gate:
  produced ≥ 8, or a long sample, or a deficit that is itself evidence);
  a shooter answer waits for the evidence sample plus the drop signal. A
  cooldown (36 total possessions) separates swaps and at most **3** are
  spent per side per game; discipline off skips evidence/cooldown, never
  the cap. AC6 speed scales the evidence constants as before. Swaps are
  tallied per side by kind (`tally.targetedSubs`/`targetedSubKinds`) for
  AC9, and each spend emits one coach-feed line naming the need.
- **Visible surface:** the scout panel shows their coach's targeted
  substitution against our saved five (same pure planner, his willingness
  included; a shooter answer only if our opening system drops), the need
  it answers, and the control boundary, bilingual with no Chinese in the
  English line.
- **Scoped out, explicitly:** no offence/defence platooning by possession
  (the swap is a rotation decision with a hold, not a per-trip exchange);
  no matching a star's minutes as such (a core man's return stays the
  minute brain's call); no shooter answer against switch/hedge/blitz (no
  comparably clean signal — drop concedes the shot by design); balance of
  the net-gain bound is AC10's, not tuned to the measurement below.

## AC9 — suggestions / postgame review (`js/engine/adaptiveReview.js`)

Information only, from recorded facts only. AC2–AC8 each left a recorded
trace — per-side tally counts (`adaptivePoss`, `crossMatchPoss` /
`crossTargetPicks` / `crossHonoured` / `crossMatchChanges`,
`planTacticChanges` / `planTacticSuppressed`, `coveragePoss` /
`coverageChanges`, `targetedSubs` / `targetedSubKinds`) and the read-only
`adaptationStateFor` (held cross-match channels, applied usage shifts, held
coverage, AC6 style labels). AC9 reads exactly those, plus the score and
box-score production already tracked, and nothing else:

- `adaptiveReviewFactsOf(sim, side)` detaches the recorded facts for one
  side (both sides' counts, both sides' control channels, held state, top
  scorers' points, coach names). Same honesty rule as `styleOfSide`: no
  tally, a partial tally (resumed from a save that carried none), or zero
  counted possessions returns null and no review speaks.
- `buildAdaptiveReview(facts, lang)` is pure and deterministic — no RNG, no
  DOM, no mutation of its input — and returns `{ lines, suggestions, thin,
  recorded }`. Every entry is `{ kind, fact, text }`: `fact` holds the
  recorded values the sentence was built from, so each line is traceable to
  a count. Lines cover the control boundary first, then usage share,
  cross-match live share / set changes / honoured picks / held channels,
  coverage breakdown, system switches and pacing suppressions, targeted
  subs by kind, the opposing coach's recorded adjustments (with his AC6
  style), and top-scorer production stated as production only.
- **No causal claim.** The review says what was adjusted and how often; it
  never says an adjustment decided the result. A wording guard in the tests
  bans causal phrasing in both languages.
- **Honest thin/empty states.** Under 40 recorded offensive possessions the
  sample is called too thin for conclusions; a game with no recorded
  adjustment on either side says so plainly and offers no suggestion.
  Suggestions are gated on recorded facts with the fact named (their
  cross-match share ≥ 25% → prepare a second handler; their blitz ≥ 10% →
  short-roll release; their drop ≥ 15% → extra shooting; ≥ 2 targeted subs
  → keep a bench answer; their top scorer ≥ 30 with cross-match coverage
  under 15% → prepare the answer earlier; ≥ 2 pacing-held switches → a
  manual order is not cooldown-bound; ≥ 6 cross-match set changes → settle
  the matchup pregame). When adjustments were recorded but none triggers a
  suggestion, the review says that instead of inventing one.
- **Control boundaries stated truthfully.** A manual side was not
  auto-adjusted and the review then describes what the opposing (CPU) coach
  did; a two-human game (both sides off) says neither side auto-adjusted.
  Player names are never printed, so a custom name cannot leak one language
  into the other; English lines carry no Chinese.
- **Nothing feeds back.** No sim/market/growth input is read or written, no
  engine parameter moves, reading the review draws no dice (pinned by a
  same-seed test). There is no new storage key: the facts ride the result
  snapshot (`snap.adaptiveReview`, set beside `snap.style` at both `onEnd`
  sites in `js/app.js`) and render in the result screen's postgame section
  under the coach report. Season fast-sim snapshots carry it too since
  AC10 (attached in `simScheduledGame`, user's game only).

## AC10 — all-mode integration and long-term balance

The closing slice: audit every mode's derivation/protection of the seven
control flags, attach the AC9 review to season fast-sim snapshots, and
re-measure the whole stack. No engine parameter moved.

**Mode matrix (audited, now pinned in `tests/adaptiveModes.test.js`).**
Every `new GameSim` site in `js/` + `server/` was checked:

- **Manual designated side** (live game, clutch): derivation — each channel
  follows its own switch (`autoOffense` → usage+tactics, `autoDefense` →
  defence+coverage, `autoRotation` → targeted rotation); discipline and
  personality derive on but never enable a channel. The CPU coach adapts.
- **Two-human online** (`server/online-server.mjs`): all seven flags
  explicit `{ home: false, away: false }`, which wins even if a switch
  flips — neither human is rewritten.
- **Coach-run fast sims** — season scheduled games (regular season and
  playoffs both route through `simScheduledGame`), half-court 3v3,
  hometown challenge: all seven explicit `{ home: true, away: true }`.
- **Hosted league, tournament CPU games, Reborn league**: `autoCoach()`
  sets the three switches, so both sides adapt through derivation (the
  designated side through its switches, the CPU side by rule). Reborn
  hero games, tryouts, career fast sims and the career-inbox demo set the
  switches the same way; the video-analyst replay sets rotation only, so
  only rotation adapts on the designated side there.
- **Legend Duel 1v1** (`js/duel/duelSim.js`) is a separate engine and
  stays uncovered.
- **Old saves**: a save with no adaptive fields re-derives (manual side
  stays manual); explicit configs survive the save round-trip. No new
  storage key anywhere in AC2–AC10.

No derivation gap was found — the audit's only real gap was the one AC9
left open: season fast-sim result snapshots carried `snap.style` but not
the review. `simScheduledGame` now attaches `snap.adaptiveReview` beside
it, for the user's game only (two CPU teams have nobody reading it), same
facts-only口径 and try/catch as the live `onEnd` wiring; the result screen
already renders it, and the batch quick-sim entries spread the snapshot,
so every fast-simmed game in a stretch carries its own review. Cache
token bumped to `20261219g1`.

**Balance read** (whole-stack measurement below): symmetric adaptation
roughly cancels on margin, as designed; a lone adapting coach gains real
margin against a non-adapting one, which is the point of the system (in
production both CPU coaches adapt, and a manual player makes his own
adjustments against an adapting CPU). Two honest costs stand and are
recorded as owner/AC-future questions, not tuned away on one measurement:
both-coaches games run ~3.5 possessions slower (system choice itself
leans slower — lead-protection and matchup systems — even with the pace
focus excluded; the `statRegression` calibration band, measured on the
default derivation, holds, and fast sims have run both-on since AC4, so
this is a pace/scoring-level question, not a band break), and the
focal-only stack gain (+2.39) is larger than the per-slice focal margins
sum to (~+0.4), i.e. the channels compound against a non-adapting
opponent. The AC5 cross-match coverage cost (live share ~31% vs the
AC3-era 42.6%), the AC7 coverage footprint and the AC8 shooter answer's
rarity all read as their slices measured; whether to trade any of them
back (lower production gate, lower utility margin, wider shooter
trigger) stays an owner decision with this evidence on the table.

## Measurement

`scripts/measure/adaptive-coaching-usage.mjs` — paired seeds, same lineups,
arms off / focal-only / both, three era pairs (GSW 2016–LAL 2000, ORL
1995–CHI 1996, MIA 2013–SAS 2014). Output in
`scripts/measure/adaptive-coaching-usage.txt`; no parameter was tuned to them.

1500 paired seeds/arm, focal-only vs off (mean ± SE): pregame feed target
(mean multiplier 1.133) FGA share **+0.81pp ± 0.15**, feed points
**+1.16 ± 0.24**; avoid target FGA share **−0.73pp ± 0.12**; team points
+0.54 ± 0.35, opponent points +0.02 ± 0.57, margin +0.52 ± 0.55 (not
significant), win rate +2.93pp ± 1.43, turnovers −0.29 ± 0.12, fouls
+0.08 ± 0.12, opponent fouls −0.20 ± 0.11, 3PA share +0.13pp ± 0.17, end
fatigue −0.22 ± 0.16. Both-coaches vs off: feed share +0.95pp ± 0.15, margin
+0.30 ± 0.58, win rate +1.67pp ± 1.51 — symmetric adaptation roughly cancels,
which is the intended shape: visible redistribution without unconditional
coach strength inflation. These pairs are three strong focal teams, so the
win-rate arm is not a league-wide balance claim.

AC3: `scripts/measure/adaptive-defense-crossmatch.mjs` — same three pairs,
1500 paired seeds/arm, AC2 usage on for both sides in every arm so only the
defence planner toggles (off / focal-only / both). Output in
`scripts/measure/adaptive-defense-crossmatch.txt`; no parameter was tuned to
them. A pregame focal cross-match exists in 2 of the 3 pairs; in-game
(subs/fatigue/fouls) a cross-match is live on **42.6%** of focal defensive
possessions, ~14.5 defender picks on the cross-matched threat per game, and
the primary-defender honour rate is **1.000**. Focal-only vs off (mean ± SE):
threat points −0.01 ± 0.27 (n=1000), displaced points +0.13 ± 0.16, opponent
points +0.31 ± 0.62, margin −0.08 ± 0.58, win rate −0.40pp ± 1.45 — neutral:
the threat suppression and the displaced cost roughly cancel at these
thresholds, with no unconditional defensive inflation. Both-coaches vs off:
threat points −0.70 ± 0.26, displaced points +0.10 ± 0.16, opponent points
−0.76 ± 0.67, margin +0.42 ± 0.60, win rate +1.40pp ± 1.53. The honest read
is that AC3 is a real, honoured assignment lever whose net scoring effect at
current bounds is small; tightening or loosening it is a balance decision for
AC10 measurement, not something to tune to this run.

AC4: `scripts/measure/adaptive-tactics.mjs` — same three pairs with era
coaches attached (tactic choice needs a real pool; Kerr/Phil/Spoelstra/Pop
from `COACHES`, named in the script), 1500 paired seeds/arm, AC2+AC3 on for
both sides in every arm, designated side away with the assistant off so the
focal home coach is a CPU coach and only tactic choice toggles. Output in
`scripts/measure/adaptive-tactics.txt`; no parameter was tuned to them. The
focal coach switches his standing system **1.16 times/game** and runs
**28.3%** of possessions outside his signature system (the away coaches in
these pairs — Phil/Phil/Pop — switch only 0.33/game: signature-heavy pools
mostly stay). Focal-only vs off (mean ± SE): possessions −4.80 ± 0.22 (the
focus pace levers: `slow_pace` protecting leads, `pace_three` chasing, plus
slower lead-protection systems), points −4.79 ± 0.44, opponent points
−4.35 ± 0.51, margin **−0.44 ± 0.60**, win rate +1.93pp ± 1.65 — neutral:
the plan is a real, visible system/focus lever with no unconditional coach
strength inflation at this cadence. Both-coaches vs off: possessions
−9.77 ± 0.20, margin −0.78 ± 0.60, win rate −0.53pp ± 1.69 — symmetric
adaptation roughly cancels on margin while both coaches visibly manage
pace; whether the league-wide pace drop in fast sims is desirable is a
balance question for AC10, not something tuned here. (An earlier run with
the focal side as the designated side measured margin +3.58 ± 0.64; that
was the managed assistant's tempo/dial levers leaking into the focal arm,
which is why those levers are now gated on the managed entry point.)
Note: this measurement predates the pace-focus exclusion above — its
possession/points drops are the leak that exclusion removes (`statRegression`
holds its calibrated band with the exclusion in); the switch/off-signature
cadence numbers stand. Re-measuring the margin arms post-exclusion is AC10
work, not tuned to here.

AC5: `scripts/measure/adaptive-discipline.mjs` — same three pairs with
era coaches, 1500 paired seeds/arm, AC2+AC3+AC4 on for both sides in
every arm, designated side away with the assistant off, auto-rotation on
(as AC4), only pacing toggles. Output in
`scripts/measure/adaptive-discipline.txt`; no parameter was tuned to
them. Thrash falls hard: applied cross-match set changes on the focal
side **20.24 → 8.78/game** (paired −11.46 ± 0.19SE; the count includes
personnel drops, which discipline deliberately does not hold, so the
remainder is mostly rotation), first change later (21.3 → 23.5 defensive
possessions), mean largest applied usage jump **0.0419 → 0.0195** per
possession and >0.05 jumps **32.3% → 2.2%** of possessions, plan tactic
switches 1.14 → 1.04/game with 0.32 suppressed light switches/game. The
honest cost: cross-match live share falls **40.2% → 31.3%** of focal
defensive possessions (−8.98pp ± 0.28) — the production gate and
cooldown hold an empty or stale set longer, so the coach answers some
threats later or not at all. Net effect is neutral at these bounds:
focal-only margin **+0.07 ± 0.44SE**, win rate −0.73pp ± 1.46;
both-coaches margin +0.27 ± 0.50, win rate +1.20pp ± 1.56; possessions
and points unmoved. Whether the coverage cost is worth the discipline —
or the production threshold should sit lower — is a balance decision
for AC10 measurement, not something tuned to this run.

AC6: `scripts/measure/adaptive-personality.mjs` — same three pairs, 1500
paired seeds/arm, AC2+AC3+AC4+AC5 on for both sides in every arm, designated
side away with the assistant off, auto-rotation on. The focal coach is an
ablated-profile clone of the era coach (same tactics pool and buffs;
aggressive / conservative / rookie 2.0 profiles), so his 2.0 minute-shaping
is identical in the off and on arms and only the AC6 preference scaling
toggles (away preferences off throughout). Output in
`scripts/measure/adaptive-personality.txt`; no parameter was tuned to them.
Differentiation is real and signed as designed. Paired on−off: aggressive
usage shift **+0.0041 ± 0.0001SE** (mean applied |multiplier−1| 0.0494 →
0.0535), cross-match live share **+2.90pp ± 0.21**, set changes +1.34/game,
first change 1.25 defensive possessions earlier, tactic switches +0.12/game;
conservative usage shift **−0.0025 ± 0.0001**, cross live share
**−2.36pp ± 0.18**, set changes −1.34/game, first change 1.43 later, tactic
switches −0.08/game; rookie usage shift −0.0019 (small doses) but usage
jumps +0.0008, cross live share +1.20pp, set changes +0.54/game, first
change 0.66 earlier and the most tactic switches (+0.19/game) — fast and
restless without big shifts, the distinct shape. Aggressive-minus-
conservative differentiation: usage shift +0.0066 ± 0.0002, cross live
share +5.27pp ± 0.27, set changes +2.67 ± 0.08/game, first change
−2.68 ± 0.15 possessions. Margin is neutral-ish in every arm (aggressive
+0.11 ± 0.40SE, conservative +0.32 ± 0.38, rookie +0.31 ± 0.36; win rate
+1.2–1.5pp ± ~1.3 each) and the differentiation margin is −0.22 ± 0.55 —
personality changes how a coach adapts, with no unconditional strength
inflation for any style. Honest costs for AC10: the aggressive coach churns
his cross-match set more (+1.34 changes/game, bigger usage jumps), the
conservative coach's reluctance costs coverage (−2.36pp live share, answers
later), and every style's win-rate point estimate sits ~1 SE above zero on
three strong focal teams, which is not a league-wide balance claim.

AC7: `scripts/measure/adaptive-coverage.mjs` — same three pairs, 1500
paired seeds/arm, AC2–AC6 on for both sides in every arm, designated side
away with the assistant off, auto-rotation on, only coverage choice toggles
(off / focal-only / both). Output in `scripts/measure/adaptive-coverage.txt`;
no parameter was tuned to them. A set coverage is live on **37.6%** of focal
defensive possessions (blitz 17.5%, switch 8.5%, drop 7.2%, hedge 4.5%; the
rest is regular defence, a standing switch/drop tactic, or a named scheme),
changing **0.60 times/game** under AC5 pacing. Focal-only vs off (mean ±
SE): opponent points **−0.17 ± 0.12**, margin **+0.17 ± 0.14**, win rate
−0.20pp ± 0.52 — small and neutral-leaning, no unconditional defensive
inflation. The honest limit: the pregame PnR handler's and screener's points
are unmoved (+0.00 ± 0.07 / +0.00 ± 0.06) and the displaced cost reads
−0.18 ± 0.10, because a set coverage only prices possessions that actually
run as a PnR scheme — the lever is real and honoured (blitz pays the exact
double-team price in unit tests) but its scoring footprint at current
bounds is small. Both-coaches vs off: margin −0.06 ± 0.17, win rate
−1.40pp ± 0.66 — symmetric coverage roughly cancels on margin. Whether the
utility margin should sit lower (more coverage, more blitz) is a balance
decision for AC10 measurement, not something tuned to this run.

AC8: `scripts/measure/adaptive-rotation.mjs` — same three pairs, 1500
paired seeds/arm, AC2–AC7 on for both sides in every arm, designated side
away with the assistant off, auto-rotation on, only targeted rotation
toggles (off / focal-only / both). Output in
`scripts/measure/adaptive-rotation.txt`; no parameter was tuned to them.
The focal coach spends **1.80 targeted swaps/game** (defence 1.79,
shooting 0.01 — the shooter answer is real but rare: a drop signal plus a
clear net seldom coincides, and the defensive answer usually wins the
same check), under the cap of 3. Focal-only vs off (mean ± SE): margin
**−0.06 ± 0.34**, opponent points −0.08 ± 0.26, top-threat points
+0.05 ± 0.15, displaced points −0.14 ± 0.24, win rate −0.60pp ± 1.20 —
neutral, no unconditional coach strength inflation. The honest limit:
the threat's scoring does not move at these bounds — the swap is priced
on matchup edge over the whole five, and the minutes it moves are small
(focal bench minutes −0.68 ± 0.17; the largest paired minute movers are
Nick Anderson +0.59, Andrew Bogut +0.37, Dennis Scott −0.30 per game).
Both-coaches vs off: margin −0.19 ± 0.47 — symmetric targeted rotation
roughly cancels. Whether the net bound should sit lower (more, earlier
specialist minutes) or the shooter trigger widen is a balance decision
for AC10 measurement, not something tuned to this run.

AC10: `scripts/measure/adaptive-balance.mjs` — same three pairs, 1500
paired seeds/arm, all seven flags toggle together (off / focal-only /
both), designated side away with the assistant off, auto-rotation on.
Output in `scripts/measure/adaptive-balance.txt`; no parameter was tuned
to them. Focal-only vs off (mean ± SE): margin **+2.39 ± 0.60**, win rate
+4.47pp ± 1.65, points +0.89 ± 0.45, opponent points −1.49 ± 0.44,
possessions −0.59 ± 0.16 — a lone adapting coach gains real margin, and
more than the per-slice focal margins sum to, so the channels compound
against a non-adapting opponent. Both-coaches vs off: margin
**+0.97 ± 0.61** (not significant), win rate +1.33pp ± 1.74 — symmetric
adaptation roughly cancels, no unconditional coach-strength inflation.
The AC4 pace question post-exclusion: possessions **−3.52 ± 0.18** and
points −3.12 ± 0.48 / opponent −4.09 ± 0.45 in the both arm — the pace
focus leak is gone (focal-only is only −0.59), but two coaches choosing
systems still lean slower than two signature systems; that is a
pace/scoring-level owner question, not a calibration-band break
(`statRegression` holds on its default-derivation games). Channel
footprints in the full stack match their slices: cross-match live share
**30.7%** focal / 32.2% both (the AC5 coverage cost stands vs the
AC3-era 42.6%; set changes 4.40/game), set coverage **37.8%** of focal
defensive possessions (blitz 18.0, switch 8.7, drop 7.2, hedge 4.0;
0.64 changes/game), targeted subs **1.90/game** (defence 1.90, shooting
0.00 focal / 0.01 both — the shooter answer stays rare), tactic switches
1.13/game with 0.37 pacing-suppressed. Threat accounting: focal-only
threat points −0.22 ± 0.28, displaced −1.28 ± 0.42; both-coaches threat
**+2.77 ± 0.28**, displaced **−6.86 ± 0.42** — when both coaches adapt,
usage feeding concentrates scoring on the threat faster than cross-match
plus coverage suppress him, and everyone else pays. Open owner/AC-future
questions, none tuned here: both-coaches pace/scoring level, the
focal-only compounding gain, threat concentration under symmetric
adaptation, and the standing AC5/AC7/AC8 bound trades (production gate,
utility margin, net-gain bound / shooter trigger).

## Roadmap after this slice

AC0–AC10 shipped; the Adaptive Coaching roadmap is closed. What remains
is owner-gated, not queued work: the balance questions above (pace level,
bound trades), Mac browser QA of the scout/result surfaces, and any
future slice the owner asks for (e.g. per-seat managed switches for
two-human online, profile learning across a season from AC9 facts).
