// #9 contract negotiation, first playable slice (?exp=negotiate): the "negotiate your contract" card of the
// offseason (shown with the contract, before the next season starts, beside the offers card). The rules live
// in js/reborn/negotiation.js; this file only draws them and turns clicks into calls. Talk is free and always
// visible — each row says what the team would say if asked now, with the facts behind it — and asking spends
// one of the two rounds a team gets. A struck deal is a starting trust, never a promised role.
import { esc } from "../../core/html.js";
import { clubCode } from "../../reborn/clubLabel.js";
import {
  NEGOTIATION_CUT_LINE, assessNegotiation, applyNegotiation, describeNegotiation,
  negotiationBlocker, negotiationFacts, struckNegotiation,
} from "../../reborn/negotiation.js";
import { interestLabel } from "../../reborn/teamchange.js";
import { declinedOfferTeams, offerCandidates } from "../../reborn/teamOffers.js";
import { ROLE_LABEL, tierFloor } from "../../reborn/trust.js";
import { CHANCE, factLine } from "./tradeView.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
/** The asks, in the order the picker shows them: start at rotation, start as a starter, cut protection. */
export const NEGOTIATION_ASKS = [
  { kind: "role", tier: "rotation" },
  { kind: "role", tier: "starter" },
  { kind: "security" },
];
const askKey = (ask) => (ask?.kind === "role" ? `role:${ask.tier}` : "security");
const parseAsk = (key) => (key === "security" ? { kind: "security" } : key?.startsWith("role:") ? { kind: "role", tier: key.slice(5) } : null);
// B362: own-key lookup -- a corrupt/prototype tier reads as the rotation
// fallback the struck/take lines already use, never "undefined".
const tierLabel = (tier) => (Object.hasOwn(ROLE_LABEL, tier) ? ROLE_LABEL[tier] : ROLE_LABEL.rotation);
const askLabel = (ask, lang) => (ask.kind === "role"
  ? L(`起步${tierLabel(ask.tier).zh}（信任 ${tierFloor(ask.tier)}）`, `Start at ${tierLabel(ask.tier).en} (trust ${tierFloor(ask.tier)})`, lang)
  : L(`要求保障：下赛季信任不到 ${NEGOTIATION_CUT_LINE} 不被裁`, `Ask for security: cut only below trust ${NEGOTIATION_CUT_LINE} next season`, lang));

/** The struck deal, in one line: what was signed, and what it does not promise. */
function struckLine(neg, year, lang) {
  const to = clubCode(neg.to, year + 1);
  if (neg.ask?.kind === "security") {
    return L(`你和 ${to} 谈成了：下赛季信任不到 ${NEGOTIATION_CUT_LINE} 不会被裁——但这只保你不被裁，不保你上场。`, `You struck a deal with ${to}: next season you will not be cut above trust ${NEGOTIATION_CUT_LINE} — but that only saves you from the cut, not from the bench.`, lang);
  }
  const tier = tierLabel(neg.grantedTier);
  return L(`你和 ${to} 谈成了：下赛季从「${tier.zh}」（信任 ${neg.negotiatedTrust}）起步——这是机会，不是升职，打得不好还是会掉下来。`, `You struck a deal with ${to}: next season you start at "${tier.en}" (trust ${neg.negotiatedTrust}) — a chance, not a promotion: play badly and you still fall.`, lang);
}

/** One team to negotiate with: what they would say about the picked ask, and the buttons to ask or take. */
function teamRow({ reborn, year, rows, card, teamId, ask, last, lang }) {
  const f = negotiationFacts(reborn, { players: rows, year, card, to: teamId, ask });
  const result = assessNegotiation(f);
  const name = clubCode(teamId, f.staying ? year : year + 1);
  const chance = f.p != null ? L(CHANCE[interestLabel(f.p)][0], CHANCE[interestLabel(f.p)][1], lang) : "";
  const factsLine = f.facts ? `<br><small>${esc(factLine("fit", { facts: f.facts, heroSkill: f.heroSkill, type: f.type }, lang))}</small>` : "";
  const talk = `<br><small>${esc(describeNegotiation(result, f, lang, { talk: true }))}</small>`;
  const answer = last?.to === teamId
    ? `<br><p data-testid="negotiation-answer">${esc(describeNegotiation(last.result, last.facts, lang))}</p>`
    : "";
  const canAsk = result.verdict === "grant";
  const canTake = !!f.grantedTier; // an interim grant stands until it is taken, even when the rounds are spent
  const buttons = `${canAsk ? `<br><button type="button" class="btn primary" data-neg-ask-now="${esc(teamId)}">${esc(L(`向 ${name} 提这个要求`, `Ask ${name} for this`, lang))}</button>` : ""}`
    + `${canTake ? ` <button type="button" class="btn" data-neg-take="${esc(teamId)}">${esc(L(`就按「${tierLabel(f.grantedTier).zh}」签下来`, `Take the "${tierLabel(f.grantedTier).en}" deal`, lang))}</button>` : ""}`;
  return `<div class="reborn-negotiation-row"><b>${esc(name)}</b>${chance ? ` · ${esc(chance)}` : ""}${factsLine}${talk}${answer}${buttons}</div>`;
}

/** The card. `ui` is the view's own state, { ask, last }: what he is asking about and this session's last answer (not saved). */
export function negotiationHtml({ reborn, year, rows, card, ui, offersOn, lang }) {
  const head = `<section class="reborn-ask reborn-negotiation" data-testid="negotiation"><h3>${esc(L("谈判合同", "Negotiate your contract", lang))}</h3>`;
  const neg = reborn.player.negotiation;
  if (negotiationBlocker(reborn, { year }) === "used") {
    if (struckNegotiation(reborn, { year })) {
      return `${head}<p data-testid="negotiation-result">${esc(struckLine(neg, year, lang))}</p></section>`;
    }
    const last = reborn.player.tradeRequest;
    const offer = reborn.player.teamOffer;
    if (offer?.year === Number(year)) {
      return `${head}<p data-testid="negotiation-result">${esc(L(`${clubCode(offer.to, year + 1)} 向你报价，你接受了。这个休赛期已经动过了，不能再谈判。`, `${clubCode(offer.to, year + 1)} offered, and you accepted. You already made your move this offseason, so there is nothing left to negotiate.`, lang))}</p></section>`;
    }
    if (last) {
      return `${head}<p data-testid="negotiation-result">${esc(L(`你已向 ${clubCode(last.to, year + 1)} 提出交易申请，这个休赛期不能再谈判。`, `You already asked ${clubCode(last.to, year + 1)} for a trade, so you cannot negotiate this offseason.`, lang))}</p></section>`;
    }
    return `${head}<p data-testid="negotiation-result">${esc(L("这个休赛期你已经动过了，不能再谈判。", "You already made your move this offseason, so there is nothing left to negotiate.", lang))}</p></section>`;
  }
  const ask = parseAsk(ui.ask) || NEGOTIATION_ASKS[0];
  const picker = `<div class="reborn-ask-buttons">${NEGOTIATION_ASKS.map((a) => `<button type="button" class="btn${askKey(a) === askKey(ask) ? " primary" : ""}" data-neg-ask="${askKey(a)}" aria-pressed="${askKey(a) === askKey(ask)}">${esc(askLabel(a, lang))}</button>`).join("")}</div>`;
  const rowsHtml = [];
  // (a) Re-signing with the current team — only when the team kept him (settleContract said resign / minimum).
  if (reborn.player.contractStatus === "resign" || reborn.player.contractStatus === "minimum") {
    rowsHtml.push(teamRow({ reborn, year, rows, card, teamId: reborn.player.teamId, ask, last: ui.last, lang }));
  }
  // (b) Answering a #10 team offer — negotiate instead of accept / decline (only when offers are on).
  if (offersOn) {
    const declined = new Set(declinedOfferTeams(reborn, { year }));
    for (const t of offerCandidates(reborn, { players: rows, year, card })) {
      if (declined.has(t.teamId)) continue;
      rowsHtml.push(teamRow({ reborn, year, rows, card, teamId: t.teamId, ask, last: ui.last, lang }));
    }
  }
  const body = rowsHtml.length
    ? rowsHtml.join("")
    : `<p><small>${esc(L("没有可以谈的对象——你被裁了，也没有球队报价。去试训，把表现打出来。", "Nobody to negotiate with — you were cut and no team offered. Go to tryouts and prove it.", lang))}</small></p>`;
  return `${head}<p><small>${esc(L("谈的是起步信任和被裁线，不是钱和年限——这里没有薪水和合同年限。谈成的角色只是起步信任，梯子说了算；每支球队最多谈两轮，谈崩了原报价还在；只有签下来才占本休赛期唯一的一次动作。", "What is on the table is starting trust and the cut line — not money or years, which do not exist here. A deal buys starting trust only, and the ladder still rules; two rounds per team at most, a failed ask leaves the base offer standing, and only signing spends this offseason's one move.", lang))}</small></p>${picker}${body}</section>`;
}

/** A click on the card. Returns null (not ours), { ui: true } (draw again) or { reborn } (an ask was made or a deal taken: the new state). */
export function negotiationClick(event, { reborn, year, rows, card, ui }) {
  const pick = event.target.closest("[data-neg-ask]");
  if (pick) {
    const ask = parseAsk(pick.dataset.negAsk);
    if (ask) { ui.ask = askKey(ask); ui.last = null; }
    return { ui: true };
  }
  const askNow = event.target.closest("[data-neg-ask-now]");
  const take = !askNow && event.target.closest("[data-neg-take]");
  const target = askNow || take;
  if (!target) return null;
  const to = (askNow ? askNow.dataset.negAskNow : take.dataset.negTake) || null;
  if (!to) return { ui: true };
  const ask = parseAsk(ui.ask) || NEGOTIATION_ASKS[0];
  const facts = negotiationFacts(reborn, { players: rows, year, card, to, ask });
  const out = applyNegotiation(reborn, { players: rows, year, card, to, ask, action: take ? "take" : "ask" });
  ui.last = { to, kind: take ? "take" : "ask", result: out.result, facts };
  return out.reborn !== reborn ? { reborn: out.reborn } : { ui: true };
}
