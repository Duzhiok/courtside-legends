# Team offers — one-page design (exploration plan §3 step 5, #10 球队报价)

- **Status:** APPROVED WITH MODIFICATIONS, 2026-12-02 (owner, P1). Q1–Q9 decided — see "Owner rulings — 2026-12-02" below. Implementation proceeds; no further per-item product confirmation needed. Rules + UI only; no new currency.

## 0. The gap (read from code, not assumed)

Today the player can only go looking for a team; no team ever comes looking for him.

- **Outbound only.** C5c (`js/reborn/teamchange.js`, `js/ui/reborn/tradeView.js`) is "seek a trade": the hero picks a motive (minutes / fit / contender), sees three teams read from next season's real rosters, asks one, and the team answers on a seeded roll. One request per offseason (`tradeBlocker`, `teamchange.js:91`).
- **Season-end contract is automatic.** `settleContract` (`js/reborn/contract.js:76`) decides by trust alone — resign ≥ 50, minimum 30–49, cut < 30 (`CONTRACT_TRUST`, `contract.js:40`). A cut hero goes to `freeAgency: { status: "tryout" }` (`contract.js:82`) and must earn his way back through a tryout (C4a); nobody offers him a chair.
- **The coach career already has inbound offers.** B6 poaching (`js/ui/timeTravel/offers.js:97`, `poachCardHtml` — a static team card with its own accept/decline buttons) and the job board (`jobBoardHtml` — three archetype slots, locked slots explain the reputation gate). The player career has no equivalent: the asymmetry is the gap, not a missing system — the facts, the card pattern and the move already exist.
- **What exists to reuse is almost everything.** `teamFacts` (`teamchange.js:39`) reads a team's real next-season rows into rival / crowd / line / supply / weakest / strength; `interestOf` (`teamchange.js:58`) turns hero OVR against the team's weakest rotation man into a probability (`p = 0.5 + (ovr − weakest)/40`, clamped 0.15–0.90, +0.25 if he was cut); `requestTrade` / `applyTransfer` (`teamchange.js:98/117`) already move a hero at rollover with trust carried at 50% above camp (`carriedTrust`, `teamchange.js:27`) and a fresh camp contract. The mount point is the offseason contract section (`js/ui/reborn/rebornView.js:472`), which already renders contract + development + trade card + rollover button.

## 1. Shape: offers arrive in the offseason, beside the trade card

- **When.** In the offseason contract section only (v1 — Q1). The hero sees his contract outcome, then a "teams that want you" card, then the trade card, then "start next season". No mid-season poach in v1 (the coach B6 precedent exists, but the player's season is a trust ladder — a mid-season offer would need a new decision point inside `season.js`).
- **Who offers.** Every team except his own is scored with the existing `teamFacts` + `interestOf` for next season's rosters; a team offers when its `p` clears a floor (proposed: `p ≥ 0.40`, the same boundary `interestLabel` already calls "fair", `teamchange.js:62`). Rank by `p`, show at most 3 (same `CANDIDATES` as C5c). No new ranking formula in v1 — the only new code is the scan + floor.
- **What an offer is.** The same facts the trade card already shows, from the team's side: which man is in his way (`facts.rival`), how crowded his position line is (`facts.crowd` / `facts.line`), how much they lack his kind (`facts.supply` vs his skill), how strong their best eight are (`facts.strength`), and the honest chance label (good / fair / slim). Reuse `tradeView.js`'s `factLine` wording; do not write a second copy.
- **No salary, no years.** Player contracts today carry no money or length — only a status label (`contract.js:26`). An offer promises a team and a fresh camp contract, not ¤ or years; inventing a salary scale here would drag in the whole economy. If the owner wants money in offers, that is #9/#14 territory, not this slice.

## 2. Accept / decline: one move, same honesty as C5c

- **Accept is the team's decision, not a second roll.** The offer exists because the team's `p` already cleared the floor — so accepting moves him, no extra dice (proposal — Q4). The move reuses `applyTransfer` exactly: `player.transfer = { year, from, to, motive: "offer" }`, rollover moves him, trust carries at 50% above camp, contract resets to camp, role must be re-earned. Timeline records an `offer_accepted` event (same shape as C5c's `trade` event, `teamchange.js:109`).
- **Decline costs nothing.** Declined offers vanish at rollover; declining one does not block declining/accepting another, and does not count as the season's trade request.
- **One move per offseason.** Accepting an offer and requesting a trade are the same move: if he already asked a team (C5c, `tradeBlocker` = "used"), the offer card shows as read-only ("you already asked X this offseason"); if he accepts an offer, the trade card locks the same way. A hero cannot hold a transfer in both directions (Q5).
- **Cut heroes get offers too.** A cut hero (`freeAgency.status === "tryout"`) already gets the +0.25 free-agent bonus inside `interestOf`; the same scan runs for him, so an offer can be his way back instead of the tryout. The tryout stays as the fallback when nobody offers (Q6).

## 3. What the offer must NOT promise

- **No role promise.** C5c is explicit that a new team does not promise a start, and the same holds here: the card shows the facts (who is in his way, how crowded the line is) and lets the hero judge. A "guaranteed starter" line would be a lie the trust ladder cannot keep — role is still earned by trust after the move.
- **No negotiation in v1.** Haggling over the offer (years, role, money) is #9 谈判, which depends on #10 existing first. v1 is accept / decline only.
- **No new save fields beyond one record.** `player.teamOffer = { year, to, p }` on accept (mirrors `player.tradeRequest`); offers themselves are derived each offseason from rosters + OVR and are not stored. Old saves: no field = no offer shown, nothing retro-granted.

## 4. What this design does NOT do

- No mid-season poach (Q1 may add it later; it needs a decision point in `season.js`, not just a card).
- No salary / years / agent / negotiation (#9, #14).
- No trade market, picks, three-way deals, or season-in-progress moves (C5c's exclusions stand).
- No change to `interestOf`, `teamFacts`, `contractDecision`, or the trust ladder. The offer scan reads them; it does not retune them.
- No experiment switch decision here: per exploration plan §6, gameplay slices ship behind `?exp=` until measured — the switch name (`?exp=offers`) is Q8.

## 5. Owner questions (decide before implementation)

- **Q1.** Offseason-only in v1 (§1) — approve? Or should a strong season also draw a mid-season poach offer (B6-style)?
- **Q2.** Offer floor `p ≥ 0.40` ("fair") and at most 3 offers — approve? (S0 measures how often this fires; the floor is the main tuning knob.)
- **Q3.** Rank offers by `p` (how much they want him) — approve? Or by motive like C5c (minutes / fit / contender, hero picks the lens)?
- **Q4.** Accept = the team's decision, no second roll (§2) — approve? Or should accepting still roll against `p` (so an offer can be withdrawn)?
- **Q5.** One move per offseason: accept-offer and request-trade share the slot (§2) — approve?
- **Q6.** Cut heroes: offers as a way back alongside the tryout (§2) — approve? Or should offers be for re-signed/minimum heroes only?
- **Q7.** No role promise, facts only (§3) — approve? Or should an offer name a target role (e.g. "rotation") that the trust ladder then has to honour?
- **Q8.** Ship behind `?exp=offers` until measured, or straight to main?
- **Q9.** Declined offers: vanish, or stay visible as "they wanted you" history on the timeline? (Timeline already records the accepted one; declined ones are currently unrecorded.)

## 6. Slices (for later runs, in order)

- **S0 — measure first (no production code).** New `scripts/measure/team-offers-s0.mjs`: for a spread of real heroes (rookie / rotation / starter, plus cut heroes), count how many teams clear `p ≥ 0.40` / `≥ 0.65` per offseason and the top-`p` distribution. If offers almost never fire for the heroes who need them (or fire for everyone), the floor in Q2 is wrong — retune the floor, not the formula. Log to the goal `hidden_files/`.
- **S1 — rules module.** New `js/reborn/teamOffers.js`: `offerCandidates(reborn, { players, year, card })` (scan + floor + rank, reusing `teamFacts`/`interestOf`), `acceptOffer` (records `player.teamOffer` + `player.transfer`, timeline event; reuses `applyTransfer`'s shape), `offerBlocker` (shares the one-move slot with `tradeBlocker`). Pure functions + seeded nothing (no roll in v1 — Q4).
- **S2 — UI card.** New `js/ui/reborn/offersView.js` (`offersHtml` / `offersClick`, mirroring `tradeView.js`'s shape and reusing its `factLine` wording); mount beside `tradeHtml` in the `reborn-contract` section (`rebornView.js:472`); `L()` copy, zh + en.
- **S3 — tests + QA.** Unit: scan respects the floor and the 3-cap, excludes his own team, cut heroes get the bonus path, accept/decline slot-sharing with the trade request, old saves without the field show nothing. Mutation check per repo practice. Browser QA on desktop + phone (real offseason flow, accept → next season on the new team with carried trust, decline → nothing changes). Full suite for the shared `teamchange.js` touch (none expected in v1 — new files only — but the mount point is shared UI).

## 7. S0 results (measured 2026-12-02, Lychee; `scripts/measure/team-offers-s0.mjs`, 48 heroes)

48 fresh random-destiny heroes (true `createRebornState` + `buildPlayerCard` path, OVR 40–70), season 1997 → 1998 rosters, real `teamFacts`/`interestOf`, 28 other teams each; checksum 83158, two runs identical. **The proposed floor p ≥ 0.40 does not discriminate — it fires for everyone.**

- Floor 0.40, re-signed/minimum: **mean 24.9 of 28 teams**, median 27.5; **0% of heroes with zero offers, 100% with a full 3-card** — even fringe heroes (<55 OVR, n=35) average 23.8 teams. Cut heroes (+0.25): 28.0/28 for everyone.
- Floor 0.65, re-signed: mean 10.6, median 0, 56% zero offers — but bimodal, not graded: fringe heroes 77% zero (mean 4.1 teams), rotation/starter heroes 28.0/28. Cut heroes at 0.65 behave like re-signed at 0.40 (mean 24.9).
- OVR sweep (same heroes/teams, only OVR moves): OVR 50 already clears 0.40 on 28.0/28 teams; OVR 60 clears 0.65 on 28.0/28. Top-p hits the 0.90 clamp from OVR ~55 up.
- Mechanism: the weakest rotation man is OVR 40–49 (median 42) on every team, so `p = 0.5 + (ovr − weakest)/40` sits at ~0.45+ even for an OVR-40 hero. Across all 1,344 (hero, team) pairs: 147 below 0.40, 689 in 0.40–0.64, 508 at ≥0.65. No team lacked usable facts (0/28).
- **Q2 implication (owner's call, not decided here):** the floor alone cannot produce "sometimes a couple of offers" — 0.40 means the card always shows (top 3 by p are still the keenest teams, so that is a live option), 0.65 means fringe heroes almost never see one. Retune candidates for Q2: a higher floor (~0.70+) with fringe heroes rarely seeing offers; anchoring on something with more spread than `weakest` (rival OVR / strength gap); or keeping 0.40 as eligibility and letting the top-3-by-p ranking do the work. Do not retune the formula itself — the scan is the C5c formula, and the S0 question was the floor.

## Owner rulings — 2026-12-02

Owner (Zhi Du) approved all seven Reborn designs in one message, 2026-12-02 21:37 CST. This doc: **APPROVED WITH MODIFICATIONS, P1**. Implementation proceeds without further per-item product confirmation. Shared principles: different Builds and career stages get different basketball experiences, not more buttons/panels/numbers; automated tests prove correctness, real play proves value; do not re-run S0 or block a playable slice on a bigger sample; every new slice ships behind its `?exp=` switch with the default path compatible.

### Q1–Q9 decisions

| Q | Decision |
|---|---|
| Q1 Offer timing | Offseason only in v1. |
| Q2 Offer floor | **`p ≥ 0.40` REJECTED as the sole gate.** Zero offers allowed; at most 3 offers. |
| Q3 Ranking | By real team need + player performance + fit. |
| Q4 Second roll on accept | No second roll — a formal offer must be valid when accepted. |
| Q5 Transfer slot | One completed transfer per offseason. |
| Q6 Cut players | Cut players can get offers; the tryout stays as well. |
| Q7 Role promise | Facts + expectations only; no starting-role guarantee. |
| Q8 Experiment switch | `?exp=offers`. |
| Q9 Declined offers | Kept as meaningful career history. |

### The gate is not just the threshold (owner)

S0 showed `p ≥ 0.40` gives every one of 48 sample heroes a full 3-card — even fringe heroes average 23.8 qualifying teams. The problem is not only the number: a team being willing to host a tryout is not the same as a team being willing to actively recruit you. A just-cut player averaging 2 points a game must not draw all 28 teams at once.

Qualification must combine the existing `interestOf` with an **active-recruitment condition** plus season performance, team need, and fit. Do **not** change the C5c trade-request odds — offers are a separate channel.
