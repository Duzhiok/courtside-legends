# #7 师徒 / 传奇传承 — 一页设计 + S0 测量

> 探索计划 §3 第 5 步轻量组（#10 → #9 · #8 · #13 · **#7** · #6）。只写设计与测量，
> **状态：APPROVED WITH DECISIONS（2026-12-02，owner；P1，修改后批准）。** Q1–Q8 已裁决，见文末「Owner rulings — 2026-12-02」；实现不再等逐项确认。

## 1. 这功能是干什么的

给“学招牌”第三条路和休赛期成长一个**人**的来源。今天招牌只有两条获得路：
觉醒证据（打出来）和训练营研习（`STUDY_NEED = 1200` XP，`trainingRules.js:61`）
/ 每周 study（2 碎片，`study.js`）。技能树设计（`skill-tree-design.md` §3.3）
已经给师徒留了缝：节点可列 `mentor` 为替代解锁路，免碎片，provenance 记
`mentor`，但“没有导师数据可设计”。本设计补的就是：**谁能当师傅、能教什么、
值多少钱**——全部用已有的真实数据回答，不编新数值。

## 2. 审计：今天已经有什么（逐项 grep 核对）

| # | 现状 | 位置 | 结论 |
|---|------|------|------|
| 1 | 关系账本有 `mentorship` 种 | `careerRelationships.js:51`；`legacySummaryFor` 计数 `:649` | **种在，无人写**：全仓唯一写 `mentorship` 的调用是关系面板手工输入（`relationshipsView.js:223`，kind 由用户手填）；`rivalry.js` 只写 rivalry，`teamplay.js:302` 只写 teammate。无任何 effect / strength 变化 / 消费者 |
| 2 | 联赛生涯有活的导师规则 | `playerDevelopment.js:213 suggestedMentor`；`developmentRules.js:88-99 mentorQualifies` | **活着，但只在联赛生涯**（franchise/timeTravel）：同队 age ≥ 27、iq ≥ 72 → 发展预算 +1、士气 +1；推荐取同队 age ≥ 27 里 `iq + overall` 最高者。Reborn 从不调用它 |
| 3 | Reborn 休赛期有导师加成槽 | `development.js:178 BOOST_SOURCE_CAP`（`mentor: 0.15`）；`combineGrowthBoosts` | **槽在，无人喂**：`contract.js:122 seasonDevelopment` 调 `developOffseason` 时不传 `multiplier`，所以 academy / mentor / coach / rehab 四个加成都死在生产代码里（只有测试喂过，`rebornOffseasonPlan.test.js:121-126`） |
| 4 | 技能树留了师徒缝 | `skill-tree-design.md` §2–§3 | 节点可列 `mentor` 替代解锁路，免碎片；provenance `tree / evidence / mentor`；v1 只留缝，不实现 |
| 5 | 训练营研习 + 学院 A6 | `trainingRules.js:54-61`（1200 XP 学会，属性 ≥65 + `learnableInFamily`，每卡最多 7 技能）；`ACADEMY-PHASE0-AUDIT.md:24,96` | 「Jordan 教后仰」= **带导师的研习 session，仍走同一门槛**；A6 传奇导师是学院切片，依赖 A5。导师不降低门槛，只换个获得方式 |
| 6 | 传奇数据只有 8 人 | `legends.js`（`LEGEND_META`：Jordan/Kobe/Shaq/KG/Nash/Allen/Iverson/McGrady，peak 窗口 + twilight 起点 + twilight 属性下限） | 传奇只是身份 + twilight 保底，没有“会教什么”的数据；twilight 起点最早 Jordan 2002，其余 2009–2014 |
| 7 | Study 已有来源字段 | `study.js` + `fragments.js`（`studySkill / studyKind`，`practice | learn`） | 每周一次、2 碎片；`studyableRules(state, card)` = 未拥有 + 评级门槛过 + 可学 + 有空位。师徒可复用这个 gate，不新造 |

**一句话审计结论**：师徒在三个地方各有一半——账本有种无写、联赛有规则无 Reborn、
休赛期有加成槽无喂入。#7 不是从零发明，是把这三半接起来，再决定“教招牌”走
哪条缝（study / 研习 / 树节点）。

## 3. 提案：三档师徒，不动引擎

- **A. 同队老将导师（v1 首选）**：复用联赛规则原样——同队 age ≥ 27、iq ≥ 72、
  推荐取 `iq + overall` 最高者；一人一季一位师傅（换队即断，不断自动续）。
  **⚠ S0 已证伪“原样复用”**：Reborn 卡面年龄 99% 是默认值 26（见 §6），
  age ≥ 27 的 bar 在 Reborn 里一个师傅都找不到；S1 开工前 Q3 必须先定
  新资格（年龄数据 / iq 与 ovr 资格 / 不限同队三选一）。
  效果只走已有的两个口：① 休赛期 `combineGrowthBoosts({ mentor: 0.15 })`
  （把 `contract.js:122` 的 `multiplier` 接上）；② 关系账本记一条
  `mentorship`（`addRelationship`，strength 起 50，来源标签 `reborn-mentor`，
  学院审计要求的来源标签同理）。不新加数值、不碰 `sim.js`。
- **B. 师傅教招牌（v1 可选，贵的那档）**：师傅拥有的招牌里，英雄满足
  `studyableRules` 的那几个，可用一次“跟师傅学”代替一次 study：
  同样 2 碎片 / 同一周一次（`studyWeek` 复用，不另开槽），同样不产出证据，
  只是把 `studyKind` 记成 `mentor`（provenance，与觉醒记录的 `source:
  "awakened"` 同一写法）。门槛一个不少（评级门槛、空位、可学），导师不
  降低门槛——学院审计 A6 的原话。
- **C. 传奇导师（v2，学院 A6）**：twilight 传奇在同队时才有（见 §6：1997 开局
  前 5 季一个都没有）；走学院研习 session，不进 Reborn 主线 v1。

**硬约束**：不新造货币（碎片是唯一货币）；师傅必须在队（沿用发展计划
“导师必须在队”的校验，离队即断）；一季一位师傅；不改 `sim.js`、不改觉醒
证据规则、不改存档版本；老存档无师徒记录读作无师傅。

## 4. Owner questions（实现前定）

- **Q1.** A 档（老将导师 + 休赛期 0.15 加成）先做？还是连 A 一起等？
- **Q2.** B 档（跟师傅学招牌）做吗？做的话：它占每周一次的 study 名额，
  还是额外一次？
- **Q3.** 师傅资格用联赛原 bar（27 岁 / iq 72）还是另定？（S0 告诉你这 bar
  在真实新秀赛季里多常见，见 §6。）
- **Q4.** 一季一位师傅，还是可以换？换队/师傅离队时关系怎么断（自动断、
  还是留着等下季）？
- **Q5.** 传奇导师（C 档）进 v1 还是只放学院 A6？传奇“会教什么”从哪来——
  传奇自己的招牌表（已有），还是另写教学表？
- **Q6.** 师徒关系要不要 strength 变化（同场/赢球涨、被裁/换队跌），还是
  只有 0/1 存在？（账本支持 strength + history，但今天无人写。）
- **Q7.** B 档免碎片还是照付 2 碎片？（树节点 mentorship 是免碎片的；study
  是 2 碎片。两者别打架。）
- **Q8.** 学院 A5/A6 的“共同训练 / 导师”与 Reborn 的 A/B 档是同一套师徒
  （共用账本 + 来源标签），还是各玩各的？

## 5. Slices（按顺序）

- **S0 — 先量**：真实新秀赛季里同队合格老将多常见、能教几招、休赛期
  0.15 加成值几个属性点（本文件 §6）。不定价，只量数。
- **S1 — 接线 A 档**：Reborn 选师傅（复用 `suggestedMentor` 规则）+
  `seasonDevelopment` 传 `multiplier` + 账本记 `mentorship`（来源标签）+
  测试（选师傅规则、加成只走 `combineGrowthBoosts`、离队断开）。
- **S2 — B 档**：`studyKind: "mentor"` + 师傅可教列表（`studyableRules`
  ∩ 师傅招牌）+ 测试（门槛一个不少、占 study 名额与否按 Q2）。
- **S3 — C 档**：学院 A6 传奇导师（依赖学院 A5），另案。

## 6. S0 测量（已测 2026-12-02，`scripts/measure/mentorship-s0.mjs`，日志
`~/workspace/goals/courtside-legends-development/hidden_files/mentorship-s0-2026-12-02.log`）

- **A. 师傅可得性（16 个随机命运英雄 `s0-0..15`，1997 赛季初）**：同队
  age ≥ 27 且 iq ≥ 72 的合格老将 **0/16 人有，均值 0.0**；`suggestedMentor`
  人选 **0/16**；同队传奇（8 人表）1/16（MIL 的新秀 Ray Allen），
  twilight 传奇 **0/16**。校验和 A `7`，两次完整运行一致。
- **B. 能教几招**：师傅招牌 ∩ 英雄 `studyableRules` ——建议人选 **0 招**、
  任意合格老将并集 **0 招**（分母本身就是 0）。年轻英雄（21–22 岁）自己
  有 3–6 条可学规则、26 岁边缘英雄只有 0–1 条：门槛对年轻人是开的，
  瓶颈在师傅池，不在英雄的 gate。
- **根因（S0 的头号发现）：年龄数据不存在**。`estimateAge`（`careerArc.js:114`）
  对 4393 名去重球员里的 **4356 人（99%）返回默认值 26**，只有 36 人有真实
  出生年/生涯跨度数据；`seasonToCard` 造出的卡几乎全是 26 岁（实测 UTA
  1997：Malone/Stockton/Hornacek 全是 26 岁）。`resolvedAge` 也救不了——卡
  上有 age（26）就直接取，不走 estimateAge。**结论：联赛的 age ≥ 27
  bar 在 Reborn 里原样复用是死的**，Q3 必须先定新 bar（年龄数据、或不用
  年龄的资格），S1 才能开工。
- **B 档 fallback（去掉年龄 bar 后还剩什么）**：iq ≥ 72 的队友均值 0.6 人、
  8/16 的英雄至少有 1 个（UTA 最多 3 人：Stockton 88、Hornacek 73、Malone
  72）；不看年龄取 `iq + overall` 最高队友当师傅，能教上招的只有 **1/16**
  （SEA 的 Xavier Mitchell：Payton 教 `lockdown` + `dime_dropper`），均值
  0.1 招。校验和 A2 `3354`（第二轮单次）。即：就算去掉年龄，B 档第一天
  能教招的英雄也只有约 1/16——师傅教招牌在新秀赛季几乎是空的，
  不能当作 34 个无路招牌的主要获得路。
- **C. 0.15 休赛期加成值多少（6 个真实满赛季，3 种子 × 信任 25/80）**：
  `developOffseason` multiplier 1 → 1.15：点数 3–5 → 3–5（+0/+1），买到
  的属性步数 3–4 → 3–4（+0/+1）；6 季里 3 季多买恰好 1 步（block /
  strength / defense 各 1），3 季纹丝不动。校验和 C `1227`，两次完整
  运行一致。注：这 6 个英雄都是 26 岁、预算 9 点、边缘轮换；年轻英雄
  预算 26 点时 0.15 约值 +4 点，S1 定价时要按年龄分开算。
- **Q3 的含义**：A 档（老将导师）要先解决“谁算老将”——候选：① 补年龄
  数据（大活）；② 用 iq/ovr/生涯阶段等卡面已有字段定资格（S0 已证明
  iq ≥ 72 的池子存在：8/16 有人）；③ 师傅不限同队（学院/传奇池）。
  在 Q3 定之前，A/B 两档都没有可写的 S1。

## 7. 未测项（诚实记下）

- 师傅与英雄同场时间：Reborn 赛季内阵容固定，但 `playGame` 日志不记
  同场队友，S0 只量“在队”这个上限，不量“同场”这个下限。
- 师傅赛季中离队/英雄被交易：Reborn 赛季内不换队，休赛期才动；S0 只量
  赛季初快照，不断档。
- 传奇导师的教学表：`legends.js` 没有，S0 不编；Q5 定了再量。

## Owner rulings — 2026-12-02

Owner（Zhi Du）2026-12-02 21:37 一次性批准了七个 Reborn 设计。本文：**APPROVED WITH DECISIONS（修改后批准），P1**。实现不再等逐项确认。共同原则：不同 Build、不同职业阶段要有不同的篮球体验，而不是增加按钮、面板和数值；自动化测试证明实现正确，真人游玩证明玩法有价值；不重复已完成的 S0 测量，不为了追求更大的样本而阻塞可玩切片；所有新玩法先用实验开关，默认路径保持兼容。

### Q1–Q8 裁决

| 问题 | 决定 |
|---|---|
| Q1 同队导师 | 批准，暂不直接接入固定 15% 成长倍率。 |
| Q2 技能教学 | 批准，占用现有每周研习名额。 |
| Q3 导师资格 | **不使用不可靠的卡面年龄。** |
| Q4 导师数量 | 同一时间一位，可以在休赛期更换。 |
| Q5 传奇导师 | Academy 后续接入，技能来自真实技能表。 |
| Q6 关系强度 | 批准，基于真实共同活动。 |
| Q7 学习成本 | 正常指导使用现有研习成本，正式传承可免碎片。 |
| Q8 账本 | Academy 与 Reborn 共用关系账本和来源标签。 |

### Q3 卡点的解决方案（owner）

导师资格使用以下可验证条件，不使用卡面年龄（4393 名球员中有 4356 名被赋予默认年龄 26 岁，原来的 27 岁导师资格完全不可用；即使去掉年龄限制，16 个样本中也只有一个英雄能立即学习导师的技能）：

- 真实职业经历长度，可以从历史赛季记录推导。
- 对应专项能力和球商。
- 已经拥有的技能。
- 与玩家的发展方向是否匹配。

不需要为了导师系统立即补齐所有球员的出生日期。

### 关系与传承（owner）

- 导师离队后，教学暂停，但师徒关系历史应该保留，而不是从账本中删除。
- 导师的主要价值是技能、技术方向与人物关系，而不是再增加一个属性成长倍率。
- 长期：玩家自己培养出来的退役球员，可以成为下一代球员的导师——职业传承闭环。
