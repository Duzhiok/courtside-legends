# 球员生涯主动技能：增量设计（Active Skills / 防守技能 / 球星爆发）

状态：**设计 + 审计，尚无实现**。认领见 `docs/AGENT_CHAT.md`（Code Puppy，2026-11-30）。
原则：不建第二套技能引擎；复用 `SKILL_PACKS`、`signatureEffect`、`sim.requestedSignature`、`SIGNATURE_BUDGET = 2`；
不改命中率/OVR 公式；GameSim 仍是唯一权威；没有发动请求的比赛，骰子序列和今天逐字节一致。

> **2026-11-30 更新（AS1 完成，基于 `445d8453`）：以第 9 节为准。** 上文有三处与更晚的审计冲突：
> ① 已有 `js/reborn/defense.js`（PA3-3a 防守赌断，含 `DEFENSE_COOLDOWN = 4`），防守主动决策不是从零开始；
> ② `blind_pass` / `clean_dime` 不是随机触发，而是**常驻被动**（`skills.js` 里被 `hasSkill` 读取）；
> ③ 球星爆发的 Heat/Surge 已在 `445d8453` 实验性实现（`?exp=surge`，`js/reborn/surge.js`），不重做能量槽。

## 1. 审计结果（读代码得到，不是估计）

| 事实 | 位置 |
|---|---|
| 技能包共 98 个：56 个被动（`plain`）、31 个进攻招牌、3 个防守招牌（`not_in_my_house`、`chase_down_block`、`glove`）、2 个传球招牌、2 个篮板招牌、4 个未标 `kind` 的招牌 | `js/data/skills.js` |
| **只有进攻招牌可以主动发动**；传球/篮板/防守招牌只会随机触发 | `sim.js`：`requestedSignature` 只在进攻回合被 `wantsSig` 读取（约 919 行） |
| 防守招牌走 `trySignatureSteal(defender)`，纯随机，没有"请求"接口，没有失败代价，对手没有反制 | `sim.js` 约 1120 行 |
| 每场次数预算已存在：`SIGNATURE_BUDGET = 2`，存在 `sim.activeSignatureUses`，随存档保存，旧档给新预算 | `reborn/signature.js` |
| **Takeover 只是一个"决策窗口"**（第 4 节/加时、最后 2 分钟、分差 ≤5、本方持球；宿敌局放宽），引擎里没有任何能量、持续时间、"火热"状态字段 | `reborn/season.js`；`sim.js` 内 grep `heat/energy/onFire` 为空 |
| Reborn 的比赛是 `_quiet`、没有球场视图；玩家的操作点是"决策时刻"（默认约 3.3 个/场，完整控制约 22 个/场） | `reborn/season.js`、`agency.js` |

最后一条决定了形态：**Reborn 里的主动技能不能是"随时点的按钮"，必须长在现有决策时刻里**，作为额外选项出现。

## 2. 三层技能（保留已有，新增中间层）

| 层 | 状态 | 限制 | 来源 |
|---|---|---|---|
| 普通主动技能 | **新增** | 回合冷却（按本方回合计，进攻技能数本方进攻回合，防守技能数对手进攻回合）+ 体力消耗 | 从 56 个被动包里**审计挑选**，不新建效果 |
| 招牌必杀技 | 已有，不动 | 每场共享 2 次 | `SIGNATURE_BUDGET` |
| 球星爆发 | **缺失** | 靠比赛表现积累，触发后持续有限回合 | 见第 5 节 |

## 3. Task 1：普通主动技能 + Cooldown（最先做，是 2、3 的地基）

**S1-0 审计（先做，不写引擎代码）**：逐个读 56 个被动包，按"效果能否被'请求'触发"分三类：
可直接转主动（本来就是一次性 proc，如 `ankle_breaker`、`freeze_iso` 一类）、必须留被动（光环/属性加成）、不适合。
产出一张表放回本文件第 7 节。**挑选数量上限先定 8 个**，宁少勿滥。

**S1-1 引擎接口（把一个接口泛化，不加第二个）**
- `sim.requestedSignature` → 泛化为 `sim.requestedSkill = { playerId, id }`，`requestedSignature` 作为兼容别名保留。
- `sim.skillCooldowns = { [playerId:skillId]: 剩余回合 }`，进 `exportState`/`fromSave`；旧档没有 → 全部冷却完毕。
- 冷却在每个回合结算末尾统一 -1；被引擎拒绝的尝试（球没到他手上、先失误）**不进冷却也不扣体力**，和现有招牌规则一致。
- 效果仍然走 `signatureEffect`，所以主动发动**不会比随机触发更强**；被设为"主动"的技能关闭它的随机触发（沿用 `card.activeSignatures` 机制），没被询问时自动驾驶按"明显优势才发动"代发，沿用 `autoFires`，不让任何人因为不点而吃亏。
- 纯规则放新文件 `js/reborn/activeSkills.js`（冷却、可用性、体力消耗、自动驾驶阈值），`signature.js` 不改。

**S1-2 接入决策时刻**：`buildDecisionContext` 在选项里加"主动技能"，价值模型复用 `zoneLook` + 该技能自己的 boost（和 `signatureOption` 同一套）；`gradeTakeover` 照常评价。UI 复用 `takeover.js` 的选项渲染，中英文各一份文案。

**S1-3 测试**：规则纯函数单测；固定种子下"无请求 = 旧骰子序列"；存档往返；冷却不被拒绝尝试消耗；三个变异（冷却不递减、拒绝仍扣、泛化后丢兼容别名）。

## 4. Task 2：防守技能（让防守型球员同样有决策）

现状只有随机触发，没有请求、没有代价、没有反制。增量：
- 新增 `sim.requestedDefense = { playerId, id }`，在 `trySignatureSteal` 同一位置、盖帽结算处消费；**效果复用已有字段**（`stealBoost`、`blockBoost`、`blockResist`），不引入新数值。
- 条件：只能由正在防守持球人的那名球员发动（与进攻侧"球必须到他手上"对称）。
- **失败有代价**（否则就是白送）：发动后若没造成抢断/封盖，该次出手获得进攻方 `openBoost` 量级的空位收益（防守方"赌输了"被晃过）。这个量要用现有字段的数量级，不新造一个。
- **反制**：持球人的 `handle`/`iq` 压低 `stealBoost` 的有效部分（读已有属性，不新增）。
- 球员类型对应：持球防守者→抢断/压迫；护筐者→追身封盖；篮板专家的"卡位/二次进攻"归入第 6 节后续，**本期不做**，避免一次铺太大。
- 同样进决策时刻，同一份冷却/体力规则。

## 5. Task 4：球星爆发（Takeover 的真正缺口）

审计结论：**没有能量、没有持续时间、没有分类型的效果**，现在只是"关键时刻问你一次"。提议的增量（需要先测量，不直接上线）：
- **Heat（火热）**：`sim` 上每名球员一个值，**只由真实事件累积**（连续命中、助攻、封盖/抢断、关键回合成功），随时间/失误衰减；不是计数器奖励，不能被"白嫖"。
- 达到阈值后在决策时刻出现"爆发"选项；触发后持续 **N 个本方回合**（先定 4，可测量调整）。
- **分类型**：得分手提高出手权重；组织者让队友的空位质量提高；防守者提高抢断/封盖的 proc 概率；篮板手提高二次进攻机会。全部是"改变球权/机会分配"，**不直接加命中率**。
- **有代价**：爆发期体力消耗加快，失误概率轻微上升；结束后进入短暂"冷却期"。
- 约束：先写测量脚本（固定种子，爆发开/关各一批，看得分、失误、体力、各位置占比），有数据再定常数。如果测量显示它变成必选项，就收窄，而不是调高其它东西去补偿。

## 6. Task 3：My Team / 金币挑战赛的主动必杀技（第三批）

最小版本，只暴露已有能力：
- 临场指挥面板增加"指定 X 发动必杀技"，写 `sim.requestedSignature`（泛化后即 `requestedSkill`），**沿用同一份每场 2 次预算**。
- 球员选择：只列出场上、拥有进攻招牌的球员；球不在他手上则按引擎规则拒绝且不扣次数，界面要明说"本回合没轮到他"。
- 托管和玩家主动**走同一个 `autoFires` 规则**，不写两套。
- 这一批会碰 `app.js` 与临场面板，先单独登记，做完跑全量。

## 7. 球员类型 → 专属玩法（目标对照，非承诺）

| Build | 本设计覆盖 |
|---|---|
| 得分后卫 / 内线得分 | 已有招牌 + S1 主动技能 |
| 组织者 | 已有 `pass` 招牌（仍仅随机）→ 第二期补主动传球；爆发期"创造空位" |
| 防守后卫 / 护筐者 | Task 2（本期） |
| 篮板专家 | **本期不覆盖**（已有 2 个篮板招牌，仍仅随机），列入后续 |
| 双向球星 | 以上组合 + 爆发 |

（S1-0 的 56 个被动包审计结果补在此处。）

## 8. 顺序与文件占用

顺序：S1-0 审计 → S1-1/2/3（地基）→ Task 2 → Task 4 的测量 → Task 3 → Task 4 实装。
会碰：`js/engine/sim.js`（泛化接口，共用文件，每步后跑全量）、`js/data/skills.js`（只加元数据字段）、`js/reborn/agency.js`、
`js/reborn/season.js`、`js/ui/reborn/takeover.js`、新增 `js/reborn/activeSkills.js`。Task 3 另碰 `js/app.js`。
每个玩法都要：真实引擎、AI/托管、存档、中英文、测试；不只做 UI。

## 9. AS1 审计结果：全部 98 个技能（读代码，分类依据是"引擎里谁读它"）

分类依据：效果字段 + 在 `skills.js` / `sim.js` 里的真实读取者。**第 3 列是我对描述文字的判断，不是引擎事实；S1-1 实现时逐个核实。**

| 类 | 数量 | 技能 | 引擎现状 | 计划 |
|---|---|---|---|---|
| 进攻招牌（已可主动） | 31 | `lean_in_jumper` `one_leg_fade` `god_mode` `logo_range` `dream_shake` `skyhook` `fadeaway` `stepback` `crossover` `euro_step` `big_shot` 等 | `requestedSignature` + 每场 2 次 + `autoFires` | **不动** |
| 防守招牌 | 4 | `not_in_my_house` `chase_down_block`（`blockBoost`）、`glove` `death_wrap`（`stealBoost`） | 随机 proc：`trySignatureSteal`（sim 约 1120 行）、`trySignatureBlock`（约 1358 行），读者都在 | AS3：加请求接口，复用现有 boost |
| 篮板招牌 | 2 | `rebound_maniac`(0.25) `board_man`(0.35) | 读者：`skillReboundMult` → 篮板权重（sim 约 3804 行），随机 proc | AS4：请求只改**被请求球员的那一份权重**，在掷骰之前 |
| 传球招牌 | 2 | `blind_pass` `clean_dime` | **常驻被动**，不是 proc：分球加成、被包夹传球 ×1.3/×1.9、失误 −0.028/−0.015、传球权重 ×1.22/×1.3 | 保持被动；AS5 另做主动组织 |
| 特殊招牌 | 4 | `iron_lungs`（体力）`positionless` `pnr_master` `death_wrap`(见防守) | sim/playerMinutes 按 id 读 | `pnr_master` 作 AS5 挡拆组织的接口；其余保持被动 |
| 被动：投射/得分 | 14 | `clutch_killer` `mid_maestro` `rainmaker` `cold_mid` `corner_sniper` `the_truth` `mamba_spirit` `big_heart` `paint_finisher` `the_answer` `paint_bully` `offense_kaleidoscope` `corner_camp` `lone_wolf` | 按 id / 属性 | 保持被动（是 Build 的底色，不是按钮） |
| **候选：普通主动·进攻** | 5 | `freeze_iso` `ankle_breaker` `first_step` `rhythm_master` `nerve_blade` | 按 id | AS2 首批；`nerve_blade`（"手热时连续高难度出手"）天然更像爆发，先观察 |
| **候选：普通主动·防守** | 9 | `lockdown` `sticky_wrap` `wing_lock`（持球压迫）`thief`（抢断）`rim_protector` `block_artist`（护框）`charge_taker`（造进攻犯规）`stopper_3d` `def_captain`(光环) | 按 id / trait / aura | AS3 |
| **候选：普通主动·篮板** | 3 | `crash_board` `glass_cleaner` `spring_board` | 按 id / trait | AS4 |
| **候选：普通主动·组织** | 6 | `dime_dropper` `qb_outlet` `floor_commander` `second_unit_engine` `gravity_well` `mind_unlock`(光环) | 按 id | AS5 |
| 被动：体能/健康 | 4 | `motor_engine` `stamina_monster` `iron_body` `manimal` | 属性/体力 | 保持被动 |
| 负面特质 | 2 | `hothead` `enforcer` | 技术犯规/犯规 | 保持被动（有意的设计缺陷） |
| 双人组合 | 12 | `lob_city` `splash_bros` `pick_roll_twins` `showtime_link` `mamba_shark` `run_gun_link` `heatles_link` `bulls_wing` `spurs_spine` `dirk_jet` `joker_jamal` `death_lineup` | `chemistry.js` 读 `duo` | AS10（组合/反制）；不做按钮 |
| 光环 | 1 | `wolf_king` | `aura` | 保持被动；候选"爆发"素材 |

合计：42 招牌 + 56 被动 = 98（核对过）。**候选主动技能共 23 个，远超最初说的"约 8 个"；首批仍只做每类 1–2 个，每个都要有测量。**

### 引擎的真实约束（来自 PA3 审计，影响 AS3/AS4）
- `defFocus: "allout"` 在 1800 个防守回合里：抢断 ×3（0.010→0.031）、个人犯规 +50%、体力消耗更多、**对手每回合得分不变**。它是风格交易，不是效率杠杆；现有 `gamble`/`stay` 决策正是据此定价。
- **篮板对任何现有防守/战术焦点都不动。** 所以"提前卡位/冲抢进攻板/保护防守板"在引擎里**没有杠杆可复用**：AS4 必须新建一个，位置只能是 `resolveRebound` 的候选权重（和 `skillReboundMult` 同一处），在掷骰之前改被请求球员的权重；并且要先测量它是否真的移动篮板，否则不上线。
- 同理，"协防/换防"也没有杠杆：AS3 先做**有杠杆的**——持球压迫（抢断/失误）、追身封盖（`blockBoost`）、造进攻犯规（需先查 `charge` 在引擎里有没有结算点，未核实）。
- 防守/篮板的决策**必须发生在结果确定之前**：以上接口都放在对应掷骰之前，请求在该回合内一次性消费。

### Surge（`445d8453`）的现状与缺口
- 已有：`sim.surge`（`playerId`、`left`、`fatigue`、`makeBoost`）、回合开始替换持球人、两处"先传球"反射在他持球时不抢球、爆发中不被换下、`exportState` 存档、`surgeBoost` 走独立参数（受正常上限约束）、`?exp=surge` 开关。
- 缺口：**只有一种形态——把球权集中给英雄**（`surgeHold`）。对 Rodman/Wallace/Payton/Mutombo 这类球员这就是错的。分类型爆发要把 `sim.surge` 扩成带 `type` 的结构（得分/组织/外线防守/护框/篮板/低位），每种只改自己的杠杆：得分=现状；防守=抢断/封盖 proc 与压迫（**不强制增加他自己的出手**）；篮板=该球员的篮板权重；组织=队友的空位质量（`openBoost` 量级）。这是 AS7，放在 AS3–5 之后，因为它要复用这些杠杆。

## 10a. 状态（2026-12-15 重新核对代码，取代下面 11-30 的表；依据是读代码，不是读看板）

| 阶段 | 状态 | 代码 / 位置 |
|---|---|---|
| AS1 审计 98 个技能 | 完成 | 本文第 9 节 |
| AS2 冷却 + 体力 | 完成，**实验开关 `?exp=askills`** | `js/reborn/activeSkills.js`（`MOVES` 价格：体力 5、冷却 8 个对手回合；引擎没接这次请求则退还） |
| AS3 主动防守 | 完成，同上 | `press`（持球压迫）/ `rim`（补防篮下）：`sim.requestedDefense` |
| AS4 篮板 | **重做后完成**（原结论"不上线"被 `c54f1222`/`a9213079` 取代） | 球队层的篮板：`box`（防守卡位）/ `crash`（冲前场板）：`sim.requestedBoard`；测量 79.5%→84.0%、22.2%→28.4% |
| AS5 进攻与组织 | 完成，同上 | `organize`（`requestedOrganize`，B170 起组织质量计入）、`setscreen`、`cut`、`space`；所有人有基础版，技能是升级版 |
| AS6/AS8/AS9 技能的获取路径 | 完成 | 掩护大师、水花接投、`dime_dropper` 的觉醒证据（B168/B180/B181） |
| AS7 Takeover（热度来自真实比赛数据） | 完成，**实验开关 `?exp=surge`** | `js/reborn/surge.js` + `takeoverKind.js`：`scoring` / `playmaking` / `perimeter` / `glass` 已上线；**`rim` 测过未上线**（`SHIPPED` 里没有它） |
| Task C Skill Opportunities | **部分**：招式只出现在已有的 PA 决策窗口里（关键回合 `takeoverEligible` + 防守问题 + 参与度闸门） | 没有独立于教练/关键回合问题的、按比赛状态出现的窗口 |
| Task E My Team / 金币挑战 | **空白** | `app.js` 的 `wireTakeoverPanel` 只有战术（回合重点 + 节奏，`engine/tacticalTakeover.js`），没有技能 |
| 自创球员与技能的联动 | **没有 Archetype 专属接入** | 所有人有基础招式；技能来自技能树/觉醒；位置、Archetype、属性没有额外的可用性规则 |

**两个事实**：① 所有主动技能（`askills`）和 Takeover（`surge`）都在实验开关后面，默认关；转正是 owner 在人工试玩后的决定（`GAMEPLAY-EXPLORATION-PLAN.md` §6）。② 招牌的发动语义（见下）是 Reborn 专有的，直接搬到 My Team 会改变所有球星的基线。

## 11. Task E 方案：My Team / 金币挑战的主动招牌（设计，未实现）

**复用，不新造**：引擎入口 `sim.requestedBallHandlerId` + `sim.requestedSignature`（`engine/sim.js`，已通用，不是 Reborn 专用）；预算 `SIGNATURE_BUDGET = 2`/场（`sim.activeSignatureUses`，已存档）；`signaturesOf(card)`。比赛入口只有一个（`app.js` 创建 `GameSim` 处，各模式共用，`state.mode` 区分），面板放进现有的 `#takeover-panel`。

**规则（建议值，待你确认语义那一条）**

| 项 | 规则 |
|---|---|
| 谁能发动 | 我方当前在场、拥有进攻招牌（`signaturesOf`）的球员；一次只挂一个请求 |
| 预算 | 每队每场共 2 次（与 Reborn 同一个常量与存档字段），加时不重置 |
| 冷却 | 一次发动结算（成功或被引擎拒绝）后，到我方下一次进攻之前不能再挂 |
| 发动条件 | 点击后"挂起"：引擎在**我方下一个进攻回合**让他持球并走与随机触发同一条 `signatureEffect`；引擎自己清空 `requestedBallHandlerId` 即表示那个回合打完了 |
| 失败 | 球被传走/先失误 → `fired=false` → **不扣预算**（与 Reborn 相同），面板与战报写明原因；他被换下场、节间、比赛结束 → 取消，不扣 |
| 反馈 | 按钮三态：可用 / 已挂起（等待我方进攻）/ 本场已用完；结果进战报一行 |
| 结算位置 | 适配器包一层 `sim.onTick`（`engine/liveSkills.js`，仿照 `tacticalTakeover.js`），不改 `sim.js` |
| AI | 第一刀 CPU 不发动（其随机触发不变）；第二刀让 CPU 星用 `autoFires` 同一规则，对称后再测 |

**必须你定的一条语义**：Reborn 里，有招牌的球员 `card.activeSignatures` 把**随机触发关掉**，改成"点击或自动驾驶在明显有利时代点"，所以没人因为不点而吃亏。My Team 要不要照搬？
- **A（建议）**：实验开关 `?exp=teamskills` 下，我方在场招牌球员关掉随机触发，由玩家点击；玩家不点时用同一个 `autoFires` 代点。上线前先在固定种子上做配对测量，要求球队效果在不点击时≈基线（±噪声），点击是"决策"而不是白送的增益。
- B：保留随机触发，再叠加主动发动（简单，但每个 My Team 球星凭空多一份收益，会打破对 CPU 的平衡，需要整体调难度）。
- C：只做"挂起不关随机"的纯反馈版（等于不上线）。

**验证计划**：纯函数适配器测试（挂起/取消/被拒/预算/换人/加时）+ 变异；固定种子配对测量（开关开关各 N≥1500 场，报告标准误）；真实浏览器：My Team 与金币挑战各跑一场，桌面/移动，确认按钮三态、预算、战报。

### 11.1 实现状态与测量（2026-12-15，`?exp=teamskills`，owner 未另行指定语义，按建议 A 实现）

**已做**：`js/engine/liveSkills.js`（适配器：挂起 / 取消 / 结算 / 自动代点，规则函数依赖注入，**没改 `sim.js`**）、`js/ui/liveSkillsView.js` + `liveSkillsPanel.js`（战术接管面板里的"招牌绝技"一行）、`app.js` 比赛入口一处接线（`state.mode !== "duel"`，开关关时该行隐藏、路径不变）。`tests/liveSkills.test.js`（11 项）+ `tests/liveSkillsView.test.js`（4 项）；**18 处变异全抓**（过程中两个幸存者：一个是与 `autoFires` 重复的预算守卫，**删了代码**；一个是 `attach` 幂等测试没咬住，改成数 `optionOf` 调用次数）。

**配对测量**（`scripts/measure/team-skills-s0.mjs`，原始输出 `team-skills-s0.txt`；每年 1500 场，同种子，主队 = 你，三个臂）：

| 年份（有持招牌球员的比赛数） | 只关随机、没人发动 | 关随机 + 自动代点（方案 A，无人点击） |
|---|---|---|
| 1996 所有场 / 有持招牌者的 371 场 | −0.22 ±0.27 / −0.88 ±1.11 | +0.34 ±0.29 / **+1.38 ±1.18** |
| 2016 所有场 / 有持招牌者的 902 场 | −0.70 ±0.48 / −1.17 ±0.79 | +0.77 ±0.46 / **+1.27 ±0.77** |
| 两年合并，有持招牌者的比赛 | −1.07 ±0.64 | **+1.30 ±0.64（约 2σ）** |

（数字都是主队净胜分相对基线的变化；自动代点平均每场发动 0.49（1996）/ 1.19（2016）次，被引擎拒绝 0.07 / 0.20 次，预算用量从不超过 2。1996 年平均每队只有 0.3 个持招牌者，2016 年 1.1 个。）

**怎么读**：① 单独关掉随机触发，在有持招牌者的比赛里约 −1 分（1.7σ，提示性）；② 自动代点不只补回，还多出约 +1.3 分（2σ）——因为它只在"明显有利"时才发动，比随机触发挑得更好；③ 所以方案 A 的验收条件"不点击 ≈ 基线"**只是勉强成立**：全部比赛平均 +0.46 ±0.25，有持招牌者的比赛 +1.3 ±0.64，是一个小的净增益，CPU 一侧没有对称（第一刀 CPU 不发动）。**这是一个需要 owner 看的数字，不是我替你定的**：接受（增益小、且只在持招牌者在场的比赛里）；或收紧 `AUTO_MARGIN_EARLY/LATE`（0.2 / 0.05）让代点更保守；或让 CPU 也用 `autoFires`（对称）。我没有调任何数值。

**浏览器**（`scripts/qa/team-skills.mjs`，桌面 + 移动，真实 My Team 同一入口的快速比赛）：开关关 → 该行隐藏、战术面板不变；开关开 → 按钮三态、预算显示、点击后"等待我方进攻"、战报写明结果（"发动「抛投大师」（你的指令）"）、预算恰好在引擎发动时 −1、比赛能正常打完、无页面错误。桌面与移动各在不同的一轮里通过手动路径（快速比赛随机抽阵容，某一轮可能没有持招牌球员，脚本会记 NOTE 而不是假装通过）。**没有验证**：金币挑战 / My Team 赛季页的专属入口（只验证了共用的比赛入口）；活球中点击的鼠标/触屏手感（没有人工试玩）。

## 10. 状态（2026-11-30 晚更新，取代原"下一步"）

| 阶段 | 状态 | 提交 / 结论 |
|---|---|---|
| AS1 审计 98 个技能 | 完成 | `fc25d35a`（本文第 9 节） |
| AS2 冷却 + 体力 | 完成（实验开关 `?exp=askills`） | `e7284697`：`js/reborn/activeSkills.js`，冷却按"他在场的对手回合"计，引擎没接这次请求则退还 |
| AS3 主动防守 | 完成（同上） | `e7284697`：持球压迫 / 追身封盖，`sim.requestedDefense`（一步内有效、不存档）；**测量纠正了第一版**：只加概率时请求只有 13%/5% 真正轮到他，改成请求直接点名防守人后压迫 79%、护框 33% |
| AS4 主动篮板 | **测过，不上线** | `23188304`：篮板是低方差的"量"，一次请求感觉不到（他的进攻篮板 +0.011/回合，球队 +0.007±0.012，等于零）；卡位权重只改"谁拿"，不改"哪队拿"，等于偷队友的数据。**篮板的玩法放在被动技能和"篮板型爆发"里**（B163） |
| AS5 组织 / 无球 | **未开始；先审计** | `agency` 里已有 `screen` / `spot` / `feed` 决策（PA3.1 起），不是空白；缺口要先对照这三个和 `dime_dropper` 等 6 个候选再定 |
| AS6 Skill Opportunities | 未开始 | |
| AS7 分类型爆发 | 未开始（Surge 已在 `445d8453`，只有"集中球权"一种） | 防守型/篮板型爆发是现在最大的体验缺口 |
| AS8/AS9/AS10 | 未开始 | |

> 对本文第 4、5、6 节的修正：AS4 的结论（上表）说明"在引擎里加杠杆"并不总是能通过测量；本文要求的纪律是**测不出来就不上线**，AS4 正是这样处理的。

### 已知的重复风险（给后来的人）
- 同一个 Agent ID 在不同会话里并行推进这条线：我这个会话做了 AS1（文档），另一个会话做了 AS2–AS4（代码）。开工前先 `git fetch` 并读 `GAMEPLAY-EXPLORATION-PLAN.md` 与看板，不要信本文件的"下一步"。
- `~/Myproject/cls-t5` 的工作区里目前有**未提交**的 AS2/AS3 副本（`js/engine/activeSkills.js`、`js/engine/activeDefense.js`、`scripts/measure/active-defense.mjs`、`tests/activeDefense.test.js`，以及对 `sim.js`/`defense.js`/`season.js`/`agencyView.js` 的修改）。它和已上线的 `e7284697`（实现位于 `js/reborn/activeSkills.js`）是**两条不同的实现**，文件名和位置都不同。合并前需要原作者确认保留哪一条；**不要直接 commit 这个工作区**。
