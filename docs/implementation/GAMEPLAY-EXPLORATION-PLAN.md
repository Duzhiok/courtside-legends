# 玩法探索计划（Gameplay Discovery）— 审计、方案、依赖、顺序

> 状态：2026-11-30，owner 纠正方向后的第一版。Career **不冻结**；现在处于 Exploration → Prototype → Playtest → Iterate，
> 稳定的只有三样：**底层比赛引擎、存档兼容、架构契约**。玩法范围不冻结，没有玩家验证的机制不擅自删。
> 本文只写事实（读过代码）和提案；"好不好玩"的结论只来自玩过的人，不来自测试通过。

## 0. 做法（每个功能都按这个走）

1. **先审计再编码**：这份文档就是第一轮审计；每个功能开工前补它自己的小审计（读到哪行代码、复用什么）。
2. **每个功能 = 一个能玩的 Vertical Slice**，缺一不算完成：真实比赛接入 · 生涯成长（写入存档、旧存档兼容）· AI 行为（自动模式/对手/队友怎么对待它）· 中英文 · 桌面+手机真实浏览器点一遍 · 实验开关。
3. **实验开关**（`js/core/experiments.js`，本文 §6）：实验玩法默认关，`?exp=名字` 或 localStorage 打开；关着时默认路径必须与改前**逐位相同**（固定种子哈希为证）。比较两种机制 = 同一个种子开/关各玩一次。
4. **Playtest 记账**（§6）：实验功能把"出现了几次/被用了几次/被忽略几次"记进存档的计数器，让"哪个吸引人"有数据，而不是凭感觉。
5. 测试只证明"按设计工作"。每个切片结束写一句**玩的人要回答的问题**（§4），由 owner/玩家回答。
6. 共享引擎（`GameSim`）改动：只开一个最小接缝，固定种子证明默认路径不变，集成边界跑一次全量。

## 1. 现有基础（读过代码，不是印象）

| 能力 | 现状 | 位置 |
| --- | --- | --- |
| 招牌技能 | 42 个，有真实引擎效果（随机触发 ~0.11–0.20，命中 +0.22–0.30） | `js/data/skills.js`、`sim.js` `trySignatureOffense` |
| 技能获得 | M1a：3 个进攻招牌（梦幻脚步/后仰/后撤步）靠真实比赛证据觉醒；其余 39 个仍是随机触发，**不可赚得** | `js/career/player/signatureAwakening.js`、`js/engine/shotLog.js` |
| 主动发动 | M1b：Player Agency 里问你"用不用"；全场共享 2 次；引擎拒绝不扣次数（~32% 被拒） | `js/reborn/signature.js`、`sim.requestedSignature` |
| 装备槽 | M1c：收藏不限、3 个主动槽，赛前免费换 | `js/reborn/loadout.js` |
| 熟练度 | M2：五级，真实使用驱动，**设计上不加命中率**，预算仍 2 | `js/reborn/proficiency.js` |
| 专项训练 | M3a Reborn（碎片）· M3b 离线训练营（金币） | `js/reborn/study.js` |
| Takeover | = 第四节 ≤120 秒、分差 ≤5 的**一次提问**（宿敌放宽到 180 秒/8 分）；`submitDecision(kind:"clutch_shooter")` | `js/reborn/season.js` `takeoverEligible` |
| 关键时刻 | 引擎内 Critical Moments 事件卡（所有现场比赛屏），Reborn 沿用 Takeover | `js/engine/criticalMoments.js` |
| 绝杀挑战 | 首页入口已删，`clutchController`+预设残局+3 屏**休眠保留**，删除需 owner 同意 | `js/engine/clutchController.js` |
| 宿敌 | 完整：三种诞生方式、h2h、窗口放宽、时间线、账号传承 | `js/reborn/rivalry.js` |
| 师徒/传奇 | 关系类型 `mentorship` 有，**Reborn 里没有师徒玩法**；传奇宇宙（ADR-007/009）是数据与世界观 | `js/career/careerRelationships.js`、`js/data/legends.js` |
| 战术地位 | PA1 自主权档位（Executor…）、教练原型（独裁/开放/战术/…）；没有"为你设计战术" | `js/reborn/agency.js` |
| 合同/自由市场 | 合同按信任自动结算；C5c 休赛期交易；被裁→试训；**没有球队主动报价、没有经纪人、没有谈判** | `js/reborn/contract.js`、`teamchange.js` |
| 队友关系 | PA3：队友关系账本、挡拆/找我/喂球；引擎 `chemistry.js` 管队级化学；**长期默契不改变队友行为** | `js/reborn/teamplay.js`、`js/engine/chemistry.js` |
| 声望/媒体 | `reputation.js` 是**教练**生涯的；球员没有声望/媒体/球迷 | `js/career/reputation.js` |
| 里程碑/荣誉 | `honors.js`（奖项/冠军）、传承事件；没有生涯里程碑与名人堂轨迹 | `js/reborn/honors.js` |
| 实验开关 | 没有统一机制（`devEntries`/`myWorld` 各自零散） | — |
| 比赛里的"热度" | `sim.momentum`（得分流，影响命中和暂停），不是球员个人的爆发 | `sim.js:195` |

## 2. 14 项逐条：缺口 · 复用 · 是否动引擎 · 依赖

| # | 功能 | 缺口 | 复用 | 动 GameSim | 依赖 |
| --- | --- | --- | --- | --- | --- |
| 1 | 主动技能 2.0（冷却/体力/必杀） | 只有每场 2 次；无冷却、无代价、无 HUD、无"必杀"档 | M1b 接缝、`signaturesLeft`、loadout、agency 提问 | 小（已有 `requestedSignature`） | **#3 的能量槽**（必杀吃槽） |
| 2 | 技能树 | 无前置/分支；39 个招牌不可赚得；熟练度不解锁东西 | proficiency、study、碎片、觉醒证据、loadout | 否（数据+UI） | #1（高阶节点用必杀）、#5（树分支=Build） |
| 3 | **Takeover / 球星爆发** | 无个人能量槽；爆发只是"问一次" | decision gate、`requestedBallHandlerId`、`setOffenseFocus`、`createDecidedTracker`（逐回合 stat 快照）、`momentum`、疲劳 | **是**（每回合一个临时加成接缝） | 无（先做） |
| 4 | 绝杀/关键时刻挑战 | Reborn 里只有一次提问；休眠的绝杀引擎与 Reborn 没连 | Critical Moments、`clutchController`（休眠）、`big_shot clutchOnly` | 否 | #3（关键球给能量）、owner 同意复活休眠码 |
| 5 | 专属打法与 Build | 有 `tryoutType`（得分/组织/防守/内线）但没有"Build"身份 | tryoutType、属性、loadout、觉醒证据 | 否 | #1 #2 |
| 6 | 宿敌 | 已较完整；缺"和宿敌的对位专属内容" | rivalry.js | 否 | #3（宿敌场爆发更易触发） |
| 7 | 师徒/传奇传承 | Reborn 无师徒；技能来源只有觉醒/训练 | `mentorship` 关系类型、legends 数据、study 的来源字段 | 否 | #2（传承=解锁树节点的一条路） |
| 8 | 战术地位 | 自主权只改"问不问你"，不改"球队围着你打" | agency 档位、`setFocusPlay`、tacticalTakeover | 否 | 无 |
| 9 | 经纪人/合同谈判 | 合同全自动 | `contract.js`、`teamchange.js`（球队事实/兴趣） | 否 | #10 |
| 10 | 球队报价/自由市场 | 只有"我找球队"，没有"球队找我" | `teamFacts`/`interestOf`、被裁试训 | 否 | 无（C5c 已铺好） |
| 11 | 更衣室/化学 | 默契不改变队友行为 | teamplay、关系账本、`chemistry.js` | 可能（队友行为） | #8 |
| 12 | 媒体/球迷/声望 | **全无**（球员侧） | honors、seasonLog、rivalry、`promise*` | 否 | #13 |
| 13 | 里程碑/历史地位 | 无 | honors、seasonLog、传承事件 | 否 | 无（纯派生，便宜） |
| 14 | 代言/财富 | 无 | — | 否 | #12（P2） |

## 3. 开发顺序（依赖决定，不是偏好决定）

**第 0 步 — 地基（半天）**：`experiments.js` 开关 + `playtest` 计数器（§6）。没有它后面的实验没法隔离和比较。
**第 1 步 — #3 Takeover 能量槽（P0，最先）**：它是"比赛高潮"，也是 #1 的必杀、#4 的关键球、#6 的宿敌场的共同货币。能量槽由**真实比赛事实**充能（得分流、助攻、关键球、对宿敌、防守事件），满槽时玩家（或自动模式按球员判断）发动：接下来 N 个己方回合他持球更多、命中有一个**测量过的**小加成，代价是疲劳加速。引擎只开一个接缝。
**第 2 步 — #1 主动技能 2.0**：把"每场 2 次"换成"冷却（按己方回合）+ 能量槽消耗的必杀档"；先在开关后并排对比旧规则。
**第 3 步 — #2 + #5 技能树与 Build**：把 42 个招牌放进有前置的分支，Build = 分支选择的结果；39 个不可赚得的招牌由此有了获得路径。
**第 4 步 — #4 关键时刻**：给 Reborn 的 Takeover 接上能量槽和关键球技能；评估是否复活休眠的绝杀引擎做"生涯名场面"（需 owner 同意）。
**第 5 步 — 并行的轻量组（互相独立）**：#10 球队报价 → #9 谈判 · #8 战术地位 · #13 里程碑 · #7 师徒 · #6 宿敌深化。
**第 6 步 — 之后**：#11 化学长期效应（可能动引擎，先单独审计）· #12 声望 · #14 代言。

## 4. 每个切片要玩的人回答的问题（Playtest 题）

- #3：满槽的那一刻你想不想按？按了之后觉得自己在"接管比赛"吗，还是只是多了一个按钮？疲劳代价让你犹豫了吗？一场里按几次最舒服？
- #1：冷却/槽的限制是让你更会选时机，还是烦？必杀和普通招牌的差别感觉得到吗？
- #2/#5：你会为了一个 Build 去规划几个赛季吗？两个不同 Build 打起来不一样吗？
- #4：最后两分钟比"一次提问"紧张吗？
- 全局：连续玩 3 个赛季，想继续的是哪一个？

## 5. 不做（这一轮）

商业化变现、联机、新引擎、新货币（碎片和金币已够）、独立第二套信任/关系系统。

## 6. 基础设施

**`js/core/experiments.js`**：`experimentOn(name, env?)`。来源：URL `?exp=takeover,tree`（打开并记住）、`?exp=off`（全部关闭）、localStorage `cls_exp_v1`；未知名字忽略（拼错不会误开）。纯函数 + 可注入环境，便于测试。实验玩法只能通过**选项**拿到开关（`playGame(..., { experiments })`），不在引擎/纯规则模块里读全局。
**`playtest` 计数器**（随第 1 步一起）：`reborn.playtest.counts[key]`，纯增量，旧存档缺省为空；用来回答 §4。
