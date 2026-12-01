# AS5 audit — 组织与无球玩法（只读审计，没有改任何代码）

日期：2026-12-01 · 基线：`origin/main` @ `5a666219`（含 AS2/AS3 `e7284697`、AS4 球队层 `c54f1222`、Skill Opportunities 第一批 `9b0d287e`）

## 0. 一句话结论

**AS5 不是空白，也不该建第二套组织系统。** 现有三个队友决策（`screen`、`spot`、`feed`）全是"英雄作为**持球人 / 接球人**"的视角；缺口是反过来的三件事：英雄**当掩护者**、英雄**无球跑动**、英雄**当组织者让队友更空**。前两件用**现有的** PnR 计划字段就能做，**不用改引擎**；第三件需要先验证一个很小的接缝。"吸引包夹"和"节奏"见 §4，其中包夹**没有引擎杠杆，不做**。

## 1. 现有的是什么（都在主干上）

| 决策 | 谁来做 | 英雄的角色 | 引擎杠杆（真实的） | 代码 |
|---|---|---|---|---|
| `screen` / `screenAlt` | 队友给英雄挡拆（顺下 or 外拆） | **持球人** | `team.gameplan.pnr = { screenerId, afterScreen, offBall:{}, finish }`，一个回合后还原（`playScreenPossession`，**没改引擎**） | `reborn/teamplay.js:133` |
| `spot` | 英雄请队友找他 | **接球人** | `orders.action = "spot"`：他作为接球人和三分手的权重上升、作为持球人的权重下降 | `teamplay.js:166` |
| `feed` | 位置更好的队友要球 | **传球人**（英雄把球给更合适的队友） | 以队友的 `feed.value` 估值 | `reborn/agency.js:150` |
| `pass` / `setup`(audible) / `signature` | 英雄自己 | 持球人 | 已有 | `agency.js` |

共同点：证据都是**真实比赛结果**（`settleScreen`/`settleSpot`/`settleFeed`，关系账本幂等入账，`MAX_REL_PER_GAME = 3`）。

## 2. 引擎里"让队友更空"的真实杠杆

`calcOpenness`（`sim.js` ~4812）和投篮路径里已经有的，按来源：

| 杠杆 | 量级 | 谁读 | 备注 |
|---|---|---|---|
| organizer 的 `dime_dropper` | +0.05 open | `calcOpenness` 4834 | **被动**，英雄必须恰好是这回合的 organizer |
| `pnr_master`（挡拆时） | +0.05 × keep | 4836 / 4844 | 被动 |
| `skillKickOpenBonus(organizer, {doubled})` | 随技能 | 1314 | 传球给队友时的空位加成，**被包夹时更高** |
| `sigOff.openBoost` | 随招牌 | 1352 | 招牌触发 |
| `pnrOpenBonus`（slip 溜掉掩护） | 小 | 4839 | PnR 计划字段 |
| tempo `openBonus`（push） | 小 | 1266 | 只对玩家队 |
| T4 转换空位 `takePushMissBonus` | +0.02，用一次 | 1264 | **我测过：做代价不够**（见 AS4 重新设计段） |

"organizer"在引擎里是**被选出的持球人在低出手欲望时先传导**那一刻的 `baller`（`sim.js` 1021–1029，`organizerId`），并不是一个独立的角色槽。

## 3. 6 个组织类候选技能：谁在引擎里被读

| 技能 | 引擎读取者 | 能不能做主动 |
|---|---|---|
| `dime_dropper` | `sim.js`（organizer 空位 +0.05）、`signatureAwakening.js`、`epiphany.js` | **能**：把"被动 +0.05"变成"这回合我来组织"的一次请求（需要 §5 的接缝验证） |
| `floor_commander` | `sim.js` 4251（权重 ×1.14） | 部分：只有权重读取，没有"空位"效果；做主动前要先测 |
| `pnr_master` | `sim.js` 4836/4844 | **能**：已是挡拆杠杆，主动版 = 英雄当掩护者/组织挡拆（§4-B） |
| `qb_outlet` | **无**（只有定义和觉醒规则） | **不能**：引擎没有对应效果，做了就是虚构 |
| `second_unit_engine` | **无** | **不能**（同上） |
| `mind_unlock`(光环) | **无** | **不能**（同上） |
| `gravity_well` | 只有 `duel/duelSim.js` | **不能**用于 GameSim |

## 4. 缺口与建议顺序（每一项都标明有没有引擎杠杆）

| # | 玩法 | 价值 | 引擎杠杆 | 改引擎？ |
|---|---|---|---|---|
| **B** | **主动掩护**：英雄当掩护者，最合适的队友当持球人 | 创造队友的出手，证据 = 队友在这回合的得分/助攻 | `playScreenPossession` **已经接受 `screenerId`**，对调两个角色即可；`afterScreen`: roll/pop/slip | **否** |
| **C** | **无球跑位**：英雄 `cut` / `spot` 当"主动选项" | 创造接球投篮 | `pnr.offBall[heroId] = "cut"\|"spot"`（`pnrPlan.js:16`，`PNR_OFF_BALL`） | **否** |
| **A** | **组织**：英雄这回合来组织，队友更空 | 让队友的出手质量更高；评价 = 队友出手结果 + 减少失误 | `requestedBallHandlerId` 已能让英雄持球；**先传导**需要一个接缝（见 §5） | **可能，很小** |
| E | **控制节奏**：根据比分/时间推进或放慢 | 战术层 | `TEMPO_OPTIONS`（push/grind），**只对玩家队**；B26 已经让代价随阵容和比分变化 | 否，但它是**队伍层**而不是单个球员的技能，归到 AS7 |
| D | **吸引包夹** | — | **没有**：引擎只有防守方的 `double` 计划，没有"进攻方吸引包夹"杠杆（`skillKickOpenBonus` 的 `doubled` 只是被包夹时传球更好） | — **不做**，和 AS4 的"快回防没有杠杆"同一个理由，不虚构 |

## 5. 实现前要验证的事（A 的接缝）

- 强制"先传导"：现在是 `kickChance` 的掷骰（1021 附近）。主动组织需要**这一回合 chance = 1** 并且 organizer = 英雄。若 `orders.action`（已有 `pass`/`feed` 的路径）能表达就**不动 `sim.js`**；否则按 AS3/AS4 的做法加一个一步内有效、不存档、不新增随机数抽取的 `requestedOrganize`，并用 `scripts/measure/engine-fingerprint.mjs` 证明默认路径逐位不变。
- 因为 `sim.js` 的 `resolveRebound` 刚被 AS4 占用，**A 先登记再动手**；B、C 不碰 `sim.js`，可以立刻并行。

## 6. 评价与成长证据（给 AS8/成长系统）

组织型球员的评价**不能只看得分或助攻**。可用的真实证据（都已存在或可由比赛事件推出）：
- 成功掩护后队友得分（`settleScreen` 已有）；
- 英雄传球后队友得分的**空位质量**（`openness` 在出手时已计算，可记录）；
- 失误是否减少（`teamTotals` 已用）；
- 球队这回合的得分相对未请求回合（用 AS3/AS4 同一套"同场交替请求/不请求"）。

## 7. 测量方案（吸取 AS4 的教训）

- 同一场里交替"请求 / 不请求"，每组 **≥ 12000 个回合**；AS4 冲抢三个样本给出 +0.021 / +0.006 / +0.010，**8×6 场判不了结论**。
- 至少复测一次独立样本再下结论；结果写成 `diff ± se`，超过 2σ 才叫"真实"。
- 价格（体力 + 冷却，和 AS2 一致）先按已有规则；若收益显著但代价测不出，**加价**，而不是接一个看起来像代价的杠杆。

## 8. 建议的下一步（需要先看板登记 `sim.js` 区域）

1. **B 主动掩护**（零引擎改动）→ 2. **C 无球跑位**（零引擎改动）→ 3. **A 组织**（先验证 §5，必要时极小接缝）。每一步一个小提交，限定 Reborn 的 `?exp=askills` 实验开关内。
