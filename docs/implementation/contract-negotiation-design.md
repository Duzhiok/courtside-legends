# Contract negotiation — one-page design (exploration plan §3 step 5, #9 经纪人/合同谈判)

- **Status:** APPROVED WITH DECISIONS, 2026-12-02 (owner, P1). Q1–Q9 decided — see "Owner rulings — 2026-12-02" below. Implementation proceeds; no further per-item product confirmation needed. Rules + UI only; no salary system.
- **Depends on:** #10 team offers (design + S0 done 2026-12-02, `team-offers-design.md`) — negotiation is the haggling over an offer, and #10 explicitly deferred it here ("No negotiation in v1… is #9"). #10's accept/decline is the base the negotiation upgrades.

## 0. The gap (read from code, not assumed)

Today the contract is a verdict handed down, not a conversation — and there is no agent anywhere in the player career.

- **The contract is fully automatic.** `settleContract` (`js/reborn/contract.js:76`) decides by trust alone — re-sign ≥ 50, minimum 30–49, cut < 30 (`CONTRACT_TRUST`, `contract.js:40`). A cut hero goes to `freeAgency: { status: "tryout" }` (`contract.js:82`) and must earn his way back through a tryout; nobody offers him a chair, and nobody asks him what he wants. The status is only a label (`CONTRACT_LABEL`, `contract.js:26`).
- **There is nothing to negotiate over in money or years — because neither exists.** Player contracts carry no salary and no length; the ¤ economy (soft cap 2000 / hard cap 2300) belongs to My Team, and B115 ⑥ already flags a dollar salary / MLE / BAE system as a big change needing its own evaluation. A negotiation that invents a salary scale here would drag in the whole economy — that is #14 territory, not this slice.
- **What does exist to negotiate over is the trust ladder.** Roles are trust bands (`js/reborn/trust.js`: `TRUST_START` 25 camp; dnp <15, garbage 15–29, bench 30–49, rotation 50–74, starter ≥75; training +2/week, +4 when DNP; one game moves trust −5..+7). A move to a new team keeps half the standing above camp (`carriedTrust`, `js/reborn/teamchange.js:27` — a rotation hero at 50 arrives at 38, a starter at 80 at 53) and the role must be re-earned. So the negotiable things are all trust-shaped: where you start on the new ladder, and how safe your seat is.
- **Two precedents already settle the shape.** (a) C5a ask-the-coach (`js/reborn/ask.js`): talk first is free and shows what the answer would be; asking costs a cooldown; the verdict (grant / tryout / refuse / wait / top) comes from real facts (trust, last games vs tier expectation, trained weeks, the man ahead of him) — never from a dice roll, and "a grant is a chance, not a promotion: trust keeps or loses it". (b) ADR-011 §4 (coach career, PROPOSED): negotiate = counter-terms, at most two rounds (`NEGOTIATION_STEP = 1`, `NEGOTIATION_CAP = 2`, `js/career/careerRelationships.js`), each round re-checks eligibility, success upgrades the offer, failure closes it — and "谈判不新增掷骰：成功与否由资格检查决定，不是由随机数决定". #9 reuses both: the ask.js talk/ask rhythm and the ADR-011 two-round eligibility rule, pointed at the player career's trust ladder.

## 1. Shape: negotiate in the offseason, on the contract card, about trust

- **When.** In the offseason contract section only, v1 (Q1) — the same card area as #10 (`js/ui/reborn/rebornView.js:466–472`, the "settle contract" button and the contract + trade card section). Two moments: (a) re-signing with the current team, after `settleContract` and before rollover; (b) answering a #10 team offer — negotiate instead of accept / decline. No mid-season negotiation in v1 (same argument as #10: the season is a trust ladder, and a mid-season ask would need a new decision point inside `season.js`).
- **What you ask for — the two levers that exist.** (1) **Starting role on the ladder**: "start me at rotation (trust 50)" / "starter (75)" — i.e. a negotiated `carriedTrust` instead of the fixed 0.5 keep, or a floor on next season's starting trust when re-signing. (2) **Contract security**: a negotiated deal raises the cut line for next season (e.g. cut only below 20 instead of 30) or grants one protected season — the only "guarantee" the system can actually keep, since the cut rule is one threshold. Both are proposals — Q2 picks the set.
- **A negotiated role is a starting trust, not a promised role.** Exactly like the ask.js grant: the ladder still rules afterwards. A hero negotiated up to 50 who plays badly falls back to the bench; a negotiated starter who slumps loses the start. The card must say so, in the same words the ask card uses ("这是机会，不是升职"). No "guaranteed starter" line the trust ladder cannot keep — the same honesty rule as #10 §3.
- **No agent entity in v1.** The hero negotiates directly, through the card — the card does the agent's job (presents the ask, shows what the team would say). A persistent agent character (own trust, fees, relationships) is a later slice, not v1 (Q6). The item's name keeps "经纪人" as the function, not as a person to build now.
- **Not negotiable in v1.** Money, years (neither exists — #14), a no-trade clause (nothing in the game trades the hero away today; only the hero initiates moves), a promised starting spot beyond the starting-trust rule above, or anything that touches `sim.js`.

## 2. How the answer is decided: eligibility, not dice

- **Talk first, free.** Like ask.js: a "talk" line shows what the team would say if asked now — the facts behind it (their `interestOf` p for him, his season evidence from `seasonSummary`: trust, games, avgMin, avgPts) — and nothing happens. Asking is the step that spends something.
- **The check is the team's want plus his evidence, in steps.** Asking one tier up (bench → rotation, rotation → starter) is one step; two tiers is two steps; at most two rounds per offer, ADR-011 style (`NEGOTIATION_STEP = 1`, `NEGOTIATION_CAP = 2`). Each round re-checks eligibility: the team's `p` for him (`interestOf`, same facts #10 reads) against a threshold for the tier asked, plus his season evidence clearing that tier's expectation. No new dice anywhere — the only randomness in the room is the `p` the team already computed. Exact thresholds are S0-priced, Q3 decides them.
- **Asking costs the one-move offseason slot.** Negotiating, accepting an offer, and requesting a trade (C5c) are the same move: one per offseason (Q5). A failed round does not spend the slot by itself — the slot is spent when a deal is struck or the negotiation is abandoned — but the two-round cap still binds (Q4/Q5). This keeps negotiation from becoming a free re-roll machine while keeping a failed ask from bricking the offseason.
- **Failure keeps the base offer.** Proposed (Q4): a refused ask does not close the offer — the team still wants him at base terms, so he can still accept the base offer or walk away. This differs from ADR-011 (failure closes the offer); the player-career reason is that the base offer is itself the team's `p` clearing the floor, and withdrawing it for asking would punish the exact heroes the card is for. If the owner prefers the ADR-011 rule, that is one Q4 answer away.

## 3. What the negotiation must NOT promise

- **No money, no years.** Until #14 / a salary system exists, the card must not show ¤ or a length — the same line #10 drew.
- **No role beyond the starting trust.** See §1: a negotiated 50 is a trust number, and the ladder can take it back.
- **No new save fields beyond one record.** `player.negotiation = { year, to, ask, rounds, outcome }` on a struck deal (mirrors `player.tradeRequest`); the talk/ask facts are derived each offseason from rosters + trust + the season log and are not stored. Old saves: no field = no negotiation shown, nothing retro-granted.
- **No change to `contractDecision`, `interestOf`, `teamFacts`, or the trust ladder.** Negotiation reads them; it does not retune them. The fixed 0.5 `carriedTrust` keep stays the default — a negotiated deal overrides it for that one move only.

## 4. What this design does NOT do

- No mid-season negotiation (Q1 may add it later; it needs a decision point in `season.js`).
- No salary / years / agent character / endorsement money (#14, B115 ⑥).
- No no-trade clause (nothing trades the hero away today).
- No change to the trust ladder, the contract thresholds (50 / 30), or the C5a ask.
- No experiment switch decision here: per exploration plan §6, gameplay slices ship behind `?exp=` until measured — the switch name (`?exp=negotiate`) is Q8.

## 5. Owner questions (decide before implementation)

- **Q1.** Offseason-only in v1 (§1) — approve? Or should a strong season also open a mid-season renegotiation (needs a `season.js` decision point)?
- **Q2.** The two levers — starting role (negotiated `carriedTrust` / starting-trust floor) and contract security (raised cut line / one protected season) — approve the set? Or role only, security only?
- **Q3.** Eligibility rule (§2: team's `p` + season evidence, one tier = one step, max two rounds) — approve the shape? (S0 prices the thresholds: §7. The numbers are the main tuning knob.)
- **Q4.** Failure keeps the base offer (§2) — approve? Or ADR-011's rule (failure closes the offer)?
- **Q5.** One move per offseason: negotiate / accept-offer / request-trade share the slot (§2) — approve? Or does negotiation get its own slot?
- **Q6.** No agent entity in v1, the card does the agent's job (§1) — approve? Or does v1 need a named agent with its own state?
- **Q7.** Money and years explicitly out of v1 (§3) — confirm, as #14 / B115 ⑥ territory?
- **Q8.** Ship behind `?exp=negotiate` until measured, or straight to main?
- **Q9.** Negotiated role = starting trust only, the ladder still rules (§1, "chance not promotion") — approve the wording? Or should a negotiated deal pin the role for a minimum number of games?

## 6. Slices (for later runs, in order)

- **S0 — measure first (no production code).** New `scripts/measure/contract-negotiation-s0.mjs`: play full real seasons (`playGame`, real GameSim — the `milestones-s0.mjs` harness) at trust 25 (camp/fringe) and trust 80 (starter), and read: (a) the end-of-season contract outcome split (`contractDecision`: resign / minimum / cut) — how often there is anything to negotiate about at all; (b) the trust trajectory — games from camp (25) to first reaching rotation (50) and starter (75) — what a negotiated starting role is worth, in games; (c) `carriedTrust` for the end-of-season trust values — what a mover actually arrives with, and the role that maps to. If almost every season ends in re-sign, negotiation only matters at the margins; if the climb from camp to rotation is 5 games, a role promise is nearly worthless — either way the numbers decide, not the intuition. Log to the goal `hidden_files/`.
- **S1 — rules module.** New `js/reborn/negotiation.js`: `negotiationFacts(reborn, { players, year, card, to })` (team `p` + season evidence + tier asked, reusing `teamFacts`/`interestOf`/`seasonSummary`), `assessNegotiation(facts)` (ADR-011 two-round step rule, pure, no dice), `applyNegotiation` (records `player.negotiation`, upgrades the `transfer`'s carried trust / cut-line protection). Mirrors `ask.js`'s shape (facts → assess → apply; talk reads, ask applies).
- **S2 — UI card.** New `js/ui/reborn/negotiationView.js` (`negotiationHtml` / `negotiationClick`, mirroring `askView.js`'s talk/ask rhythm and `tradeView.js`'s fact lines); mount in the `reborn-contract` section beside the offers card (`rebornView.js:472`); `L()` copy, zh + en.
- **S3 — tests + QA.** Unit: one tier = one step, two-round cap binds, failure keeps the base offer (per Q4), slot-sharing with trade request / offer accept, old saves without the field show nothing, negotiated starting trust is exactly the ladder's tier floor (50 / 75) and nothing else. Mutation check per repo practice. Browser QA on desktop + phone (real offseason flow: negotiate → accept → next season starts at the negotiated trust; decline → base terms; failed ask → base offer still there). Full suite for the shared `contract.js` / `teamchange.js` touch (none expected in v1 — new files only — but the mount point is shared UI).

## 7. S0 results (measured 2026-12-02, Lychee; `scripts/measure/contract-negotiation-s0.mjs`)

6 full real seasons (3 seeds × trust 25 / 80, 82 games each, real `playGame` + real `contractDecision` / `carriedTrust` / `roleForTrust`); checksum 8713, two runs identical. **The headline finding is convergence: where a hero starts on the ladder barely matters by season's end — what he does on court does.**

- **Contract outcomes are identical at both starts.** Per seed, end trust differs by at most 1 point (cn-s1: 14 vs 13; cn-s2: 45 vs 46; cn-s3: 74 vs 74), and the outcome split is the same both ways: resign 1/3, minimum 1/3, cut 1/3. End-trust mean 44.3 at both starts. The season's play washes the starting point out almost entirely within 82 games — a starter who plays badly (cn-s1, 80 → 13) is cut, a camp hero who plays well (cn-s3, 25 → 74) re-signs.
- **The climb is hero-dependent, not start-dependent.** From camp (25): rotation (50) reached in 1/3 seasons (cn-s3, game #6), starter (75) in 1/3 (cn-s3, game #68); the other two heroes never reached 50 in 82 games. The same hero climbs fast; a weak hero never climbs — so a negotiated starting role buys *minutes during the climb* (rotation 18 min vs garbage 4), not a different destination.
- **What a mover arrives with.** `carriedTrust` on the measured end trusts: 14 → 25 (garbage), 45 → 35 (bench), 74 → 50 (rotation); mean ≈ 37, never a starter. In ladder terms the fixed 0.5 keep costs a rotation hero 12 trust (50 → 38, bench) and a starter 27 (80 → 53, rotation). A negotiated keep (e.g. 0.75) would move those to 44 and 62 — still bench / rotation, one tier up at most.
- **Q3 implication (owner's call, not decided here):** the role lever is weaker than it looks — a negotiated starting trust changes the season's *path* (minutes, chances to prove it) but the end-of-season contract is decided by play either way, so its price must be quoted in minutes/games, not in outcomes. The security lever is where the real value is: 1 in 3 measured seasons ends in a cut *regardless of start*, so a negotiated cut-line / protected season is the term that changes an outcome, not a starting-trust bump. If Q2 keeps both levers, the eligibility thresholds should be set accordingly: role asks priced cheap (they buy minutes), security asks priced dear (they buy an outcome). Do not price a role promise as if it bought a re-sign — the log says it does not.
- **Limitation (as with #10/#13 S0):** 6 seasons, 3 heroes. The convergence is exact (≤1 trust point per seed), so the direction is solid, but the 1/3 outcome split is a small-sample shape, not a rate — a bigger seed batch would be needed to quote cut/minimum/resign rates. The climb numbers are likewise one fast hero's story; a slow hero's re-climb after a move has no measured number yet.

## Owner rulings — 2026-12-02

Owner (Zhi Du) approved all seven Reborn designs in one message, 2026-12-02 21:37 CST. This doc: **APPROVED, P1**. Implementation proceeds without further per-item product confirmation. Shared principles: different Builds and career stages get different basketball experiences, not more buttons/panels/numbers; automated tests prove correctness, real play proves value; do not re-run S0 or block a playable slice on a bigger sample; every new slice ships behind its `?exp=` switch with the default path compatible.

### Q1–Q9 decisions

| Q | Decision |
|---|---|
| Q1 Negotiation timing | Offseason. |
| Q2 Negotiable terms | Starting role + contract security only. |
| Q3 Eligibility | Real interest + season evidence; at most 2 rounds per offer; no new dice. |
| Q4 Failed negotiation | Keeps the original offer. |
| Q5 Slot | Only one contract signed / one transfer completed in the end. |
| Q6 Agent entity | No agent entity in v1. |
| Q7 Salary / years | Out of v1. |
| Q8 Experiment switch | `?exp=negotiate`. |
| Q9 Role guarantee | Starting trust only — never locks the permanent role. |

### The slot rule, clarified (owner)

Trying to negotiate must **not** consume the offseason transfer opportunity. The player may compare offers and negotiate a limited number of times, then make the final decision — only the signing consumes the one-transfer slot.

### What the terms are worth (owner, from S0)

S0 showed end-of-season trust converges to within 0–1 points regardless of starting trust — a negotiated starting role buys minutes and chances to prove it (rotation 18 min vs garbage 4), not a different destination. Security is the term with real value: 1 in 3 measured seasons ends in a cut regardless of start. Security blocks the next cut but cannot force the coach to play the hero and cannot renew forever.
