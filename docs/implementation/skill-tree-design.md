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
  - **S5 follow-up — where does the overshoot come from? (2026-12-05, Code Puppy, B204; `scripts/measure/skill-tree-s5-split.mjs`)**. Read-only; no rule, price or number was changed.
    - **The recorded numbers are stale.** Re-running `skill-tree-s5.mjs` on current main gives Δpts **+1.74** (not +2.57), checksum 10518 (not 12248): the engine moved underneath it (coaches, fatigue wear). The script's own attribution on that run: Δmin +1.43/game, signature uses +0.70/game (≈ +0.35 pts by the 0.50/use rule).
    - **The verdict metric was wrong, not (only) the tree.** S5 judged *hero* points/game against the M1b envelope (≈ +0.6). An active use forces the ball to the hero, so most of his extra points are moved from teammates. The envelope is a *team* number.
    - **Method.** Before every game the hero's coach trust is reset to a constant (60), so role and minutes are identical in both arms (Δmin ≈ 0, checked); the only difference is ONE tree node on the card, equipped as the real unlock does. Per node: up to 10 heroes (of a pool of 30) that meet its ability gate, 50 games each, same seeds, 39 nodes, ≈ 20k games. Pooled game-level SE, no pairing credit.
    - **Result, all 39 nodes (trust pinned):** hero Δpts **+1.37 ±0.05**; **team Δpts +0.52 ±0.14** (inside the envelope); team margin **+0.04 ±0.13** (no measurable effect on winning).

      | branch | nodes | hero Δpts | uses/game | **team Δpts** |
      |---|---|---|---|---|
      | Three | 5 | +3.26 ±0.16 | +1.90 | **+1.26 ±0.39** |
      | Mid-range | 10 | +2.34 ±0.10 | +1.66 | +0.74 ±0.26 |
      | Paint | 14 | +0.95 ±0.08 | +0.66 | +0.40 ±0.24 |
      | Defense / Playmaking / Rebound | 4 / 4 / 2 | ≈ 0 | 0 | ≈ 0 (±0.5, see below) |

    - **It is not stacking, it is saturation.** One shooting node already takes 1.7-1.9 of the 2 shared uses. Equipping a 2nd adds ≈ +0.4 hero pts and ≈ +0.05 uses; a 3rd adds ≈ 0 (12 heroes: hero +2.84 → +3.21 → +3.24; in a 4-hero run the 3rd node's numbers are identical to the 2nd's, i.e. it never fired). The budget works as designed.
    - **Consequence for Build: shooting nodes are interchangeable.** Any one saturates the budget; team Δpts by tier is T1 +0.51, T2 +0.53, T3 +0.50 (±0.2-0.3). **The 8-fragment T3 is not measurably stronger than the 2-fragment T1.** Hero Δpts by tier +1.44 / +1.12 / +1.65 is not monotonic either.
    - **18 of 39 nodes show no effect on hero or team points** (all of Defense, Playmaking, Rebound, and 8 Paint nodes with < 0.3 extra uses). For the defense / rebound / playmaking nodes that proves nothing: their value would appear in points allowed, steals, blocks, rebounds or created shots, which this run does not read (its margin SE of ±0.4 per branch cannot see a small defensive effect). **Not dead, not proven alive.** `blind_pass` is the only node that clearly changes the hero line (−0.93 ±0.34 pts: a passer shoots less).
    - **What this does NOT show.** The Three branch team Δ (+1.26 ±0.39, 5 nodes) may sit above the envelope; its 2σ range is 0.5-2.0. Not enough to nerf, not enough to clear. One hero pool (seeds `s5s-0..29`), one trust (60), one season stage.
    - **Open product points (owner):** (1) judge S5 on team points and margin with trust pinned: the tree then reads PASS-with-caveat (+0.52 ±0.14 ≤ 0.6) instead of FAIL; (2) the hero's own line still rises by ≈ +1.4 pts, which feeds the trust → role → minutes loop (S5 saw +1.43 min/game) and awards: is "skills make you look good" acceptable as is?; (3) tiers and branches do not differentiate: should T2/T3 do something T1 cannot (a different trigger, not a bigger number)?; (4) the non-shooting nodes need their own metric before anyone judges them.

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
