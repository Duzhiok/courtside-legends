# #4 关键时刻 / 生涯名场面 — 一页设计 + S0 测量

> 状态：设计 + S0 已测（2026-12-03）；评估专用，未复活休眠引擎，未改生产代码与测试。S1 实现等 owner 定 Q1–Q8。
> S0：`scripts/measure/clutch-moments-s0.mjs`，两次运行逐字节一致，CHECKSUM `14450`。
> 探索计划第 4 步（`GAMEPLAY-EXPLORATION-PLAN.md:64`）：给 Reborn 的 Takeover 接上能量槽和关键球技能；评估是否复活休眠的绝杀引擎做“生涯名场面”（需 owner 同意）。

## 1. 现状：已经有什么（诚实清单）

- **Takeover 一问**：每场最多一次。`takeoverEligible`（`js/reborn/season.js:116-128`）：Q4/OT、剩 ≤120 秒、分差 ≤5、己方球权、英雄在场、无已 armed 的决定；宿敌场放宽到 180 秒/8 分（`js/reborn/rivalry.js:58-59,109-110`）。提问点在 `driveGame`（`season.js:440-453`），答后走 M2b 决定接口进引擎，`clutchLog` 记结果。
- **Critical Moments 已上线**：每场最后一攻/一防的决策卡（`js/engine/criticalMoments.js:24-31`：Q4/OT、≤24 秒、分差 ≤3；`inCrunchWindow` :40；`matchEvents.js:463` 接入）。这是 2026-11-26 的 owner 决定（B159）：绝杀挑战并进每场比赛，不再是独立模式。
- **休眠的绝杀引擎**：预设单回合场景（2016 GSW vs CLE，Q4 剩 12 秒、97–100，`js/engine/clutchController.js:17-26`）+ 3 屏状态机，无入口。`js/app.js:2479-2486` 的注释写明：卡片已撤，无任何链接；`modeCatalog.js` 里 0 处 `clutch` 引用。`startMode("clutch")`（`app.js:1976`）、`startClutchChallenge`（:2212）、`submitClutchDecision`（:2312）都还在，只是没人调。
- **“关键”今天大部分不是技能，是评分 + 提问**：`big_shot`（`js/data/skills.js:991-1004`，`clutchOnly`，Q4 且分差 ≤8 时 proc 0.11→0.21，`skills.js:2422`）是唯一关键门控签名，全库只有 Billups、Horry 两张卡有。`clutch_killer`（`skills.js:15-23`）**在引擎里没有任何 effect**：无 `signature`、无 `proc`，`sim.js` 只调 `trySignatureOffense`（只认签名技能）；它今天只是一张觉醒证据的标签（`signatureAwakening.js:182-196`）。真正起作用的 `clutch` 评分在选人/进攻占比里（`sim.js:3573,4002`、`gameplan.js:908`）。
- **制胜球的判定规则已经存在**：`evidenceFromReport`（`signatureAwakening.js:333-339`）：命中 + 球队赢 + 最终分差 ≤ 本次得分。名场面不需要发明新判定，复用它就行。
- **一次接管的记录链已经存在**：`gradeTakeover`（`js/reborn/agency.js:407-418`）产出 decisionId / tier / choiceId / quality / execution / points / verdict / 信任与自主权增量；时间线事件的形状是现成的（`js/reborn/milestones.js:150-166`：`{year, event, id, kind, game, opp, …}`）。

## 2. 三档

**第一档（派生读数，不建新系统）**：今天的一问 + `big_shot` 已经给出的东西，只做聚合展示，不加字段、不加事件。逐场证据已在算（`evidenceFromReport` 的 `clutchMade` / `clutchGameWinner`）：一季接管命中几次、制胜球几次，直接在球员卡上读出来。S0 的结论是第一档不空：新秀季也有 14% 的场次至少有一次提问机会（§3A），明星更高（22–23%，§3B）。

**第二档（评估后才做的切片，复活范围待定）**：补 S0 量出的缺口——每场最多一问之后，仍有 **34–47% 的关键回合**从未被问到（§3B：板凳 2 + 对方球权 2 + 人球错开 4 + 问题已用完 8，以 Jordan 计）。接缝已点名（§5）：场景从预设改成真实比赛状态、入口与 3 屏、时间线/荣誉记录；引擎决定接口与 Critical Moments 已是活代码，不用动。**先做哪一半、做多大，由 Q1/Q7 定；没定之前不动。**

**第三档（完整生涯高光系统，仅当数字撑得住才做）**：名场面进时间线 + 荣誉（影响 #12 声望、#14 代言定价）。S0 的数字目前撑不起“每季都有高光”的承诺：新秀季 86% 的场次连一次提问都没有，明星一季约 18–19 次提问——第三档如果要做，定位必须是“稀有收藏”（制胜球级），不是“每场高光”。门槛由 Q2 定。

## 3. S0 测量（`scripts/measure/clutch-moments-s0.mjs`，两次运行校验和一致）

- **A. 真实 Reborn 赛季**：6 个满赛季（3 种子 × trust 25/80，#9/#8/#13 同款 harness），492 场，171 次合格提问时刻（0.35/场）；**70/492 场（14%）至少有一次提问，422 场（86%）一次都没有**；宿敌场只有 4 场，宿敌专属时刻 0 次。注意：这 6 季的主角是 OVR 43–68 的新秀（低上场时间），数字是新秀季的，不是明星的。
- **B. 缺口（逐回合观测，82 场 × 两位英雄）**：Jordan（CHI 1996，27.3 分钟/场）：关键回合 34 次（0.41/场），**提问只发生在 18 场（22%）**，**16/34 个回合（47%）从未被问到** = 板凳 2 + 对方球权 2 + 人球错开 4 + 问题已用完 8；英雄在场占关键回合的 76%。Kukoc（34.1 分钟/场）：29 个回合，提问 19 场（23%），缺口 10/29（34%）。放宽到宿敌窗口（180 秒/8 分）每 82 场多出约 20 个回合——但只在宿敌场才问得到。
- **C. `big_shot` 的真实份额（40 场配对，同种子有/无技能）**：技能发动 6 次（0.15/场），4 次命中；这 4 球占英雄关键窗口三分命中的 **80%（4/5）**——但英雄关键窗口一共只投了 14 个三分。配对差值 ≈ 0：关键得分 −0.22/场（±0.43），关键三分 +0.03/场（±0.08）。结论：技能发动时确实致命，但量太小——今天的“关键”约等于评分 + 那一问，不是 `big_shot`。
- **D. 复活成本草图**：`clutch` 引用数 app.js 176、clutchController.js 51、sim.js 81、criticalMoments.js 9、matchEvents.js 3、clutchRole.js 5、modeCatalog.js 0、index.html 32。接缝 7 个（§5），其中 2 个已是活代码。

## 4. 一次“名场面”要记录什么（沿用现有链，不发明）

`gradeTakeover` 的全部字段（decisionId、tier、choiceId、quality、execution、points、verdict）+ `evidenceFromReport` 的制胜球判定（命中、赢球、最终分差 ≤ 得分）+ 场景快照（quarter、clock、margin、zone、shooter、对手、比分）→ 按 `milestones.js:150-166` 的时间线形状写一条 `highlight` 事件。**Heat 不碰**：2026-11-30 产品裁决 §8（`GAMEPLAY-EXPLORATION-PLAN.md:112`）——三种资源互不通用，Heat 是 Takeover 自己的货币，不是共享货币；名场面不发 Heat、不耗 Heat（Q6 再确认一次）。

## 5. 复活要动的 7 个接缝（只点名，不实现）

1. 场景构造：`clutchController.js:17-26` 的 `DEFAULT_CLUTCH_SCENARIO` 预设 → 从真实比赛快照（quarter/clock/score/possession/onCourt）构造；2. 状态机适配：`createClutchController` 仍以 `GameSim` 为输入，但 sim 不再是现建的、而是正在打的那一场（`startClutchSim` 的 `Object.assign` 覆盖要换成快照接管）；3. 入口 + 3 屏：`app.js:1976,2212,2312,2389` 与 `index.html:451+` 的 clutch 屏，从预设改成“本场第 N 次关键回合”；4. 存档/目录：`modeCatalog.js`（今天 0 引用）与存档字段——名场面是生涯记录，不是独立模式，进目录要 owner 点头；5. 引擎决定接口：**已有，不用动**（`sim.js:1828-1860` 的 `submitDecision`/`clutchLog`）；6. Critical Moments 重叠：**已有，不用动**（`criticalMoments.js` 覆盖 ≤24 秒/≤3 分的最后一攻/一防；复活的引擎若也问同一回合就是重复提问）；7. 时间线/荣誉记录：新的，沿 §4 的形状写。

## 6. Q1–Q8（等 owner 定）

- **Q1：** 复活范围——只接 Takeover 提问（补 S0 的缺口），还是连 Critical Moments（≤24 秒/≤3 分的最后一攻/一防）一起算名场面？
- **Q2：** 什么算名场面——制胜球（命中 + 赢球 + 分差 ≤ 得分，沿用 `signatureAwakening.js:333-339`）才算，还是所有 Q4 ≤120 秒/≤5 分的接管命中都算？
- **Q3：** 触发阈值——沿用 takeover 窗口（120 秒/5 分）还是放宽到宿敌窗口（180 秒/8 分）？对方球权的防守回合算吗？
- **Q4：** 时间线/荣誉待遇——只写时间线事件，还是进 milestones/荣誉（影响 #12 声望、#14 代言定价）？旧档回填吗？
- **Q5：** 疲劳/代价——名场面本身不收费（Takeover 已有疲劳/暂停代价），只记录，对吗？还是高光要另有代价？
- **Q6：** Heat 互动——按 2026-11-30 §8 裁决，Heat 是 Takeover 专属货币；名场面不碰 Heat、不发 Heat，对吗？
- **Q7：** 休眠引擎的命运——复活 `clutchController`（预设 → 真实比赛，7 个接缝），还是删除/继续休眠，只用 takeover + Critical Moments 覆盖？
- **Q8：** 展示面——球员卡时间线、博物馆、还是赛季总结？先做哪一个？
