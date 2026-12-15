# 任务清单（持续更新 —— 每次有进展都在这里打卡，不用去 WORKNOTE 里翻）

来源：用户一次性甩来的 16 条反馈（#1–#16）+ 后续"把天马行空的玩法都塞进自定义"的追加要求。

规则：
- 每一个 **feature 方向**算一个独立 task，有自己的 ID、状态、一句话说明。
- bug 类反馈（有明确根因、已经修复验证过的）不在这张表里长期占位，完结后归档到下方「已完成」区，细节永远在 `docs/WORKNOTE.md` 对应的 R 编号里，不重复抄一遍。
- 状态只有四种：`📋 排队中` / `🔜 进行中` / `✅ 完成` / `🏗️ 待排期`（规模太大，需要先出设计再动工）。
- 每次任务有实质进展（开始/完成/卡住），就更新这张表 + 在文件底部「进展日志」补一行，不允许只在对话里说说就算数。

## 进行中 / 排队中（按当前优先级从上到下）

| ID | Task | 状态 | 一句话说明 |
|---|---|---|---|
| T18 | **Courtside Legends 2.0**（快速开打 / 穿越三职业 / 我的传奇） | 🔜 M0 计划基石完成，文档已按 Scope/Dependencies/Tasks/Acceptance/Tests/Rollback/DoD 重组，M1（P0A）结构已完成、**首屏验收曾不成立，已修复并通过（B37/R149：1280×800、1440×900、390×844 三视口 CTA 在首屏内）**，M2a（一键开打 + 新手引导）已完成（R144），下一 M2b（绝杀挑战，开工前需实现契约 + 模拟测试定义） | 唯一执行计划：`docs/implementation/ROADMAP.md`（M1–M8 + 闸门，P0A/P0B/P0C/P0D/P1/P2+ 命名对齐）；产品方向 `docs/Courtside_Legends_2.0_Master_Spec.md`；事实底稿 `docs/implementation/BASELINE_AUDIT.md`；架构决策 `docs/implementation/DECISIONS.md`（ADR + G1-G11 + D1-D7）。设计论证详细记录见 `docs/implementation/2.0-plan.md`（已标注为被前三份取代，保留不删）。T12 的 C7/C8、T13、T14 余项按 ROADMAP 第 9 节并入对应里程碑，暂停独立推进 |
| T3 | 金币晋级赛刷新池调优 | ✅ 完成（R54） | 缺口加权刷新池 + 2/3 可负担保底 + 不满 8 人免费刷新 + 适配徽标 + 技能已拥有降权绑定 |
| T4 | 穿越生涯交易市场 | ✅ 完成（R55） | 挂牌询价 + 重建队选秀权倾向 + 三方交易 + 人员上限逐队校验 | 挂牌询价、外部主动报价、选秀权优先级/倾向、多方交易、球队人员上限 |
| T5 | 选秀多选 + 交易选秀权 | ✅ 完成（R56） | 签位列表驱动多签连续选 + 自然签上下换签 + 选秀板多签显示 | 手握多个选秀权应该能连续选多人；选秀权本身可以上下交易 |
| T6 | 真联机对战（服务端 + 账号 + 同步） | ✅ P0–P3 完成（R60、R62–R64），生涯联机经济 MVP 完成（R65） | 设计文档见 docs/ONLINE_DESIGN.md：服务端权威 + 精简帧/差量同步，房号 1v1、观战、匹配池、账号与排位、共享市场与联机阵容对决均可玩；完整生涯存档同步（单机生涯上云）仍待做 |
| T7 | 完整英文双语版 | ✅ 完成（R59） | v1（R50）+ v2（R53）+ 收尾（R59）：技能描述 92 条、生涯报告交易/聘任叙事、分享卡动态交易/合同叙事全部双语；旧存档无 descriptionEn 时回退中文 |
| T9 | 晋级赛首轮赛制与原始需求对齐（一负淘汰 vs 两败出局） | ✅ 完成（R58） | 用户 2026-10-24 拍板：保持两败出局 + 复活赛，原始「输了就淘汰」设想作废；只对齐文档，未改代码 |
| T10 | 穿越生涯 2.0 · 阶段 A：地基（教练档案 / 事件池 v2 / 日历精力） | ✅ 完成（R95–R97） | 总计划见 `docs/CAREER_LIFE_ROADMAP.md`；后续 T11–T15 都依赖它 |
| T11 | 穿越生涯 2.0 · 阶段 B：多段执教（赛季目标 / 解雇升级 / 动态续约 / 多段 stints / 再就业 / 挖角 / 退休） | ✅ 阶段 B 完成（B1-B7；B7=R113 退休与传奇结算） | 用户 2026-10-29 拍板扩大范围，取消五年封顶 |
| T12 | 穿越生涯 2.0 · 阶段 C：每场有收获（XP 成长 / 领悟 / 高光热度 / 教练天赋 / 本场目标 / 特殊比赛 / 季后赛调整） | 🔜 进行中（C1 赛后结算卡 R115/R116、C2 球员经验成长 R117、C3 技能领悟 R118、C4 高光热度 R119、C5 教练 XP 与天赋点 R122 完成；C6 进行中：C6a 本场目标 + 亲自指挥加成 → C6b 本场焦点） | 用户反馈常规赛+季后赛没可玩性，具体方案由 Code 决定（见路线图 2.2） |
| T13 | 穿越生涯 2.0 · 阶段 D：球探与选秀情报（真实潜力 / 情报板 / 高中球探 / 试训 / 允诺 / 劝说） | 📋 排队中 | 潜力改用名册里的真实未来生涯；没有高中/大学数据，不编造 |
| T14 | 穿越生涯 2.0 · 阶段 E：场外人生（发布会 / 财务 / 休闲 / 赌博 / 感情家庭） | 🔜 进行中（E3 完成——R102，用户指定插队；其余 E1/E2/E4-E6 仍排队） | 养成系；赌博只做文字事件且可关闭（应用商店分级风险） |
| T15 | 穿越生涯 2.0 · 阶段 F：长线终局（儿子打 NBA / 入股 / 名人堂） | 🏗️ 待排期 | 前五个阶段稳定后再排 |
| T16 | 轻量版教练出身故事（本土草根 / 海外经历 / NBA 球员转型 / 名校助教） | ✅ 完成（本轮） | 用户指定插队在 E3 之后、B4 之前；不属于 A-F 阶段结构，单独立项；不新增真实海外球员数据库，只影响初始声望/面试 offer/叙事 |
| T17 | 🟢 **Luna 可接手**：统一 bump `index.html` 的 `app.js?v=` 缓存版本号 | ✅ 完成（2026-12-15，Lychee：`20261111t1` → `20261215a1`） | 近几次改 `app.js` 的提交都没 bump，浏览器会吃旧缓存；发布侧，Luna 定时机和版本号；Code 不碰这一行。`tests/appCacheVersion.test.js` 钉住版本 token 形状（日期+字母+序号），防这一行被改回无版本/乱格式 |

## 已完成（细节见 WORKNOTE 对应 R 编号，这里只留一行索引）

| ID | Task | 完成于 | WORKNOTE |
|---|---|---|---|
| T1 | 主页三分类重组（我的球员/职业经理/自定义 tabs） | 本轮 | R40 |
| T2 | 父子/兄弟局 + 时空对决 并入「自定义」 | 本轮 | R41 |
| T4 | 穿越生涯交易市场：多对多 + 含选秀权 + 配平推荐 | 本轮 | R43（范围说明：覆盖已请求的多对多/选秀权进出/配平推荐/新秀估值。「挂牌询价」和「3+队多方交易」还没做，留待后续需要再补） |
| T8 | 金币晋级赛总决赛系列赛（三局两胜 + 每场后进市场） | 本轮 | R44 |
| #3 | 成色 / 本命 机制说明 | 本轮对话内直接回答 | — |
| #7-2 | 双人对抗选秀顺序改真蛇形 | 另一会话 | R38 |
| #9 | 24 位 HOF 控卫 G→SG 误判 + Vince Carter 老鹰两季 PF 误判 | 另一会话 | 见 `1f44d22` 提交信息 |
| #16 | Ben Simmons 身高改为 208cm | 另一会话 | 见 `1f44d22` 提交信息 |
| #12 | 上场时间设置被过期轮换快照覆盖 | 本轮 | R39 |
| #10 | 结算页死路（只能回主页）防御性兜底 | 本轮 | R39 |
| #14 | 拒绝报价后刷新诈尸 | 本轮 | R39 |
| #15 | 存储相关静默崩溃（多处 localStorage 零容错） | 本轮 | R39 |

## 进展日志（append-only，最新的在最下面）

- 创建本清单，把 T1–T7 排好队，开始执行 T1（主页三分类重组）。
- T1 完成：3 个 tab（我的球员/职业经理/自定义）+ category→mode 映射数据模块 `js/ui/homeTabs.js` + 5 条回归测试 + 真实浏览器验证（1280px 和 390px，点击切换 tab、点击模式卡实际跳转、无横向溢出、无 console 报错）。607/607 测试、lint、diff-check 全绿。下一个：T2（父子/兄弟局 + 时空对决并入自定义）。
- T2 完成：时空对决早在 T1 就已经并入「自定义」tab，本轮补上父子局/兄弟局。新建 `js/modes/familyDuel.js`——复用 `FAMILY_GROUPS` 家族数据（原本只用来触发同队化学反应彩蛋），父子局用 `parents`/`children` 字段拆成「老爹军团」vs「儿子军团」两个候选池（25 位父亲、29 位儿子，零重叠），兄弟局把每个家族的 children 按全局轮转下标分边（不是按家族内下标重置，否则大家族的“多出来的那个人”永远倒向同一边，之前就因为这个把两队踩成 43 vs 18 的畸形比例；改成全局计数器后变成 31 vs 30，15 对两人家族全部正确拆开对立）。两边都是玩家自己花金币从各自候选池里买人（复用 `careerEconomy.js` 的三档定价思路，不是整套 c.kind 状态机——那套 39+ 处判断全部假设两队共享同一个候选池，父子局/兄弟局恰恰相反），选够 5 人就能点「开打」直接 `openSetup()`，跟 quick/sandbox 模式一样的最简入口，不碰 32 队淘汰赛 bracket。真实浏览器全流程验证：进入→自动补满→开打→进比赛，父子局挖出 Rick Brunson/Jaren Jackson Sr/Ed Manning/Tito Horford 这些真实老爹，兄弟局正确把 Jason/Jarron Collins 双胞胎分到两边；过程中抓到一个真实 bug（候选不够凑数时的兜底填充把 `{p,price}` 元组和裸球员对象的形状搞混，导致商店里混进 `undefined`，一点「父子局」就炸）并修复，连带补了一条专门复现这个坑的回归测试（先验证它能让旧代码炸给我看，再确认新代码修好）。14 条新测试、全量 621/621、lint、diff-check 全绿，桌面 1280px + 手机 390px 都走了一遍，无横向溢出、无 console 报错。下一个：T3（金币晋级赛刷新池调优）。
- T4 启动（跳优先级插队，因为用户直接点名指出交易 UI 只能 1 换 1、没有选秀权、没有配平推荐，还要求自由市场左侧裁人列表补上「熟悉感/未来潜力/妖人/高薪低能」）。核心发现：`js/engine/seasonMarket.js` 的 `executeTrade()` 其实早就支持 N-for-M 多球员交易（`giveIds`/`wantIds` 是数组，连注释都写着「1-for-1 or N-for-M」）——UI 层从来没暴露过一个以上的复选框，真正的缺口是选秀权：CPU 队从来没有自己的可交易选秀权池。新增 `teamDraftAssets(st, teamId)`（放在 seasonMarket.js 里避免与新建的 `tradeBuilder.js` 形成循环 import），用户自己的池复用现有 `st.draftAssets`（和 `tradeProposals.js` 共用字段不分裂），CPU 队懒加载到 `team.draftAssets`。`executeTrade` 扩展接受 `givePickIds`/`wantPickIds`，选秀权价值通过已有的 `estimateDraftPickValue` 计入 OVR 对比。试验过程中抓到一个真 bug：初版 `executeTrade` 无论这笔交易是否涉及选秀权都会调用 `teamDraftAssets()`，而它会懒加载种入两个起始选秀权——导致每次交易都偶然注入两个选秀权到 `st.draftAssets`，把旧的 `acceptTradeProposal` 回归测试抓出来了（期望 1 个却变成 3 个）；改成只在真正涉及选秀权时才调用后修复。另新建 `js/engine/tradeBuilder.js` 的 `recommendTradePackage()`：给定想要的对方球员，按「单件货值最近匹配→锚点+潜力新秀的两件套装→加送自己一个选秀权」三档回退找匹配方案，故意简单、非穷举搜索，跟 `draftPickValue.js` 自己的设计风格一致。前端 `js/app.js` 把「交易（1 换 1）」重写成「交易（多对多 · 可含选秀权）」：我方/对方球员+选秀权都是复选框，实时显示薪资/身价对比汇总，「推荐方案」按钮自动勾选。另在自由市场左侧裁人列表接上 `systemFitNote()`（熟悉感/体系适配）、`historicalUpsideHint()`（未来潜力，右侧自由市场签约列表早就在用了，左侧裁人列表之前没接）、`valueBadge(p,{owned:true})`（妖人/高薪低能，这个门控本来就是为「已拥有才显示」设计的，只是这个屏幕之前没接上）。写了 14 条 `tests/tradeBuilder.test.js`，过程中发现 `executeTrade` 的薪资匹配检查 `salIn<=salOut*1.25+40 || salOut<=salIn*1.25+40` 对任何非负薪资都是恒真（数学上没有一对值能让两个方向同时失败）——这是预存行为，不是本轮引入的回归，没动它，只是把测试改成对真实行为的断言（真正能拦交易的是价值检查，不是薪资检查）。做了反向 mutation 验证（注掉选秀权搬运代码块，测试立刻报错）。真实浏览器全流程验证（账号用 15 张便宜球员卡搭进工资帽开局，因为几个真正的超级巨星单独就会把 ¤2000 软帽冲爆）：左右两边正确渲染球员+选秀权复选框、点勾选后实时汇总更新、点「推荐方案」自动勾选并给出理由文案、提交交易后有明确反馈、左侧裁人列表真实渲染出「与多数体系都合拍」和「潜力峰值 OVR...」，32/32 检查点全部通过（桌面+手机），无横向溢出、无 console 报错。636/636 测试、lint、diff-check 全绿。未完成：「挂牌询价」（把我的球员挂出去收集外部报价，而不是我指定目标去谈）和「3+ 队多方交易」，留待后续。下一个：T3（金币晋级赛刷新池调优）或继续补 T5 的选秀权多选部分。
- 原始需求审计完成（见 WORKNOTE R43）：用户当初的 17 条要求逐条对代码核查，15 条已达成、1 条未达成（总决赛七场四胜 + 场间买卖 → 立项 T8）、1 条赛制差异待拍板（首轮一负淘汰 vs 现状两败出局 → 立项 T9）。README 新增「原始需求对照」一节。
- T8 完成：金币晋级赛总决赛改三局两胜系列赛（用户拍板，取代原始七场四胜），每场后进市场买卖调整；c.series 骨架正式启用。629/629 测试全绿，细节见 WORKNOTE R44。下一个：T3（金币晋级赛刷新池调优）。
- R45：试玩总决赛时抓到市场可买同人异赛季卡的 bug（违反一人一卡），已修 buildAffordableShop 按人去重 + 2 条回归测试，631/631 全绿。
- R46：用户已把 feature 分支合并进 main（PR #1），并指示以后直接 push main；合并完整性与 631/631 测试已在 main 上复验。
- R47：抽卡经济再平衡——新手礼包 4→2 券、每日任务新增「金币挑战赛赢 1 场」+1 券（用户建议），635/635 全绿。
- R48：播报按球队颜色重设计——颜色=进攻方、得分带双色比分牌，644/644 全绿。
- R49：搜人一键清空 ×（时空对决/心愿单/卡库）+ 已选名单一键整组移除，648/648 全绿。
- 2026-10-29 · R94：用户提出穿越生涯 2.0 四条大需求（扩大范围 / 球探选秀情报 / 每场有收获 / 场外人生）。出总路线图 `docs/CAREER_LIFE_ROADMAP.md`（6 个阶段、约 30 步，每步一个提交），登记 T10–T15。尚未写代码，下一步 A1（教练档案 + 存档迁移）。
- 2026-10-29 · R95：A1 完成。`js/career/balance.js`（数值集中配置）+ `js/career/coachProfile.js`（教练档案纯函数：创建/默认值/夹位/升级/天赋点）+ `saveRoot.js` 扩充校验（`root.coach` 字段对待方式对齐 `root.liveGame`：存在时严格校验、缺失时容许，因为所有现存旧存档都没这个字段）。`createRootState()` 从此默认带 `coach`，旧存档通过 `ensureCoachProfile()` 在调用点懒补默认值。新增 20 条测试，mutation check 验证过。没有接入任何游戏代码，纯地基。957/957，lint 0 错误。下一步：A2/A3。
- 2026-10-29 · R96：A2 完成。新 `js/career/eventPool.js`：事件触发条件匹配（任期年/信任/压力/心情/声望/flags）、冷却（非重复事件永远打一次，重复事件按 `cooldownYears` 解冻）、确定性按 `order` 排序选人、选做的权重随机 helper（暂无谁调），全是纯函数。`js/story/eventEngine.js` 内部换用这套机制，原 6 个事件原样保留在该文件里，只是 `startOffset` 改成 `conditions.minTenureYear`（`minTenureYear = startOffset + 1`），导出 API 一字未改。原 5 条 `storyEventEngine.test.js` 零改动全过，证明选人结果与旧版 `.find()` 完全一致。新增 17 条 `eventPool.test.js`，两个 mutation 都被抓住。974/974，lint 0 错误。下一步：A3（日历精力模型）。
- 2026-10-29 · R97：A3 完成。新 `js/career/calendar.js`：每 4 场用户比赛 = 1 周，满周发 3 点精力（重置而非累加，许多未用完的精力下周会被换掉），休赛期一次性发 10 点。「日程预设」接口定为 `{id, apply(coach)}` 形状，现在只有空实现 `NULL_SCHEDULE_PRESET`，等阶段 E 填内容。精力直接读写（`grantEnergy`/`spendEnergy`/`canAffordEnergy`）归入 `coachProfile.js`（和 A1 的升级/天赋点函数同一文件，都是改教练对象本身的字段），`calendar.js` 只管时机。验证了 82 场赛季恰好产生 20 次周边界（验收标准）。新增 13+5 条测试，两个 mutation 被抓住。全量 992/992，lint 0 错误。**阶段 A 全部完成**，下一步阶段 B 或提前做 C。
- 2026-10-29 · R98：B1（赛季目标）完成。新 `js/career/seasonGoals.js`：`teamRosterStrength()` 取球队 top-8 OVR 均值，`rosterTier()` 按该均值在联盟全部球队里求三分位桥位（rebuild/middle/contender，和开局面试的三分 archetype 同一套数学，但每季实时重算不是只算一次），`buildSeasonGoal()` 按桥位取模板生成目标（rebuild=胜率≥.35，middle=进季后赛，contender=进总决赛），`goalAchieved()` 判定完成度，全是纯函数。`careerContract.js` 新增 `advanceSeasonGoal(root)`：在季后转场那一刻先用刚写进 `seasonHistory` 的摘要结算上一个待定目标（达成 +6/未达成 -8 信任度，数值进了 `balance.js`），再用新赛季的实时阵容派下下一个目标。这样一次时机选对了：解决了目标条件会影响当下信任度，进而影响 A2 事件池的触发条件，所以在 `queueNextTimeTravelEvent()` 里把 `advanceSeasonGoal` 放在 `queueNextStoryEvent` 之前。`timeTravelCareer.js` 的 `acceptInterviewOffer()` 第一年目标改用同一套 `buildSeasonGoal()`，不再直接用 offer 模板的静态 `firstYearGoal` 文字，避免两者漂移。**发现一个被忽略的事实**：`root.story.promises` 这个字段从来没在任何地方被渲染过，纯纯是写进存档校验通过就没人管了，所以没做独立目标面板，而是把目标结算/新目标接在现有的季后转场 alert 里，跟成长/退役亮点同一套制式。导入存档新增 `story.seasonGoal` 按 A1 的 `root.coach` 规则校验（存在严格校，缺失容许，旧存档继续加载）。新增 20 条测试（3 个 mutation 都被抓住），全量 1012/1012，lint 0 错误。诚实缺口：目标结算 alert 没做浏览器 E2E（`completeOffseason()` 是闭包，没独立导出），只有底层纯函数和语法校验。下一步：B2（解雇判定升级）。
- 2026-10-29 · R99：B2（解雇判定升级）完成。`careerPerformance(root)` 新增 `consecutiveMissedGoals`（过滤 `eventLog` 里
  `season-goal-result` 类型，取最后两条是否都 `achieved: false`，和既有 `consecutiveBadSeasons` 一样是纯派生值，
  不另开计数器）。`evaluateCareerEmployment()` 的解雇分支拆成 `resolveFiringReason(root, performance)`，按优先级
  检查三条触发：信任度跌破 `FIRING_TRUST_FLOOR`（15，数值进了 `balance.js`）最优先，其次连续两季目标落空，
  最后才是原有的连续两季胜率 < 40%（没有目标历史的老存档的兜底）。三种触发对应不同 `employment.reason`
  （`trust-collapsed`/`missed-goals`/`two-bad-seasons`）和不同 `ending.label` 文案，方便玩家分清自己到底是怎么
  丢的工作。旧测试一行代码没改全过。新增 6 条测试（3 个 mutation 都被抓住），全量 1018/1018，lint 0 错误。
  下一步：B3（续约 offer 动态化，按冠军数/目标达成率/声望生成 1–3 个方案）。
- 2026-10-29 · R100：球员卡「名号」分级体系（传奇/超级球星/全明星/球星/当家球星，一卡一名号，优先级见
  `js/data/playerLegacy.js` 顶部注释）完成并提交。这是接手一段此前写好测试但没人提交的半成品——本轮核实
  规则对用户举的每个例子都成立，补了视觉升级（渐变徽章+精选赛季卡的球队配色扫光动画）和一处接线缺口
  （选秀/预算开包界面之前完全没显示名号）。全量 1030/1030，lint 0 错误。
- 2026-10-29 · R101：B3 续约 offer 动态化完成。续约菜单从固定两选一改为按 `careerPerformance()`
  的战绩真实计算：2+ 冠军额外解锁「王朝续约」（5年/高权限/完全人事权，叠加在原有两个方案之上，不取代）；
  0 冠军 + 全生涯目标命中率 ≤34% + 声望 <40 才会被压缩成唯一的「试用续约」（1年/低权限/无特权）；中间
  的绝大多数生涯（包括老存档没有目标历史的情况）看到的还是原来的重建/争冠两选一，行为完全不变。顺带修了
  一个安全缺口：`acceptCareerContract` 之前按全局 OFFER_TEMPLATES 查 id，现在改成只认 `employment.offers`
  里真正发给这次生涯的方案，防止理论上接受一个没被 offer 过的合同。全量 1038/1038，新增 8 条测试，
  mutation check 通过，lint 0 错误。下一步：B4（执教段落 stints，取消五年硬上限）。
- 2026-10-29 · R102：用户指定插队：B4 之前先做 E3（个人财务）+ 轻量教练出身。本轮完成 E3。新
  `js/career/finance.js`：`currentCoachSalary(root)` 优先读 B3 续约历程中已接受的 offer 薪资，未续约前用一个扁平
  的 `COACH_BASE_SALARY`（开局面试只谈权限/信任/压力，从没谈过工资数字）。`settleCoachFinances(root)` 是一个赛季
  结算：发薪资 + 结算本季所有待结算投资（赢输都真实且与时间线偏离度无关）+ 发放住房每季心情奖金，接在
  `queueNextTimeTravelEvent()` 里紧跃在 `advanceSeasonGoal` 后面（同一个转场时机，两者互不睡涉：财务不摸
  信任度，目标不摸现金）。投资设计成单季下注（下一次结算就清空，不跨季复利），分成两个环节故意分开：
  `investmentForecast()`——投资前的预测提示，准确度随 `timelineDivergence` 衰减；`rollInvestmentReturn()`
  ——真实结算收益，永远与偏离度无关（时间线改变再多，市场本身不会因此转变，只有你预测它的能力会受影响）。
  滔诚缩范围：买房只给回循环心情加成，没另开一个没人读的“家庭满意度”字段（和 A1 `coachProfile.js` 留空字段等阶段
  用同一个理由），这块留给未来关系向增量。在 `coachProfile.js` 补了 `housing`/`pendingInvestments` 两个字段
  到 `createCoachProfile`/`clampCoachProfile`两处（后者之前对未知字段是直接丢弃重建，漏改就会静静丢数据）。
  `index.html` 新增常驻「💰 个人财务」卡片（不像 `time-travel-resources` 那样被锁在一次性开局决定里）。
  **过程中抓到一个真 bug**：`app.js` 的 `currentRootState()` 重建快照时根本没把 `coach` 列入 `createRootState()`
  的 overrides，每次调用都会静静重置成全新默认 profile（cash 回归 0）——这是单测根本抓不到的纯 UI 集成问题，
  是用浏览器 QA 跳购房/投资打开车门才找到。修法跟 `liveGame` 的现有回退模式一致：让它捳
  `state.longCareerRoot?.coach`，不要改动十多处 `state.story = ...` 赋值点。新增 20 条 `tests/finance.test.js`
  （3 个 mutation 都被抓住）+ `scripts/qa/career-finance.mjs`（32/32，框住了这个 bug）。全量 1058/1058，
  lint 0 错误。下一步：轻量教练出身（可选本土草根/海外经历/NBA 球员转型/名校助教，主要影响初始声望/
  面试 offer 质量和叙事），然后再回到 B4（执教段落 stints）。
- [2026-11-03] T18 Courtside Legends 2.0 立项：M0 计划基石完成（评审 + 可行性 + 里程碑计划 `docs/implementation/2.0-plan.md`，spec 换成格式完整版，探针 `scripts/research/clutch-choice-probe.mjs` 证实玩家选的出手人不被兑现：选中 5% vs 不选 5%）。下一步 M1。
- [2026-11-03] T18 M1（P0A）完成：目录 13 项 + homeTabs 派生 + Play Now 一键直进 + Continue root v3 为准 + token 收敛（WORKNOTE R137）。下一步 M2a（一键开打 + 新手引导）；M2b 及之后需用户试玩批准后开工。
