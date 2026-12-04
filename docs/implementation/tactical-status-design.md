# Tactical status — one-page design (exploration plan §3 step 5, #8 战术地位)

- **Status:** APPROVED WITH MODIFICATIONS, 2026-12-02 (owner, P0). Q1–Q8 decided — see "Owner rulings — 2026-12-02" below. Implementation proceeds; no further per-item product confirmation needed. Rules + UI; minimal engine seams allowed (the old "no sim.js" line is NOT a hard constraint).
- **Depends on:** nothing (exploration plan §3: #8 has no dependency). It touches the same career the lightweight group is measuring (#9 contract, #10 team offers, #13 milestones): all four read the trust ladder and the season log, none of them moves the ball. #11 chemistry depends on #8 (the plan table: "更衣室/化学 … 依赖 #8") — #8 is the prerequisite that decides *whose* gravity the locker room orbits.

## 0. The gap (read from code, not assumed)

Today a starter is not a core. The career has two ladders and neither of them is "the team plays through you".

- **Role buys minutes, not touches.** `roleForTrust` (`js/reborn/trust.js:36`) maps trust to dnp / garbage / bench / rotation / starter, and the only thing the role sets is `playerCard.targetMinutes = ROLE_MINUTES[role]` (`js/reborn/season.js:508`: dnp 0 / garbage 4 / bench 10 / rotation 18 / starter 30). Nothing in the role path touches ball distribution. A starter gets 30 minutes; what he does in them is his card's. The one minutes→touches link is a ceiling, not a share: `pickBallHandler` soft-caps a man past his target minutes + 1 (`sim.js`, `w *= 0.35`).
- **Autonomy buys questions, not the ball.** `AUTONOMY_TIERS` (`js/reborn/agency.js:23`): executor 0 / rotation 20 / trusted 40 / core 60 / commander 80. What autonomy changes: `AUDIBLE_AT = 40` unlocks calling your own play (the "setup" option), it softens the coach's reaction (`AUTONOMY_TOLERANCE_PER_POINT`), and it feeds `acceptanceChance` for teammate requests (`js/reborn/season.js:195/216`, with `roleInfluence(role)`, `js/reborn/teamplay.js:94`). The hero's autonomy is **never read by `pickBallHandler`** — that reads the *coach's* `playerAutonomy` archetype value (disciplinarian 20 / open 72, `js/reborn/agency.js` `COACH_ARCHETYPES`). The tier literally named "core" (60) buys you the right to be asked; it does not move a single possession toward you.
- **The ball goes to the card, the coach, and the orders.** `pickBallHandler` (`js/engine/sim.js:4200`) is a weighted draw over scoring / pass / IQ / impact + a `freeFloor` (coach autonomy × growth / starBias / spark) + `shotAppetite` (the card's real FGA per 36, `js/engine/shotAppetite.js`) + `orders` usage/action + form + focus boosts. A hero's usage is mostly inherited from the historical card he is playing as — his trust, role, and autonomy do not enter the weight at all.
- **The levers that *could* make the team play through him exist — but only for one possession at a time in Reborn.** `setOffenseFocus` is ×2.05 for the focus man (×0.88 for the others on auto action, `sim.js`); `focusPlay` iso_star ×1.55 for the best scorer, post_up ×1.45 for bigs, hunt_mismatch ×1.25 for scoring ≥ 80; `requestedBallHandlerId` is "the ball is mine" for one possession (`js/reborn/teamplay.js:150`). In the Reborn season flow every one of these is armed and restored within a single possession: `playChoicePossession` (`season.js:168–181`), `fireSignatureOnce` (`season.js:241–246`), teamplay screen/spot, `takeoverKind.js` armStretch. The only standing focus is the auto-offense's own: `managedOffensePlan` (`sim.js:2254`) picks its focus man (best scorer / hot hand / threeAce) when chasing, needing a three, or hot — the engine already has a "star" notion, but it keys on the card's scoring, never on the hero's role. The M3 tactical takeover panel (`js/engine/tacticalTakeover.js`) lets a live-game player set focus/tempo, but the Reborn silent sim never opens it. That is the plan's line 31, verified: **"没有'为你设计战术'"**.
- **The one place role changes on-court interaction is not touches either.** `roleInfluence` changes whether teammates *accept* your requests (screen / spot / find-me) — a permission on asking a teammate, not a share of the ball.

So the product question #8 answers is not "should the hero get more shots" — it is "what does the team *do* differently when this man is its core, and how does he earn that". S0 measures the three numbers that decide it (§7).

## 1. Shape: a tactical-status ladder, earned on evidence, parallel to trust

- **A third ladder, next to trust and autonomy.** Trust = minutes and the contract. Autonomy = being asked. **Tactical status = how the offense runs through you.** Proposed rungs (Q1 picks the set): 角色球员 → 轮换得分点 → 第二选择 → 第一选择 → 球队核心. It is shown on the career card, in the same words the role line uses — a status the player can read at a glance, not a hidden weight.
- **Earned on evidence, never bought, never pinned by the role.** Status moves on a window of real games (usage share + efficiency + trust as a floor): a starter who shoots badly keeps the start and loses the status; a rotation man who feasts climbs it while still coming off the bench. That is the point of the slice — starter ≠ core must be *visible*, in both directions. A negotiated role (#9) buys minutes; status is the only thing that buys the ball, and it cannot be negotiated for.
- **What status changes — real tactical tilt, by Build, held for a game instead of a possession.** The S1 slice
  (shipped 2026-12-02, `?exp=status`) delivers the tilt through minimal engine seams — the old "no sim.js" line
  is superseded by the owner rulings below. (a) A standing weight tilt in the two weighted draws: at 战术支点
  and above the hero's ball-handler weight (`pickBallHandler`) and kick-out weight (`kickToTeammate`) rise by
  Build (scorer most, organizer / shooter / all-round less, defender / rebounder not at all — theirs is not the
  ball). (b) At 战术核心 and above a ball Build holds the `offenseFocusId` for the game: `managedOffensePlan`
  no longer re-picks the focus away from him (it still yields when the team needs a three and he is not the best
  shooter on the floor). Measured on Pippen CHI 1996, 16 paired games (the S3 test pins these): a core scorer takes
  +2.8 FGA (12.4 → 15.2), FGA share 15.4% → 18.8%, and holds the focus 73% of his on-court possessions (off: 3%
  — the S0 finding, reproduced).
  (c) At 战术核心 and above his `orders` become his Build's duties for the game (scorer → usage score at 球队核心;
  organizer → pnr, then organize; shooter → spot; defender → deny, then onball; rebounder → crash / putback).
  (d) Teammates accept his tactical requests more readily: +2.5pp a rung in `acceptanceChance` (+10pp at the top),
  never a guarantee. The focus-play calls of the decision panel (§1(b) in the original draft) are NOT in S1 —
  a follow-up, not a silent cut.
- **Status decays.** A slump costs status slower than it costs trust, not faster: the rung is judged on a rolling
  10-game window, moves at most one rung a game, and a fall needs two consecutive below-the-floor windows — one
  bad game costs nothing. A DNP hero keeps whatever status he had — he cannot lose touches he never had — but he
  cannot climb it from the bench either: no minutes, no evidence.
- **No status for the opponent, no status for teammates in v1.** Only the hero carries a status. Teammates keep the engine's own focus logic (`managedOffensePlan` picks on scoring / heat). #11 chemistry is where a teammate's gravity would come in, and it depends on this slice.

## 2. How status is decided: evidence, not dice

- **The check is a window, not a verdict.** Proposed (Q2): status is recomputed from the last N games in the season log (min, fga, pts, efficiency — the same `seasonLog` #13 reads), plus the current trust as a floor (a garbage-time hero cannot be 第一选择 no matter how hot one week was). No new dice: the only randomness in the room is the games already played.
- **Thresholds are S0-priced, Q2 decides them.** S0 §7 gives the real numbers: FGA/36 by role (what a starter actually shoots today), the FGA-share lift of a held focus (what the lever is worth), and the autonomy null (what does *not* move the ball). If the held-focus lift is small, the rungs must be spaced by something else (orders / focus-play access) — the design does not assume the ×2.05 weight doubles anything in a real game.
- **The card says what status buys, in the same honest words as the ask card.** "这是机会，不是保证" — a 第一选择 gets the offense run through him; the sim still decides whether the shots fall, and a cold night costs him the status. No "guaranteed 20 shots" line the engine cannot keep — the same honesty rule as #9 §1 / #10 §3.

## 3. What tactical status must NOT promise

- **No fixed shot share.** Status tilts the weight (`offenseFocusId` ×2.05, orders, focus-play access); it never promises N shots a game. The engine's volume soft-cap (16 / 26 FGA) and the minutes cap still bind.
- **No role beyond the trust ladder.** Status never changes minutes, never changes the role, never changes the contract thresholds. A 球队核心 who plays badly is still judged by trust and can still be benched — that is the design, not a bug.
- **No change to `pickBallHandler`, `shotAppetite`, or the coach archetypes.** Status reads them through the existing seams (`setOffenseFocus`, `focusPlay`, `orders`); it does not retune them. The coach's `playerAutonomy` still decides how free the whole team plays.
- **No new save fields beyond one record.** `player.tacticalStatus = { rung, since, window }` on the hero (mirrors `player.negotiation` in #9); the window facts are derived each game from the season log and are not stored. Old saves: no field = 角色球员, nothing retro-granted.

## 4. What this design does NOT do

- No change to the trust ladder, the contract thresholds (50 / 30), the autonomy tiers, or the C5a ask.
- No teammate status, no "run the offense through the point guard" for anyone but the hero (#11).
- No new currency, no salary / years (#14), no media / fans (#12).
- No experiment switch decision here: per exploration plan §6, gameplay slices ship behind `?exp=` until measured — the switch name (`?exp=status`) is Q8.

## 5. Owner questions (decide before implementation)

- **Q1.** The five-rung ladder (§1) — approve the set? Or a smaller set (e.g. a single "core" flag above 第二选择)?
- **Q2.** Earning rule (§2: trailing window of usage + efficiency, trust as a floor) — approve the shape? (S0 prices the thresholds: §7. The numbers are the main tuning knob.)
- **Q3.** Effect set (§1: held `offenseFocusId` at 第一选择+, focus-play calls at 第二选择+, "score" orders at 球队核心) — approve? Or focus-hold only, orders only?
- **Q4.** Status parallel to trust, never changing minutes or the contract (§3) — approve? Or should 球队核心 protect the role for a minimum number of games (the #9 Q9 question, asked again here)?
- **Q5.** Decay: a slump costs status faster than trust (§1) — approve? Or should status be sticky once earned (a season-long title)?
- **Q6.** UI: career card status line + gameplan panel (§1) — approve the surfaces? Or card only in v1?
- **Q7.** Interaction with `roleInfluence` (teammates accept the core's requests more readily — the one place role already changes interaction) — should status raise it too, or stay out of the request game?
- **Q8.** Ship behind `?exp=status` until measured, or straight to main?

## 6. Slices (for later runs, in order)

- **S0 — measure first (no production code).** New `scripts/measure/tactical-status-s0.mjs`: (A) play full real seasons (`playGame`, real GameSim — the contract-negotiation S0 harness) at trust 25 and 80, and read hero FGA/36 + pts/game by role from the real `seasonLog` — is a starter's per-36 usage any higher than a rotation man's, or does the role buy minutes only; compared against the hero card's real FGA/36 (the `shotAppetite` source). (B) Paired direct-sim games (the takeover-playmaking pattern): the same game with the hero held as `offenseFocusId` for the whole game vs not — hero FGA, FGA share of team FGA, pts, team pts. (C) Paired full seasons, autonomy 0 vs 80, same seeds — hero usage; if identical, autonomy is ask-only by construction. Log to the goal `hidden_files/`.
- **S1 — rules module (SHIPPED 2026-12-02, `?exp=status`).** `js/reborn/tacticalStatus.js`: `buildOf(card)` (the six
  Builds, from ratings), `statusFacts(reborn, { card })` (trailing 10-game window from `seasonLog` + trust floor),
  `assessStatus(facts, prev)` (rung thresholds per Build, pure, no dice; at most one rung a game; a fall needs two
  consecutive below-the-floor windows), `applyStatus` via `player.tacticalStatus = { rung, build, since, slump }`.
  Rungs as shipped: 角色球员 → 轮换支柱 → 战术支点 → 战术核心 → 球队核心. Role caps promotion only (garbage 1 /
  bench 2 / rotation 3 / starter 4). Engine seams (minimal, `js/engine/sim.js` only): `sim.applyStatusTilt`
  (arms the tilt + the Build's orders for the game), the weight tilt in `pickBallHandler` / `kickToTeammate`,
  the focus lock in `managedOffensePlan`, and a `statusTilt` guard in `applyRecommendedDefaults` so the status
  orders survive the auto-offense re-pick (NOT `ordersManual`: that flag opts the card out of the B76 shot-gate
  lift and starves a real-volume hero — found by probe, 2026-12-02). Teammate acceptance: `acceptanceChance`
  gains `status` (+2.5pp a rung). Wiring: `playGame({ status })` arms the tilt before the game and assesses
  after it; `fastForward` passes it through; the view passes `experimentOn("status")` from all three play calls.
  Default path (off) is bit-for-bit what it was: no tilt armed, no record written, no report field.
- **S2 — UI (SHIPPED 2026-12-02, `?exp=status`).** Career card status line (`rebornIdentityHtml`, zh + en)
  + tactics panel (`statusPanelHtml`: rung, Build, what it buys, the window rate, tonight's change) + the
  experiment hint line, all behind the switch. The decision-panel focus-play calls are a follow-up, not in S1.
- **S3 — tests + QA (SHIPPED 2026-12-02).** `tests/rebornTacticalStatus.test.js` (15 tests): Build classification,
  rung thresholds, role caps, no-cliff decay, no evidence / no change, old-save default, acceptance bonus
  (0.565 pinned), `applyStatusTilt` orders, the paired-sim tilt (16 games: +2.8 FGA, focus held 73% vs 3%),
  playGame on/off + determinism, a real 12-game climb, and the card/panel copy. B172 is fixed separately (its
  own commit + `tests/b172GeneratedOrders.test.js`); status never masks it. Browser QA: done 2026-12-04, see below.

## 7. S0 results (measured 2026-12-02, Lychee; `scripts/measure/tactical-status-s0.mjs`)

6 full real seasons for Part A (3 seeds × trust 25 / 80, 82 games each, real `playGame`; checksum A 122654, two runs identical — the re-run after the grouping fix changed only reporting, not the seasons), 6 paired seasons for Part C (checksum C 59478 = 59478), 80 paired direct-sim games for Part B (checksum B 74077). **The headline finding is that nothing in the career moves the ball per minute — only the card and the orders do.**

- **(A) FGA/36 is flat across roles: the role buys minutes, not touches.** Pooled over the two non-starved heroes, start=25: garbage 8.5 / bench 11.1 / rotation 12.2 / starter 12.4; start=80: bench 8.1 / garbage 9.6 / starter 12.1 / rotation 12.2. Per hero the line is flatter still: Isaiah Daniels (generated PG, scoring 70, balanced orders) shoots 11.1 / 12.2 / 12.4 per 36 as bench / rotation / starter — the role changes his minutes (25.6 → 26.4 → 30.7) and his points per game (10.4 → 10.2 → 12.0), but his per-minute shot rate does not move. Rumeal Robinson (historical, card real FGA/36 9.9) is 8.3 / 8.2 / 8.3 per 36 as garbage / rotation / starter at start=80. **Starter ≠ core, measured: becoming a starter adds ~5 minutes and ~0 shots per 36.** The "dnp" rows (tgt 0, 5.9–6.3 FGA/36) are blowout garbage-time minutes, not a role — the log groups by `tgt` (target minutes at game time), because the log's `role` field is roleAfter and mislabels those games.
- **The hero's usage is his card's, with a discount.** Robinson's measured 7.4–8.0 FGA/36 runs ~20% below his card's real 9.9; Daniels, with no real volume at all, shoots a flat 12.0/36. The per-36 rate is set by `shotAppetite` + orders + the rest of the `pickBallHandler` weight — none of which reads trust, role, or autonomy. Pooled card-real vs measured (9.9 vs 9.7–10.0) looks close only because the two heroes average out; per hero the card is the whole story.
- **(B) The held-focus lever, as it exists, barely moves the ball.** Whole-game `setOffenseFocus` on Scottie Pippen (CHI 1996, a real second option) vs SEA 1996, 80 paired games: hero FGA +0.84 ±0.55, FGA share +0.75pp ±0.68pp, pts +1.47 ±1.05, team pts +0.46 ±1.82, opp pts +2.00 ±2.91 — every diff inside ~1.5 standard errors, none significant. And the hold itself almost never survives the game: **the focus was still held at the end in only 2/80 games** — `managedOffensePlan` (`sim.js:2254`) re-picks its own focus man (best scorer / hot hand / threeAce) whenever the team chases, needs a three, or the man is hot. The ×2.05 weight is real, but the auto-offense takes the wheel back. **Q3 implication (owner's call, not decided here):** if status is going to mean "the offense runs through him", S1 must decide how the hold sticks — e.g. a status focus that suppresses the auto-offense re-pick for the hero, or the effect delivered through `orders` usage instead of the focus field. Pricing the lever as-is (about +0.8 FGA, not significant) would oversell it.
- **(C) Autonomy moves nothing — proven by identical checksums.** Same seeds, autonomy 0 vs 80: every season byte-identical (pts 84/84, fga 64/64, 888/888, 757/757; checksum C 59478 = 59478). Autonomy is ask-only by construction in silent play: its only channels are teammate-request acceptance rolls, and they never change a stat line. The tier named "core" (60) buys questions, not the ball — §0's audit, now measured.
- **The starved hero (found by the measurement, not assumed).** Darius Brooks (generated PF, ts-s2: scoring 72, defense 71, rebound 84, no `raw`) took **0 FGA in 82 games at ~23 min/game** — at both starts, in both autonomy arms — while grabbing 11 rebounds in the probed game. Cause, verified by probe: `recommendPlayerOrders` (`js/engine/gameplan.js`) puts him in the blue-collar pool (scoring < 78, defense ≥ 70, rebound ≥ 60) with usage hustle / action crash / aggression `lock_d` (0.08) / hunt patient — and the volume guard that would save a real scorer is explicitly "real numbers only" (`hasRealShotVolume`), so a generated card with no `raw` can never pass it. B35 §27 already documents this starvation mechanism for real cards and fixed it with the ratio ≥ 0.9 guard; generated cards fall through the same hole. He is excluded from the pooled by-role table (a 0-FGA season is not a usage data point) and reported here instead. **S1 implication:** status must be able to override the recommended orders — a 球队核心 who still takes 0 shots because his orders say `lock_d` is a broken promise — and, separately, the orders recommendation for generated cards may need a `shotTend`-based volume proxy. That second item is a B35 follow-up, not part of #8's slices; it is recorded here so a later run can claim it.
- **Limitation (as with #9/#10/#13 S0):** 6 seasons, 3 heroes. The flatness is exact per hero (bench/rotation/starter within ~1 FGA/36 for both non-starved heroes at both starts), so the direction is solid, but the pooled bench/garbage numbers rest on 15–49 games each — a bigger seed batch would be needed to quote role rates tightly. Part B's hero is one second option on one team; a star hero (Jordan) would show a smaller lift, a weaker hero a larger one — the 2/80 hold rate, not the +0.84, is the number that travels.

## Owner rulings — 2026-12-02

Owner (Zhi Du) approved all seven Reborn designs in one message, 2026-12-02 21:37 CST. This doc: **APPROVED WITH MODIFICATIONS, P0** — the owner's top priority ("the Reborn problem most worth solving first"). Implementation proceeds without further per-item product confirmation. Shared principles: different Builds and career stages get different basketball experiences, not more buttons/panels/numbers; automated tests prove correctness, real play proves value; do not re-run S0 or block a playable slice on a bigger sample; every new slice ships behind its `?exp=` switch with the default path compatible.

### Three independent ladders (owner)

| Ladder | Decides |
|---|---|
| Coach trust | Minutes (starter / rotation / bench / garbage / DNP). |
| Autonomy | Decision permission (executor / rotation / trusted / core / commander). |
| **Tactical status** | How the team uses you. |

### Q1–Q8 decisions

| Q | Decision |
|---|---|
| Q1 Five-rung ladder | Approved — but rung names must fit non-scorers, not only scorers. |
| Q2 Earning rule | Approved — rolling performance window, judged by the player's role/Build. |
| Q3 Effect set | Approved as real tactical tilt — **NOT** a direct copy of the current held-focus implementation (it held only 2/80 games). |
| Q4 Independent of trust | Approved — status never changes minutes or the contract. |
| Q5 Decay | Approved — status can decay, but a short slump must not immediately lose long-term status (no cliffing on one bad game). |
| Q6 UI | Career card + tactics panel. |
| Q7 Teammate acceptance | Approved as a moderate effect — raises the chance teammates accept tactical requests, never guarantees it. |
| Q8 Experiment switch | `?exp=status`. |

### Build-aware status (owner)

High status must mean something different per Build — status is not "more shots for everyone":

| Build | High status means |
|---|---|
| Scorer | More personal finishing chances. |
| Organizer | More on-ball organizing, pick-and-roll, and passing chances. |
| Off-ball shooter | More catch-and-shoot chances created for him. |
| Defensive specialist | More key defensive assignments. |
| Rebound specialist | Clearer rebounding and interior duties. |
| All-around core | More flexible tactical involvement. |

Rodman can be an irreplaceable core without being the first scoring option; Stockton can run the whole offense without taking 25 shots a game.

### Two technical prerequisites (owner)

1. **Held focus is not the final implementation.** `offenseFocusId` held to the end in only 2/80 measured games — shipping that interface as "the team plays through you" is not allowed. S1 must deliver the tilt another way (e.g. a status focus that suppresses the auto-offense re-pick, or the effect through `orders` usage).
2. **Generated-card 0-FGA defect is a separate defect.** The S0 starved hero — Darius Brooks, generated PF, **0 FGA in 82 games at ~23 min/game** — is registered as its own BACKLOG defect (B172) and fixed on its own. Status must never be used to mask it.

### Engine-seam note (owner)

The old line in this doc ("no engine change, no `sim.js`") is **NOT a hard product constraint**. Minimal engine seams are allowed where status needs to genuinely move the ball.

## Browser QA (2026-12-04, `scripts/qa/reborn-status.mjs`)

The open item from S3, now closed. Real Reborn games through the UI, with the trust set high so a rung can be earned (the save is edited for trust only; no statistic is touched): the career line and the panel agree with what is saved; a rung change is announced exactly once and is the saved rung; at most one rung a game; a reload keeps it; English has no Chinese; no overflow; and with the switch OFF (control) none of it appears and nothing is saved. Passed in zh and en, desktop and mobile, on and off.

What the real runs showed: the climb works end to end (30 games, one hero: rungs `0,0,0,0,0,0,0,0,0,0,0,0,1,1,2,2,3,3,3,3,3,4,4,4,4,4,4,4,3,3`, five moves, all announced, the fall after two slump windows as designed). A second hero flickered `2,2,1,2,2` around a threshold in games 18-21: a fall and an immediate rise back. That is inside the rules (a fall needs two low windows, a rise needs one good one) but it reads as noise to a player; if it turns out to matter, a short cooldown after a fall is the fix, not a threshold change. Not changed: it is one observation.

Two things a screenshot found that no assertion had: the panel's window line says `Game Score/36 6.98` with no hint of what is needed for the next rung (jargon, and no sense of distance), and the English career screen carried three hard-coded Chinese marks in neighbouring panels (the rivalry challenge buttons `（15 pts）`, the rivals list `（VAN）`, and the signature feedback's closing `。`). The marks are fixed (a per-language parenthesis in `rivalryView.js`, the full stop in `agencyView.js`; `tests/englishPunctuation.test.js`, 3 tests, 2 mutants caught) and the QA now checks the WHOLE Reborn screen for full-width punctuation in English, not only its own panel. The jargon line is not changed: it is a copy decision, listed for the owner.

## Panel copy (2026-12-04, B195; owner approved, the status algorithm is untouched)

The panel used to say `Window: 10 judged games · Game Score/36 6.98`: a technical number with no meaning to a player and no sense of distance. It now answers four questions from the rules `assessStatus` really applies (`statusProgress` / `describeProgress` in `tacticalStatus.js`, pure):

1. How does the coach see me: the current rung and Build, and what the team does with me at this rung.
2. How far is the next rung: `Recent form 9.37 / 12.00, 2.63 short of the bar for the next rung`. The bar is the Build's own `up[rung]`; the form is `statusFacts().rate`.
3. What else does a climb need, each marked met / not yet: the form reaches the bar; at least `STATUS_MIN_GAMES` judged games in the window; and **the rung his CURRENT role allows** (`ROLE_STATUS_CAP`: a bench role tops out at 2, a rotation role at 3, a starter at 4). The third was invisible before: a benched player with great numbers could not climb and nothing said why.
4. What to do, and will I drop: one piece of advice from the FIRST unmet condition (role cap, then too few games, then the gap; never "meet the number and you climb"), and the line to hold (`down[rung-1]`, a fall needs `STATUS_SLUMP_LIMIT` consecutive assessments below it, with the count so far). A shooter under 30% from three is told that term counts at half.

The technical name of the number (Game Score/36, pts/36, ...) is only in the last small line. No threshold was changed, and no condition was invented: `tests/rebornTacticalStatus.test.js` runs a property over 400 generated logs showing that "every condition the panel lists is met" is exactly "`assessStatus` promotes" (and that the run covered all three reasons for not promoting). `statusFacts` returns one new field, `halved`, the fact the 30% rule already used.

What the first screenshots showed: the conditions were indistinguishable (now an unmet one is gold, bold and marked, the met ones recede; the marks are CSS so the words stay "Met" / "Not yet"); the same gap and the long metric name were said three times (the form line is now just the numbers); and two punctuation slips (nested full-width parentheses in the all-round detail line, a full-width colon in the English panel) that the tests, not the eyes, caught.

