// B160 C5b: the start review on the Reborn home: the four goals with where he stands, the whole way through and after it closed. Every row says
// the number the rule really compares, so he can see why a goal was or was not met. Nothing here is a promise.
import { esc } from "../../core/html.js";
import { GOALS_NEEDED } from "../../reborn/tryoutRules.js";
import { REVIEW_COOLDOWN_GAMES, REVIEW_GAMES, REVIEW_GOALS_NEEDED, START_TRIAL_GAMES, reviewCooldown, reviewProgress } from "../../reborn/review.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const TYPE_NAME = { scorer: ["得分型", "Scorer"], playmaker: ["组织型", "Playmaker"], defender: ["防守型", "Defender"], big: ["内线型", "Big"] };

/** One row per goal: the mark, and the comparison the rule makes. `done`: the review has closed (so "not yet" is a miss). */
function rowText(goal, type, lang, done) {
  const mark = goal.met ? "✓" : done ? "✗" : "·";
  const name = TYPE_NAME[type] || TYPE_NAME.scorer;
  const body = { // one function per goal: only the one asked for is built (the others read fields this goal does not have)
    perf: () => L(`每 28 分钟综合表现 ${goal.value}（要 ${goal.need} 以上）`, `Overall line per 28 minutes: ${goal.value} (${goal.need}+ needed)`, lang),
    type: () => L(`${name[0]}标准：${goal.sub.filter((s) => s.met).length}/${goal.sub.length} 项（要 ${GOALS_NEEDED} 项）：${goal.sub.map((s) => `${s.met ? "✓" : "✗"} ${s.zh}`).join("；")}`,
      `${name[1]} standard: ${goal.sub.filter((s) => s.met).length}/${goal.sub.length} (${GOALS_NEEDED} needed): ${goal.sub.map((s) => `${s.met ? "✓" : "✗"} ${s.en}`).join("; ")}`, lang),
    security: () => L(`每 28 分钟失误 ${goal.value}（不超过 ${goal.need}）`, `Turnovers per 28 minutes: ${goal.value} (${goal.need} or fewer)`, lang),
    trust: () => L(`${done ? "结束时信任" : "信任"} ${goal.value}（开始时是 ${goal.need}，不要往下掉）`, `Trust ${goal.value}${done ? " at the close" : ""} (it was ${goal.need} when this began; do not let it fall)`, lang),
  }[goal.id]();
  return `<li data-goal="${esc(goal.id)}" data-met="${goal.met ? "1" : "0"}"><b>${mark}</b> ${esc(body)}</li>`;
}

const list = (goals, type, lang, done) => `<ul>${goals.map((g) => rowText(g, type, lang, done)).join("")}</ul>`;

/** What the review that closed with a game says in the report (null: nothing closed). */
export function reviewOutcomeText(outcome, lang) {
  if (!outcome) return null;
  const met = outcome.result.goals.filter((g) => g.met).length;
  if (outcome.status === "passed") {
    return L(`首发考核通过（${met}/4 项）：接下来 ${START_TRIAL_GAMES} 场你首发，信任仍按你真实的档位评价。`, `Start review passed (${met}/4 goals): you start the next ${START_TRIAL_GAMES} games, with trust still judged at your real tier.`, lang);
  }
  if (outcome.status === "failed") {
    return L(`首发考核没通过（${met}/4 项，要 ${REVIEW_GOALS_NEEDED} 项）：维持原来的轮换位置，${REVIEW_COOLDOWN_GAMES} 场后可以再来。`, `Start review not passed (${met}/4 goals, ${REVIEW_GOALS_NEEDED} needed): you stay where you are, and can ask again after ${REVIEW_COOLDOWN_GAMES} games.`, lang);
  }
  return L(`首发考核没能做出结论：${REVIEW_GAMES} 场里能评价你的太少。没有奖励也没有惩罚，${REVIEW_COOLDOWN_GAMES} 场后可以再来。`, `The start review could not decide: too few of its ${REVIEW_GAMES} games gave him something to judge. No reward and no penalty; ask again after ${REVIEW_COOLDOWN_GAMES} games.`, lang);
}

/** The review card body: the running review's progress, or the last result while its cooldown lasts; "" when there is nothing to show. */
export function reviewHtml({ reborn, lang = "zh" } = {}) {
  const live = reviewProgress(reborn);
  if (live) {
    const head = L(`首发考核：第 ${live.played}/${REVIEW_GAMES} 场`, `Start review: game ${live.played} of ${REVIEW_GAMES}`, lang);
    const body = live.judged
      ? `${list(live.goals, live.type, lang, false)}<small>${esc(L(`目前达成 ${live.goals.filter((g) => g.met).length}/4 项，打满 ${REVIEW_GAMES} 场后要 ${REVIEW_GOALS_NEEDED} 项。✓ 是现在达标，不是最终结果。`, `${live.goals.filter((g) => g.met).length} of 4 met so far; ${REVIEW_GOALS_NEEDED} are needed after ${REVIEW_GAMES} games. A ✓ is met right now, not final.`, lang))}</small>`
      : `<small>${esc(L("教练还没有看到可以评价的比赛。", "The coach has not seen a game he can judge yet.", lang))}</small>`;
    return `<div data-testid="review"><h4>${esc(head)}</h4>${body}</div>`;
  }
  const rv = reborn?.player?.review;
  if (rv?.result && rv.status !== "active" && reviewCooldown(reborn) > 0) {
    const text = reviewOutcomeText({ status: rv.status, result: rv.result }, lang);
    return `<div data-testid="review-result"><h4>${esc(L("上一次首发考核", "The last start review", lang))}</h4><p>${esc(text)}</p>${list(rv.result.goals, rv.type, lang, true)}</div>`;
  }
  return "";
}
