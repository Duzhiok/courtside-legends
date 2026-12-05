# B200 — skill description audit, first slice (text only)

Date: 2026-12-04. Scope: descriptions only — `desc`/`descEn` strings in
`js/data/skills.js`. No strength, gate, price, trigger, or engine change
(B201 concluded "change no rule"; this slice changes no rule either).

Tree: 39 nodes (`js/data/skillTree.js`, re-exported by `js/reborn/skillTree.js`;
`js/data/skills.js` holds 99 `SKILL_PACKS`, the tree uses a subset).
Every tree skill was checked against the engine readers below.

## Shared mechanisms (read once; the per-skill table cites these)

- **Offense signatures (29 nodes).** `trySignatureOffense` (`js/data/skills.js:2405`):
  random proc on the holder's own shot, zone-filtered by `signatureZone`
  (`:2189`); on proc, `signatureEffect` (`:2380`) keeps the chosen shot's zone
  and adds the pack's `makeBoost` + `openBoost`. Also fireable on purpose via
  `fireSignature` (`:2399`, M1b) — that is the tree's `interface: "active"`.
  Extra per-shot make bonuses live in `skillMakeBonus` (`:2900`) and openness
  in `skillOpennessDelta` (`:3060`).
- **Defense signatures.** `trySignatureBlock` (`:2455`, `blockBoost`),
  `trySignatureSteal` (`:2479`, `stealBoost`); flat bonuses
  `skillStealBonus` (`:3126`), `skillDefenderTovBonus` (`:3168`),
  `skillOnBallWrapPressure` (`:3144`, stamina tax),
  `skillBlockResist` (`:3250`), `isMobileChaser` (`:3038`).
- **Pass skills.** `skillKickOpenBonus` (`:3263`), `skillKickMult` (`:3293`),
  `skillPassCareTov` (`:3311`, called from `js/engine/sim.js:1268`),
  `skillPassWeight` (`:3339`, called from `js/engine/sim.js:4595`).
- **Rebound skills.** `skillReboundMult` (`:3396`) +
  `isBlueCollarRebounder` (`:3387`); active crash move in
  `js/reborn/activeSkills.js` (`ACTIVE_OFFENSE`).
- **Retention ("老了会失去").** `SKILL_ATHLETE_GATES` (`:1170`) +
  `canRetainSkill` (`:1310`) + `SKILL_AGE_DROPS` (`:1203`). Bought skills are
  never pruned; the gate bites innate/awakened skills.
- **Awakening evidence is not an in-game effect.**
  `js/career/player/signatureAwakening.js` `ZONE_MOVES` says how
  `dream_shake` / `fadeaway` / `stepback` / `splash_spot` are *earned*; the
  in-game effect is the proc above. `js/data/epiphany.js` streak lists
  (`clean_dime`, `splash_spot`, `glove`, `board_man`) are acquisition paths,
  not effect readers.
- **"No engine reader" count: 0.** Every one of the 39 has at least one live
  reader (generic proc or a named function). The "尚未接入引擎" category is
  empty for the tree in this audit — no desc had to be rewritten to
  display-only wording.

## Result

- **Fixed: 14** (12 style-only / name-only + 2 wrong-claim corrections).
- **Verified-keep: 25.**
- Fixed descs keep the player-style reference as a parenthetical but lead
  with zone + engine effect + trigger, and name a retention limit where one
  exists. Kept descs already describe the move concretely; they do not repeat
  the shared "random proc" wording in all 29 rows — the shared mechanism is
  recorded here instead.

## Per-skill table

| skill | verdict | engine-reader evidence (file:line) | what changed and why |
|---|---|---|---|
| `bully_step` | keep | `trySignatureOffense` (:2405) + `bullyProcChance` (:2359): proc +0.12 vs weak defenders, ×0.4 vs stronger. Pack proc .12 / make +.24 / open +.08, zone paint. Gate maxAge 40, strength 72 (`:1170`). | — "强推弱防" *is* the trigger; desc already names it. |
| `mountain_slam` | **fixed** | Generic proc only (no special case in `:2405`). Pack proc .16 / make +.28 / open +.06, zone paint. | Old named only the shot ("奥尼尔招牌：内线强吃暴扣砸筐"). New names zone + make effect, style kept as parenthetical. |
| `poster_slam` | keep | Generic proc (make +.27 / open +.08, zone paint) + feed flavor `signatureFeedFlavor` (:2242) + `paintFinishFeedLabel` dunkSkill (:2279). | — "文字战报会写出灌篮细节" is literally true (flavor lines exist); desc names move + a real display effect. |
| `rim_rush` | keep | Generic proc (make +.20 / open +.12, zone paint). Gate maxAge 37, speed 70 (`:1170`). | — "靠的是速度让人追不上，不是硬撞" is backed by the speed retention gate; it contrasts with `bully_step` correctly. |
| `giant_stride` | keep | Generic proc (make +.23 / open +.15 — highest paint open boost). Gate maxAge 36, speed 66. | — "很难被贴住" matches the open boost; move described concretely. |
| `coast_to_coast` | **fixed** | Generic proc (make +.26 / open +.09, zone paint). Gate maxAge 36, speed 72, ath 72. | Old was pure style label ("字母哥类：…"). New names zone + make effect + the speed/age retention limit. |
| `teardrop` | **fixed** | Generic proc (make +.26 / open +.06, zone paint). | Old was the B200 trigger example ("纳什/保罗类：禁区前沿抛投") — style label, no mechanism. New names zone + proc + make/open effect. |
| `euro_step` | keep | Generic proc + Wade special case (`:2438`, +0.04 proc for `wadedw01`). `signatureZone` 75% paint / 25% mid matches "上篮/抛投". | — Move described concretely (two-step change of direction). |
| `dream_shake` | keep | Generic proc (make +.25 / open +.14). `signatureZone` 55% paint / 45% mid. Awakening evidence: self-created paint makes (`signatureAwakening.js` `ZONE_MOVES`). | — Move described concretely. |
| `high_floater` | keep | Generic proc (make +.22) + `blockResist` 0.55 (`:3250`). | — "很难被盖" is verified by the block-resist reader. |
| `lob_finisher` | keep | Lob-feed proc +0.28 (`:2425`); `skillMakeBonus` +0.022 paint & open≥0.4 (`:2900`); `js/engine/sim.js:1376` lob window, `:4611`/`:4626` dunk flavor, `:5022` open +0.07; `js/engine/gameplan.js:483`. | — "挡拆下顺空接" is the real trigger; desc names it. |
| `rim_wrecker` | keep | Generic proc (make +.26) + `blockResist` 0.7 (`:3250`). Gate maxAge 35, speed 60, strength 70. | — "更难被盖" verified; "快攻、转身、强起" is move flavor, no false engine claim. |
| `uncle_drew` | keep | Generic proc (make +.26 / open +.16). `signatureZone` 78% paint / 22% mid matches "拉杆上篮 / 换手挑篮，禁区终结". | — Move described concretely. |
| `big_dipper` | keep | Generic proc + `skillMakeBonus` +0.04 paint — the largest paint make bonus in `:2900`. `signatureZone` 85% paint / 15% mid. | — Move described concretely; effect is real. |
| `lean_in_jumper` | keep (caveat) | Generic proc (make +.24 / open +.08, zone mid). **No `blockResist` reader exists** — "难封难盖" rests on the generic make boost, not on block immunity. | — Kept: the claim is a fair reading of +0.24 make under contest. Flagged here, not rewritten, because no specific reader contradicts it. |
| `crossover` | **fixed** | Generic proc (make +.22 / open +.13). `signatureZone` 30% three / 40% mid / 30% paint. Gate maxAge 35, speed 70, ath 68. | Old was pure style label ("艾弗森类：交叉步过人造投"). New names the proc, the space-creation (open +.13), and the three-zone finish. |
| `midrange_assassin` | **fixed** | Generic proc (make +.26 / open +.05, zone mid) + `skillMakeBonus` +0.02 mid (`:2900`). | Old was style-only **and garbled**: "伦纳德/ defer 类" — the stray token `defer` is removed. New names zone + make/open effect. |
| `bank_45` | **fixed** | Generic proc (make +.27 / open +.04). `signatureZone` 65% mid / 35% paint. | Old named only the shot ("邓肯招牌：45度打板"). New names zone + make effect. |
| `skyhook` | **fixed** | Generic proc (make +.29 — highest mid make boost — / open +.07, zone mid). | Old named only the shot ("贾巴尔招牌：天勾出手"). New names zone + make effect. |
| `dirk_fade` | **fixed** | Generic proc (make +.28 / open +.05, zone mid). | Old named only the shot ("诺维茨基招牌：金鸡独立后仰"). New names zone + make effect. |
| `slowmo` | keep | Generic proc + `skillOpennessDelta` +0.025 (`:3060`) — "减速变节奏造出空位" is the reader. `signatureZone` 55% mid / 45% paint. (`skillFatigueMult` 0.88, `:3325`, is not claimed in the desc.) | — Mechanism named already. |
| `fadeaway` | **fixed** | Generic proc (make +.25 / open +.04, zone mid). Awakening evidence: self-created mid makes (`ZONE_MOVES`). | Old was style label + an unverified claim ("强干扰下仍高效" — no contested-specific reader exists). New names the proc + make/open effect. |
| `one_leg_fade` | keep | `skillMakeBonus`: paint +0.03, three & open<0.4 +0.024, mid +0.012 (`:2900`); `blockResist` 0.45 (`:3250`); `signatureZone` paint 45 / mid 35 / three 20 (`:2189`). Note: the pack has **no `zone` field** — `signatureZone` handles it. | — All three desc claims verified (paint gain, smothered deep three, hard to block). |
| `soft_touch` | keep | Generic proc + `skillMakeBonus` +0.028 paint/mid (`:2900`) + `skillOpennessDelta` +0.012 (`:3060`). `signatureZone` 50/50 mid/paint. | — Zone + effect verified. |
| `splash_spot` | keep | Proc +0.14 when fed (`:2427`); `skillMakeBonus` +0.026+ when open≥0.4 (`:2900`). Awakening evidence: fed three makes (`ZONE_MOVES`). | — "接球就投…无球跑出空位后瞬投" is the real trigger. |
| `stepback` | **fixed** | Generic proc (make +.24 / open +.08). `signatureZone` 55% three / 45% mid. Awakening evidence: self-created three attempts (`ZONE_MOVES`). | Old was pure style label ("哈登/东契奇类：后撤三分或中投"). New names the proc + make effect. |
| `logo_range` | keep | `skillMakeBonus` three +0.02 + hot/form bonus (`:2900`); `skillOpennessDelta` +0.045 open, −0.06 vs mobile chaser (`:3060`); proc bonuses for hot / self-created / form (`:2431`). `isMobileChaser` (`:3038`) defines the counter. | — "需高机动领防/缠绕才能有效压迫" is verified by the chaser reader. |
| `big_shot` | keep | `clutchOnly: true` (pack) + proc +0.1 late & close (`:2423`); makeBoost 0.30, the largest. | — "胶着球命中暴涨" names the real trigger (late + close) and the real effect. The "类：" prefix stays because the mechanism is present. |
| `dame_time` | **fixed** | Generic proc, **no `clutchOnly`**: proc .12 base + 0.08 late (`:2422`); make +.27, zone three. | Old ("末节关键超远三分") implied late-only; it can proc in any quarter, only more often late. New says the trigger chance rises in the 4th. |
| `clean_dime` | keep (caveat) | `skillPassCareTov` −0.028 TO (`:3311`, `sim.js:1268`); `skillPassWeight` ×1.22 (`:3339`, `sim.js:4595`). No reader in `js/engine/organizePlan.js` — the tree's `interface: "organize"` is a label; the live readers are the two above. | — "低传球失误比" verified. "助攻含金量更高" has no specific assist-quality reader; kept as vague-positive, flagged here. |
| `blind_pass` | keep | `skillKickOpenBonus` +0.06 / +0.09 doubled (`:3263`); `skillKickMult` ×1.3 / ×1.9 doubled (`:3293`); `skillPassCareTov` −0.015 (`:3311`). | — All three desc clauses verified (more dimes, more open receivers, fewer TOs under pressure). |
| `pnr_master` | keep (caveat) | `js/engine/sim.js:1617-1618` (scoreSkill pop on a make), `:5007`/`:5015` open +0.05 on pnr-scheme shots. No reader in `organizePlan.js`. | — "挡拆后的…都更干净" is the +0.05 open on pnr-scheme shots; kept. The organize interface label vs the sim.js readers is noted, not a desc defect. |
| `screen_master` | keep | `js/engine/pnrPlan.js:115` `screenMasterShift` 0.5 (screen quality, `:35` comment); `js/reborn/activeSkills.js:46` setscreen boost 0.5. | — "掩护更扎实，被掩护的队友出手更好" verified via screen quality → make probability. |
| `glove` | **fixed** | `trySignatureSteal` stealBoost 0.04, proc 0.2 (`:2479`); `skillStealBonus` +0.015 (`:3126`); `skillDefenderTovBonus` +0.008 (`:3168`); `isMobileChaser` (`:3038`) — counts as a chaser vs `logo_range`. Gate maxAge 35, speed 68, ath 60 (`:1170`; see also B201). | Old ("佩顿类：贴身抢断大幅提升") overstated the flat +0.015 as "大幅" and named no mechanism. New names the steal proc + tov lift + the deep-shooter counter + the speed/age limit. |
| `death_wrap` | keep | `skillOnBallWrapPressure` stamina tax 3.4–5.6/possession (`:3144`); `skillDefenderTovBonus` +0.062 (`:3168`); `skillStealBonus` +0.022 (`:3126`); `skillOpennessDelta` −0.085 (−0.115 vs stars, `:3060`); `trySignatureSteal` stealBoost 0.02, proc 0.48 (`:2479`). Note: no `kind` field, absent from `ACTIVE_DEFENSE` — **passive only, not an active press move**; the desc claims no active use. | — Both desc claims verified (stamina drain, tov lift). |
| `chase_down_block` | **fixed** | `trySignatureBlock` blockBoost 0.28, proc 0.2 (`:2455`); paint proc +0.12, three ×0.55. Gate maxAge 37, speed 74, ath 76 (`:1170`); `jamesle01` age drop at 41 (`:1203`). | Old ("钉死快攻上篮/扣篮") read as guaranteed; it is a random proc. New names the proc + the paint/fast-break trigger + the verified speed/age limit. |
| `not_in_my_house` | keep | `trySignatureBlock` blockBoost 0.22, proc 0.18 (`:2455`). Gate maxAge 36, block 78, ath 58. | — "盖帽几率大幅上升" is the proc's +0.22 block chance. |
| `board_man` | **fixed** | `skillReboundMult` proc 0.35 ×1.55 (`:3396`); active crash move boost 0.05 (`js/reborn/activeSkills.js` `ACTIVE_OFFENSE`). | Old was pure style label ("罗德曼类：争抢篮板更疯"). New names the per-board proc + the active crash-fire option. |
| `rebound_maniac` | keep | `skillReboundMult`: blue-collar proc 0.7 (offensive ×1.0, defensive ×0.75), offBoost 2.2 / rebBoost 1.7 (`:3396`); `isBlueCollarRebounder` (`:3387`: hustle/crash/putback orders or low-usage role player). | — Desc's trigger (blue-collar / second-chance role) and effect (offensive-board chance jumps) verified exactly. |

## Could not verify (flagged, wording left alone)

- `lean_in_jumper` "难封难盖": no `blockResist` reader; rests on the generic
  +0.24 make boost. No specific reader contradicts it, so the wording stays.
- `clean_dime` "助攻含金量更高": no assist-quality reader; verified readers
  are TO −0.028 and pass weight ×1.22. Vague-positive, not a false mechanism.
- `pnr_master` / `clean_dime` / `blind_pass`: the tree's `interface:
  "organize"` has no reader in `organizePlan.js`; their live effects are the
  sim.js / skills.js readers cited above. Not a desc defect — recorded so the
  second slice (pre-spend display) does not invent an organize effect.
- `one_leg_fade` has no `zone` field in its pack (`signatureZone` supplies
  paint 45 / mid 35 / three 20). Not a desc issue.

## Tests

`tests/skillDescriptions.test.js`: all 39 tree skills have non-empty
`desc` + `descEn`; `descEn` has no CJK; the 14 fixed descs are pinned to
their exact new strings; every fixed desc names its mechanism
("随机触发" / "被动" / "更易触发"); `teardrop` no longer reads as a style
label. Mutation check: reverting `teardrop` to its old wording fails the
test; restored after.

## Second slice — show the body / age requirement before any fragment goes in ("know before you learn")

Date: 2026-12-04. Scope: display only — no gate, price, trigger, or engine
change (B201 concluded "change no rule"; this slice changes no rule either).

- `js/data/skills.js` `retentionGatesFor(player, skillId)`: every body / age
  requirement with have / need, same rules as `canRetainSkill` (age = the
  stricter of `maxAge` and a per-player age drop; curated stars answer only
  to the age rule; height is a hard gate; duo / aura and already-bought
  skills never drop). Agreement pinned: 39 tree nodes × 5 cards, zero
  mismatches with `canRetainSkill`.
- `js/ui/reborn/skillTreeView.js`: every non-owned node row shows
  `留住：年龄 22 / ≤35，速度 80 / 68，运动能力 78 / 60` (en: `Keep: Age …`);
  skills with no gate show nothing; the `retain` blocker now names the
  failing gates (`留不住：速度 47 / 68`) instead of the vague sentence.
- The case that drove it: `glove` (tree gate steal 50) needs speed 68 /
  athleticism 60 and age ≤ 35 — half of qualifiers cannot keep it (B201).
  Nothing was lost (prepare already refused with `retain`), only the
  visibility was missing.
- Tests `tests/skillTreeView.test.js` +2 (view + agreement); mutation check:
  blanking the retention label fails exactly the new view test; restored
  after. The `skillPrep` test 11 expectation moved from the vague sentence to
  the named gates. Full suite 5335/5335, 0 failures (baseline 5333 + 2 new).
