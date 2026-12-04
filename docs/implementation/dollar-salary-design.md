# B115⑥ 美元薪资体系 / MLE / BAE 特例 — 一页设计 + S0 测量

> B115⑥（Stitch 画板 15）：现在是 ¤ 软帽 2000 / 硬帽 2300，换成美元薪资体系 + 中产/双年特例是大改，需单独评估。
> 状态：设计 + S0 已测（2026-12-03），实现等 owner 定 Q1–Q8。
> 关联：B115⑤ 选秀时钟（新秀合同已存在：`rookieContractForPick`）、#10 球队报价（无薪资）、#9 合同谈判（只谈角色与保障，不谈钱）、B115④ RP（金币钱包是另一套经济）。

## 1. 这功能是干什么的

画板 15 要的是**真钱的感觉**：薪资用美元标价，超帽球队能用中产特例（MLE）和双年特例（BAE）签人，而不是今天这样——超了软帽就只剩 ¤90 以下的迷你合同一条路。今天**薪资系统已经存在，而且相当完整**（§2），但三样新东西一件都没有：没有美元标价、没有 MLE/BAE、没有任何特例账本。**本功能不是发明薪资——是给已经跑通的 ¤ 工资帽加上美元读数、特例签人，或者整个换成美元。**

一句话：**美元薪资 = 已有 ¤ 工资帽 + 美元等值读数（Tier 1）+ MLE/BAE 特例签人（Tier 2）+ 全套美元迁移（Tier 3）**；特例只帮超帽球队，帽下球队本来就有空间，不需要特例。

## 2. 审计：今天已经有什么（逐项 grep 核对）

### 2.1 工资帽与薪资锚——已有，而且是两套锚

| 件 | 位置 | 今天的样子 |
| --- | --- | --- |
| 软帽 / 硬帽 | `js/engine/seasonMarket.js:19/21` | `SEASON_SALARY_CAP = 2000`、`SEASON_APRON = 2300`；CPU 宽限 `CPU_APRON_SLACK = 50`（:23） |
| 球员薪资 | `seasonMarket.js:79-84` `playerSalary(p)` | `_seasonFree` 免费卡 → 0；已有 `p.salary` 取整、下限 ¤25；否则回退 `playerPrice(p)` |
| 教练组薪资 | `seasonMarket.js:87-96` `staffSalary` | 按 fame 计：主帅 ¤40–300、助教 ¤22–160，计入工资帽 |
| 球队工资总额 | `seasonMarket.js:108-113` `teamPayroll` | 球员 + 主帅 + 助教；`payrollSummary`（:117-136）出 space / apronRoom / overCap / overApron |
| 薪资赋值 | `seasonMarket.js:139-155` `hydrateSeasonSalaries` | 幂等：全队 `p.salary = playerPrice(p)`，写进赛季存档 |
| ¤ 薪资锚 | `js/data/intangibles.js:1160-1183` `playerPrice` | `55 + mult×115`（注：1.0× 均薪 ≈ ¤120）；OVR 微调、时代系数（<1980 ×0.72、<1995 ×0.85、≥2018 ×1.06）、妖人 ×0.88 / 高薪低能 ×1.12、下限 ¤35 |
| 美元均薪表 | `js/data/intangibles.js:83-99` `LEAGUE_AVG_SALARY` | 1955 $8,000 → 2025 $12,500,000，逐段插值（`leagueAvgSalary` :383）；`estimateMarketContract`（:403-445）按档位给 mult（0.35–3.25，钳制 0.2–4.8），`salaryEst = 均薪 × mult` |

**诚实点 1（2026-12-03 验核修正）：任务简报里的两条路径是错的。**`intangibles.js` 不在 `js/engine/`，在 `js/data/intangibles.js`；`js/engine/finance.js` 不存在——教练个人钱包是 `js/career/finance.js`，基准薪 `COACH_BASE_SALARY = 5`（`js/career/balance.js:105`），与球队工资帽无关。本审计以下引用的路径均为实测。

### 2.2 签人 / 交易的帽规则——已有，迷你合同是唯一的“特例”

- **签自由球员**（`seasonMarket.js:476-488`）：工资总额 + 新合同 > 硬帽 2300 拒绝；已超软帽且新合同 > ¤90 拒绝——理由原文就是“只能签迷你合同（¤90 以下）或先腾出空间”。**这是全游戏唯一的特例概念：超帽球队只能签 ¤90 以下。**
- **交易**（`seasonMarket.js:593-594`、`:728-729`）：交易后超硬帽拒绝；`cpuCapBlocksTrade`（:37-40）只拦“工资总额上升且收尾超硬帽 + 50”的交易——注释写明新联赛 CPU 队工资总额 2500–5500，拦“收尾超线”会让所有交易都不可能（S0 §4 A 复核了这个量级）。
- **交易配平**（`js/engine/tradeBuilder.js:30`）：`packageWorks` 要求 `salIn <= salOut × 1.25 + 40`；`recommendTradePackage` 按薪资最接近配包（:49-56）。
- **CPU 报价**（`js/engine/tradeProposals.js:213/275/349`）：三处硬帽检查（己方队、报价包、CPU 队）。
- **选秀建队**（`js/engine/seasonDraft.js:203/288`、`js/app.js:11097-11153`）：选秀包按软帽 2000 封顶，超了按位置与便宜自动补。
- **MLE / BAE 全仓零命中**：grep `MLE|mid-level|midlevel|bi-annual|特例` 零命中（唯一的“特例”是 `players.js:1510` 体型公式的巅峰奥尼尔/加内特保留条款，与薪资无关）。**没有特例账本、没有特例额度、没有“用了 MLE 就硬帽封顶”的规则。**

### 2.3 美元读数——已经有一半了

`marketMeta`（`intangibles.js:1235-1242`）已经在球员卡上印美元估值：“估年薪 $x.xM（当季均薪 $y · z×）”。**`salaryEst`（美元）是每个球员生成时就自带的字段**（`p.market.salaryEst` / `salaryMult`），Tier 1 的美元读数不需要新算任何东西，只需要把它摆到工资帽界面上。今天工资帽界面（`js/ui/seasonMarketView.js:181-186`、`js/ui/seasonHubView.js:24`）只印 ¤。

### 2.4 第二套美元系统——GM 生涯里已经有一套 $M 薪资

`js/career/gm/franchiseBusiness.js:45-53` `salaryEstimate`：按 OVR 分档给 $M（≥90 → $8M、≥85 → $5M、≥80 → $3M、≥75 → $1.8M、≥70 → $1M、其余 $0.5M，1996 尺度）；同文件还导出了**另一个 `teamPayroll(players, teamId)`**（:68-71），单位是 $M、只取前 12 人——与 `seasonMarket.teamPayroll`（¤、全队 + 教练组）**同名不同单位**。Tier 3 若动美元，必须先消掉这个重名，否则两个 `teamPayroll` 会在同一仓库里用两种货币说话。

### 2.5 合同：新秀有、续约有、Reborn 没有

- **新秀合同**（`js/engine/leagueDraft.js:418-431` `rookieContractForPick`）：`salary = max(45, 190 − (顺位−1)×5)`，4 年，`kind: "rookie-scale"`；选中即写 `p.contract` + `p.salary`（:563-583）。#1 是 ¤190、#15 是 ¤120、#30 是 ¤45。
- **续约**（`js/engine/develop.js` `computeRenewalSalary`）：以 `playerPrice` 为底，按 OVR 涨幅与赛季产量给 mult，`evolved.salary` / `evolved.contract.salary` 写回存档（:278/372-374）。
- **#10 球队报价没有薪资**（`js/reborn/teamOffers.js:3` 原文：“No salary, no years”）；**#9 合同谈判不谈钱**（`js/reborn/negotiation.js:1-17`：只谈角色 + 下季保障线）。Reborn 球员没有 ¤ 薪资——Tier 2/3 的特例与美元只影响赛季模式，不碰 Reborn（Q6 除外）。

### 2.6 薪资存在哪、印在哪

- **持久化**：赛季存档（`v: SEASON_VERSION = 2`，`js/engine/season.js:41`）里每张卡的 `p.salary`（`hydrateSeasonSalaries` 写入）与新秀的 `p.contract`（5 字段）；教练个人现金/薪资另在生涯存档（`js/career/finance.js`）。
- **显示**：`formatSalary`（`seasonMarket.js:801`，就是 `` `¤${n}` ``）经 `seasonMarketView.js`（:92/121/132/147/166/181-186）、`seasonHubView.js:24`、`tradeBoardView.js:32`、`app.js:9809`（裁员确认）印 ¤；`salaryLine`（:805-807）是“¤薪资 · 市场标签”。

## 3. 三档设计

### Tier 1 — 派生读数（只展示，不动规则）

- 工资帽界面加两行派生读数（`seasonMarketView` / `seasonHubView` 共用 `payrollSummary`）：每名球员的 **$ 等值**（直接用已有的 `p.market.salaryEst`，不新算）与球队工资总额的 $ 等值；另加一行“特例尺寸参照”——按 §4 B 的映射，一个 MLE 尺寸的签约在 ¤ 里是 ¤185、BAE 是 ¤102（2025 锚），让玩家先看到“特例能买什么”。
- 技术注记：读数走 `salaryEst`（已有字段），`formatSalary` 不动；时代系数已在 `playerPrice` 里，读数不另做时代换算——但要标注锚定年份（Q1）。

### Tier 2 — MLE/BAE 式特例（¤ 系统内，本设计的主体）

- **两个特例槽，每季各一次**：NTMLE 尺寸 ¤185（2025 锚，见 §4 B）、BAE 尺寸 ¤102；仅超软帽球队可用（帽下球队直接用空间，不需要特例）；签约后工资总额仍不得超硬帽 2300——特例是“超帽也能签”，不是“超硬帽也能签”。
- **接线点只有一个**：`seasonMarket.js` 签人检查（:476-488）——特例签约走独立分支（额度内免 ¤90 限制），额度写入赛季存档字段（`st.exceptionsUsed` 之类的新字段，不动 `p.salary` 结构）；UI 在 `seasonMarketView` 的自由球员行上标“可用 MLE/BAE 签”。
- **BAE 节奏**：NBA 是隔年可用（外部规则，见 §4 B 注）；本游戏是否隔年、还是每年，Q4 定。特例不进交易配平（`packageWorks` 的 1.25×+40 不动）——特例只签自由球员（Q3 的另一半：要不要允许特例换人，要 owner 定）。

### Tier 3 — 完整美元体系迁移（后档，需 owner 先定 Q1/Q6/Q7）

- **帽与薪资全改美元**：软帽/硬帽按 `LEAGUE_AVG_SALARY` 逐季定标（2025 锚：软帽 ≈ $154.6M 对应今天的 ¤2000——外部数字，见 §4 B）；`playerPrice` 改输出 $、`formatSalary` 改 `$x.xM`、新秀合同改 $ 档位 scale、续约公式改 $、交易配平 `1.25×+40` 改 $ 条款；**先消掉 §2.4 的两个 `teamPayroll` 重名**。
- **存档迁移**：旧存档的 `p.salary` / `p.contract.salary` 是 ¤，要么原地换算（Q7），要么版本门控（旧存档留 ¤、新存档用 $）；教练个人钱包（`finance.js`，¤）与 GM 生涯 $M 档（`franchiseBusiness.js`）是否一并改，Q6 定。
- **时代问题**：$ 均薪 1955 $8K → 2025 $12.5M 差 1500 倍，¤ 系统是时代平坦的（只靠 `playerPrice` 的 0.72/0.85/1.06 三档系数）——美元迁移必须先定“每季帽是否跟均薪走”（Q1 联动 §4 B 的 1996 锚断裂）。

## 4. S0 测量：真实 ¤ 薪资到底长什么样

`scripts/measure/dollar-salary-s0.mjs`：校验和 3520963069（2026-12-04 重跑，两次运行逐字一致；2026-12-03 原记 1871025473——校验和含实时 grep 爆炸半径，他处改动使其漂移，核心数未变；无随机数、无墙钟；日志在 goal `hidden_files/dollar-salary-s0-2026-12-03.log`）。

**(A) 真实历史阵容（1990/1996/2000/2010/2020 × 全部球队，145 队；每队按 OVR 取前 12 人，与 `buildCpuTeamForYear` 同规则；真实 `hydrateSeasonSalaries` + `payrollSummary`）：**

| 赛季 | 队数 | 球员薪资均值（中位） | 最高 | 超软帽 | 超硬帽 | 空间中位 |
| --- | --- | --- | --- | --- | --- | --- |
| 1990 | 27 | ¤1962（¤1963） | ¤2286 | 9/27（33%） | 0/27（0%） | ¤37 |
| 1996 | 29 | ¤2172（¤2113） | ¤2595 | 25/29（86%） | 6/29（21%） | −¤113 |
| 2000 | 29 | ¤2093（¤2119） | ¤2536 | 22/29（76%） | 3/29（10%） | −¤119 |
| 2010 | 30 | ¤2153（¤2144） | ¤2679 | 24/30（80%） | 8/30（27%） | −¤135 |
| 2020 | 30 | ¤2453（¤2436） | ¤3092 | 27/30（90%） | 23/30（77%） | −¤435 |

汇总 145 队：球员-only 107 队（74%）超软帽、40 队（28%）超硬帽；**加真实教练组后（主帅中位 ¤151、助教中位 ¤56，合计 +¤207；主帅 ¤41–187、助教 ¤32–75）**：135 队（93%）超软帽、84 队（58%）超硬帽。**帽是时代平坦的、薪资是时代递增的**（`playerPrice` 时代系数 + 均薪表上涨）：1990 只有 1/3 球队超帽，2020 已有 9/10 超帽、3/4 超硬帽——现代赛季里硬帽基本是常态，不是例外。

**(B) ¤ 薪资分布与 $ 映射（n=1,734 张卡）：**

- ¤ 薪资：最低 ¤67、p25 ¤107、**中位 ¤140**、p75 ¤197、p90 ¤350、p99 ¤610、最高 ¤728（OVR 91）。≤¤90（迷你合同区间）262 张（15%）；≥¤400 共 147 张（8%）。
- **$ / ¤ 没有单一汇率**（基准公式 ¤ = 55 + 115×mult，$ = 均薪 × mult；+55 截距让汇率随档位漂移）：

| 档位 | mult | 基准 ¤ | 2025 $（均薪 $12.5M） | $ / ¤ | 1996 $（均薪 $2.08M） | $ / ¤ |
| --- | --- | --- | --- | --- | --- | --- |
| 饮水机 | 0.35× | ¤95 | $4.38M | $46,053 | $0.73M | $7,663 |
| 替补 | 0.55× | ¤118 | $6.88M | $58,263 | $1.14M | $9,695 |
| 先发 | 0.95× | ¤164 | $11.88M | $72,409 | $1.98M | $12,049 |
| 球星 | 1.55× | ¤233 | $19.38M | $83,155 | $3.22M | $13,837 |
| 全明星 | 2.35× | ¤325 | $29.38M | $90,385 | $4.89M | $15,040 |
| 超巨 | 3.25× | ¤429 | $40.63M | $94,697 | $6.76M | $15,758 |
| mult 钳制 | 4.8× | ¤607 | $60.00M | $98,847 | $9.98M | $16,448 |

- **特例的 ¤ 尺寸（2025 锚；外部 NBA 数字：2025-26 赛季，联盟 2025-06-30 公布——帽 $154,647,000、NTMLE $14,104,000、TMLE $5,685,000、Room $8,781,000、BAE $5,134,000；Hoops Rumors）**：NTMLE ¤185、TMLE ¤107、Room ¤136、BAE ¤102。**MLE ¤185 ≈ 新秀 #1 的 ¤190**——一个中产特例值一个状元秀的薪水；BAE ¤102 ≈ 饮水机档。
- **同一笔 $ 在旧时代换不到 ¤**：按 1996 均薪 $2.08M，NTMLE $14.1M 是 6.78× 均薪，超出 mult 钳制 4.8×——**1996 锚下 MLE 无法映射**；TMLE ¤369、Room ¤540、BAE ¤339（同一笔钱在 1996 是超巨价）。美元迁移若按季均薪定标，特例尺寸必须每季重算，不能是一个固定 ¤ 数。
- **特例能买什么**（2025 锚，1,734 张卡池）：MLE ¤185 能买 72% 的卡（OVR 中位 54、最高 83）；BAE ¤102 能买 23%（OVR 中位 48、最高 75）。MLE 买的是先发级轮换，不是底薪。
- **特例用得上的频率**：145 队里 staff 调整后 135 队超软帽（需要特例的队），其中 MLE ¤185 在硬帽内装得下的只有 **10 队（7%）**，BAE ¤102 装得下 **27 队（20%）**；今天的 ¤90 迷你合同装得下 28 队（21%）。**绑住特例的不是特例尺寸，是硬帽**——2020 年 3/4 的队已经在硬帽之上，特例对他们毫无意义；Tier 2 若只加额度不加硬帽口子，大部分超帽球队还是签不了人。

**(C) 爆炸半径（grep 清单，脚本内实跑；热路径用真实函数验证，145/145 payrollSummary 不变量断言通过）：**

| 模式 | 命中 | 文件数 | 关键文件 |
| --- | --- | --- | --- |
| `SEASON_SALARY_CAP` | 30 | 6 | seasonMarket.js、seasonDraft.js、tradeComparison.js、app.js、seasonHubView.js、seasonMarketView.js |
| `SEASON_APRON` | 22 | 3 | seasonMarket.js、tradeProposals.js、seasonMarketView.js |
| `CPU_APRON_SLACK` | 2 | 1 | seasonMarket.js |
| `playerSalary(` | 72 | 9 | + tradeBuilder.js、tradeListing.js、tradeProposals.js、tradeBoardView.js |
| `teamPayroll(` | 21 | 5 | 含 `franchiseBusiness.js` 的**同名 $M 版**（§2.4） |
| `payrollSummary(` | 14 | 4 | app.js、seasonMarket.js、seasonHubView.js、seasonMarketView.js |
| `staffSalary(` | 18 | 2 | seasonMarket.js、seasonMarketView.js |
| `formatSalary(` | 26 | 5 | app.js、seasonMarket.js、seasonHubView.js、seasonMarketView.js、tradeBoardView.js |
| `playerPrice(` | 47 | 11 | 含 careerEconomy.js、develop.js、draft.js、familyDuel.js、marketCards.js；12-04 新增 negotiation.js、analyticsSpecialist.js、endorsement.js |
| `salaryEst` / `salaryMult` | 7 / 15 | 3 / 2 | intangibles.js、franchiseBusiness.js、endorsement.js |
| `.salary` 字段 | 36 | 17 | 含 develop.js、leagueDraft.js、finance.js、timeTravel |
| `contract.salary` | 6 | 3 | develop.js、leagueDraft.js、leagueManagementView.js |
| `¤` 字面量 | 148 | 43 | 全仓 ¤ 显示（金币钱包也在内，不全是薪资） |

## 5. 给 Q1 / Q2 / Q4 定数的直接结论

- **特例尺寸（Q2）不用猜**：2025 锚下 NTMLE ¤185、BAE ¤102 是 `salaryEst` 锚的直接换算，不是拍脑袋；但同一笔 $ 在 1996 锚下是 ¤339–¤540 甚至不可映射——尺寸必须先定锚定年份（Q1），否则 Tier 2 的数字在旧赛季里是错的。
- **先修硬帽口子，再谈特例大小**：MLE 只帮到 7% 的超帽球队、BAE 帮到 20%，因为 58% 的队（staff 调整后）已经在硬帽之上；Tier 2 若不给特例留硬帽口子（例如用特例签约可超硬帽、或特例本身不计入硬帽），它在现代赛季里几乎是个摆设——这是 Q3 必须先答的题。
- **$ / ¤ 没有单一汇率**：同一赛季内 $46K–$99K/¤（档位漂移 2.1 倍），跨时代再差 6 倍——Tier 1 的 $ 读数必须逐卡用 `salaryEst`（已有字段），不能乘一个全局汇率；Tier 3 的迁移必须逐季定标。
- **Tier 1 几乎是免费的**：`salaryEst` 已在每张卡上、`marketMeta` 已在印 $，只差把 $ 读数摆上工资帽界面；Tier 2 是一处接线（签人检查）+ 一个账本字段；Tier 3 才是大改（§4 C：30+22 处帽常量引用、72 处 `playerSalary`、47 处 `playerPrice`、148 处 ¤ 字面量，另加存档迁移与重名清理）。

## 6. Owner 待定 Q1–Q8

- **Q1** 货币单位与锚：$ 只做读数（Tier 1，¤ 仍是结算货币），还是 $ 做主货币（Tier 3）？$ 读数锚哪一年——固定 2025（$12.5M 均薪），还是按赛季均薪逐季换算？
- **Q2** 特例尺寸：NTMLE ¤185 / BAE ¤102（2025 锚换算），还是按赛季均薪逐季重算（1996 锚下 BAE 是 ¤339，MLE 不可映射）？TMLE ¤107 / Room ¤136 要不要一并做？
- **Q3** 特例资格与硬帽口子：只限超软帽球队（NBA 式），还是所有球队都能用？用特例签约是否允许超硬帽（NBA 的 NTMLE 会把第一土豪线变成硬帽——反向规则），还是特例签约仍受 2300 硬帽封顶（那它只帮到 7–20% 的队）？
- **Q4** BAE 节奏：隔年可用（NBA 规则，需账本记上季是否用过），还是每年可用？用掉一半额度后剩余额度能否留到下季？
- **Q5** 迷你合同：超帽球队的 ¤90 以下规则保留，还是改成 $ 老将底薪档（按年限分档）？¤90 在 2025 锚下 ≈ $3.8M，已高于 NBA 老将底薪。
- **Q6** 迁移范围（Tier 3）：只迁赛季模式（工资帽/交易/选秀/新秀合同/续约），还是连教练个人钱包（`finance.js` ¤）与 GM 生涯 $M 档（`franchiseBusiness.js`）一并改？两个 `teamPayroll` 重名是否先清理？
- **Q7** 存档兼容（Tier 3）：旧存档 `p.salary` / `p.contract.salary` 原地按锚换算，还是版本门控（`SEASON_VERSION` 升版，旧存档留 ¤、新存档用 $）？
- **Q8** 新秀合同与续约（Tier 3）：新秀 scale 改 $ 档（NBA 式按帽占比），还是保留 ¤190→¤45 的形状只换单位？续约公式的 `playerPrice` 底数改 $ 后，`develop.js` 的涨幅 mult 是否重调？

## 7. 未测项（诚实记下）

- 真实玩家队（选秀建队 + 自由市场操作后）的工资总额：(A) 用的是 CPU 式前 12 人历史阵容，没量用户队；用户队常带新秀合同（#1 ¤190 起）与迷你合同，分布可能不同。
- 每支队的真实教练组：staff 用的是全库中位 +¤207，不是 `createSeason` 给每队随机抽的教练——单队 staff 可在 ¤73–¤262 之间浮动，超帽率的 ±1 队量级误差来自这里。
- 特例签人的真实收益：(B) 量的是“¤185 能买到什么 OVR”，不是“签下来赢了几场”——后者要等 Tier 2 的特例存在后才能量。
- 交易配平改 $ 后的接受率：`packageWorks` 的 1.25×+40 在 $ 下的等价条款没定，接受率无从量起。
- 存档迁移成本：没实际迁移过一个旧存档，Q7 的工作量是估算，不是实测。

## 8. 验证

- 新脚本 `node --check` 通过；两次运行逐字一致（校验和 3520963069，2026-12-04 独立重跑复现；2026-12-03 原记 1871025473，见 §4 注记；单次运行约 3 秒；真实选秀/薪资函数，未用复制品——阵容池显式传入，`PLAYERS` 在 Node 下为空，见脚本头注）。
- 零生产代码改动，未跑全套（同 B115⑧④②⑦③⑤① S0 前例）。
- 测量中抓到两个真问题并已如实写进设计：① 帽时代平坦、薪资时代递增——2020 年 77% 的队球员-only 已超硬帽，特例不给硬帽口子就几乎用不上（A）；② `franchiseBusiness.js` 有第二个同名 `teamPayroll`（$M 单位），与赛季模式的 ¤ 版重名（§2.4）。
- 本机无 eslint，lint 待 CI。浏览器实测（工资帽界面 $ 读数、特例签人流程）仍排 Mac。

---

## Owner rulings（待裁决）

（本节留空，等 owner 定 Q1–Q8 后填写。产品范围裁决格式见 B115② `soul-breakthrough-design.md` 文末。）
