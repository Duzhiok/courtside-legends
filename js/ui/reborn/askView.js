// B160 C5a: "Talk to the coach" on the Reborn home. Two buttons (talk is free and says what the answer would be; ask is the real request and
// costs a cooldown whatever the answer) and the coach's words. The answer is its own block rather than part of the rotation panel, so a
// re-render never folds it away. Nothing here promises a role.
import { esc } from "../../core/html.js";
import { ASK_BOOST_GAMES, ASK_COOLDOWN_GAMES, assessAsk, describeAsk } from "../../reborn/ask.js";
import { START_TRIAL_GAMES } from "../../reborn/review.js";
import { assessStart, describeStart } from "../../reborn/start.js";
import { reviewHtml } from "./reviewView.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

// B412: corrupt-input guards. Facts are rebuilt as a typed copy before assess/describe read them
// (string cooldown/judged/meanGs fabricated verdicts and numbers before), the stored boost only
// counts as a real positive integer (askBoostLeft coerced "2"/true/Infinity), trial only as real
// true, and a corrupt last/stored answer drops instead of throwing in describe or printing empty.
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const ASK_REASONS = new Set(["excellent", "unstable", "trained", "rival", "poor", "low-trust", "no-evidence", "cooldown", "review", "chance", "tryout-used", "starter"]);
const START_REASONS = new Set(["open", "not-rotation", "no-evidence", "poor", "review", "review-cooldown", "chance", "starter"]);

/** Typed facts copy, or null when facts is not a record or a field read throws. */
function safeFacts(f) {
  if (!isRecord(f)) return null;
  try {
    const nonNeg = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
    const finiteOr = (v, fallback) => (Number.isFinite(v) ? v : fallback);
    return {
      trust: finiteOr(f.trust, 0),
      role: typeof f.role === "string" ? f.role : "bench",
      expected: finiteOr(f.expected, 0),
      judged: nonNeg(f.judged),
      meanGs: finiteOr(f.meanGs, null),
      trainedWeeks: nonNeg(f.trainedWeeks),
      rivalName: typeof f.rivalName === "string" ? f.rivalName : null,
      rivalGap: finiteOr(f.rivalGap, null),
      cooldownLeft: nonNeg(f.cooldownLeft),
      chanceLeft: nonNeg(f.chanceLeft),
      reviewLeft: nonNeg(f.reviewLeft),
      reviewCooldown: nonNeg(f.reviewCooldown),
      tryoutUsed: f.tryoutUsed === true,
    };
  } catch { return null; }
}

/** A renderable coach answer { kind, result, facts }, or null. */
function safeAnswer(last) {
  if (!isRecord(last)) return null;
  try {
    const { kind, result } = last;
    const reasons = kind === "start" ? START_REASONS : (kind === "talk" || kind === "ask") ? ASK_REASONS : null;
    if (!reasons || !isRecord(result) || !reasons.has(result.reason)) return null;
    const facts = safeFacts(last.facts);
    return facts ? { kind, result: { reason: result.reason }, facts } : null;
  } catch { return null; }
}

/** `last` = this session's answer { kind: "talk" | "ask", result, facts } or null; the stored last ask is shown while it still matters. */
export function askHtml(arg = {}) {
  if (!isRecord(arg)) return "";
  let reborn; let last; let lang;
  try { ({ reborn, last, lang = "zh" } = arg); } catch { return ""; }
  const facts = safeFacts(isRecord(arg) ? (() => { try { return arg.facts; } catch { return null; } })() : null);
  if (!isRecord(reborn) || !facts) return "";
  let player;
  try { player = reborn.player; } catch { return ""; }
  if (!isRecord(player)) return "";
  const can = assessAsk(facts);
  const blocked = can.verdict === "wait" || can.verdict === "top";
  const start = assessStart(facts);
  const startBlocked = start.verdict === "wait" || start.verdict === "top";
  let stored = null;
  try { stored = isRecord(player.ask) ? player.ask : null; } catch { stored = null; }
  let boostLeft = 0; let trial = false;
  try {
    boostLeft = stored && Number.isInteger(stored.boostLeft) && stored.boostLeft > 0 ? stored.boostLeft : 0;
    trial = !!stored && stored.trial === true;
  } catch { boostLeft = 0; trial = false; }
  const left = boostLeft;
  const parts = [];
  const answer = safeAnswer(last);
  if (answer) {
    const words = answer.kind === "start" ? describeStart(answer.result, answer.facts, lang) : describeAsk(answer.result, answer.facts, lang, { talk: answer.kind === "talk" });
    parts.push(`<p data-testid="ask-answer">${esc(words)}</p>`);
  } else if (stored && (facts.cooldownLeft > 0 || left > 0)) {
    const storedAnswer = safeAnswer({ kind: "ask", result: stored, facts: (() => { try { return stored.facts; } catch { return null; } })() });
    if (storedAnswer) parts.push(`<p data-testid="ask-answer">${esc(describeAsk(storedAnswer.result, storedAnswer.facts, lang))}</p>`);
  }
  if (left > 0) {
    parts.push(`<p data-testid="ask-chance"><b>${esc(trial ? L(`首发试用：还有 ${left} 场你首发`, `Starter trial: ${left} game${left === 1 ? "" : "s"} as a starter to come`, lang) : L(`还有 ${left} 场提升一档的机会`, `${left} game${left === 1 ? "" : "s"} one tier up still to come`, lang))}</b> <small>${esc(trial
      ? L(`（考核通过换来的 ${START_TRIAL_GAMES} 场；信任仍按你真实的档位评价，打得好才会真的留下）`, `(the ${START_TRIAL_GAMES} games a passed review earns; trust is still judged at your real tier, so only good games keep it)`, lang)
      : L(`（你申请来的；信任仍按你真实的档位评价，打得好才会真的升档）`, `(you asked for it; trust is still judged at your real tier, so only a good game moves you for good)`, lang))}</small></p>`);
  }
  try { parts.push(reviewHtml({ reborn, lang })); } catch { /* corrupt review state drops its card only */ }
  const note = blocked && can.reason !== "starter"
    ? `<small data-testid="ask-blocked">${esc(describeAsk(can, facts, lang, { bare: true }))}</small>`
    : `<small>${esc(L(`申请之后要等 ${ASK_COOLDOWN_GAMES} 场才能再问，不管答复如何；申请成功只给 ${ASK_BOOST_GAMES} 场机会，不保证升档。`, `An ask can be repeated after ${ASK_COOLDOWN_GAMES} games whatever the answer; a yes is ${ASK_BOOST_GAMES} games of chance and promises no promotion.`, lang))}</small>`;
  return `<section class="reborn-ask" data-testid="ask"><h3>${esc(L("与教练沟通", "Talk to the coach", lang))}</h3>`
    + `<div class="reborn-ask-buttons"><button type="button" class="btn" data-ask="talk">${esc(L("听听教练怎么说", "Hear what the coach thinks", lang))}</button>`
    + `<button type="button" class="btn primary" data-ask="minutes"${blocked ? " disabled" : ""}>${esc(L("申请更多出场时间", "Ask for more minutes", lang))}</button>`
    + `<button type="button" class="btn primary" data-ask="start"${startBlocked ? " disabled" : ""}>${esc(L("争取首发位置", "Compete for a start", lang))}</button></div>`
    + `${parts.join("")}<p>${note}</p></section>`;
}
