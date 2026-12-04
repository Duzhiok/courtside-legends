# AS5 feed / setup audit — drive-and-kick inventory (S0)

**Question** (gameplay exploration plan §13): 精准传球 / 突破分球 / 无球跑位 — `spot`（要球）已经是无球选项，传球和突破分球要先盘点现有 `feed` / `setup` 是不是已经是同一件事，不重做。
**Method**: audit of the code below + measurement in `scripts/measure/feed-setup-audit-s0.mjs` (120 real games, 6 real teams × 20, hero = each team's best-OVR card; checksum `945528`, two runs identical). Design + measurement only; no production change.

## Audit — what already exists

| Move | Where | What it is |
|---|---|---|
| `feed`（队友要球） | `js/reborn/agency.js:156` `feedOffer` | 只有 C/PF 大个子、在低位错位（`margin > 0` 且 `inside >= mine.own + 0.1`）时才要球；执行是 `setFocusPlay("post_up") + setOffenseFocus(target)`（`js/reborn/season.js:270` `playFeedChoice`）。翼侧球员不提供——注释写明实测翼侧要球约等于零。 |
| `setup`（自己叫战术） | `agency.js:126` `bestSetup` + `AUDIBLE_AT = 40` | 自主权 ≥40 解锁：把球给当下预期得分最高的队友（三分/内线二选一）；与 `feed` 同一人时只留一个按钮。执行与教练指令同一接缝。 |
| `follow`（执行教练） | `agency.js:110` `coachInstruction` | 教练的叫法：三分手 / 低位大个 / 队内头号得分手三选一；只在末节不领先且有暂停时才叫（`coachCallsPlay`）。 |
| `organize`（组织进攻） | `js/reborn/offenseMoves.js:237` `organizeOffer` + `playOrganizePossession`；`js/engine/organizePlan.js:16` `organizeQuality` | 英雄持球、引擎自己的分球路径（`sim.requestedOrganize`，`sim.js:1065`）；分球质量按传球/IQ/控球计分，好传球手 +0.05 命中率，差传球手扣分。`dime_dropper` 起步 +0.4（`organizePlan.js:10`）。 |
| `spot`（要球接应） | `js/reborn/teamplay.js:187` `spotOffer` | 向场上最佳传球手要球；英雄接球占比实测 14.7% → 19.6%（`agency.js` 注释）。 |
| `cut` / `space`（无球跑位） | `offenseMoves.js:141` `cutOffer`、`offenseMoves.js:195` `spaceOffer`；`js/engine/pnrPlan.js:37,133`（`cutKick: 1.8`，`offBallQuality`） | `cut`：最佳控卫打挡拆、英雄空切，接球权重 ×1.8；`space`：最佳控卫打挡拆、英雄拉开接球。实测：`cut` 球更多到英雄手里、球队得分持平；好 `space` +0.068/回合。 |
| 引擎自己的突破分球 | `js/engine/sim.js:1032` `kickChance`、`sim.js:1065`、`sim.js:4571` `kickToTeammate`、`sim.js:4946,5118`（`drive_kick` 加成 +0.055 / 开放度 +0.1） | 持球人突分概率由传球/攻击欲/包夹/`drive_kick` 方案决定；分球对象按射手权重挑（`pnr`/`drive_kick` 时射手 ×1.55），无需玩家决策。`pnr_master` 是挡拆发起方技能（`js/data/skills.js:952`）。 |

**Dialog budget（关键约束）**：`buildDecisionContext`（`agency.js`）里，`organize/cut/space/setscreen/crash` 只有在无 `feed` 且无 `setup` 时才上桌，且 `core + extra + 2 <= 8`（`MAX_OPTIONS`），按 `setscreen → organize → crash → cut → space` 顺序只取一个。

## Measurement

**A — 上桌率**（8,323 个本方回合，英雄在场，clock ≥ 8，自主权 80）：`feed` 11.8%，`setup` 89.6%，`spot`/`screen` 100%，`follow` 42.2%；`organize/cut/space/setscreen/crash` 全部 0%——`setup` 占了位置。**自主权 10（`setup` 未解锁）**：`feed` 10.7%，`organize` 14.7%，`setscreen` 33.0%，`crash` 35.0%，`cut` 4.3%，`space` 0%。`space` 为 0 是英雄选择问题而非产品缺口：另测 60 名球员作英雄，地板射手型非控卫（如 Schrempf、Fox、Horry）的 `space` 上桌率 85–100%，`cut` 对终结者亦然（`isFloorShooter` 见 `js/engine/shooterType.js:2`；Bird 三分 78 但 `threeTend` 不足，不算地板射手）。

**B — `feed` 真有效果吗**（配对，491/491 回合）：被喂球的队友出手 0.181 vs 0.114（+0.067 ± 0.023，实），得分 0.244 vs 0.175；球队总分 0.992 vs 0.996（−0.004 ± 0.072，无差异）——`feed` 是**分球**，不是创造得分。

**C — `setup` vs 教练**（配对，1,356/1,355 回合，两者叫法不同时）：目标出手 0.235 vs 0.169（+0.066 ± 0.015，实），目标得分 0.308 vs 0.215（+0.093 ± 0.028，实）；球队总分 0.979 vs 0.968（+0.012 ± 0.044，无差异）。两者同时存在时叫法相同仅 18%，模型 EV 上 `setup` 平均比教练高 0.34 分/回合——`setup` 是真选择，不是换皮。

**D — 引擎突破分球覆盖率**（无玩家决策，8,665 个本方回合，事件开启测）：42.2% 的回合以分球（`kick`）结束；接球者出手 79%、得分 46%、投三分 24%、分给射手（三分 ≥70）61%；传球者是突破型（`paint` ≥70）占 57%，组织型（`pass` ≥70）占 18%；分球回合球队 1.15 分。第二摆（`repass`，`sim.js:1330`）8,665 回合里一次也没有——该接缝基本休眠。

**注意**：`feed` 11.8% 与 `agency.js` 注释里的 4.2%（及 35% 出手率）不一致，可能是英雄/球队组合与后续规则改动所致；此处数字是当前代码的实测。本测量 `routine=false`，教练叫法可能比参与模式下略高；D 部分因 `_quiet` 会屏蔽事件，改用实时行为测，分球接缝本身不分支 `_quiet`。

## 结论

| 动作 | 结论 |
|---|---|
| **精准传球** | **已覆盖**。`feed`（低位大个要球，实测分球有效）+ `setup`（任意队友，自主权 ≥40）+ `organize`（传球优先，质量计分）。唯一缺口是方向性的：`feed` 只给低位大个，一个**翼侧射手不能主动要球**——最接近的是反向的 `spot`（英雄向传球手要球）。 |
| **突破分球** | **已覆盖**。引擎 42.2% 的回合自动突分，接球者 79% 出手；玩家没有“指定分给谁”的按钮，但 `setup`/`organize` 可以引导分球方向。单独做一个“突破分球”玩家动作等于重做引擎已有的事。 |
| **无球跑位** | **部分覆盖**。`spot` 永远在桌上；`cut`/`space` 的引擎与实测效果都在，但**对话预算把它藏起来了**：明星英雄几乎看不到（自主权 80 时 0%，自主权 10 时 `cut` 4.3%、`space` 0%），因为 8 选项上限 + 固定优先级只留一个额外位置。 |

**不建议新动作**。精准传球与突破分球已有、且实测有效；无球跑位缺的是露出，不是动作。

## 给 owner 的问题（仅在要改动时才需要回答）

- Q1：`cut`/`space` 被 8 选项上限 + 固定优先级压住，明星英雄基本看不到——要不要调整上限或优先级（不是新动作，只是露出）？
- Q2：`feed` 只给低位大个，翼侧射手不能要球——要不要放开，还是保持现状（`setup` 已能点名任意队友）？
- Q3：突破分球的分球对象由引擎权重挑，玩家不能指定接球人——要不要给玩家指定权，还是引擎选择已足够？
