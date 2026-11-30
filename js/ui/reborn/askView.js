// B160 C5a: "Talk to the coach" on the Reborn home. Two buttons (talk is free and says what the answer would be; ask is the real request and
// costs a cooldown whatever the answer) and the coach's words. The answer is its own block rather than part of the rotation panel, so a
// re-render never folds it away. Nothing here promises a role.
import { esc } from "../../core/html.js";
import { ASK_BOOST_GAMES, ASK_COOLDOWN_GAMES, assessAsk, askBoostLeft, describeAsk } from "../../reborn/ask.js";
import { START_TRIAL_GAMES } from "../../reborn/review.js";
import { assessStart, describeStart } from "../../reborn/start.js";
import { reviewHtml } from "./reviewView.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

/** `last` = this session's answer { kind: "talk" | "ask", result, facts } or null; the stored last ask is shown while it still matters. */
export function askHtml({ reborn, facts, last = null, lang = "zh" } = {}) {
  if (!reborn || !facts) return "";
  const can = assessAsk(facts);
  const blocked = can.verdict === "wait" || can.verdict === "top";
  const start = assessStart(facts);
  const startBlocked = start.verdict === "wait" || start.verdict === "top";
  const stored = reborn.player.ask;
  const left = askBoostLeft(reborn);
  const parts = [];
  if (last) {
    const words = last.kind === "start" ? describeStart(last.result, last.facts, lang) : describeAsk(last.result, last.facts, lang, { talk: last.kind === "talk" });
    parts.push(`<p data-testid="ask-answer">${esc(words)}</p>`);
  } else if (stored?.facts && (facts.cooldownLeft > 0 || left > 0)) {
    parts.push(`<p data-testid="ask-answer">${esc(describeAsk(stored, stored.facts, lang))}</p>`);
  }
  if (left > 0) {
    const trial = !!stored?.trial;
    parts.push(`<p data-testid="ask-chance"><b>${esc(trial ? L(`首发试用：还有 ${left} 场你首发`, `Starter trial: ${left} game${left === 1 ? "" : "s"} as a starter to come`, lang) : L(`还有 ${left} 场提升一档的机会`, `${left} game${left === 1 ? "" : "s"} one tier up still to come`, lang))}</b> <small>${esc(trial
      ? L(`（考核通过换来的 ${START_TRIAL_GAMES} 场；信任仍按你真实的档位评价，打得好才会真的留下）`, `(the ${START_TRIAL_GAMES} games a passed review earns; trust is still judged at your real tier, so only good games keep it)`, lang)
      : L(`（你申请来的；信任仍按你真实的档位评价，打得好才会真的升档）`, `(you asked for it; trust is still judged at your real tier, so only a good game moves you for good)`, lang))}</small></p>`);
  }
  parts.push(reviewHtml({ reborn, lang }));
  const note = blocked && can.reason !== "starter"
    ? `<small data-testid="ask-blocked">${esc(describeAsk(can, facts, lang, { bare: true }))}</small>`
    : `<small>${esc(L(`申请之后要等 ${ASK_COOLDOWN_GAMES} 场才能再问，不管答复如何；申请成功只给 ${ASK_BOOST_GAMES} 场机会，不保证升档。`, `An ask can be repeated after ${ASK_COOLDOWN_GAMES} games whatever the answer; a yes is ${ASK_BOOST_GAMES} games of chance and promises no promotion.`, lang))}</small>`;
  return `<section class="reborn-ask" data-testid="ask"><h3>${esc(L("与教练沟通", "Talk to the coach", lang))}</h3>`
    + `<div class="reborn-ask-buttons"><button type="button" class="btn" data-ask="talk">${esc(L("听听教练怎么说", "Hear what the coach thinks", lang))}</button>`
    + `<button type="button" class="btn primary" data-ask="minutes"${blocked ? " disabled" : ""}>${esc(L("申请更多出场时间", "Ask for more minutes", lang))}</button>`
    + `<button type="button" class="btn primary" data-ask="start"${startBlocked ? " disabled" : ""}>${esc(L("争取首发位置", "Compete for a start", lang))}</button></div>`
    + `${parts.join("")}<p>${note}</p></section>`;
}
