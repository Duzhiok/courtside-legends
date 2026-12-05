# Pending decisions, as questions (2026-12-05)

Written after the owner's 2026-12-05 backlog ruling asked for "a short decision list, not just IDs". Read from the repo, not from the earlier summary: **several items that looked pending are not.** Each open item has: original design, what exists now, options, scope, recommendation. Recommendations marked *(mine)* are the writer's, not in a source document.

## Already decided, status was stale (no owner input needed)
| Item | What the sources say |
|---|---|
| ADR-007 Q1, Q2, Q4 | Approved 2026-11-06 (ADR-007 §8): Reborn in both universes, once per person; cooldown = "after the old instance leaves the league", `cooldown` default 0; four-point line = configurable starting assumption. **B42 "waiting for Q1–Q3" and B44 "waiting for Q4" are out of date: only Q3 is open for B42; B44 is not blocked by a question.** |
| B116 bottom five-key nav | Shipped (five keys, the four ADR-008 tab ids unchanged, `bottomNav` + `setupTabbarWiring` + `homeTabs` tests 19/19). Not "superseded": implemented. |
| B200 skill descriptions | Two slices shipped (e43f20b1, f28871cc); the row's "unclaimed" cell is stale. |
| B203 cross-game fatigue | The proposal's first slice (My Team season) shipped as B206 (`js/engine/workload.js`, 9 tests). See "B203 remainder" below for what is still open. |
| Coach control model, double-team cost, B183 phase 2, B174 audit | Ruled 2026-12-05 (owner); not questions any more. |

## Open 1 — ADR-007 Q3: how many headline legends per draft class (B42)
- **Original design**: each class may include a few curated international legends / pioneers instead of invented prospects (ADR-007 §2-3).
- **Now**: nothing is implemented (B42 PROPOSED). The static capacity simulation (ADR-007 §10) was run for 2 and for 4 per class and both were enough; an end-to-end re-run on the real draft pipeline is an acceptance gate (§9.1), not done.
- **Options**: 2 / 3 / 4 per class, or configurable.
- **Scope**: B42 (which unblocks), B43 (how many curated people are needed: more per class = faster pool use).
- **Recommendation** *(mine)*: make it configurable with default **3** and a hard cap of 4; both ends are already simulated, and a small number keeps "a headline legend" special. Not a gate for starting B42's pool-exhaustion simulation.

## Open 2 — ADR-007 Q6: crossover celebrities and rights (B43)
- **Original design**: the historical universe never allows crossover names; the fantasy universe may.
- **Now**: approved only that split. The pre-launch rights condition was not stated; the working assumption is "check each person's rights before public launch, always a procedural avatar".
- **Options**: (a) per-person rights check before public launch + procedural avatars (current assumption); (b) allow in the fantasy universe with no precondition; (c) do not ship crossover names.
- **Scope**: B43 `rightsStatus` field and its data; launch checklist. Not a gate for engineering.
- **Recommendation**: (a). It is the existing assumption and costs nothing to build now.

## B203 remainder — what B206 did not settle
B203's four owner questions, and where they stand:
| Question | Now | Recommendation |
|---|---|---|
| Do league-style modes get injuries? | My Team season: yes (B206). Hosted league: no. | Hosted league stays **off** *(mine)*: it settles offline at up to 20 games/day, and an injury the player never saw is a punishment without a decision. |
| Absence length distribution | Implemented in `workload.js` (seeded, long tail). | Accept as shipped; re-tune only from a season measurement. |
| Can the Reborn hero be rolled injured? | No: Reborn replays real availability (`availability.js`). | Keep replay-only (the B203 row's own recommendation). |
| Gold Challenge / tournaments: single game or a calendar? | Single game. | Keep single game *(mine)*: they have no schedule days to recover over. |

## Not questions (for the record)
- B207 / E2: owner approved the premium market (star / legend players, famous / legend coaches, premium / legend skills, guaranteed). Price calibration waits for slices 3-5 verification; the mechanism does not.
- B182 / B188 / B189 / B190 coach personality: owner ruled the control model (per-domain manual vs autopilot; full personality for fast sim, CPU vs CPU, full autopilot) and the double-team rule (it must have a real cost).
