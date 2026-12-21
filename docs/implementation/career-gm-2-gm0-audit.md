# Career GM 2.0 — GM0 只读审计（2026-12-21，Code Puppy）

> 目的：Career GM 2.0（篮球世界与关系经营）动手前，先把仓库里**已经存在**的东西盘清楚，避免建第二套关系 / 承诺 / 成长 / 合同 / 选秀系统。
> 基线：`cp/rebased-onto-main` @ 47c17db2（`origin/main` 落后 0）。只读审计，本文档之外没有改任何代码。
> 每条结论都带文件位置；标 **未核实** 的是我没亲手跑或没读全的。

## 0. 一句话结论

Career GM 今天是「交易 + 签约 + 选秀 + 发展计划 + 逐场模拟」的球队管理工具。**关系、承诺、收件箱事件、AI 谈判、隐藏信息球探这些零件大多已经写好，但几乎全挂在 Reborn 上或藏在开发 URL 后面**，没有一个接进 GM 的正式循环。所以 GM 2.0 的主要工作是**接线 + 补几块真缺口**，不是重写。

## 1. Career GM 现在是什么

| 项 | 现状 | 位置 |
|---|---|---|
| 身份 | 共享生涯存档里的一个角色，不是独立模式。角色：`PLAYER / COACH / GM / GM_COACH` | `js/career/careerIdentity.js:32` |
| GM 权限 | trade、signFreeAgent、release、draft、allocateDevelopment、watchGame、signOwnContract；**不能**指挥比赛、排轮换、定训练重点 | `careerIdentity.js:135-144`，`careerGuards.js` 在操作处校验 |
| 入口 | 生涯页 GM 卡 → `startMode("franchise")` → League Manager → `createLeagueCareer({kind:"franchise", role:"GM"})` | `js/ui/careerEntry.js:49`，`js/app.js` 约 12339 / 11770 |
| 存档 | 单 key `cls_root_v3`，`root.leagueCareer` **只有一个槽**（GM 与时间旅行互相覆盖） | `js/data/saveRoot.js` |
| 球队状态 | 全在 `leagueCareer.season`：teams/players、freeAgents、tradeLog、pickOwnership… | `js/modes/leagueCareer.js:71-115` |
| 循环 | **逐场**（`playSeasonUserGame` / `simSeasonGames`），休赛期分段 + 选秀。**没有周循环**；`calendar.js` 自己写着 "Nothing here is wired into actual gameplay yet" | `js/career/calendar.js:14` |

## 2. 盘点：已有 / 部分 / 缺失

| 能力 | 状态 | 位置 | GM 正式流程能用？ | 复用判断 |
|---|---|---|---|---|
| 关系账本（人物 + 关系 + 历史） | 部分 | `js/career/careerRelationships.js`（`account.careerRelationships`） | 否（只有 Reborn 写入；面板是 `?relationships=1`） | **复用**。缺多维度、缺按 careerId 隔离 |
| 关系维度 | 缺 | 每对每种关系只有一个 `strength` | — | 在账本上加维度，不另建 |
| 承诺模型 + 结算 | 有 | `careerRelationships.js` `makePromise/evaluatePromise`，`promiseEngine.js` | 否 | **复用**。maker→target 本身是通用的；证据适配器只认 Reborn（`js/reborn/promiseEvidence.js`），要补一个联赛名单适配器 |
| 承诺证据窗口（B88/B96） | 有 | `promiseEvidence.js` `evidenceWindow` | Reborn | 复用规则，不复用代码 |
| 防刷 | 部分 | 只拦"完全相同的未结承诺" | — | 要补冷却 / 上限 |
| 收件箱事件引擎（真实状态触发、冷却、选项效果） | 有 | `js/career/careerInbox.js`（3 个事件）+ `careerDecisions.js` | 否（`?inbox=1` 演示存档） | **复用**为私人会谈引擎。注意：效果是"整组"关系桶，不是逐人；`coreUnhappy` / `promise-broken:*` 标记**没人读**（"可能申请交易"文案未实现） |
| AI 经理人格 + 谈判善意 + 三轮讨价 | 有 | `js/career/gm/negotiation.js` | 否（只被 `?draft-gamble=1` 用） | 复用到 GM4 |
| 球员性格 | 部分 | `js/data/players.js:296` `personality{ego,team,fiery,calm}`（由数据推导，**所有球员都有**）；`js/data/intangibles.js` 16 项隐性特质（leadership、chemistryMagnet…，按 bref+赛季种子化） | 是（喂比赛/化学） | GM1 的**种子**。十种职业需求（忠诚、金钱、争冠…）**都不存在** |
| 持久士气 | 部分 | `js/engine/develop.js` `player.morale` + `developmentRules.js`（角色稳定 +2、导师 +1、少分钟 −2、伤 −2；<40 拖慢成长） | 是（`leagueManagementView` 显示） | 复用为"满意度"的现实输入 |
| 化学反应 | 有，无记忆 | `js/engine/chemistry.js` 场上五人的纯函数 | 是 | 球队文化要的"长期记忆"缺 |
| 导师 | 部分 | 联赛侧 `developmentRules.js:88`（≥27 岁、IQ≥72）；Reborn 侧 `reborn/mentorship.js` | 联赛侧是 | 复用联赛规则 |
| 教练人格 | 有（战术） | `data/coachStyle.js`、`engine/coachBehavior.js` | 是 | 是战术风格，不是人际 |
| 合同年限 | 部分 | 只有新秀合同有 `yearsRemaining:4`；其余到期**自动按身价续约留队** | 是 | GM4 前提，**改动面大，需 owner 拍板** |
| 到期 → 自由市场 / RFA / 匹配 / 球员拒签 | 缺 | 签约只看薪资帽、名单、阶段 | — | 新建（在 `seasonMarket.js` 上） |
| AI 球员申请交易 | 缺 | 只有 Reborn `reborn/teamchange.js` | — | 新建 |
| 交易（两队/三队/选秀权/AI 报价） | 有 | `engine/seasonMarket.js`、`tradeProposals.js`、`tradeBuilder.js`、`pickLedger.js` | 是 | 不动 |
| 联赛选秀（乐透、两轮） | 有 | `engine/leagueDraft.js`，`modes/leagueCareer.js:608-760` | 是 | 基础 |
| 新秀生成器 v2（B236） | 有，确定性 | `engine/prospectGenerator.js` | 是 | 真实属性固定 —— 正好符合"球探只改信息" |
| 选秀板信息 | **泄漏** | 板上只显示"球探区间"`scoutingFor` = `potential ± (4..8)`，**以真值为中心、宽度固定**；电脑球队按**精确真值**选人（`cpuScore`） | 是 | **GM5 第一刀** |
| 历史新秀的"潜力" | 失真 | v2 下是种子化的校准空间，和他真实的未来卡无关（他实际按真实后续卡成长） | 是 | 真值应取真实生涯巅峰 |
| 隐藏信息球探（多球探、偏差、收窄、试训） | 有（开发切片） | `js/career/gm/scoutingIntel.js` | 否（`?draft-gamble=1`，1996 黄蜂固定场景）；它的"真值"与联赛选秀不是同一个 | 借规则，不直接接 |
| 试训 | 部分 | `scoutingIntel.runTryout` 是公式，不是模拟；`modes/halfCourt3v3.js`（真 GameSim 3v3）、`reborn/tryout.js`（真 GameSim 队内对抗）都可作模板；1v1 只有独立引擎 `duel/duelSim.js` | 否 | GM6 复用 3v3 / 对抗模板 |
| 落选新秀签约 | 缺 | 第 1 轮剩余新秀直接丢弃（`advanceDraftRoundIfNeeded`） | — | GM7：转进 `season.freeAgents` |
| 跨队人脉 | 缺 | `js/career/network/*` 是"求职生涯"（球探→GM），不是人脉 | — | 用关系账本承载 |
| 经理信誉 / 球队声誉 | 部分 | `reputation.js` 只给教练且只在时间旅行换季时动；`executive.reputation/boardTrust` 只在 `?gm-business=1` | 否 | GM9 |
| 球队文化 | 缺 | ADR-011 §11 写明未实现 | — | GM8 |
| 退役球员 → 教练/球探/导师 | 缺 | `develop.js:509` 退役即从名单删除 | — | GM10 |

## 3. 必须先知道的风险

1. **选秀板现在直接泄露真值**：区间中点就是潜力真值，而且电脑也按真值选。这时做"发现被低估的新秀"没有意义——不存在被低估的人。
2. **两个"真值"**：`scoutingIntel` 用真实生涯巅峰 + 噪声，联赛选秀用 `potential`。GM5 必须统一成一个真值来源。
3. **关系账本在账号上，不在生涯存档里**：一个账号先后开两个 GM 生涯，账本会串。GM2/GM3 写入时必须带 `careerId`。
4. **合同全自动续约**：任何"续约谈判 / 自由球员招募 / 老将降薪"都依赖合同到期这一刀，而这一刀会改变所有现有 GM 存档的经济，需要 owner 决定。
5. `js/modes/leagueCareer.js`（754 行）和 `js/engine/leagueDraft.js`（649 行）已超 600 行：新逻辑放新模块，只在原文件里接线。

## 4. 按真实依赖排的实施顺序

| 顺序 | 片 | 依赖 | 为什么这个位置 |
|---|---|---|---|
| 1 | **GM5-S1 诚实的选秀球探**（本轮做） | 无 | 修现有泄漏；区间不再以真值为中心，赛季中按周攒球探点逐人收窄；电脑按公开共识选人，所以真的存在"被低估"的新秀 |
| 2 | GM6-S1 私人试训（3v3 GameSim 模板） | GM5-S1 | 用真实属性跑真实模拟，收窄具体能力项 |
| 3 | GM1 职业人格 | 无 | 由已有 `personality` + `intangibles` + 年龄/生涯推导；生成球员种子化；历史球员标"游戏推断"。是切片 A 和"私人访谈"的前提 |
| 4 | GM2 私人会谈 + 承诺（切片 A） | GM1 + 联赛名单证据适配器 | 复用 `makePromise/evaluatePromise` 与收件箱引擎；证据取联赛赛季真实分钟/首发（**未核实**：联赛存档是否逐场保留每人分钟与首发，需在 GM2 第一步测） |
| 5 | GM4 合同到期 / 自由市场意愿 / 交易申请 | **owner 决定** | 改所有 GM 存档的经济 |
| 6 | GM3 人脉、GM7 落选签约、GM8 文化、GM9 信誉、GM10 退役转职、GM11 | 前面几片 | — |

切片 A（关系）产品优先级更高，但它有两个真前提（GM1 人格、联赛证据适配器），而切片 B 的第一刀没有任何前提、还在修一个现有泄漏，所以先做 B 的 S1，紧接着做 GM1。

## 5. GM5-S1 设计（本轮实现）

- **真值**（只读，永不改变）：当前能力 = `overall(prospect.player)`（与电脑选秀同一口径）；潜力 = 生成新秀的 `prospect.potential`（它就是生成时写进 `ceilings` 的那个数）；历史新秀 = 他真实卡片里的最高 `overall`。
- **报告**：每一级报告都是一个**包含真值、但不以真值为中心**的区间：`[真值 − f·W, 真值 + (1−f)·W]`，`f` 由（选秀种子、新秀、指标、级别）种子化，在 `[0,1]` 上均匀（若收成 `[0.15,0.85]`，真值就永远不在区间两端 15%，区间本身就在撒谎）。每一级的 `f` 独立，经理看到的是**所有已得报告的交集**——所以信息只会越来越准，永远不会自相矛盾，也不能靠两级区间反推出真值。宽度：潜力 20 / 12 / 6 / 2，当前能力 12 / 8 / 4 / 2。
- **公开共识**：0 级报告人人都有。电脑球队按 0 级区间中点（而不是真值）选人，所以共识会看走眼，球探做得深的经理能捡到漏。
- **球探点**：基础 4 点 + 本队每打 4 场（`GAMES_PER_WEEK`）得 1 点；升到 1/2/3 级分别花 1/2/3 点。点数和花费都由（已打场次、各新秀级别）**推导**，存档里只存 `management.scouting = {year, levels}`，没法刷。
- **兼容**：只有新开的生涯选秀带 `draft.scouting` 标记；旧存档里进行中的选秀、非生涯选秀行为逐位不变。
- **不做**：球探专长、试训、访谈、人格（后续片）。

## 6. 需要 owner 决定的问题

1. **GM4 合同到期**：是否让合同到期的球员真正进入自由市场（可能离队、可能拒签）？这会改变所有现有 GM 存档。
2. **关系账本归属**：GM 的人际关系按生涯隔离（新开 GM 生涯从零开始），还是像 Reborn 一样留在账号上跨生涯继承？我的建议是按生涯隔离、退役传奇等"账号级"人物另说。
3. **历史球员人格**：我的建议是全部由数据推导并标"游戏推断"，不写任何关于真人私人关系的断言；不按名字写行为。
