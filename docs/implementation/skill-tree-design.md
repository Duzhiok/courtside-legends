# Skill tree + Build — one-page design (exploration plan §3 step 3, #2 + #5)

- **Status:** APPROVED WITH DECISIONS, 2026-12-02 (owner, P0). Q1–Q7 decided — see "Owner rulings — 2026-12-02" below. Implementation proceeds; no further per-item product confirmation needed. Data + UI; T3 wires to each skill's real execution interface (no forced offensive finisher).
- **Scope:** Player Reborn careers only. Not Coach / GM, not My Team cards (their study path, M3b, is separate and untouched).
- **Follows:** PLAYER-SKILLS.md M1–M3b shipped; the plan's step 3 comes after step 2 (#1 active skills 2.0, AS2/AS3/AS5/AS7 done). M4 (star-exclusive moves, mentorship) and M5 (combos, AI counters, animations) stay PROPOSED.

## 0. The gap (measured 2026-12-02, not assumed)

| Fact | Source |
|---|---|
| 43 signature moves in `SKILL_PACKS` (`signature: true`); 99 skills total | `js/data/skills.js`, counted by node |
| 2 are exclusive, never earnable: `god_mode`, `high_tower` | `exclusive: true`; M4 star-exclusive territory, out of this tree |
| 5 earnable today: `dream_shake` / `fadeaway` / `stepback` (zone evidence, `ZONE_MOVES`) + `board_man` / `screen_master` (epiphany) | `js/career/player/signatureAwakening.js` |
| **34 non-exclusive signatures have no earn path at all** | 41 in scope − 5 earnable − 2 passive traits (§1) |
| Proficiency (M2) levels a move up; it unlocks nothing. Loadout (M1c) holds 3. No "Build" identity exists — only `tryoutType`'s 4 axes （得分/组织/防守/内线） | `js/reborn/proficiency.js`, `js/reborn/loadout.js` (`LOADOUT_SLOTS = 3`), `js/reborn/tryoutRules.js` |
| Fragments are the only Reborn currency: earn ≤ 2/game, only from real-game evidence (standout line vs role expectation, rivalry win), once per gameId; spend today: intensive 3, specialize 2, legacy jersey 10 | `js/reborn/fragments.js` (`MAX_PER_GAME = 2`) |

## 1. Shape: 6 branches, 3 tiers, linear chains

A node's branch is **the family its engine effect already belongs to** — no new taxonomy invented. Measured split of the 43 signatures (`proc` / `makeBoost` / `openBoost` / `zone` / `blockBoost` / `stealBoost`, read 2026-12-02):

| Branch | Moves | Rule |
|---|---|---|
| 禁区 Paint (`zone: paint`) | 14 | post / paint scoring |
| 中距离 Mid (`zone: mid`) | 10 | mid-range scoring |
| 外线 Three (`zone: three`) | 5 | `logo_range`, `stepback`, `dame_time`, `splash_spot`, `big_shot` |
| 组织 Playmaking (pass / organize passives) | 4 | `blind_pass`, `clean_dime`, `pnr_master`, `screen_master` — used through the AS5 organize seam, not the shot seam |
| 防守 Defense (`blockBoost` / `stealBoost`) | 4 | `not_in_my_house`, `chase_down_block`, `glove`, `death_wrap` |
| 篮板 Rebound | 2 | `board_man`, `rebound_maniac` |
| **Out of v1** | 2 | `iron_lungs`, `positionless` — passive traits read by `playerMinutes`, not moves you fire; they stay on their current paths. `god_mode` / `high_tower` stay exclusive (M4). |

- Each branch is a set of **linear chains, 3 tiers**: T1 → T2 → T3. A node has exactly one prerequisite: the previous node in its chain. No cross-branch prerequisites in v1 — a tree, not a graph.
- Example chains (examples only; the full 39-move assignment is S1's deliverable): 禁区 `rim_rush` → `dream_shake` → `poster_slam`; 外线 `splash_spot` → `stepback` → `logo_range`; 防守 `glove` → `death_wrap` → `chase_down_block`.
- Data: one table, e.g. `js/data/skillTree.js` — `{ id, branch, tier, chain, requires }` for the 39 moves. S1 tests: every non-exclusive, non-passive signature assigned exactly once; chains linear; no cycles; exclusive + passive traits excluded.

## 2. Node rules: what it costs, what it needs

- **Cost is fragments only.** No new currency, no gold, no skill books (PLAYER-SKILLS §4.6; fragments decision 4: account gold must never buy Reborn power). Shape, anchored to the existing spend scale (specialize 2 / intensive 3 / legacy 10): **T1 = 2, T2 = 4, T3 = 8 fragments — owner ruling Q2 (2026-12-02), superseding the provisional 2 / 5 / 10.** S0's pace check: at the median earn rate (~6.5/season) a T1 node is ~0.3 seasons, so an ordinary player owns a few basic skills by the end of season 1 and forms a specialty in seasons 2–3.
- **Ability gate (owner ruling):** buying is not unconditional — the player must meet the ability the skill needs (a center with 35 three-point ability cannot buy deep threes). Gates sit in `canUnlock` alongside the prerequisite and the fragment cost, and match the awakening gates where one already exists for the same skill, so the two paths never disagree. A node the player cannot retain at his age / athleticism (`canRetainSkill`) is likewise not sold — buying must guarantee the skill lands on the card.
- **Prerequisite:** own the previous node in the chain — owned by *any* path (§3), not only by tree unlock. Owning a move by awakening evidence satisfies the prerequisite for the next node.
- **Unlock is idempotent and recorded** with provenance (`tree` / `evidence` / `mentor`), on the Reborn save (fragments live there; the tree lives there too — Q6). Old saves: no tree state = nothing owned beyond awakening; nothing retro-granted.
- **What unlocking gives — and the budget guard:** the move joins the owned collection (M1c) at **proficiency Lv1** (M2 — weaker than today's random proc, per PLAYER-SKILLS §4.2; levels earn it back to today's numbers at Lv5). It may be equipped in one of the 3 loadout slots; an equipped move's random proc is off (§4.1). **Unlocking more moves does not raise uses per game**: the 3 slots and the per-game charge cap from M1b/AS2 stay exactly as they are. The tree changes *which* moves you own, never how many you can fire.

## 3. Earn paths for the 34: three ways in, one ledger

1. **Tree unlock** — prerequisite owned + fragments paid (§2). The default path.
2. **Awakening evidence** — the existing M1a path (real-game evidence, e.g. zone makes). Earning a move this way **skips its fragment cost** and satisfies the prerequisite for the next node (proposal — Q3). Evidence is harder than fragments; it should not also cost fragments.
3. **Mentorship** — #7 / M4: a legend teaching you unlocks one node, cost waived. **Seam only in v1** (a node may list `mentor` as an alternate unlock path); implementation waits for M4. No mentor data is designed here.

## 4. Build (#5): a derived label, not a pick

- **Build = the branch with the most unlocked nodes** on this career. Tie → the branch holding the most equipped loadout moves; still tied → the `tryoutType` axis. Shown as a name on the identity card, e.g. 禁区-heavy → 禁区巨兽， 中距离-heavy → 中距离杀手， 外线-heavy → 外线炮台， 组织-heavy → 球场大脑， 防守-heavy → 防守大闸， 篮板-heavy → 篮板机器. (Names must not collide with skill names, e.g. `mid_maestro` 中投大师 is a skill, not a Build.)
- **v1: label only — it gates nothing.** No branch lock, no T3 gate (proposal — Q5). A creation-time Build pick (lock yourself to branches up front) is a separate, irreversible choice and is NOT in this design.
- Build is re-derived whenever the tree changes; it is never stored as a separate pick, so it can never go stale.

## 5. High-tier nodes and #1

- **T3 nodes hook to each skill's REAL execution interface** (owner ruling) — never forced into an offensive finisher. Offense T3s fire through the M1b active use when equipped (random proc otherwise); playmaking T3s through the AS5 organize interface (`pnr_master` is already that interface); defense / rebound T3s through the engine's own block / steal / rebound proc. A T3 with no real interface yet stays locked with a clear reason instead of being forced anywhere.
- Playmaking-branch nodes never go through the shot seam at any tier; their use is the AS5 organize interface (`pnr_master` is already that interface).
- The #1 finisher seam (§5 of the original draft) is a later wiring step (S4): until it lands, a T3 node is unlockable and fires through its real interface above.

## 6. What this design does NOT do

- No new currency, no shop, no skill books, no gold ↔ fragments conversion.
- No engine change: no `sim.js`, no new proc numbers, no change to the 43 moves' effects. The tree is data (`skillTree.js`) + pure unlock rules (`js/reborn/skillTree.js`) + UI.
- No HUD (Reborn has no live court; decision prompts only, per §4.7).
- No duo / aura nodes (M5), no mentorship implementation (seam only, §3.3), no changes to My Team study (M3b), no changes to the awakening evidence rules themselves.
- No "Takeover" naming inside Reborn (§4.8).

## 7. Owner questions (decide before implementation)

- **Q1.** The 6-branch taxonomy by zone/effect, with `iron_lungs` / `positionless` out of v1 — approve?
- **Q2.** Tier cost scale (T1 2 / T2 5 / T3 10, provisional) and the target pace — one chain per season? one branch per career? S0 measures the earn rate; the owner picks the pace.
- **Q3.** Evidence-skips-cost (§3.2) — approve?
- **Q4.** T3 nodes fire via the #1 finisher seam (§5) — approve? (If not, T3 is proc-only and the seam dependency drops.)
- **Q5.** Build derived-only, gates nothing in v1 (§4) — approve? Or should Build gate T3 (T3 needs Build in that branch)?
- **Q6.** Tree state lives on the Reborn save, per career — approve? (Per-account is rejected by the fragments decision: gold must not buy Reborn power.)
- **Q7.** Mentorship as an unlock path, seam in v1 / implementation with M4 (§3.3) — approve the seam?

## 8. Slices (for later runs, in order)

- **S0 — measure first:** fragment earn rate over fixed-seed seasons (standout frequency, fragments/season distribution). Sets the tier numbers; no implementation before it.
  - **Measured 2026-12-02 (Lychee, `scripts/measure/skill-tree-s0-fragments.mjs`, 16 heroes × 82 games × 3 policies, fixed seeds `s0-0..15`, no in-game decisions, no skills, no spending; reads `report.fragments` from the real `playGame` credit path; ledger balance cross-checked against summed per-game earnings, no mismatch; passive policy rerun reproduces every number exactly):**
  - Fragments/season — passive mean 10.4 / median 6.5 (min 0, max 34); trains 9.3 / 7.0 (0–31); diligent 8.4 / 5.5 (0–30). Policy gaps are smaller than the hero-to-hero spread (0–34) — do not read a policy ranking into them.
  - Standout games/season: 10.1 / 9.1 / 8.1; standout frequency among played games: 14.7% / 12.4% / 10.9%. Rivalry-win games: 0.2–0.3/season (rivalries barely form in a rookie season); 2-fragment games: 0.1/season — the second fragment is almost never the earner.
  - **Role is the earner, not minutes:** final-role splits (passive) — starter 26.3, rotation 18.0, garbage 6.4, DNP 3.2 fragments/season. The standout bar rises with the role (starter needs Game Score ≥ 13, rotation ≥ 10, bench ≥ 7, garbage ≥ 5), so climbing the ladder does not scale the earn rate — diligent heroes play more (74.8 vs 68.7 games) but earn fewer fragments (8.4 vs 10.4) because their bar is higher.
  - **Pace at provisional costs (T1 2 / T2 5 / T3 10; one 3-node chain = 17):** at the mean rate a chain takes 1.6–2.0 seasons; at the median hero (~6.5/season) it takes ~2.6 seasons. A T1 node is ~0.2–0.3 seasons. So "one chain per season" is true only for starters/rotation; the median rookie needs 2–3 seasons per chain.
  - **Competing sinks (gross earn, before spending):** the same fragments already buy intensive training (3/week), specialisation (2/week) and the legacy jersey (10/season). A player who trains intensively most weeks has little left for the tree — Q2's pace call must say whether the tree is meant to compete with those sinks or sit on top of them.
  - Tier numbers stay provisional — Q2 is still the owner's call. Full log: `~/workspace/goals/courtside-legends-development/hidden_files/skill-tree-s0-2026-12-02.log` (checksum 449 fragments across all heroes/policies). *(Update 2026-12-02: Q2 decided — T1 2 / T2 4 / T3 8, see §2.)*
- **S1 — data:** the 39-move assignment table + tests (§1). No UI, no unlock logic. **Shipped 2026-12-02 (first playable slice): `js/data/skillTree.js` — 6 branches, 16 chains, prices T1 2 / T2 4 / T3 8, per-node ability gates, per-node real interface, mentorship seam (`mentor: null`).**
- **S2 — unlock rules (pure):** `canUnlock` (prerequisite owned via any path + fragments ≥ cost), `unlock` (spend, record provenance), idempotent, old-save safe + tests. **Shipped 2026-12-02: `js/reborn/skillTree.js` — plus the ability gate, retention / slots-full guards, the evidence prerequisite gate (evidence is free AND needs its chain head owned, enforced in `settleSkills` → `recordGame`'s `canAwaken`), the fragment-free mentorship seam, and the derived-only Build (`deriveBuild`). Tree state lives on `reborn.player.skillTree`, per career; unlocked nodes ride on the card via `extraSkills` (playGame + career screen) exactly like awakened skills.**
- **S3 — UI:** tree screen on the career screen (branch view; node states locked / available / owned; cost; unlock button) + Build label on the identity card. Reuse loadout / proficiency display patterns; zh + en; desktop + mobile smoke. **Shipped 2026-12-02 (first playable slice): `js/ui/reborn/skillTreeView.js`, behind `?exp=skilltree` (default path unchanged); Build label on the identity card only once the first node is owned. Desktop smoke: node states + unlock flow covered by `tests/skillTreeView.test.js`; mobile smoke still to do in a browser pass.**
- **S4 — T3 finisher wiring:** only after #1's finisher tier lands (§5).
- **S5 — playtest measurement:** unlock pace across a real season; uses/game and pts/game must stay inside the M1b budget (the tree must not move them).
  - **Measured 2026-12-03 (Lychee, `scripts/measure/skill-tree-s5.mjs`, 16 heroes × 82 games × 2 paired arms, fixed seeds `s5-0..15`, real engine, passive — no training, no asks, no sinks; ON arm = flag on + max-pace policy: after each game buy the cheapest unlockable node until nothing affordable remains, equip it immediately, swapping out the lowest-proficiency equipped move when the 3 slots are full; OFF arm = flag off, no spending; two runs byte-identical, checksum 12248):**
  - Unlock pace: ON mean 4.1 nodes/season (median 4.5, range 0–7), all tree-bought; evidence contributed 0 nodes in the ON arm (max-pace buying takes each node before the slow evidence path fires; OFF is also 0.0, since with no tree spending no chain head is ever owned). Fragments: earned 14.8 ON vs 9.8 OFF, spent 8.5 on the tree, 6.3 left; 2.3 of 3 loadout slots hold tree nodes at season end (OFF: 0.1).
  - Uses/game: OFF 0.13 → ON 1.30 (mean Δ +1.17, max 1.91) — inside the ≤ 2 cap, but the tree DOES move it: the autopilot fires the new moves whenever the margin clears, where a move-less rookie barely used the budget at all.
  - Pts/game: OFF 3.13 → ON 5.70 (mean Δ +2.57, range 0.00–+5.83) — **outside the M1b envelope (≈ +0.6 max). Verdict: FAIL.**
  - Attribution (engine counts, not a model): the signature channel itself sits at the envelope — expected marginal from the extra uses ≈ +0.59 pts/game (Δuses × 0.50). The rest rides the trust→minutes feedback loop the design did not price in: min/game +1.77 (10.83 → 12.59), games played 62.9 → 69.2, gross points on fired signature possessions +1.89/game. A rookie who can fire moves scores more, earns trust faster, plays more in a bigger role, earns more fragments (14.8 vs 9.8) and buys more nodes. The M1b per-use budget holds (uses ≤ 2, marginal ≈ +0.59); the season-level pts/game budget does not, because the budget counts only the shot and not the minutes it buys. No costs or code were retuned — the verdict stands as measured; the owner call is whether to price the feedback loop into the budget, throttle the autopilot's appetite for Lv1 moves, or accept a stronger rookie season.
  - Full log: `~/workspace/goals/courtside-legends-development/hidden_files/skill-tree-s5-2026-12-03.log` (checksum 12248; two runs byte-identical).
  - **S5 follow-up — where does the overshoot come from? (2026-12-05, Code Puppy, B204; `scripts/measure/skill-tree-s5-split.mjs`, `skill-tree-retention.mjs`)**. Read-only; no rule, price or number was changed. **This replaces the first version of this section (commit 51572b2f), which had two wrong conclusions** (see "Corrections" at the end).
    - **The recorded numbers are stale.** Re-running `skill-tree-s5.mjs` on current main gives Δpts **+1.74** (not +2.57), checksum 10518 (not 12248): the engine moved underneath it (coaches, fatigue wear).
    - **The verdict metric was wrong, not (only) the tree.** S5 judged *hero* points/game against the M1b envelope (≈ +0.6). An active use forces the ball to the hero, so most of his extra points are moved from teammates. The envelope is a *team* number.
    - **Method.** Before every game the hero's coach trust is reset to 60, so role and minutes are identical in both arms (Δmin ≈ 0, checked). The only difference is ONE tree node on the card, equipped as the real unlock does. **A hero is used for a node only if he could really buy it: the tree gate AND the card's retention rule** (`canUnlock` checks both). The participation mode is `auto` with the active-skills experiment on, so press / rim help / crash / set-a-screen can come up. Up to 10 such heroes per node (pool of 200), 50 games, same seeds, ≈ 20k games.
    - **Result, 37 nodes that have a buyer (trust pinned):** hero Δpts **+2.22 ±0.05**; **team Δpts +0.54 ±0.14** (inside the envelope); team margin **+0.54 ±0.13** (a small but measurable gain: ~4 σ).

      | | nodes | hero Δpts | uses/game | team Δpts | margin |
      |---|---|---|---|---|---|
      | Three | 5 | +3.25 ±0.14 | +1.93 | **+1.11 ±0.36** | +0.78 ±0.33 |
      | Paint | 13 | +3.01 ±0.10 | +2.00 | **+0.87 ±0.26** | +0.43 ±0.23 |
      | Mid-range | 10 | +2.98 ±0.10 | +1.98 | +0.62 ±0.26 | +0.61 ±0.23 |
      | Defense | 3 | ≈ 0 | 0 | -0.77 ±0.48 | +0.80 ±0.44 |
      | Rebound | 2 | ≈ 0 | 0 | -0.36 ±0.60 | +0.67 ±0.53 |
      | Playmaking | 4 | -0.15 ±0.15 | 0 | +0.27 ±0.41 | +0.06 ±0.36 |
      | **T1 / T2 / T3** | 16 / 13 / 8 | +2.05 / +2.19 / +2.63 | | **+0.38 ±0.21 / +0.63 ±0.24 / +0.78 ±0.30** | |

    - **Tiers are ordered** (T1 < T2 < T3 on team points), though the intervals overlap; one node's team Δ is ±0.8, so only the pooled rows mean anything.
    - **It is saturation, not stacking.** One shooting node already uses 1.8-2.0 of the 2 shared uses. A 2nd adds ≈ +0.06-0.36 hero pts, a 3rd ≈ +0.1-0.2 (two stacks of 3 T1 nodes, 12 heroes each, all keepable: hero +2.34 → +2.70 → +2.80 and +3.02 → +3.08 → +3.31; uses +1.85 → +1.92 → +1.92). The shared budget does its job, and it makes the shooting nodes close to interchangeable.
    - **The non-shooting nodes work, on the stats they act on** (per game, same runs): `board_man` +0.82 rebounds*, `rebound_maniac` +0.34 (not significant); `clean_dime` +0.40 assists, -0.16 turnovers*; `blind_pass` +0.70 assists, -0.32 turnovers* (and -0.98 hero points: a passer shoots less); `death_wrap` +0.33 steals*, **-2.5 points allowed***; `glove` +0.14 steals*; `not_in_my_house` blocks +0.12 (not significant). `pnr_master` shows nothing measurable. (* beyond 2 SE.)
    - **`screen_master` is exactly 0.00 on every stat, even with 98 of 200 heroes able to hold it.** The autopilot never chooses "set a screen" (the AS5c active move it feeds). That says the *automatic* mode cannot reach it, **not** that it is useless; it needs a run where the player's choice is forced.
    - **Reachability (new, and the larger product finding).** `canUnlock` refuses a node whose skill the card could not keep, so nobody pays for a skill that is silently missing; but the tree *gate* and the card's *retention* rule disagree a lot. Of 200 generated heroes: **2 nodes nobody can buy** (`chase_down_block`, `coast_to_coast`) and **11 more that fewer than 20 can** (`poster_slam` 1, `mountain_slam` 2, `crossover` 3, `uncle_drew` 4, `rim_wrecker` 6, `lob_finisher` 8, ...). Chains need their previous node, so `bully_step → mountain_slam → poster_slam` is a dead end for ≈ 99% of heroes. **13 of the 39 nodes are, in practice, unreachable.** (`skill-tree-retention.mjs`: for the heroes that meet each tree gate, how many keep the skill.) This is the B200 problem ("show the requirement before the player invests") seen from the other side: the tree promises 39 nodes and delivers about 26.
    - **What this does NOT show.** Paint / Three team Δ (+0.87 ±0.26, +1.11 ±0.36) may sit above the +0.6 envelope; not enough to nerf, not enough to clear. One hero pool, one trust value (60), one season stage, `auto` answers only.
    - **Open product points (owner):** (1) judge S5 on team points and margin with trust pinned: the tree then reads PASS-with-caveat (+0.54 ±0.14 ≤ 0.6); (2) the hero's own line still rises ≈ +2.2 pts, which feeds the trust → role → minutes loop (S5 saw +1.43 min/game) and awards: acceptable?; (3) **13 unreachable nodes**: align the tree gate with the retention rule, or hide/mark those nodes, or accept a 26-node tree; (4) `screen_master` needs a forced-choice measurement before anyone judges it.
    - **Corrections to the first version of this section.** (a) It said "18 of 39 nodes show no effect" and read that as dead or unmeasured nodes: most of it was a measurement error. The script picked heroes by the tree gate only, so for a node the card cannot keep, the node arm equalled the base arm and diluted every average toward zero. (b) It said "T1, T2, T3 give the same team gain (+0.51 / +0.53 / +0.50), so the 8-fragment T3 is not stronger than the 2-fragment T1": also that dilution. With keepable heroes the tiers are ordered. The headline (hero points overstate; team +0.5 is inside the envelope) and the saturation finding survived the correction.

## Owner rulings — 2026-12-02

Owner (Zhi Du) approved all seven Reborn designs in one message, 2026-12-02 21:37 CST. This doc: **APPROVED, P0**. Implementation proceeds without further per-item product confirmation. Shared principles: different Builds and career stages get different basketball experiences, not more buttons/panels/numbers; automated tests prove correctness, real play proves value; do not re-run S0 or block a playable slice on a bigger sample; every new slice ships behind its `?exp=` switch with the default path compatible.

### Q1–Q7 decisions

| Q | Decision |
|---|---|
| Q1 Six branches | Approved. Passive traits (`iron_lungs`, `positionless`) and exclusive skills (`god_mode`, `high_tower`) stay out of v1. |
| Q2 Fragment prices | **T1 = 2, T2 = 4, T3 = 8 fragments.** (Supersedes the provisional 2 / 5 / 10 in §8.) |
| Q3 Evidence awakening skips cost | Approved — evidence awakening is free **and** the prerequisite must still be satisfied. |
| Q4 T3 finisher interface | Approved — depends on a genuinely usable finisher interface (the #1 finisher seam). |
| Q5 Build | Derived-only label in v1; gates nothing. |
| Q6 Save | Tree state lives on the Reborn save, per career. |
| Q7 Mentorship unlock | Approved — mentorship as an unlock path, seam reserved in v1 (see mentorship design Q7). |

### Growth rhythm (owner)

An ordinary player should own a few basic skills by the end of season 1 and form a specialty in seasons 2–3 — not an empty first year. S0 context: median hero earns ~6.5 fragments/season, starters ~26.3, DNP ~3.2 — pricing must not starve the rookies who need growth most.

### Ability gates (owner)

Buying a node is **not** unconditional: the player must meet the ability the skill needs. A center with 35 three-point ability cannot buy deep threes — otherwise Build loses meaning. Gates are part of `canUnlock`, alongside prerequisites and fragment cost.

### T3 by real type (owner)

T3 must **not** be forced into an offensive finisher just because it sits in tier 3. Defense, playmaking, and rebound T3s hook to their own real execution interfaces.

### Boundaries (owner)

- No new equip slots, no change to the per-game skill-use budget.
- My Team's study path and gold economy stay untouched.
- Formal mentorship inheritance can be fragment-free (see mentorship design Q7).

## 9. B204 Task 3 — one answer to "can he get this node?" (2026-12-05)

`skillAccess(reborn, card, skillId)` in `js/reborn/skillTree.js` returns `{ state, reasons, via?, note? }`, `state` one of:
`owned · now · future · prerequisite · potential · body · exclusive`. It is built from `canUnlock`, `canRetainSkill`, `retentionGatesFor` and `gateMet`; there is no second rule set, and a property test pins it to `canUnlock` (`tests/skillAccess.test.js`).

- `now` — buyable today (a note says `short` fragments or `slots-full` when that is all that stops him).
- `future` — not today, but within reach: the card grown by the game's own development budget reaches it. Preparation is allowed.
- `prerequisite` — an earlier node in the chain is missing but reachable.
- `potential` / `body` / `exclusive` — permanent: his ceilings or remaining years cannot get there / his age or height rule it out / an identity skill. `via` names the link when it is a link up the chain that is permanent.

**"Future" is realistic, not "everything is 99".** A card without ceilings (a historical player) used to be treated as able to reach 99 everywhere, which made "potential too low, no fragments" meaningless for him. The reach is now `atCeilings(card, { gain, only })`: only the ratings he has to raise move, each by at most his whole development budget from now to the skill's age limit (33 at most, split across them), never past a ceiling, and derived ratings (handle, off-dribble) follow through `followRatings`, the function growth itself uses. The aging of the body is not subtracted, so it errs generous: the answer it feeds is a hard "no fragments".

**Preparation** (`prepareBlocker`) refuses only the permanent states; a young hero whose body cannot keep the move today may prepare for it. **The tree** shows one line per node for `future / potential / body / exclusive / closed chain`, and a node he can never hold no longer also says "unlock X first".

### Audit (`scripts/measure/skill-tree-access.mjs`)

| Part | What | Result |
|---|---|---|
| A | starting pool, 300 heroes | most T2/T3 read `prerequisite` (chain not owned); T1 mostly `future`/`now` |
| B | 24 stock careers (8 archetypes × 3 origins) × 12 seasons, greedy buyer | 38 of 39 nodes bought by some build; only `poster_slam` never |
| C | tuned builds made with `reduceBuilder` (the builder's own rules; non-target ratings dropped to 45 first) | chase_down_block year 3, coast_to_coast year 2, not_in_my_house year 5–6, poster_slam only `generational` (year 9) |
| D | calibration: season-1 state vs. later bought | `now` 94% · `future` 74% · `potential` **0%** |

Findings: the "13 unreachable nodes" of the first B204 were a starting-sample artifact; the rules do not conflict and no gate needs changing. `poster_slam` (strength 84 + speed 70 + athleticism 70 behind `mountain_slam`) is rare by design and reachable only for a top-talent origin. Calibration caught one real bug: `stepback` (gated on handle / off-dribble, neither trainable) was always `potential` until derived ratings followed the raised ones.

Limits: eligibility, not affordability (fragments are not modelled); custom builds only, historical heroes over several seasons are not measured; body ageing is not subtracted.

## 10. B204 Task 4 — Screen Master and the autopilot (2026-12-05, measurement only)

Script: `scripts/measure/screen-master.mjs` (helpers shared with the S5 split in `scripts/measure/lib/s5Hero.mjs`). The S5 split showed `screen_master` at +0.00 in auto mode, but the autopilot had never been seen to choose "set a screen", so 0.00 said nothing about the skill. Two parts.

**Part 1, possessions** (same bigs, same games, alternating possessions of ours; 42,7xx per group, six real teams): control = the possession as the engine plays it, plain = he sets the screen, master = he sets it with Screen Master.

| | control | plain | master | plain − control | master − plain |
|---|---|---|---|---|---|
| team points / possession | 0.990 | 1.052 | 1.068 | **+0.061 ±0.008** | **+0.017 ±0.008** |
| turnover | 0.139 | 0.141 | 0.143 | +0.002 | +0.002 |
| his own points | 0.192 | 0.083 | 0.086 | −0.109 | +0.004 |
| the handler's points | 0.253 | 0.479 | 0.499 | +0.226 | +0.020 |

Screen quality 0.20 → 0.58 with the skill. A screen is worth +0.06 over the flow and Screen Master adds ~+0.017 (2 SE): real, small.

**Part 2, games** (the real Reborn flow, trust pinned at 60, the SAME 16 bigs who could buy the skill, 467 games per group). A/B: asked to set the screen whenever it is offered (forced in the script only), without / with the skill; C/D: the autopilot, without / with. Every group is asked at the production autopilot's pace; the autopilot's answer is the product's own `autoAnswer` on the same context (a run through the real participation mode "auto" is identical in 157 of 157 games, C and D alike).

| key pace | offered/game | took/game | pts per screen run | hero pts | team pts | margin |
|---|---|---|---|---|---|---|
| A forced, no skill | 0.20 | 0.20 | 0.90 | 4.6 | 88.5 | 15.85 |
| B forced, skill | 0.20 | 0.20 | 0.90 | 4.6 | 88.5 | 15.85 |
| C autopilot, no skill | 0.33 | 0.05 | 0.83 | 4.6 | 88.3 | 16.23 |
| D autopilot, skill | 0.33 | 0.05 | 0.83 | 4.6 | 88.3 | 16.23 |

A≡B and C≡D game by game: of 78 games with a screen run, not one outcome differs. Checked that this is not a broken fixture: the offered move carries `skill: "screen_master"` in B's decision context and the sim player holds the skill. It is the size of the effect: ~0.2 screens a game × +0.017 = 0.003 points a game, about one flipped shot in all 78 games. At Full pace (30 questions a game) the screen is offered 0.27 / 0.96 times a game and the groups still agree within ±0.3 points.

**Why so few screens, by cause**

| Cause | Evidence | Verdict |
|---|---|---|
| The skill is worthless | +0.017 ±0.008 per screen, +0.061 for the screen itself | small, real |
| The situation gate | of 2,964 questions (key pace): 67% carry a teammate's ask for the ball, 20% his own play, 6% a coach's call; **only 5% offer the screen** (Full: 58% / 24% / 6%, 3%). A question that already carries a call gets no extra moves (screen, glass, cut, space, organize) | **the main cause** |
| The autopilot's valuation | `setscreen` is valued ~1.05 (the flow + 0.05), the measured value is 1.052; when it IS the best option by true value the autopilot takes it 24% (key) / 34% (Full), which is the basketball-IQ blur by design | not at fault |
| Execution | a chosen screen always runs (`ran == took`) | none |

What he takes instead when the screen is on the table (key): `screen` 36% (a teammate sets one for HIM), drive 16%, pass 14%, crash 10%, spot 6%; by the game's own estimate the screen is the best option in 27% of those questions (Full: 17%). Those estimates for the other options are not measured against the engine here; only `setscreen`'s is.

**Finding for the owner (not implemented): the skill's only channel is the explicit screen.** `screenQuality` reaches the shot only on a possession the hero asks for (`quality: true`); the pick and roll the coach's plan runs in the ordinary flow has none (default engine path unchanged), so a Screen Master who is the screener in a normal pick and roll gets nothing. Giving the skill's holder the quality in those too would make it a passive skill like the others: a change of the skill's effect, so it is a decision, not an autopilot fix. Task 5 is therefore not a valuation change for the screen.

## 11. B204 Task 5 — the autopilot's professional behaviour (2026-12-05)

Evidence first (`scripts/measure/autopilot-profile.mjs` for the questions, `autopilot-style.mjs` for the switches; production Automatic mode, one custom hero per archetype and seed, trust reset to 60 before every game, 8 archetypes × 12 heroes × 60 games per setting).

**What the autopilot did.** It answers the questions Key pace would ask (gap 6, at most 7 a game, only a critical / conflicted / clear-opportunity possession). Two gaps:

1. **It never answers a defensive question.** Key does not ask them (a defensive possession's `opportunity` is the stakes, which never reach `CLEAR_OPPORTUNITY` 0.42), so an automatic defender never pressed, helped, boxed out or gambled, and the AS2/AS3 defence skills (thief, lockdown, rim_protector, block_artist) were dead in Automatic mode. At the Full pace the same hero is asked ~3.4 defensive questions a game.
2. **His own moves are crowded out.** A question that already carries a teammate's ask for the ball (58–67% of questions) or his own play (20–24%) gets no extra moves, a rule written so a question "is not a wall of buttons". Nobody reads the autopilot's question.

**`AUTO_STYLE`** (`season.js`; `playGame` merges what it is given over it, `driveGame` reads exactly what it is given; only Automatic mode reads it; a player who is asked is served exactly as before, pinned in `tests/rebornAutoStyle.test.js` in Key-free "high" mode by comparing every question and option):

| switch | default | what it does |
|---|---|---|
| `extras` | **on** | `buildDecisionContext(..., { wide })`: the hero's own moves (glass, screen, cut, space, organize) join his question even under a teammate's ask or his own play; the 8-option cap and the screenAlt trim are for a button list and do not apply |
| `defense` | **off** (B216: owner's call) | the autopilot is asked the defence by a Full-pace gate of its own (the existing gate, the existing `MODE_PACING.full`; no second decision engine) |

Both reuse the autopilot's own `autoAnswer` (true values blurred by basketball IQ), the existing situation gates and the existing skill effects. Nothing is forced; a hero with the skill still takes the move only when it reads best.

**Measured, per game, averaged over 8 archetypes × 720 games (off → setting)**

| | moves run | box score | trust / game | margin |
|---|---|---|---|---|
| `extras` | big men: crash 0.03→0.22 (rim protector), 0.03→0.16 (rebounder); screen set 0.06→0.50 (rim protector), 0.04→0.29 (inside); cut 0.01→0.30; guards unchanged (organize / space ≈ 0) | none moves | −0.01 ±0.09 | −0.00 ±0.21 |
| `defense` | press 1.7–5.2, gamble 1.2–2.3, rim 0.3–1.3 (rim protector 1.27 vs scorer 0.56), box 0.2–0.7 | steals +0.2…0.5 (glove defender +0.5), rim protector blocks 1.1→1.5; own points −0.5…0.7, rebounds −0.3…0.5 (stamina) | **+0.2…0.4** on average, **+1.7…1.9 for the playmaker** | +0.2…0.4 ±0.2 |

`extras` changes no economy (the extras are team options: they stay out of the grading median, so what a decision is graded against does not move) and gives the big men their identity moves back; it ships on. `defense` makes every build play defence and does what the Builds should (the rim protector protects the rim, the glove defender steals) but it adds graded decisions to Automatic mode, i.e. it moves a calibrated trust curve (C5d), so it ships off and is submitted as **B216**.

**Not fixed, and why.** The guards' own moves (organize, space, the sniper's spot-up) stay at ≈ 0: their question is asked 1.7–5.4 times a game (the playmaker 1.7) and the width rule is not what holds them back; the cadence is. Raising the autopilot's offensive pace adds graded decisions too, so it is the same kind of decision as B216 and waits for Task 6. `box` (the box-out) is nearly flat across archetypes (0.6–0.7 for everyone but the playmaker): its value formula does not separate a rebounder from a scorer; not changed without a measurement of the move itself. Of the survivors of 6 mutation checks only the 8-option cap on the wide path is not pinned: it only differs with more than 8 options, which no real question reaches.

## 12. B204 Task 6 — the whole season, nothing pinned, and the real economy (2026-12-05, measurement only)

`scripts/measure/season-growth.mjs`. Custom rookies (age 20, `rookie` origin) on the real flow: `playGame` (growth per game, fragments from the evidence) → `settleSkills` (awakening, proficiency) → the buying policy → `settleContract` + `rolloverSeason`. Trust, minutes, role, autonomy and the fragment income are whatever the game gives him. 16 arms × 8 heroes × 5 seasons = 640 hero-seasons, each arm run in `auto` (the production autopilot, `AUTO_STYLE` as shipped, never trains) and `active` (asked at the High pace, answering with the autopilot's own read, chooses a weekly training focus).

Arms: `none` (allround, spends nothing), `scorer` / `playmaker` / `defender` / `rebounder` (spend on their branches: paint+mid+three / playmaking / defense / rebound), `mixed` (allround, all six branches, cheapest first), and a **twin** of each archetype that has the same rookies and never spends a fragment (`scorer0` …; `none` is the allround twin). The buying policy is a player who reads the tree: every fragment goes to the build's next node he can ever hold (`prepareBlocker`, i.e. pre-study), and a node whose gate, prerequisite, slot and price he meets is bought the moment it is. **build − twin** is what the purchases did, everything else equal.

**1. What the skills bought (build − twin, mean ± SE, 40 paired hero-seasons; auto / active)**

| build | its own number | minutes | win % (pp) | trust | OVR | fragments earned / season | skills owned |
|---|---|---|---|---|---|---|---|
| scorer | points/36 **+3.1 ±0.2 / +2.6 ±0.2** (+10%) | +0.9 / +1.1 | **+4.8 ±1.1 / +5.8 ±1.0** | +1.1 ±0.5 / +0.3 | +0.17 / +0.28 | +15.9 / +13.5 | +4.2 (7 vs 3) |
| playmaker | assists/36 **+1.3 ±0.1 / +1.2 ±0.1** (+12%) | +0.2 / 0.0 | **−1.5 ±1.1 / −2.2 ±0.9** | +3.1 ±1.4 / +0.4 | +0.10 / +0.07 | +7.5 / +3.3 | +3.0 / +2.6 |
| defender | steals/36 **+1.0 ±0.1 / +1.1 ±0.1** (+25%); rebounds −0.3, blocks −0.2 | +0.3 / +0.2 | **+4.5 ±1.1 / +3.6 ±0.9** | +0.4 / +0.5 | +0.12 / +0.25 | +3.4 / +4.0 | +1.9 / +1.3 |
| rebounder | rebounds/36 **+0.46 ±0.10 / +0.39 ±0.10** (+4%) | +0.1 / −0.1 | +1.0 ±1.1 / −1.5 ±1.0 | 0.0 / −0.2 | +0.07 / 0.00 | +2.3 / +0.4 | +1.4 / +1.4 |
| mixed (vs allround) | points/36 +1.4 ±0.2 / +1.1 ±0.5; assists −0.25, steals −0.2 | +0.2 / +0.2 | +3.1 ±1.0 / +0.3 ±1.0 | +0.3 / +0.1 | +0.05 / 0.00 | +7.1 / +4.2 | +1.8 / +1.8 |

Every archetype's skills move **its own number** (scorer points, playmaker assists, defender steals, rebounder rebounds) by 4–25%, and the auto and active arms agree within their SE: the autopilot gets the build's effect, not a lesser one.

**2. The feedback loop does not run away.** Trust is 96–100 and the role "starter" by the end of season 1 in **every** arm (skills or not, scorer or playmaker, auto or active), at 27–33 minutes. So trust, minutes and the role do not separate builds at all, and the skills move them by at most +1 minute and +3 trust points on a saturated scale. OVR grows +0.5 a season on average (+0.1…0.3 more with the skills; the ratings sit near their ceilings and one weekly training focus barely changes it, as in Task 3). The only loop that moves is the fragment income (§3), and fragments buy nothing the player is short of.

**3. The evaluation bias against non-scorers is real in ONE place: the fragment income.** Fragments per season, unspent twins, auto:

| archetype | season 1 | season 2 | seasons 3–5 | points/36 (s1) | assists/36 (s1) |
|---|---|---|---|---|---|
| allround | 29.9 | 42.1 | 51.6 | 13.1 | 4.1 |
| scorer | 27.1 | 33.6 | 33.8 | 25.4 | 2.0 |
| rebounder | 24.4 | 39.2 | 38.5 | 14.2 | 2.2 |
| **defender** | **10.1** | 18.1 | 17.5 | 9.3 | 2.5 |
| **playmaker** | **9.0** | 14.1 | 18.8 | 1.3 | 9.2 |

A defender and a playmaker earn **a third of a scorer's fragments in season 1 and about half later**: the standout test is the Game Score against what the ROLE is expected to produce (`fragments.js`, +3), and Game Score is a scoring formula. Trust has no such bias (the same grading gives every build 96–100), minutes and the win rate have none.

**4. The real economy: fragments are not the bottleneck, the slots and the gates are.**
- **Oversupplied.** Spenders hold 80–230 unspent fragments by season 5 (the no-spend twins 180–230). A hero earns 10–60 a season and the tree takes 2–16 a branch.
- **Time to the first tier-1 / tier-2 node**: every spending build, 100% by season 1.0–1.4. **Tier 3** after five seasons with a weekly training focus: playmaker 100% (season 2), rebounder 100% (season 1, by evidence), **scorer 0%, defender 0%, mixed 0%**: the gate is the rating (65–66), not the price (the ratings sit near their ceilings; the same finding as Task 3).
- **The 7 slots (`MAX_SKILL_SLOTS`) cap everything**: a spending scorer or mixed hero owns 7 skills at the end of season 1; the unspent allround twin reaches 7 in season 4; the unspent scorer twin is stuck at **3** for five seasons (so for a scorer the purchases are the difference between 3 and 7 skills, for an all-rounder they are three seasons of speed).
- **Early purchases crowd out the free awakenings.** An evidence awakening is refused when the 7 slots are full (`signatureAwakening.js`), so the eager spender, who fills the 7 with tier-1/2 nodes in season 1, can never receive the tier-3 `dream_shake`, `lockdown` ... that the unspent all-rounder earns by playing (88–100% hold a tier-3 node by season 3). There is no way to give a skill back. The tree's `slots-full` note says so at the moment of purchase, but not what it costs.
- **Mastery** (proficiency level): the top level reached is 2–5 by season 5 for the builds that run their moves (scorer 5, rebounder 5, mixed 5), 2.9 for the playmaker (his moves are the quiet ones).

**5. Honours and the playoffs** (`SG_PLAYOFFS=1`: `enterPlayoffs` + `playPlayoffGame` after the 82 games, the real flow; auto, 10 arms × 8 heroes × 3 seasons = 240 hero-seasons, a first pass: titles are rare, so only the large effects show).

| arm | made the playoffs | playoff games / season | rounds played | titles | Finals lost |
|---|---|---|---|---|---|
| scorer / twin | 92% / 88% | 9.6 / 7.0 | 1.83 / 1.33 | 2 / 0 | 1 / 0 |
| playmaker / twin | 92% / 96% | 12.1 / 12.7 | 2.38 / 2.50 | 4 / 6 | 2 / 2 |
| defender / twin | 96% / 92% | 14.3 / 13.2 | 2.83 / 2.54 | 7 / 5 | 5 / 4 |
| rebounder / twin | 100% / 92% | 13.3 / 12.6 | 2.50 / 2.46 | 3 / 6 | 4 / 4 |
| mixed / allround | 96% / 88% | 14.5 / 14.2 | 2.83 / 2.75 | 7 / 8 | 4 / 3 |

Skills do **not** buy titles: 23 titles with the purchases against 25 for the twins over 120 hero-seasons each, and no arm differs in playoff reach beyond noise. The one signal is the scorer, +0.5 ±0.2 rounds (2.4 SE), and his twin is a club that wins 46 games, so a better scorer lifts a weak team past a round it would not have played. No honours runaway. (A title is about 1 in 5 hero-seasons here for the strong custom rookies, which says the rookies are strong, not that the skills are.) Not measured: the weekly training is the diligent player's only action in `active`.

## 13. B204 Task 7 — S5 final acceptance, by dimension (2026-12-05)

| dimension | evidence | verdict |
|---|---|---|
| Direct effect, trust fixed (what the skill itself does) | S5 split (§9): team points **+0.54 ±0.14**, margin +0.54 ±0.13 for a whole branch's skills; hero points about +2.2 | inside the M1b envelope (+0.6) for the team |
| Each build's own number | §12.1: scorer points +10%, playmaker assists +12%, defender steals +25%, rebounder rebounds +4%, mixed points +10% | present for all; the rebound branch is thin (2 nodes, +4%) |
| Team result | §12.1 win rate: scorer +4.8, defender +4.5, mixed +3.1 pp; rebounder ±1 (noise); **playmaker −1.5 / −2.2 pp (2.4 SE in active)** | one build is worse with its skills: watch it in the playtest |
| Long-term feedback (trust, minutes, role, OVR) | §12.2: trust 96–100 and "starter" in season 1 for every arm, skills move minutes ≤ +1, trust ≤ +3, OVR ≤ +0.3 | **no runaway** |
| Fragment feedback | §12.3: scorer +16 / season with the skills, others +2…7; **non-scorers earn 1/3 (season 1) to 1/2 of a scorer's fragments** | a bias exists in the income only; it has no consequence while fragments are oversupplied (B219) |
| A low-cost all-round build | `mixed`: 7 skills in season 1, but points +1.4 (a scorer's own +3.1), assists −0.25, steals −0.2: the all-rounder is **not** better than the specialist at anything; the 7 slots stop stacking | no universal build |
| Autopilot usability | Task 4: the autopilot is not at fault; Task 5: `extras` on (identity moves 5–10×); §12.1: auto ≈ active within SE | usable; autopilot defence waits for B216 |
| Reachability by the real economy | §12.4: tier 1/2 in season 1 for every spender; tier 3 gated by ratings (scorer/defender/mixed 0%), not price; 7 slots reached in season 1 (scorer, mixed) | the tree is **too easy to fill** and too hard to finish; B219 |
| Honours | §12.5: 23 titles with the purchases vs 25 for the twins, playoff reach within noise, scorer +0.5 rounds | no runaway |
| The human feel | not something a script can settle | **human playtest pending** |

**Verdict: PASS on the quantitative dimensions, Human Playtest pending; NOT marked Default On.** No dimension fails: the team effect is inside the envelope, every build's number moves, nothing runs away, there is no universal build, and the autopilot gets the build's effect. The session sheet is `skill-tree-playtest.md`. What the playtest must answer (none of it is a number a script can settle): (1) is a tier-1/2 tree that a spending player fills in one season, and a fragment balance that grows to 100–230 with nothing to buy, the progression the owner wants; (2) does a playmaker's skill set feel worth it when his win rate does not rise; (3) is the 7-slot crowd-out (an early purchase refuses a later free tier-3 awakening) a strategy or a trap; (4) does the rebound branch (2 nodes, +4%) feel like a build; (5) whether the strong custom rookies winning a title in about 1 of 5 seasons is the difficulty the owner wants (a rookie question, not a skills one).

## 14. B219 C — a free awakening is never lost to a full card (2026-12-06)

**Owner ruling (2026-12-06):** a player must not lose a free awakening because he bought skills early. Keep three things apart: **mastered** (everything this career learned) ⊇ **effective** (on the card now: the 7 slots, only what body, age and ratings keep) ⊇ **equipped** (the up-to-3 signature moves he chose to use). Do not widen the 7, do not bypass the gates.

**What the code already did (audited, nothing re-built).** The awakening is not discarded when the card is full: `recordGame` leaves the finished rule in `awakening.ready` ("waiting-slot" in `skillStageView`) and fires it the first game a slot is free. The loadout already separates collection from equipped. What was missing is any way to FREE a slot: the only exit was a skill aging out.

**Measured (`season-growth.mjs`, 8 heroes × 5 seasons × 6 builds, `active` mode, real flow; new `stuckReport`):** a free awakening whose evidence is complete, whose ratings and body allow it and which only the full card holds back:

| build | hero-seasons with one waiting | heroes still holding one after season 5 | longest wait (seasons, mean) |
|---|---|---|---|
| mixed | 90% | **100%** | 4.5 |
| scorer | 75% | **75%** | 3.8 |
| none (spends nothing) | 23% | 63% | 1.1 |
| defender | 13% | 25% | 0.6 |
| playmaker | 0% | 0% | 0 |
| rebounder | 0% | 0% | 0 |

So it is real and not only a spender's problem (the no-spend control is stuck too), and it is concentrated in the builds that fill the card early.

**Built (the smallest thing that answers the ruling): the SHELF.** `reborn.player.skillShelf = { version, ids }`, additive; an old save reads as empty and is built exactly as before. A learned skill (an awakening or a tree purchase; never an innate one, that is the card's own) can be shelved: it is **off the card** (takes no slot), **still mastered** (counts as owned for a prerequisite, is never bought twice, nothing refunded, nothing exchanged), and comes back whenever a slot is free and his body still keeps it. The card never holds more than 7. `js/reborn/skillShelf.js` is the pure rule (`shelve`, `unshelve`, `unshelveBlocker`, `waitingForSlot`, `effectiveExtras`); `effectiveExtras` is now the ONE recipe for the card's extra skills (season, contract, retirement, tryout and the UI's own copy of it in `rebornView.js`, which had drifted). `recordGame` / `studyableRules` count slots without the shelved skills. The panel (`shelfView.js`, reuses the loadout's classes) shows only when something waits or is shelved: it names the waiting awakening, lists what can be shelved, and says it fires in the next game with real minutes.

**Verified:** 13 tests (`tests/skillShelf.test.js`), 7 mutations, all caught (the first round caught 6 of 7: the 7th showed test 3 could not tell the shelf from the tree ledger, so a case "awakened before the tree existed" was added); real browser `scripts/qa/reborn-shelf.mjs` (EN/ZH × desktop/mobile): fresh run has no panel; injected 7/7 card + a finished awakening; real click shelves one (6/7, save and reload keep it); **one real game fires the waiting awakening into the freed slot**, card 7/7, "bring back" disabled with the reason. Full suite 5479/5479.

**Not done (the other two B219 parts, per the ruling's order: measure first):** A, the sinks (audit what the specialised training / proficiency / prep / mentor already absorb before designing an attribute sink inside the existing growth budget); B, income by role (measure each build's fragment income, then change the formula, one event never paid twice).

## 15. B216 — the player's opt-in to the autopilot's defense, measured over whole seasons (2026-12-06)

**Owner ruling (2026-12-06):** the autopilot does NOT defend by default (`AUTO_STYLE.defense` stays false); the player may turn it on himself; the participation tiers (key / high / full) stay as they are; the autopilot still pays for what it does (stamina, cooldowns, fouls, the grade of each call). Measure first how builds differ in trust, minutes, team contribution and growth.

**Measured** (`season-growth.mjs`, new `SG_MODE=autodef`; 6 builds x 8 rookies x 5 real seasons, nothing pinned; the SAME rookies in both arms, so `scripts/measure/autodef-compare.mjs` reports PAIRED differences, mean ± SE over heroes, `*` = beyond 2 SE). autodef minus auto:

| build | minutes/g | trust | win% | margin | stl/36 | blk/36 | OVR gain/season | fragments/season |
|---|---|---|---|---|---|---|---|---|
| defender | -2.2±0.1* | +1.0±0.3* | +0.6±1.5 | +0.7±0.6 | +1.5±0.1* | +0.3±0.1* | -0.03±0.05 | +2.4±0.9* |
| playmaker | -2.2±0.2* | +2.3±0.8* | +3.4±1.5* | +1.7±0.6* | +1.7±0.1* | +0.2±0.0* | -0.03±0.03 | +2.5±2.0 |
| rebounder | -1.7±0.2* | -0.0±0.2 | +1.7±1.0 | +1.0±0.5* | +0.6±0.0* | +0.4±0.0* | -0.08±0.04* | +0.1±0.7 |
| scorer | -2.0±0.1* | +0.0±0.2 | -0.1±1.4 | +0.2±0.4 | +0.5±0.0* | +0.2±0.0* | +0.00±0.11 | **-3.2±1.0*** |
| mixed | -1.8±0.1* | -0.0±0.1 | +0.0±1.2 | +0.0±0.6 | +0.5±0.0* | +0.3±0.0* | +0.07±0.04* | -3.0±2.4 |
| none (all-round) | -2.3±0.2* | +0.2±0.1 | +2.4±1.3 | +0.6±0.6 | +1.0±0.1* | +0.4±0.0 | -0.15±0.05* | +1.6±1.4 |

**Reading it.**
- **The price is real and the same for everyone: about 2 fewer minutes a game (-1.7..-2.3, every build, many SE).** Defensive calls tire him, the coach rests him sooner. That is "the autopilot still pays the stamina", measured.
- **Trust does not run away.** In whole seasons trust sits at 96-100 in every arm; the earlier "+5..12% trust per game" came from the pinned-at-60 experiment and is a ceiling effect here. Only the playmaker (+2.3) and the defender (+1.0) move.
- **The team never loses from it** (no margin below zero in any build) despite the minutes, and gains where the hero is a passer (playmaker +1.7 margin, +3.4 win%) or a board man (+1.0). For the scorer, mixed and all-round builds it is noise.
- **Growth is not changed** (OVR gain per season within ±0.15, mostly inside SE). **Fragment income does follow the build:** the defender earns more (his steals/blocks are evidence), the scorer loses ~6% (fewer minutes, no more scoring). That is the B219 B (income by role) question showing up again, not a new one.
- So: a good opt-in for a defender, a playmaker or a board man, a small net cost for a scorer. Not a default.

**Built:** the switch lives in the Automatic mode bar on the Reborn screen only (`also defend on his own: off/on`), a device preference (`cls_reborn_autodefense_v1`, classified `preference` in the backup manifest, so it does not travel with a restored backup), off by default. The words under it carry the price ("about 2 fewer minutes a game in testing", stamina, fouls, graded like any other call) and promise nothing about trust. In the key / high / full modes there is no switch (they already ask), and the dialogs that swap the mode do not render one (they do not own its click). The game reads it as `autoStyle: { defense }`, the one existing switch: no second autopilot.

**Verified:** 7 tests (`tests/rebornAutoDefenseOptIn.test.js`), 4 mutations caught; real browser `scripts/qa/reborn-auto-defense.mjs` (EN x desktop, ZH x mobile): no switch in the other modes; 44px switch with its price; OFF, two real games, no defensive call of his own in the report; a real click turns it on, it survives a reload, and in real games his own defensive calls appear while nobody is asked anything; a real click turns it off.

## 16. B219 B — where the fragment income comes from, by build (measured 2026-12-06; no rule changed)

**Question (owner, B219 B):** is the income biased towards scorers? **Measured** (`season-growth.mjs` now also logs the reasons each game paid and the gap between his Game Score and what his role is expected to make; `scripts/measure/fragment-income.mjs` summarises): 6 builds x 8 rookies x 5 real seasons, Automatic mode, nothing pinned; 19,680 played games.

| build | frag per game | from "standout" | rivalry-win | gap mean (GmSc - role expectation) | games over the bar (+3) | bar that would match the pooled rate |
|---|---|---|---|---|---|---|
| mixed | 0.64 | 0.58 | 0.06 | +4.3 | 58% | +5.4 |
| scorer | 0.59 | 0.55 | 0.04 | +4.0 | 55% | +5.4 |
| all-round (none) | 0.55 | 0.50 | 0.05 | +3.0 | 50% | +4.1 |
| rebounder | 0.46 | 0.42 | 0.05 | +2.0 | 42% | +3.0 |
| playmaker | 0.29 | 0.24 | 0.05 | +0.5 | 24% | +1.1 |
| defender | 0.24 | 0.19 | 0.05 | **-1.2** | 19% | **-0.2** |
| pooled | 0.46 | 0.41 | 0.05 | +2.1 | 41% | +3.0 |

**Reading it.**
- **The income is the standout rule, not the rivalry.** "Standout" (`Game Score >= expectedGameScore(role) + 3`) is 90%+ of every build's income. Rivalry-win is a flat ~0.05 per game for everyone. Duel-win pays 0 in these runs (the code only pays it with the rivalry experiment on, `season.js` near the `earnFromGame` call).
- **Game Score prices scoring.** A defender's average game is 1.2 BELOW what a starter is "expected" to make; a playmaker's is at the bar's doorstep. A scorer or a mixed hero clears the bar in more than half of his games, a defender in one game in five, so over a season the same minutes pay a scorer about 2.5x the fragments of a defender (0.59 vs 0.24 per game; about 48 vs 20 a season at 82 games). That is the "income bias" the owner suspected, now with its size and its cause.
- The same expectation table is what grades the hero for trust (`expectedGameScore`). Trust sits at 96-100 in whole seasons so it hides the effect there; it is the same bias, not a second one.

**Options (no code changed; this is an economy decision, so it is the owner's):**
1. **Pooled-neutral per-build bar** (recommended). Judge a game against `expected(role) + a build offset`, where the offset is the build's average shortfall or surplus against the pool (rounded to 0.5, from `buildOf(card)`, which the tactical-status panel already uses). Every build then pays about 0.46 a game (about 38 a season); total income stays the same, so it does not make the oversupply in B219 A worse. **Cost: scorers and mixed heroes earn about 22% less (48 -> 38 a season), defenders about 90% more (20 -> 38).** Needs the offsets for the shooter and organizer builds measured too (this run's six arms are buying policies on top of an archetype; map them with `buildOf` first).
2. **Lift the low builds to the scorer's level.** No one earns less, but the pooled income rises about a third (0.41 -> 0.55 standout per game), and the free-fragment oversupply (100+ unused after season 1 for a spender) gets worse before any sink exists.
3. **Evidence by specialty** (a defender's steals and blocks, a playmaker's assists at low turnovers, a rebounder's boards count as a standout on their own). The most faithful to "paid for what your role is for", the most work (needs per-36 thresholds for each specialty, measured), and it moves the economy the least predictably.
4. **Leave it** and say so in the tree (the defender and the playmaker are the slow-fragment builds).

**Not done on purpose:** the rule, the offsets, the sinks (B219 A). The income side and the sink side have to be decided together: option 2 without sinks is the worst of the four.

## 17. B233 — fragment income calibrated per Build (option 1, shipped 2026-12-07; the experiment's starting point, not final)

**Owner ruling (B219):** option 1 as the short-term fix, option 3 (income by specialty contribution) as the long-term design, option 2 and 4 rejected. Keep the pooled issue about the same, cut the scorer/mixed advantage, lift the organizer and the defender, do not require equal incomes, judge ONLY the fragment award (trust, tactical status and minutes keep the one expectation table).

**What was checked first (owner asked for the mapping).** The six arms of §16 are an ARCHETYPE each (`BUILDS[arm].arch`, eight rookies of the same archetype with different seeds), not only a buying policy; what the game itself classifies a hero as is `tacticalStatus.buildOf(card)`. So the calibration is keyed on `buildOf` and was re-measured on every archetype with NOTHING bought (twins, so the skills' own effect is out of the income): 8 archetypes x 8 rookies x 5 real seasons, Automatic, 26,239 played games (`season-growth.mjs` rows now carry `kind` = buildOf and `arch`; `FI_GROUP=kind|arch|build node scripts/measure/fragment-income.mjs /tmp/sgG`).
- `buildOf` returned **allround, defender, organizer, rebounder, scorer** for the generated rookies. **`shooter` never appeared**: the `sniper` archetype is classed a scorer (a specialist must beat his scoring by 10). So the shooter has NO measurement; it takes the all-round bar until a historical shooter is measured (open item).
- Bar that would give each kind the pooled 34% standout rate: scorer +5.1, all-round +3.7, rebounder +3.6, defender +0.3, organizer +0.7. (The §16 figure for the defender was -0.2 because that run bought skills; with nothing bought it is +0.3, so the owner's worry that a defender's bar sits below the role's own expectation is gone.)

**Shipped:** `STANDOUT_MARGIN_BY_BUILD = { scorer: 5, allround: 3.5, rebounder: 3.5, defender: 0.5, organizer: 0.5, shooter: 3.5 }` (rounded to 0.5, none below 0), `standoutMargin(build)` (an unknown or missing build keeps the old +3; a prototype key such as `__proto__` too: `hasOwn`, found by a test). `season.js` passes `build: buildOf(playerCard)` to `earnFromGame` and the report's `fragments` now carries that `build`.

**Re-measured after (same 320 hero-seasons, nothing bought):**

| kind | fragments per game before -> after | per 82-game season |
|---|---|---|
| scorer | 0.51 -> 0.39 | 42 -> 32 (-24%) |
| all-round | 0.43 -> 0.39 | 36 -> 32 |
| rebounder | 0.44 -> 0.40 | 36 -> 33 |
| defender | 0.22 -> 0.38 | 18 -> 31 (+72%) |
| organizer | 0.19 -> 0.42 | 16 -> 34 (+110%) |
| pooled | 0.39 -> 0.39 | issue unchanged |

**Known limits, said plainly (all go to Task 2, the specialty evidence):**
1. **The kind is a coarse key.** Inside the "scorer" kind the archetypes differ a lot: sniper 0.47, inside 0.35, the scorer archetype itself **0.30** per game (it was already the lowest scorer-ish arm: 0.40 vs the sniper's 0.58). The calibration is neutral across kinds, not within one; the pure scorer archetype ends up the slowest earner of all eight. Owner: equal incomes are not required, but this is the next thing to look at.
2. **Re-classification is a way to lower the bar.** The kind comes from ratings, not from a label he picks, but a hero whose passing is trained past his scoring by 10 becomes an organizer and is judged at +0.5 instead of +5 while he may still play as a scorer. Not measured; the owner's "no label arbitrage" constraint is NOT yet met. Option 3 (judge the game by what he actually did, not by what he is classified as) is what closes it.
3. The organizer lands a little above the pool (0.42 vs 0.39) because 0.7 was rounded down to 0.5.
4. With skills bought the specialists score better in their own stat, so a purchasing scorer earns more than the nothing-bought twin: this table is the bias of the rule, not a forecast of a real career's total (that is Task 6, the full-career economy check).
5. Trust and tactical status are untouched, so the §16 note stands: the same expectation table still grades a defender 1.2 below a starter's average for trust; trust sits at 96-100 so it is hidden, not fixed.

**Task 2 (option 3), already half there:** `tacticalStatus.BUILD_EVIDENCE` is the engine's own per-36 specialty rate and thresholds per Build (scorer pts, organizer ast, shooter 3PM, defender stl+blk, rebounder reb, all-round Game Score). The offline comparison of option 1 against option 3 reads the same season logs; nothing the engine does not record is invented.

## 18. B234 — attribute specialty training as a fragment sink: AUDIT (2026-12-07; nothing built yet)

**Owner ruling (B219):** P0. Fragments buy training OPPORTUNITY and growth EFFICIENCY, never attribute points; reuse the growth budget, training XP, summer development, the age curve and the potential ceiling; no new currency, no gold, no breaking the ceiling, no second growth economy.

**What exists (read from the code, not assumed):**

| channel | where | scale | cost | what it does |
|---|---|---|---|---|
| summer development | `development.js` `DEV_BUDGET`, `developOffseason` | **26 / 22 / 15 / 9 / 5 / 4 / 3 points** a summer (age <=21 / <=23 / <=25 / <=27 / <=29 / <=32 / older) | free | the MAIN growth. Spent by the focus, the summer plan and the season's own basketball; every attribute stops at his ceiling |
| summer plan (`chooseOffseason`) | `development.js` `DIRECTIONS`, UI `developmentView.js` | locks 60% (`skill`, `body`), 70-80% (`transition`, `maintain`) of the points | **free** | `skill` = the player picks 1-3 attributes (any of `CUSTOM_ATTRIBUTES`), `body` = speed/strength/stamina |
| growth boosts | `development.js` `BOOST_SOURCE_CAP`, `combineGrowthBoosts` | academy +0.2, mentor +0.15, coach +0.2, rehab +0.1, total x1.4 | their own | multiplies the summer budget. "Potential is never an input: a boost buys points faster, never past what he can become" |
| in-season training levels | `playerGrowth.js` `awardGrowth`, `GROWTH_AGE_TABLE` | **4 / 3 / 2 / 1 / 0 levels** a season (age <=21 / <=24 / <=28 / <=32 / older); 1200 XP a level | free | game XP -> levels, cycled through the focus's attributes, each stopped at its ceiling |
| weekly focus | `training.js` `TRAINING_FOCI` | one a week | free | **only shooting / defense / playmaking**: no rebound, strength, speed or paint |
| specialisation | `fragments.js` `buySpecialization` | one a week, redirects those levels | **2 fragments** | this week's levels go into an OWNED skill's family attributes (`SPECIALTY_ATTRIBUTES`) |
| intensive training | `fragments.js` `buyIntensive` | one a week | **3 fragments** | game XP x1.5 for the week (the season's level cap still binds) |
| skill gates | `skillTree.js` `skillAccess`, `ownAccess` | - | - | for a node that is `future` it already computes the ratings that must be raised (`raising`: the unmet gate lines, with athleticism/handle/offDribble broken into their trainable sources) |

**Findings.**
1. **Hole 1 (structural, in-season).** A hero with no skill cannot point a single in-season level at rebound, strength, speed or paint: the free focuses do not contain them, and the specialisation that does needs an OWNED skill (`specializeBlocker` -> `not-owned`). The young centre of the owner's example is shut out of exactly the attributes his gates need. Size: at most 4 levels a season (<=21), so it moves WHERE up to 4 points go, it adds none (the season's level cap and the ceilings are unchanged).
2. **The example is half wrong, and that matters.** The SUMMER already lets him do it for free: `skill` direction with rebound/strength/speed commits 60% of 26 points (about 15) to them, and the UI for it exists (`developmentView.js`). So a young centre does NOT have to wait several seasons; whether players DISCOVER that panel is a separate question (a Playtest question, not a code one).
3. **Hole 2 (efficiency).** Fragments are not a source of any growth boost, and the sources are capped per source with a x1.4 total, so a fragment source fits the existing structure exactly. But the lever scales with the age budget: +10% of 26 is +2.6 points at 21, +10% of 9 is +0.9 at 27, +10% of 4 is +0.4 at 30 (whole points: it rounds away). A veteran gets nothing from an efficiency boost, which is the owner's separate P1 (maintenance / transition / mentor), not this item.
4. Existing sinks are 2-3 fragments a week, so the whole weekly set is small next to the measured issue (about 32 a season after B233); the sink that can actually absorb a season's income has to be summer-sized.

**Proposal (P0, to be measured before any price or cap is set).**
- **A. Aim at a skill (closes hole 1).** The specialisation may be bought for a skill he does NOT own when `skillAccess` says `future` (his ceilings reach it): the week's levels go to the unmet gate ratings (`raising`, extracted from `ownAccess` into one shared helper so there is a single definition of "what this skill still needs"). `now` needs nothing; `potential`, `body`, `exclusive` are refused with the reason the tree already shows. Same price (2) and cadence (one a week) as today, no new state beyond the skill id already stored in `specialSkill`. Adds no points: levels per season and ceilings are untouched.
- **B. A fragment source for the summer budget (hole 2).** `fragments` becomes a source in `BOOST_SOURCE_CAP`, bought once a summer. Cap and price are NOT chosen here: both come from measurement (below). It cannot pass a ceiling by construction (`combineGrowthBoosts` only scales the budget; `developOffseason` stops at the ceilings).
- **Not in this item:** a fragment price for veterans (P1: maintenance, transition, mentor), skill-proficiency speed-up (P1), unlimited slots / above-potential / gold (rejected).

**Measurements to run before building B (and to size A):**
1. How often a summer's points are stopped by a ceiling, by age and Build (`growth-career.mjs`): if the ceiling already binds for most heroes at 25+, a boost buys nothing there and the cap should say so.
2. A against nothing for a young hero with no skills: where the <=4 levels go, and how many seasons earlier the first gate skill opens (time to `now` for a gate that needs rebound/strength/speed).
3. The fragment balance by season with A and B bought at candidate prices, against the issue per Build after B233 (about 32 a season): the price at which a normal player spends most of what he earns, not all and not none.
4. Whether players find the summer `skill` plan at all (Playtest, with the new Copy record).


### 18.x Plan A implemented: "aim a skill" (2026-12-07)

- Code: `js/reborn/aim.js` (aimable / aimBlocker / buyAim), `fragments.js` (ledger `specialAttrs`, `specialSlotBlocker`, `buyAimedSpecialization`, `AIM_MAX_ATTRIBUTES = 3`), `skillTree.js` (`aimAttributes`, shared with `skillAccess`), panel in `fragmentsView.js`.
- Rules: 2 fragments (SPECIALIZE_COST), one specialisation a week, only skills `skillAccess` says are `future`, at most 3 ratings, no extra levels, ceilings untouched; old saves without the field fall back safely; a rollover clears the aim.
- Measure (`scripts/measure/aim-effect.mjs`, 8 archetypes x 8 heroes, 999 fragments to isolate the effect): total levels are identical to control (no points added); levels move onto the missing ratings. Skills buyable sooner within a season: inside +4, rimProtector +0.5, the rest 0. Honest read: a modest lever, not a growth boost; real play affords ~16 aims a season at ~32 fragments, so it competes with the other sinks.
- Verified: 12 tests (`tests/rebornAim.test.js`), 11/14 mutations caught (the 3 survivors are equivalent: NOW skills have no ratings to raise, a plain buy can't share a week with an aim, the 3-cap lives in one constant now), browser QA `scripts/qa/reborn-aim.mjs` en/zh x desktop/mobile all pass.
- Plan B (summer fragment bonus) still needs measuring before any price or cap.

### 18.y Plan B measured: what a summer growth boost buys (2026-12-07)

`scripts/measure/summer-boost.mjs`: 8 archetypes x 14 real-machinery seasons, starter who trains; before each rollover the same card/log go through `developOffseason` at x1 / 1.1 / 1.2 / 1.4 (read-only). Rating steps bought per summer (rookie origin):

| age | x1 | x1.1 | x1.2 | x1.4 | +10% is worth |
|---|---|---|---|---|---|
| 19-21 | 25.6 | 28.5 | 30.6 | 36.2 | **+2.9 steps** |
| 22-24 | 18.6 | 20.5 | 22.3 | 26.0 | +1.9 |
| 25-27 | 9.9 | 10.8 | 11.6 | 13.3 | +0.9 |
| 28-30 | 3.8 | 4.3 | 4.6 | 5.4 | +0.5 |
| 31+ | 3.5 | 3.5 | 4.4 | 5.1 | ~+0.4 |

- **The ceiling does not bind.** Points stranded by ceilings are 0 in almost every band for rookie, undrafted and generational origins (one exception: undrafted at 25-27 strands ~2 points, and a boost strands ~0.4 more). So a boost converts to steps nearly in proportion, and by construction (`combineGrowthBoosts` scales the budget, never a ceiling) it can never pass one.
- **The lever is age-shaped, not Build-shaped.** +10% is ~6x bigger at 19-21 than at 28-30. A flat price would be a bargain for the young and a waste for veterans.
- **Suggested price rule (not built):** about 5 fragments per expected extra step, rounded: <=23: 16, <=27: 8, older: 3. One buy a summer, source cap +0.10 (a fragment source slots into `BOOST_SOURCE_CAP`; the x1.4 total still holds). A young hero spending 16 of ~32 a season leaves half for the tree and the weekly sinks; a veteran gets almost nothing from it, which is why veterans need the P1 sinks (maintenance, transition, mentor), not this.
- Not yet measured: whether it crowds out the tree (needs the full career economy run), and whether players find the summer plan at all (Playtest).

### 18.z Plan B implemented: "a bigger summer" (2026-12-08)

- Code: `js/reborn/summerBoost.js` (price by age, blocker, buy), ledger flag `summerBoost` in `fragments.js` (a WEEKLY field: read by `seasonDevelopment` before the rollover clears it), `BOOST_SOURCE_CAP.fragments = 0.1` in `development.js`, `contract.js` `seasonDevelopment` now passes `combineGrowthBoosts({ fragments })` (before this, NOTHING in Reborn passed a multiplier: the boost channel existed but had no caller), panel block in `fragmentsView.js`.
- Rules: once a season, +10% on that summer's points; price 16 (age <= 23) / 8 (<= 27) / 3 (older); refused for a hero whose next season is a real card (his summer growth does not apply, so it would be wasted) and the block is not even shown; it scales points, never a ceiling; the preview the player sees (`seasonDevelopment`) is the one the boost changes and the rollover applies.
- Economy (`SG_SUMMER=1 scripts/measure/season-growth.mjs`, 5 builds x 6 heroes x 5 seasons, auto mode, WORST CASE: the boost is bought first the moment the balance covers it): **no crowding out** (tree skills 4.6 -> 4.8, all skills 6.4 -> 6.6 at season 5); gain is modest: OVR at season 5 **+0.37 +- 0.10** (paired). The control arm piles up 146 fragments by season 5 even with the boost it still holds 99: the surplus is a general problem (the build's own tree saturates), the boost only eats ~16 a season, so the other sinks (P1: veteran maintenance, transition, mentor, proficiency speed-up) are still needed.
- Verified: 15 tests (`tests/rebornSummerBoost.test.js` + the empty-ledger shape), 13/13 mutations caught, browser QA `scripts/qa/reborn-summer.mjs` (a fictional hero buys for real; a historical hero with a real next card never sees the block).
- Not measured: whether players find it (Playtest).

### 18.u P1 veteran upkeep implemented (2026-12-08)

- Why: the summer boost is worth +0.5 steps at 28+, so veterans had no fragment sink, and the control arm of the economy run piled up 146 fragments by season 5. A veteran's budget is 3-5 points while his body slides ~10 a year; the free `maintain` plan holds back MAINTENANCE_RELIEF (30%) of next season's slide.
- Measure (`scripts/measure/upkeep-relief.mjs`, read-only counterfactual, an athlete on `maintain` from 27): body points held back a summer at relief 0.3 / 0.5 / 0.7 / 1.0 = 2.7 / 4.3 / 7.0 / 9.0 at 27-29, 3.0 / 6.0 / 7.7 / 11.0 at 30-32, 3.0 / 8.0 / 9.0 / 12.3 at 33-35. 1.0 is the whole slide: it would delete ageing, not slow it, so it is not offered.
- Rule: once a season, only under the `maintain` plan (so it is bought in the plan panel of the contract card, never in advance), the relief goes 0.3 -> 0.5 for that summer. Price by the age he was: 8 (<= 29) / 15 (<= 32) / 25 (older), about 5 fragments per extra body point held. A plan switched away keeps the purchase waiting (paid for the summer, not the plan) and the card says so.
- Code: `js/reborn/upkeep.js`, ledger flag `upkeep` (a WEEKLY field like `summerBoost`), `developOffseason({ relief })` (default = MAINTENANCE_RELIEF, bit-for-bit the old path), `seasonDevelopment` passes `relief: upkeepRelief(reborn)`, offer block in `developmentView.js` `planHtml`, click in `rebornView.js`.
- Real career (`veteran-career.mjs`, athlete from 24, upkeep bought every summer from 29): at 38 the body average is 74 vs 68 with free maintenance vs 61 with nothing; OVR only +1 (62 vs 61; 65 vs 64 at 36); 203 fragments over the career (~20 a year). A real but modest lever, and it takes a veteran's whole income, which is what a sink is for.
- Verified: 8 tests (`tests/rebornUpkeep.test.js`), 15/15 mutations caught, browser QA `scripts/qa/reborn-upkeep.mjs` (a fictional hero aged to 31 plays a real season to the contract card; the offer is absent until Maintenance is chosen; a real click pays 15; the free preview held nothing and the bought one held three body ratings).
- Still open: transition (craft) upkeep and the mentor sink; whether players find the plan panel at all (Playtest). The summer boost button lives in the in-season fragments panel, far from the plan panel: moving or repeating it there is a likely discoverability fix, not done.

### 18.v Discoverability follow-up: the bigger summer next to the plan, and never sold for nothing (2026-12-08)

- Problem: the summer-boost button lived in the in-season fragments panel, far from the contract card where the player chooses his summer plan. Now the same offer (one renderer, `summerBoostView.js`) is also in the plan panel of the contract card. The in-season panel is hidden once the season is done, so the two never show together.
- Found while QA-ing it: at 31 a real click paid 3 fragments and the preview stayed at 2 growth points (+10% of 2 rounds to nothing). Now the contract card measures what the boost would add (`summerGain.js`: `seasonDevelopment` with and without the flag, nothing edited): points 0 and steps 0 = `no-gain`, the button is disabled and the reason is VISIBLE text (a phone has no hover for a tooltip). Real numbers: age 20: +1 point / +1 step; age 24: 0 / 0. The in-season panel has no finished season to measure and does not judge; the click and the buy function use the same blocker (a refused click is still refused). `gainOf` is a thunk, measured only on a real click.
- Verified: 11 tests in `rebornSummerBoost.test.js`, 13 mutations caught WITH a green baseline asserted first (an earlier run of this very check had a red baseline and reported everything caught: baseline first, always), browser QA `reborn-upkeep.mjs` both flows (`QA_AGE=31` veteran: upkeep + disabled boost with its reason; `QA_AGE=19`: no Maintenance, no upkeep, boost enabled, a real click pays 16, growth points 27 -> 30).

### 18.w The late-game surplus is structural, not a missing button (2026-12-08)

Measured with `SG_SUMMER=1 SG_UPKEEP=1 scripts/measure/season-growth.mjs 4 12` (a player who buys the summer boost from season 1 and, from 28, the Maintenance plan plus the upkeep; 4 builds x 4 heroes x 12 seasons, age 20 to 31, auto mode; the weekly exits - intensive, specialisation, aim - are NOT in this policy). Per hero over 12 seasons: **460 fragments earned**. Balance at 31: scorer 347, defender 318, none 222, mixed 201.

- The tree is exhausted early: 7/7 skills by season 4-5 in every build, top proficiency at its cap by season 5 (75% of heroes at level 5, nobody short of it later).
- After that the only recurring spend is the two summer exits: 8 a year at 24-27, 11 at 28-29, 18 at 30+ (upkeep 15 + boost 3). Income is 25-50 a year. The balance climbs ~30 a year for the rest of the career.
- OVR plateaus at 27-28 and slides ~1 a year after, even with the upkeep bought every summer (75 -> 73 for none/mixed, 67 -> 66 defender): the upkeep slows the body, it does not hold the rating.
- So the earlier "veteran sink" fixed the veteran's missing OUTLET, but not the surplus: the surplus is that the build is finished at 24-25 and the income does not drop. A third summer button would not change that.
- What was NOT measured: the weekly exits. Specialisation (2 a week) steers XP into levels that are already capped by season 5, and aim only buys skills he does not own: both run out of targets once the card is full. So they are not a late-game sink either.
- Mentor sink: not built. Owner ruling Q1 (2026-12-02) keeps a mentor from adding any growth multiplier; the mentor's lessons already cost the normal study price when `?exp=mentor` is on; "a retired hero of your own becomes the next mentor" is a feature (it needs the retirement archive), not a sink.

Decision needed from the owner, see AGENT_CHAT 2026-12-08.

### 18.x Option 3 (carry fragments to the next hero) measured: it does not work, so it is not built (2026-12-08)

The idea: at retirement the unspent balance becomes a legacy fund for the next hero. What exists: `legacyRecord` (retirement.js) does NOT record fragments, so today a retired hero's balance simply vanishes; the new career is created in `rebornView.js` (`createRebornFromChoice`, with `getAccount`/`saveAccount` available) and a fund could be claimed there once per legend.

Before writing any of it, the effect of an heir arriving with +40 (20% of a 200 balance, capped) was measured: `SG_START_BAL=40 scripts/measure/season-growth.mjs 6 6`, 3 builds x 6 heroes, same seeds, paired per hero-season.

| season | skills 0 -> 40 | OVR diff (40 minus 0) | balance 0 -> 40 |
|---|---|---|---|
| 1 | 6.11 -> 6.28 | +0.17 +- 0.09 | 7 -> 21 |
| 2 | 6.39 -> 6.39 | 0.00 | 22 -> 47 |
| 3 | 6.56 -> 6.56 | +0.11 +- 0.08 | 46 -> 89 |
| 4 | 6.78 -> 6.67 | +0.22 +- 0.10 | 92 -> 141 |
| 6 | 6.89 -> 6.89 | +0.11 +- 0.08 | 191 -> 243 |

- The head start is worth about 0.1-0.2 OVR (noise) and no extra skills: the early game is NOT fragment-starved (a young hero has 6+ skills in season 1, most of them from the evidence, not from purchases).
- The fund is not spent: the balance gap grows from 14 to ~50 and stays. Inheritance would move the surplus onto the next hero and make it bigger; it is not a sink.
- A lossy fund (the retiring balance disappears into something) only works if the "something" has a use. Nothing in the economy has one after season 5: see 18.w.

So the late-game surplus has two real answers and no third button: taper the income once the build is done, or accept that late fragments buy only the cosmetic exits (legacy jersey 10, honour titles) and say so. That is a product decision (AGENT_CHAT 2026-12-08).

## 19. B233 plan 3 — pay for what he did, offline comparison of four rules (measured 2026-12-09; NO production rule changed)

**Question** (owner): can the fragment award stop depending on a Build label, so an ordinary defender is not subsidised and an excellent one earns like an excellent scorer? Compare, on the SAME games: the original single bar (R0), production today (R1, plan 1's per-Build bars), and a contribution rule (plan 3). Real engine records only, nothing invented.

**Data** (all through the real game flow, nothing bought, production rules unchanged): `scripts/measure/fragment-corpus.mjs` → every game's box line (`min pts reb oreb ast stl blk tov fgm fga tpm tpa ftm fta pf`, the shot-zone log, `created`), Game Score, role, Build (the game's own `buildOf`), result, `decided`, and what production actually paid. 8 custom archetypes + **real historical shooters** (3-point share ≥ 40%, 36%+, PG/SG/SF; `buildOf` does classify them `shooter`, so "no real shooter data" is solved) + real bench players as a control. Corpus 1: 122 heroes × 3 seasons, 28,831 games. Corpus 2 (new seeds, 5 seasons, the plan's bars frozen): 122 heroes, 48,170 games (the historical heroes are picked deterministically, so for them only the games are new). `scripts/measure/fragment-league.mjs`: 4,705 rotation nights of real era teams in the engine, the engine league's own per-36 distribution. `scripts/measure/fragment-rules.mjs` replays the rules; **R1 reproduces what production paid on 100.0% of both corpora** (the replay is exact).

**The rules.** R3 = a night is a standout when ANY dimension (scoring, playmaking = 0.7·ast + 0.3·chances created, rebounding = 0.7·oreb + 0.3·dreb, defence = stl + 0.7·blk), per 36 minutes with minutes floored, net of his turnovers, clears a bar. A game pays at most once however many dimensions fire (no event is rewarded twice). Fouls are not charged (the league rows carry none; the 36-minute scale already prices foul trouble).
- R3a: bars from the corpus's own role averages. R3d: the engine league's top q% for every dimension. **R3e**: the same bars per dimension, but each dimension's bar set so that the best quarter of the hero-seasons of its specialty earns the same T per 82 from it (the label picks whom to calibrate on, never pays); T set so the pooled issue equals R1's. R3f: R3e plus a fifth dimension, Game Score per 36, calibrated on the all-rounders.

**What was found (corpus 1, minute floor 12; corpus 2 in brackets where it differs by more than 1):**

| | R0 | R1 (production) | R3e | R3f |
|---|---|---|---|---|
| pooled issue per hero-season (82 played) | 14.7 | 14.7 | 14.7 [15.5 vs R1 15.7, frozen] | 14.8 |
| paid for an ORDINARY night (no dimension above the league's p75) | 4.8% | **3.7%** (defender 7.6%) | 0% | 0.8% |
| league-ELITE nights (a dimension at p98+) left UNPAID | 72% | **52%** | 25% [25%] | 33% |
| best / worst quarter of organizers, per 82 | 7 / 7 | **21 / 21** | 5 / 20 [7 / 20] | 2 / 14 |
| ... defenders | 8 / 8 | 17 / 19 | 18 / 27 [20 / 27] | |
| ... scorers | 10 / 30 | 6 / 20 | 8 / 22 [9 / 23] | 8 / 26 |
| income spread p90/p10 over hero-seasons | 13.5x | 12.0x | 5.0x | 8.6x |
| custom archetype groups, per 82 (allround / playmaker / scorer / sniper / defender / rebounder / inside / rimProtector) | 22/6/17/27/9/21/25/9 | **18/19/11/18/19/19/15/20** [18/19/14/20/21/19/16/20] | 10/11/14/13/18/20/22/24 [10/12/15/15/18/21/23/26] | 13/7/14/16/16/21/26/23 |
| real historical shooters / bench, per 82 | 8 / 4 | 6 / 3 | 9 / 6 | 8 / 5 |
| bench / rotation / garbage role, per 82 | 9/7/5 | 8/13/3 | 8/11/5 [9/12/5] | 7/10/4 |
| paid games that were garbage-time-heavy (decided >= 40% of the minutes) | ~0% starters; role garbage 77% | role garbage 82% | role garbage 73% | 76% |

**Reading.**
1. **R1 does what the owner warned about**, though the corpus cannot say how much: organizer/defender pay is flat inside the Build (21/21, 17/19: the best organizer and the worst earn the same), 3.7% of its paid nights are ordinary ones by the engine league's own standard, and half of the league-elite nights go unpaid (organizers 50%, rebounders 71%). Its strength: custom archetype groups sit in a tight 11–21 band, replicated on corpus 2. **Its bias is now the other way**: scorers 11–14 and the real shooters 6–7, against defenders 19–21 (R0 had scorers 17–20, defenders 9–11).
2. **R3e removes the subsidy and follows performance**: 0% ordinary nights, organizers 5 → 20 by quality, elite nights paid 75% (the unpaid quarter is mostly organizers, by design: the engine's playmakers post 7–10 per 36 against a league median of 1.3, so the playmaking bar has to sit at the league's top 1.4% to keep their income level). It held **out of sample with frozen bars**: pooled issue within 1.3%, tops 20–28 per 82, ordinary 0%, elite unpaid 25%.
3. **But no rule wins on every owner criterion.** R3e widens the archetype spread to 10–26 (R1: 11–21): **all-rounders drop to 10** (nothing elite in any one dimension), big men rise to 22–26 (two dimensions can fire). R3f lifts all-rounders to 13 but takes playmakers to 7 and leaves 33% of elite nights unpaid: it moves the problem, it does not solve it. Equalising archetype incomes and paying by performance pull against each other.
4. **Limits of this evidence.** (a) The custom archetypes are all specialists: the bottom quarter of every Build is still far above the league median in its dimension (organizers 7.0 vs league 1.3), so "an ordinary defender earns little" cannot be shown from heroes, only from the night-level test. (b) The team-margin regression (signed margin on events, within hero-season, minutes controlled) is tight (SE 0.03–0.14) but is association, not cause: it gives offensive rebounds a NEGATIVE value (a team that misses more gives its big more of them), fouls −2.5 and turnovers −2.6 points each against Game Score's −0.4 and −1.0; it was not used to choose any rule. (c) Real NBA per-36 rates were tried as the yardstick (R3c, removed): the engine runs hot in assists and steals, so it pays playmakers 56% of their games and scorers 9%: a real-league bar does not transfer. (d) `created` is null in old reports and for non-passers; the rule treats it as 0 (assists alone then), which pays old-save playmakers less. (e) The minute floor matters: 20 gives benches 3 per 82 (R1: 10), 12 gives 8, 8 pays garbage-time scrubs more than R1; 12 is the compromise.

**Recommended parameters if plan 3 ships (R3e, calibrated at minute floor 12):** per 36 with minutes floored at 12; bars net of turnovers: scoring 13.17 (rarity 16.0% of the league's nights), playmaking 11.79 (1.4%), rebounding 4.48 (7.2%), defence 3.85 (4.7%); scoring = pts + 0.4·fgm − 0.7·fga − 0.4·(fta − ftm); one standout per game; no other change to what `fragments.js` pays (rivalry, title, duel stay).
**Recommendation: do NOT replace R1 yet.** R3e is the better rule on "pay follows what he did" and held out of sample, but it makes all-rounders the worst-paid archetype (10 vs 18) and rewards big men by double-counting two dimensions; shipping it trades one Build bias for another. The honest options for the owner: (A) keep R1 and retune only its drift (scorers/shooters, a pure margin change, no new system); (B) R3e as is (accepting all-rounders at ~10 per 82); (C) one more iteration to find an all-round dimension that does not rob the specialties (R3f's first attempt did not). Whichever is chosen, the next gate is a real playtest of whether the fragment flow FEELS fair, not another offline pass.

**Reproduce:** `FC_GROUP=<g> FC_OUT=/tmp/fcorp node scripts/measure/fragment-corpus.mjs 12 3` for scorer playmaker defender rebounder allround sniper rimProtector inside (and `16 3` for hist-shooter hist-bench; `FC_SEED=v2 ... 12 5` for corpus 2), `FL_OUT=/tmp/fleague node scripts/measure/fragment-league.mjs 30`, then `FR_FLOOR=12 node scripts/measure/fragment-rules.mjs` (add `FC_LOAD=/tmp/fcorp2 FR_BARS="13.17,11.79,4.48,3.85"` for the frozen out-of-sample run).

## 20. Fragment economy — maintenance (final owner decision A)

Keep R1. Scorer +5 → +4.8, shooter +3.5 → +3; no other bar, reward, spending, trust, minutes or status change. Use the *recorded* reasons as the before-ledger and the production award function for after. Budget for this narrow correction: ≤2% additional total game awards in each archive. The half-point scorer easing alone with the shooter change would add over 4% in both. Do not compensate by cutting another Build.

| Existing played-game archive | Total game fragments, before → after | Scorer standouts | Shooter standouts |
|---|---:|---:|---:|
| 28,831 | 6,198 → 6,299 (+1.63%) | 1,826 → 1,908 | 115 → 134 |
| 48,170 | 11,267 → 11,458 (+1.70%) | 3,722 → 3,884 | 201 → 230 |

Reproduce with `node scripts/measure/fragment-final-replay.mjs /tmp/fcorp /tmp/fcorp2`. This is a replay of 77,001 recorded player-games, not a new simulation or a lifetime income forecast. No game lost a paid reason. Accept the organizer low/high quartile plateau (~21 / 21 in corpus 1). R3e: **MEASURED — DEFERRED** pending human playtest; §19 is the historical comparison, not an open call for more R3f/C iterations.

The requested attribute-training item (called B231 in the decision, actually B234 in this backlog) is **closed as covered**: weekly focus and aimed specialization redirect existing earned levels; the free summer skill plan directs 60% of the budget at 1–3 attributes; B234 can increase that budget by 0.10 once per season within the existing multiplier and attribute ceilings. Freeze the ≤23 / 24–27 / ≥28 prices at 16 / 8 / 3. No extra button, currency or unrestricted attribute purchase. Human playtest, not further offline optimization, is the next economic acceptance gate.

## 21. B219 A — fragment-sink audit: what the existing sinks actually absorb (measured 2026-12-15; no rule changed)

**Scope note.** The original B219 A order (2026-12-06) was "audit what the specialised training / proficiency / prep / mentor already absorb before designing an attribute sink". Since then B234 shipped the attribute sinks (aim §18.x, summer boost §18.z, upkeep §18.u) and §20 froze the economy pending playtest. This is therefore the closing audit of that order, run on the current sink set: it sizes the remaining surplus, it does not design or price anything new. Measured on `ec341aa4` (the claim commit); no production code changed.

**Every fragment sink in the code** (Reborn career fragments only; account fragments are a separate, non-convertible currency, `fragments.js` header):

| sink | price | cadence / cap | where |
|---|---|---|---|
| skill-tree unlock | T1 2 / T2 4 / T3 8 (39 nodes, 164 for the whole tree) | once per node; 7-slot card, gates, prerequisite | `js/data/skillTree.js`, `js/reborn/skillTree.js` |
| skill preparation | 1 at a time up to the node's price | per node; counts toward unlock, **refunded** if the skill arrives another way | `js/reborn/skillPrep.js` |
| intensive training | 3 | 1/week, needs that week's focus | `js/reborn/fragments.js` |
| specialisation (owned skill) / aim (future skill) | 2 | 1/week, **one shared slot**, needs focus | `fragments.js`, `js/reborn/aim.js` |
| study (practice = proficiency XP ×1.5, learn = fewer qualifying games) | 2 | 1/week | `js/reborn/study.js` |
| mentor study | 2 | **same slot and price as study** — adds zero capacity | `js/reborn/mentorship.js` |
| summer boost (+0.10 budget) | 16 (≤23) / 8 (≤27) / 3 | 1/season | `js/reborn/summerBoost.js` |
| veteran upkeep (relief 0.3→0.5) | 8 (≤29) / 15 (≤32) / 25 | 1/season, maintain plan only (age 27+) | `js/reborn/upkeep.js` |
| legacy jersey | 10 | 1/season, identity revealed | `fragments.js` |
| career honours (4 titles + frame) | 4+5+5+6+8 = 28 | once per run each, evidence-gated | `js/collectibles/legacyCosmetics.js` |

Proficiency itself spends nothing (XP from real use, Lv5 cap, `proficiency.js`); study is its only fragment lever. Rule-derived weekly capacity: a season is 82 games = 21 weeks (4 games/week), so intensive+specialise+study can take at most 21×7 = **147/season** — several times any build's income. The question is never raw capacity; it is whether the targets still exist.

**Measured** (`scripts/measure/fragment-sink-audit.mjs`, raw output `scripts/measure/fragment-sink-audit-2026-12-15.txt`): season-growth's flow and arms — 6 builds × 8 rookies (age 20) × 5 seasons, Automatic, nothing pinned — under two policies. `tree` = §18.z's policy (summer boost first when affordable, then every fragment into the build's next node: unlock, else prepare). `max` = a diligent maximal spender (weekly focus; tree unlocks first; intensive/specialise-or-aim/study every week a legal target exists, priority rotating by week; legacy/honours from leftover; prep only from surplus ≥20). Mentor study and upkeep are not exercised (mentor shares the study slot; upkeep needs age 27+, these heroes end at 24 — §18.w measured the late career); their capacities above are rule-derived, not measured.

`tree` policy, mean per hero (income/season averaged over 5; balance = end of season 5):

| build | income/season | spend/season | of which prep (5 seasons) | summer (5 seasons) | balance s1→s5 |
|---|---|---|---|---|---|
| scorer | 38.8 | 23.1 | 74.8 | 36 | 0 → **79** |
| playmaker | 47.5 | 16.4 | 13.0 | 68 | 9 → **156** |
| defender | 32.6 | 14.8 | 14.0 | 60 | 6 → **89** |
| rebounder | 35.2 | 13.2 | 3.9 | 52 | 10 → **110** |
| mixed | 45.8 | 32.7 | 133.9 | 24 | 0 → **66** |
| none (no branches) | 36.0 | 14.4 | 0 | 72 | 9 → **108** |

`max` policy: **every build ends season 5 at balance 0–1**, spending 32.0–47.2/season, almost all of it weekly (specialise/aim ≈ 21–30/season in seasons 3–5, study ≈ 13–22 where a signature target exists, intensive only ≈ 0–6 — income trickles in 0–2 a game, so the 3-fragment sink is the one most often crowded out). Legacy jersey, honours and summer boost got **0 in every max arm**: weekly spending starves saving for anything priced ≥10. That is a policy artefact, but a real one — a player who buys weekly never accumulates the 16 for a young summer boost.

**Reading it.**
1. **The surplus is real but policy-shaped.** A tree-focused player (the §16/§18.z spender) finishes season 5 holding 66–156 fragments and still gaining roughly income − 8 (the ≤27 summer price) ≈ **+24 to +40/season** with nothing left in his branches to buy: single-branch builds (playmaker/defender/rebounder) exhaust prep after season 1, scorer after season 3, mixed (all six branches) after season 4. This matches §18.w's 12-season structural finding at the 5-season mark.
2. **Prep is parking, not absorption.** Mixed "spends" 133.9 on prep over 5 seasons, but prepared fragments are refundable and most prepared nodes can never be unlocked into a full 7-slot card (card is 7/7 from season 1–2 in scorer/mixed). Counting prep as a sink overstates absorption by exactly that amount.
3. **Weekly sinks can absorb everything — after their targets saturate.** `max` proves capacity is not the constraint: balance ≈ 0 for all builds. But by season 3–5 the card is full (6.4–7.0 skills; playmaker/defender/rebounder 4.5–6.6, still buying specialisation weekly), top proficiency is Lv5 for scorer/mixed/rebounder, and in-season levels are capped (4/season young, fewer later) — specialise/study keep taking 2/week long after they steer or accelerate anything measurable. Absorption ≠ usefulness; the audit cannot say players *will* spend this way, only that the exits exist.
4. **What saturates, in order:** tree unlocks (season 1–2, slot-bound) → prep (season 1 single-branch, 3–4 multi-branch) → proficiency/study targets (Lv5 by season 5 for offensive builds; defender/playmaker top level only 1.0–3.4, their study spend already collapses to 0–1.3/season by season 3–5 because they have no signature practice target) → honours (28, once) → legacy (10/season, cosmetic). Never saturating: weekly specialise/intensive (target = any owned family skill / any focus), summer (price falls to 3), upkeep (price rises to 25, §18.u).

**Size of the unabsorbed surplus, and what would absorb it (options with sizes, not decided — §20's freeze and playtest gate stand):**
- Under tree-focused play: **~25–40 fragments/season** from season ~3 onward, balance 66–156 by season 5. A recurring sink would need to take roughly that much per season to hold the balance flat; a one-off sink would need to be ~100+ to clear a season-5 balance and would refill in 3–4 seasons.
- Under maximal weekly play: **~0** — no additional sink is needed for absorption; the open question is whether weekly purchases still *feel* worth 2–3 fragments once levels/proficiency cap, which is a playtest question, not a measurement one.
- The gap between the two policies is the finding: the economy already contains enough exits; the surplus belongs to players who only value the tree/summer exits. Any future decision (taper income once the build is done, cosmetic/honour exits at ~25–40/season, or accept the pile) should be sized against ~25–40/season, per §18.w/§18.x's earlier conclusion.

**Limits:** custom rookies only (no historical heroes, whose income differs, §19); age 20–24 only (upkeep and the 25-fragment price are rule-derived here, measured in §18.u/§18.w); Automatic mode with a weekly focus in `max` (the focus itself is free and may lift growth/income slightly vs §16's no-focus auto — `max` incomes run 32–47/season vs `tree` 33–48, so the effect is inside the build spread); 8 heroes/build, means only in the table (raw per-hero rows in the .txt's source JSONs were per-arm files; the .txt keeps the full per-season report). Refunds measured 0.0/season in all arms (no prepared skill arrived by evidence during the run).

## 22. B215 item 2 — historical heroes over several seasons (measured 2026-12-15; no rule changed)

§9's audit covered custom builds; its part A starting pool mixed historical+fictional heroes from one era, unlabelled, season 1 only. This is the historical path, same yardsticks throughout (`skillAccess` states, the greedy buyer in tier order buying every `now` node each season, 12 seasons, §9 part D calibration; fragment price and the 7 slots not modelled — eligibility, not affordability or loadout). Script `scripts/measure/skill-tree-access-historical.mjs`, raw output `scripts/measure/skill-tree-access-historical.txt`. Entry is the game's own: a historical hero is a bench-pool row (mpg < 12, gp ≥ 10) of a start era, and each later card is his real card for that season (past his real career, his last real card aged; no ceilings). H1/H2 are exact censuses of all 577 bench-pool heroes across the 7 eras; H3 runs the full growth machinery (§9 part B's loop verbatim: 82 games/season, shooting focus, `rolloverSeason`) on a deterministic OVR-quantile sample of 24 per era (168 careers); C reruns §9 part B's 24 stock custom careers through the same loop — its per-node reached counts match `skill-tree-access.mjs` part B exactly (39/39), which is the yardstick check.

**Measured headline: a historical hero reaches about half the tree a custom build does.** Nodes bought per hero over 12 seasons (greedy, eligibility only): historical grown sample **median 14, p10 10, p90 21** (max 30) vs custom stock **median 27, p10 19, p90 34** (max 36). On real cards alone (H2 census, no growth) the historical median is **10** (p90 20); growth adds roughly +4 at the median. Era medians (grown): 1986: 12, 1995: 14, 1996: 15, 2001: 12, 2008: 14, 2016: 16, 2023: 18. The gap is mostly the starting point, not the rules: custom heroes start at 19 from archetype templates built near the gates; bench heroes start at median age 21–22 with bench ratings, and most have only 2–3 real seasons in the data (median), after which the aged last card declines. This is a distribution difference between two entry paths, not by itself a defect — but see the dead branches below.

**Five nodes no sampled grown historical career ever bought** (34/39 reached by someone): the whole `bully_step → mountain_slam → poster_slam` chain, `rim_wrecker`, and `chase_down_block`. The census sharpens it: on real cards, **no hero of all 577** ever buys `bully_step` (so its chain is dead on this path, not rare), `mountain_slam`, `poster_slam` or `rim_wrecker`; `chase_down_block` is bought by under 0.5% and `not_in_my_house` by 1%. Custom stock buys `bully_step` 16/24 and `rim_wrecker` 9/24, so these branches are alive only on the custom path (and for curated stars who hold them innately). `bully_step` is the odd one: season 1 reads `future` for 83% of the census and `now` for 0% — its retention gate (strength 72) is what bench cards lack, and neither the real arc nor this growth loop (shooting focus) ever closes it. Whether a strength-aimed training path would is not measured here; the `future` label assumes the whole development budget aimed at that node (§9), which is generous by design. Near-dead on this path too: `pnr_master` 4%, `rebound_maniac` 6%, `death_wrap` 7%, the handle chain (`uncle_drew`/`big_dipper`) 7% (grown sample). The universally reachable core is the craft/mid/shooting nodes: `teardrop`, `high_floater` 100%, the lean-in/bank/slowmo/soft-touch group and `skyhook` 98–99%.

**Calibration: the permanent label is almost, not perfectly, permanent for historical heroes.** Season-1 own state (chain owned) vs ever bought: `now` 90% (census and grown sample alike; custom 95%), `future` 11% on real cards / 25% grown (custom 67% — `future` is a much weaker promise on this path, because the real arc usually declines instead of developing), `potential` **1%** (41 of 3,988 census hero-nodes; 18 of 1,227 in the grown sample; custom 0%), `body` 0%. The wrong "no"s concentrate in `stepback` (23 of 41 census, 12 of 18 grown): its gate reads derived ratings (handle/off-dribble), and a real later card can jump those past what the season-1 development budget allowed. So §9's "potential = no fragments" refusal is right ~99% of the time here, with a small, named exception class. Windows also close: 8% of hero-nodes are `now` in season 1 but permanent by season 12 (age/decline), against 0.2% opening the other way — on this path, waiting loses eligibility far more often than it gains it.

**Era caveat (measured, cause not investigated):** 2016+ bench rows carry two rating scales side by side (OVR 40s for 11/74 and 27/109 heroes, 66–78 for the rest). Split out, the low-scale heroes buy a real-card median of 7–8 nodes vs 16 for the high-scale ones in the same era, so the 2016/2023 era medians mix two populations and should not be read as "modern bench players reach more" without that split. Pre-2016 pools are single-scale (OVR medians 41–43).

**Limits:** eligibility only (no fragments, slots, or player choice; the greedy buyer takes everything, so counts are ceilings on what a career could hold, and the 7-slot loadout binds long before 14); one growth profile for every hero (30 min, same line, shooting focus — a strength/block-aimed path would move the power/defense branches, unmeasured); H3 is a 24-per-era OVR-quantile sample, not a census (H1/H2 are censuses); 2023-era heroes have at most 2 real seasons in the data, so their later cards are the aged last card plus growth; ageing of the body inside `reachablePoints` is still not subtracted (B215 item 1, untouched). No gate, price or rule was changed; whether the dead-on-this-path branches are acceptable specialist content or want a historical-path answer is an owner decision this measurement only sizes.

## 23. B215 item 1 — subtracting body ageing from `reachablePoints` (measured 2026-12-15; no rule changed)

§9's `future` verdict grows a card by `reachablePoints` (whole development budget to the skill's age limit, cap 33, split across the ratings to raise) and deliberately does not subtract ageing, because the verdict feeds a hard "no fragments" refusal. This sizes that looseness. Script `scripts/measure/skill-tree-access-ageing.mjs`, raw output `scripts/measure/skill-tree-access-ageing.txt`; new script rather than extending the Task 3 / item 2 scripts, because it needs a per-attribute gain neither can express, but the yardsticks are theirs verbatim (greedy buyer, 12 seasons, season-1 own state with the chain owned vs ever bought; custom = Task 3 B stock 24 + C tuned 12, historical = item 2's 24-per-era sample of 168, plus season-1 flips on the full 577-hero census). Yardstick check: V0 (production) reproduces §9 part D (custom `now` 485/514 = 94%, `future` 486/660 = 74%, `potential` 0/230) and §22 (historical `future` 903/3542 = 25%, `potential` 18/1227 = 1%), and the script's own-state replication matches production `skillAccess` on 22,503/22,503 census hero-nodes (3 innate-owned excluded).

**The deduction, and gross vs net.** `developmentBudget` is gross points: `buildPlayerCard` ages the base card first (`ageCard`) and applies growth deltas on top, and `developOffseason` spends points at `stepCost` without subtracting decline — ageing is netted nowhere. The one offset is opt-in (the `maintain` summer plan holds back 30% of next season's body-class decline); the audit harness runs no summer plan, so none is credited. V1 (full-horizon): per rating to raise, `gain_i = reachablePoints + agingTotal(attr_i, age, horizon)` with `js/reborn/aging.js` classes over the same horizon `reachablePoints` uses (33 for every node in practice: the lowest skill age limit is 33). The grown card keeps `atCeilings` semantics (never past a ceiling, never below today's rating — the deduction only shrinks the upside). V2 (peak-net sensitivity): `gain_i` is the best net over every birthday up to the horizon, since a skill only has to be bought once at its peak, not held at 33. Both stay generous as today: budget points count as rating points 1:1 (an elite step really costs up to 4), the whole budget is assumed aimed at this one node, and lines already met today are not decayed.

**How loose is "loose"?** From 19 the budget to 33 is 192 points (96/rating with two to raise, 64 with three); the ageing deduction to 33 is at most 16.0 (stamina/wind), 12.6 engine (rebound/steal), 8.0 legs (speed), 6.8 skill, ≤1.0 body/craft/mind, 0 shooting. Over season-1 `future` hero-nodes the mean deduction is median 6.8 points/rating in both cohorts — 4% of `reachablePoints` at the median for custom (p90 23%), 6% for historical (p90 36%). The deduction only bites where the remaining budget is already thin: older heroes, many ratings to raise, fast-ageing attributes (the flipped nodes are the speed/athleticism branches: `coast_to_coast`, `poster_slam`, `chase_down_block`, `glove`, `crossover`, `euro_step`, `rim_rush`).

**Flips at season 1, against full-career ground truth.** Custom (age 19): **0/660 flips** under either variant — ceilings bind long before the budget does, so the looseness is not load-bearing on this path at creation. Historical sample: V1 flips **258/3542 (7%)** of `future` verdicts to `potential` (census 914/12164, 8%); of the flipped, **6 were later bought (false refusals) and 252 never were in 12 seasons (correct refusals)**. V2 flips **164/3542 (5%)** (census 550/12164), **3 false / 161 correct**. In calibration terms V1 moves historical `future` precision 903/3542 (25%) → 897/3284 (27%) and permanent verdicts among all later buys 18/2498 (0.7%) → 24/2498 (1.0%); V2 → 900/3378 (27%) and 21/2498 (0.8%). The false refusals concentrate at season-1 ages 22–26 (all 6 under V1; none ≤21 or 27+) and in `giant_stride`/`stepback`/`uncle_drew`/`crossover`/`lob_finisher`. A false refusal here only denies fragment *preparation* (`prepareBlocker`); buying later when the node turns `now` stays open.

**Where it does bite: mid-career audit points.** Re-judging not-yet-bought `future` nodes at later season starts, flip rates climb with age — custom V1: season 5 (age 23) 14/290, season 9 (age 27) 27/129 (21%), season 12 (age 30) 21/91; historical V1: season 5 (med 26) 332/1897 (18%), season 9 (med 30) 176/562 (31%). Almost none of those flipped nodes were bought afterwards in the harness (custom 0 at every audit point; historical 1/332 at season 5, 0 later) — but the remaining window is short (custom careers end at 31, before the 33 horizon), so "never bought" there is weaker evidence than at season 1.

**The trade-off, for the owner (not decided here).** Keeping V0 costs some false hope: ~7% of historical season-1 `future` labels (and ~20–30% of mid-career ones) name nodes the ageing body will not reach, and fragments prepared for them sit parked (refundable, §21) rather than spent. Adopting V1 buys that back at 6 false preparation refusals per 258 flips on the historical path and zero measured cost on the custom path at creation; V2 keeps most of the gain (161/252 of V1's correct refusals) at half the false refusals (3 vs 6), and is the variant that matches "bought once at the peak" semantics. Either deduction is a per-attribute change inside `ownAccess` (the scalar `reachablePoints` cannot express it), and crediting `maintain` relief would soften body-class deductions by up to ~30% for maintain choosers. Limits: eligibility only (no fragments/slots/player choice, shooting focus for every hero, as §9/§22); 12-season ground truth vs a 33 horizon; historical real cards already carry real decline, so for that path the deduction approximates the real arc rather than a simulated one. No production code, gate or price was changed.
