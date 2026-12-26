// The offseason recap alert's words: what happened over the break (growth highlights, retirements, the board goal, reputation,
// the draft prophecy, a poaching offer, the coach's own retirement, the lifetime XP). Pure. app.js (completeOffseason) keeps everything
// that is not text: finishing the offseason, queueing the next time-travel event, paying the lifetime XP, the alert itself.
//
// Moved out of app.js unchanged (B61): the strings are byte-for-byte what it inlined; `lang` stands in for the L() / getLang() it read.
//
// B434 corrupt-input guards: a section renders only when every value it prints is the real
// type (string / finite number / boolean / own-key tier); anything else drops the section
// (its existing empty shape) instead of coercing a fabricated name, verdict, or number into
// the alert. Valid input renders byte-identically.
import { teamNameL } from "../i18n.js";
import { LEGACY_TIERS } from "../career/legacy.js";

const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const field = (obj, key) => {
  try {
    return isRecord(obj) ? obj[key] : undefined;
  } catch {
    return undefined;
  }
};
const realString = (v) => (typeof v === "string" ? v : null);
const finite = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * @param { completed: object, resolvedGoal?: object, nextGoal?: object, settledReputation?: object, prophecy?: object,
 *   poachOffer?: object, coachRetirement?: object, lifetimeXp?: {gained:number, levelAfter:number}|null, enteredYear: number, lang: string } input
 */
export function offseasonRecap(input) {
  const completed = field(input, "completed");
  const resolvedGoal = field(input, "resolvedGoal");
  const nextGoal = field(input, "nextGoal");
  const settledReputation = field(input, "settledReputation");
  const prophecy = field(input, "prophecy");
  const poachOffer = field(input, "poachOffer");
  const coachRetirement = field(input, "coachRetirement");
  const lifetimeXp = field(input, "lifetimeXp");
  const enteredYear = finite(field(input, "enteredYear"));
  const lang = field(input, "lang");
  const L = (zh, en) => (lang === "en" ? en : zh);
  const rawLog = field(field(completed, "result"), "log");
  const log = (Array.isArray(rawLog) ? rawLog.slice(0, 1000) : []).filter(isRecord);
  const highlights = log
    .filter((entry) => {
      if (realString(field(entry, "name")) === null) return false;
      if (finite(field(entry, "before")) === null || finite(field(entry, "after")) === null) return false;
      const delta = finite(field(entry, "delta"));
      const salaryAfter = finite(field(entry, "salaryAfter")) ?? 0;
      const salaryBefore = finite(field(entry, "salaryBefore")) ?? 0;
      return (delta !== null && delta > 0) || salaryAfter > salaryBefore + 10;
    })
    .slice(0, 8);
  const retirements = log
    .filter((entry) => field(entry, "retired") === true && realString(field(entry, "name")) !== null)
    .map((entry) => L(`${field(entry, "name")} 退役`, `${field(entry, "name")} retired`));
  const summary = highlights.length
    ? highlights
        .map((entry) => `${field(entry, "name")} OVR ${field(entry, "before")}→${field(entry, "after")}`)
        .join("\n")
    : L("本队本轮成长与续约变化较小。", "Little growth or contract change for your team this round.");
  const retiredSummary = retirements.length
    ? L(`\n\n本队退役：\n${retirements.join("\n")}`, `\n\nRetired:\n${retirements.join("\n")}`)
    : "";
  // B1 of docs/CAREER_LIFE_ROADMAP.md: surface the board goal result the same way every
  // other offseason outcome already gets surfaced here -- a plain recap alert, not a new
  // UI surface, since root.story.promises (the old home for this) was never rendered
  // anywhere either.
  const goal = field(resolvedGoal, "goal");
  const goalLabelZh = realString(field(goal, "label"));
  const goalAchieved = field(resolvedGoal, "achieved");
  const goalTrustDelta = finite(field(resolvedGoal, "trustDelta"));
  const goalLabel = goalLabelZh === null ? "" : L(goalLabelZh, realString(field(goal, "labelEn")) || goalLabelZh);
  const goalSummary = goalLabelZh !== null && typeof goalAchieved === "boolean" && goalTrustDelta !== null
    ? L(
        `\n\n赛季目标【${goalLabel}】：${goalAchieved ? "达成 ✅" : "未达成 ❌"}（信任度 ${goalTrustDelta > 0 ? "+" : ""}${goalTrustDelta}）`,
        `\n\nSeason goal [${goalLabel}]: ${goalAchieved ? "met ✅" : "missed ❌"} (trust ${goalTrustDelta > 0 ? "+" : ""}${goalTrustDelta})`,
      )
    : "";
  const nextGoalLabelZh = realString(field(nextGoal, "label"));
  const nextGoalLabel = nextGoalLabelZh === null ? "" : L(nextGoalLabelZh, realString(field(nextGoal, "labelEn")) || nextGoalLabelZh);
  const nextGoalSummary = nextGoalLabelZh !== null ? L(`\n\n新赛季目标：${nextGoalLabel}`, `\n\nNext season's goal: ${nextGoalLabel}`) : "";
  // B6: reputation now moves with results, and a well-regarded coach can be poached. Both are
  // surfaced in this same recap; the offer also says where to find it and when it lapses.
  const repFrom = finite(field(settledReputation, "from"));
  const repTo = finite(field(settledReputation, "to"));
  const repSummary = repFrom !== null && repTo !== null
    ? `\n\n${L("教练声望", "Coaching reputation")}：${repFrom} → ${repTo}`
    : "";
  // D: the draft prophecy settles off his real third season; say how it went.
  const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
  const prophecyHit = field(prophecy, "hit");
  const prophecyName = realString(field(prophecy, "name"));
  const prophecyBest = finite(field(prophecy, "best"));
  const prophecyTrust = finite(field(prophecy, "trust"));
  const prophecyReputation = finite(field(prophecy, "reputation"));
  const prophecySummary = typeof prophecyHit === "boolean" && prophecyName !== null && prophecyBest !== null && prophecyTrust !== null
      && (!prophecyHit || prophecyReputation !== null)
    ? `\n\n🔮 ${prophecyHit
      ? L(`预言成真：${prophecyName} 前三季巅峰 OVR ${prophecyBest}（信任 ${sign(prophecyTrust)}、声望 ${sign(prophecyReputation)}）`, `Called it: ${prophecyName} peaked at OVR ${prophecyBest} in his first three seasons (trust ${sign(prophecyTrust)}, reputation ${sign(prophecyReputation)})`)
      : L(`预言落空：${prophecyName} 前三季巅峰只有 OVR ${prophecyBest}（信任 ${sign(prophecyTrust)}）`, `Missed: ${prophecyName} only peaked at OVR ${prophecyBest} in his first three seasons (trust ${sign(prophecyTrust)})`)}`
    : "";
  const poachTeamName = realString(field(poachOffer, "teamName"));
  const poachTeam = poachTeamName ? teamNameL(poachTeamName, lang) : "";
  const poachSummary = poachTeamName
    ? `\n\n📨 ${L(`${poachTeam} 想挖你！请到「穿越生涯」页查看并决定——本赛季第一场比赛开打后，邀请自动作废。`, `${poachTeam} wants to hire you away! Open the Time-travel career page to decide — the offer lapses once this season's first game is played.`)}`
    : "";
  // B7: at the retirement age the coach hangs up the whistle for you; say so, and where the verdict is.
  const coachAge = finite(field(coachRetirement, "age"));
  const coachTierId = realString(field(coachRetirement, "tier"));
  const coachTier = coachTierId !== null && Object.hasOwn(LEGACY_TIERS, coachTierId) ? LEGACY_TIERS[coachTierId] : null;
  const coachRetireSummary = coachAge !== null && coachTier && realString(coachTier.label) !== null && realString(coachTier.labelEn) !== null
    ? `\n\n🏁 ${L(`你今年 ${coachAge} 岁，到了退休年龄，依规挂靴。生涯评级：${coachTier.label}。请到「穿越生涯」页查看完整总评。`, `You're ${coachAge}: the retirement age. Your coaching career ends here — verdict: ${coachTier.labelEn}. Open the Time-travel career page for the full summary.`)}`
    : "";
  const xpGained = finite(field(lifetimeXp, "gained"));
  const xpLevel = finite(field(lifetimeXp, "levelAfter"));
  const lifetimeNote = xpGained !== null && xpGained > 0 && xpLevel !== null
    ? `\n\n🎖️ ${L(`完成一世生涯，账号经验 +${xpGained}（Lv.${xpLevel}）`, `Completed a lifetime — Account XP +${xpGained} (Lv.${xpLevel})`)}`
    : "";
  const yearText = enteredYear === null ? "" : `${enteredYear}`;
  return L(
    `已进入 ${yearText} 赛季。\n\n休赛期亮点：\n${summary}${retiredSummary}${goalSummary}${nextGoalSummary}${repSummary}${prophecySummary}${poachSummary}${coachRetireSummary}${lifetimeNote}`,
    `Entered the ${yearText} season.\n\nOffseason notes:\n${summary}${retiredSummary}${goalSummary}${nextGoalSummary}${repSummary}${prophecySummary}${poachSummary}${coachRetireSummary}${lifetimeNote}`,
  );
}
