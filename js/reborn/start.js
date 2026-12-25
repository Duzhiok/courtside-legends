// B160 C5b: asking for a start. The coach opens a review only for a hero already in the rotation (one tier below a start: a bench man jumping two
// tiers is not a review, it is a favour) who has been seen and is not playing under his tier; everything else is a refusal that says what to do.
// Opening one costs nothing but the cooldown that follows it; the review itself is review.js. No trust, no rating, no promise of a role.
import { JUDGED_NEEDED, POOR_MARGIN } from "./ask.js";
import { REVIEW_COOLDOWN_GAMES, REVIEW_GAMES, REVIEW_GOALS_NEEDED, SECURITY_CAP, START_TRIAL_GAMES } from "./review.js";
import { ROLE_LABEL } from "./trust.js";
import { tryoutType } from "./tryoutRules.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

/** The coach's answer to "let me compete for a start" given the facts of askFacts: { verdict: review | refuse | wait | top, reason }. */
export function assessStart(f) {
  if (f.role === "starter") return { verdict: "top", reason: "starter" };
  if (f.reviewLeft > 0) return { verdict: "wait", reason: "review" };
  if (f.chanceLeft > 0) return { verdict: "wait", reason: "chance" };
  if (f.reviewCooldown > 0) return { verdict: "wait", reason: "review-cooldown" };
  if (f.role !== "rotation") return { verdict: "refuse", reason: "not-rotation" };
  if (f.judged < JUDGED_NEEDED) return { verdict: "refuse", reason: "no-evidence" };
  if (f.meanGs < f.expected - POOR_MARGIN) return { verdict: "refuse", reason: "poor" };
  return { verdict: "review", reason: "open" };
}

/** Open the review (only when the answer is a review). Returns { reborn, result }; the input run is untouched. */
export function applyStart(reborn, { year, card, facts }) {
  const result = assessStart(facts);
  if (result.verdict !== "review") return { reborn, result };
  const next = structuredClone(reborn);
  next.player.review = { status: "active", type: tryoutType(card), startLog: (reborn.player.seasonLog || []).length, trust0: reborn.player.coachTrust, year };
  return { reborn: next, result };
}

/** The coach's words for it; every number is one the rule really uses. */
export function describeStart({ reason }, f, lang = "zh", { talk = false, bare = false } = {}) {
  const lead = bare ? "" : talk ? L("如果你现在去争首发：", "If you asked for a start now: ", lang) : L("教练的答复：", "The coach's answer: ", lang);
  const tier = Object.hasOwn(ROLE_LABEL, f.role) ? ROLE_LABEL[f.role] : ROLE_LABEL.bench; // B362: prototype keys are not tiers
  const say = {
    open: L(`好。接下来 ${REVIEW_GAMES} 场他会盯着你，四项要求里要达成 ${REVIEW_GOALS_NEEDED} 项（下面是具体项目）。通过：再 ${START_TRIAL_GAMES} 场按首发上，信任仍按你真实的档位评价，不送信任、不加属性。没通过：维持现状，${REVIEW_COOLDOWN_GAMES} 场后才能再来。`,
      `All right. He will watch your next ${REVIEW_GAMES} games, and ${REVIEW_GOALS_NEEDED} of the four goals must be met (they are listed below). Pass: ${START_TRIAL_GAMES} more games as a starter, trust still judged at your real tier, no trust and no rating handed out. Fail: nothing changes, and you can ask again after ${REVIEW_COOLDOWN_GAMES} games.`, lang),
    "not-rotation": L(`你现在是「${tier.zh}」。先用"申请更多出场时间"争取进入正式轮换，坐稳了再来争首发：一步跳两档不是考核，是人情。`,
      `You are at "${tier.en}". Win a place in the rotation first (ask for more minutes), then come for the start: jumping two tiers is not a review, it is a favour.`, lang),
    "no-evidence": L(`最近 ${JUDGED_NEEDED + 2} 场里能评价你的只有 ${f.judged} 场（要 ${JUDGED_NEEDED} 场）。他想争首发的人先有东西给他看。`,
      `Only ${f.judged} of your last ${JUDGED_NEEDED + 2} games gave him something to judge (${JUDGED_NEEDED} needed). Whoever wants a start gives him something to look at first.`, lang),
    poor: L(`最近 ${f.judged} 场平均表现 ${f.meanGs}，比轮换的预期 ${f.expected} 低了不少。先把轮换的位置坐稳。`,
      `Your last ${f.judged} games averaged ${f.meanGs}, well under the ${f.expected} a rotation player is expected to give. Make the rotation spot yours first.`, lang),
    review: L(`一场考核正在进行（还剩 ${f.reviewLeft} 场），先把它打完。`, `A review is already running (${f.reviewLeft} game${f.reviewLeft === 1 ? "" : "s"} left). Finish it first.`, lang),
    "review-cooldown": L(`上一次考核刚结束，再打 ${f.reviewCooldown} 场之后才能再来。`, `The last review has just closed; ask again after ${f.reviewCooldown} more game${f.reviewCooldown === 1 ? "" : "s"}.`, lang),
    chance: L(`已经有一个机会在路上（还有 ${f.chanceLeft} 场提升一档），先打好它，再谈首发。`, `A chance is already on its way (${f.chanceLeft} more game${f.chanceLeft === 1 ? "" : "s"} one tier up). Use it first.`, lang),
    starter: L("你已经是首发了。", "You already start.", lang),
  };
  return `${lead}${say[reason] || ""}`;
}

/** The turnover cap for his type, per 28 minutes (the card quotes it). */
export const securityCap = (type) => SECURITY_CAP[type] ?? SECURITY_CAP.default;
