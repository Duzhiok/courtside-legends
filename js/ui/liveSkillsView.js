// Task E: the live game's signature-move row (inside the tactical takeover panel). Pure HTML from `createLiveSkills().status()`, no engine call:
// every button is one of three states - ready / pending (waiting for our possession) / spent (the game's budget is gone) - and says so in words.
import { esc } from "../core/html.js";
import { SKILL_PACKS } from "../data/skills.js";
import { skillNameL } from "../i18n.js";
import { SIGNATURE_BUDGET } from "../reborn/signature.js";

const T = (zh, en, lang) => (lang === "en" ? en : zh);

/** One line a result tells in the feed: what happened to the move he was asked to run. */
export function resultLine(result, lang = "zh") {
  const name = skillNameL(SKILL_PACKS[result.id]?.name || result.id, lang);
  if (result.cancelled) {
    const why = { subbed_out: T("他被换下了场", "he went to the bench", lang), period_ended: T("本节结束", "the period ended", lang), game_over: T("比赛结束", "the game ended", lang), cancelled: T("已取消", "cancelled", lang) }[result.reason] || "";
    return T(`「${name}」没有发动：${why}，不扣次数`, `"${name}" did not run: ${why}, no use spent`, lang);
  }
  if (result.fired) return T(`发动「${name}」（${result.auto ? "自动代点" : "你的指令"}）`, `Ran "${name}" (${result.auto ? "autopilot" : "your call"})`, lang);
  return T(`「${name}」没轮上：球先传走/先失误，不扣次数`, `"${name}" never got off: the ball moved on or a turnover came first, no use spent`, lang);
}

/** The panel's inner HTML for the current status; "" when nobody on the floor owns a signature move (the whole row stays hidden). */
export function liveSkillsHtml(status, lang = "zh") {
  if (!status?.owners?.length && !status?.pending) return "";
  const left = Math.max(0, status.left);
  const buttons = status.owners.flatMap((o) => o.moves.map((id) => {
    const isPending = status.pending?.playerId === o.playerId && status.pending.id === id;
    const state = isPending ? "pending" : left <= 0 ? "spent" : status.pending ? "wait" : "ready";
    const label = T({ pending: "等待我方进攻", spent: "本场已用完", wait: "已有一个在等待", ready: "发动" }[state], { pending: "waiting for our ball", spent: "none left", wait: "one is already waiting", ready: "run it" }[state], lang);
    const name = skillNameL(SKILL_PACKS[id]?.name || id, lang);
    const who = lang === "en" ? o.nameEn : o.name;
    return `<button type="button" class="btn small live-skill" data-live-skill-player="${esc(o.playerId)}" data-live-skill-id="${esc(id)}" data-state="${state}" aria-pressed="${isPending}" ${state === "ready" ? "" : "disabled"}>${esc(who)} · ${esc(name)}<span class="tiny"> — ${esc(label)}</span></button>`;
  }));
  const budget = T(`本场还剩 ${left}/${SIGNATURE_BUDGET} 次`, `${left}/${SIGNATURE_BUDGET} uses left this game`, lang);
  return `${buttons.join("")}<span class="tiny live-skill-budget" data-live-skill-budget="${left}">${budget}</span>`;
}
