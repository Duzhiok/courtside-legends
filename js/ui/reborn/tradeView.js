// B160 C5c: the "seek a trade" card of the offseason (shown with the contract, before the next season starts). Three asks, three teams read from
// the next season's real rosters, one request. The rules live in js/reborn/teamchange.js; this file only draws them and turns clicks into calls.
import { esc } from "../../core/html.js";
import { clubCode } from "../../reborn/clubLabel.js";
import { offerBlocker } from "../../reborn/teamOffers.js";
import { TRADE_MOTIVES, interestLabel, requestTrade, tradeCandidates } from "../../reborn/teamchange.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const MOTIVE = {
  minutes: { zh: ["更多上场机会", "优先找挡在你前面的人最弱的球队"], en: ["More minutes", "Teams where the man in front of you is weakest"] },
  fit: { zh: ["更适合我的打法", "优先找最缺你这类球员的球队"], en: ["A better fit", "Teams that lack what you do best"] },
  contender: { zh: ["争夺总冠军", "优先找阵容最强的球队"], en: ["A contender", "The strongest rosters"] },
};
const KIND = { scorer: ["得分", "scoring"], playmaker: ["组织", "playmaking"], defender: ["防守", "defending"], big: ["内线", "inside play"] };
export const CHANCE = { good: ["机会较大", "A good chance"], fair: ["机会一般", "A fair chance"], slim: ["机会渺茫", "A slim chance"] };

/** The one line of fact behind a team, for the ask it was picked for. Shared with the offers card (offersView.js) — one copy of the wording. */
export function factLine(motive, t, lang) {
  const kind = KIND[t.type] || KIND.scorer;
  if (motive === "minutes") {
    const r = t.facts.rival; // who is in his way: the same line the rotation panel of the home draws, not a sum of minutes
    return r
      ? L(`你这个位置上最常上场的是 ${r.name}（${r.pos}，OVR ${r.ovr}，场均 ${r.mpg} 分钟）；该位置及相邻位置共有 ${t.facts.line} 名轮换球员`, `Most used at your position: ${r.name} (${r.pos}, OVR ${r.ovr}, ${r.mpg} min a game); ${t.facts.line} rotation men at or next to it`, lang)
      : L("这支球队没有人和你位置相近、场均 10 分钟以上", "Nobody near your position plays 10+ minutes a game there", lang);
  }
  if (motive === "fit") return L(`他们这个位置最强的${kind[0]}是 ${t.facts.supply}，你是 ${t.heroSkill}`, `Their best at ${kind[1]} there is ${t.facts.supply}; you are ${t.heroSkill}`, lang);
  return L(`前八人平均 OVR ${t.facts.strength}`, `Top eight average OVR ${t.facts.strength}`, lang);
}

/** `ui` is the view's own state, { motive, pick }: what he is looking at, not part of the save. */
export function tradeHtml({ reborn, year, rows, card, ui, lang }) {
  const head = `<section class="reborn-ask reborn-trade" data-testid="trade"><h3>${esc(L("寻求交易", "Seek a trade", lang))}</h3>`;
  const last = reborn.player.tradeRequest;
  const offer = reborn.player.teamOffer;
  const neg = reborn.player.negotiation;
  const struck = neg?.outcome === "struck" && neg.year === Number(year);
  // One move per offseason (#10 Q5): an accepted offer locks this card the same way a request does.
  if (offerBlocker(reborn, { year }) === "used" && (last || offer || struck)) {
    if (offer?.year === Number(year)) {
      return `${head}<p data-testid="trade-result">${esc(L(`${clubCode(offer.to, year + 1)} 向你报价，你接受了。下赛季开始时你会加入他们；你带着一部分地位过去，角色要重新争取，没有人保证你首发。`, `${clubCode(offer.to, year + 1)} offered, and you accepted. You join them when the next season starts; you bring part of your standing and earn the role again, and nobody promises you a start.`, lang))}</p></section>`;
    }
    if (last) {
      const from = reborn.player.transfer?.from || reborn.player.teamId;
      return `${head}<p data-testid="trade-result">${esc(last.accepted
        ? L(`${clubCode(last.to, year + 1)} 同意了。下赛季开始时你会加入他们；你带着一部分地位过去，角色要重新争取，没有人保证你首发。`, `${clubCode(last.to, year + 1)} said yes. You join them when the next season starts; you bring part of your standing and earn the role again, and nobody promises you a start.`, lang)
        : L(`${clubCode(last.to, year + 1)} 没有同意。你留在 ${clubCode(from, year)}，什么都没有损失；下个休赛期可以再申请。`, `${clubCode(last.to, year + 1)} said no. You stay with ${clubCode(from, year)} and nothing is lost; you can ask again next offseason.`, lang))}</p></section>`;
    }
    // #9: a struck negotiation already signed this offseason's one contract — a re-sign has no request to quote.
    return `${head}<p data-testid="trade-result">${esc(L(`你已经和 ${clubCode(neg.to, year)} 谈成了合同，这个休赛期不能再申请交易。`, `You already struck a negotiated deal with ${clubCode(neg.to, year)}, so you cannot ask for a trade this offseason.`, lang))}</p></section>`;
  }
  const buttons = TRADE_MOTIVES.map((m) => `<button type="button" class="btn${ui.motive === m ? " primary" : ""}" data-trade-motive="${m}" aria-pressed="${ui.motive === m}">${esc(L(MOTIVE[m].zh[0], MOTIVE[m].en[0], lang))}</button>`).join("");
  let teams = "";
  if (ui.motive) {
    const list = tradeCandidates(reborn, { players: rows, year, card, motive: ui.motive });
    teams = list.length
      ? `<p><small>${esc(L(MOTIVE[ui.motive].zh[1], MOTIVE[ui.motive].en[1], lang))}</small></p><div class="reborn-ask-buttons" data-testid="trade-teams">${list.map((t) => `<button type="button" class="btn${ui.pick === t.teamId ? " primary" : ""}" data-trade-pick="${esc(t.teamId)}" aria-pressed="${ui.pick === t.teamId}"><b>${esc(clubCode(t.teamId, year + 1))}</b> · ${esc(L(CHANCE[interestLabel(t.p)][0], CHANCE[interestLabel(t.p)][1], lang))}<br><small>${esc(factLine(ui.motive, t, lang))}</small></button>`).join("")}</div>`
        + `<button type="button" class="btn" data-trade-ask="1" ${ui.pick ? "" : "disabled"}>${esc(ui.pick ? L(`向 ${clubCode(ui.pick, year + 1)} 提出交易申请`, `Ask ${clubCode(ui.pick, year + 1)} for a trade`, lang) : L("先选一支球队", "Pick a team first", lang))}</button>`
      : `<p><small>${esc(L("下赛季的名册数据里找不到合适的球队。", "No team can be read from the next season's rosters.", lang))}</small></p>`;
  }
  return `${head}<p><small>${esc(L("申请不代表球队一定同意。新球队也不会保证你的首发位置：你带着一部分地位过去，要重新争取角色。每个休赛期只能申请一次。", "Asking is not a promise. A new team does not promise you a start either: you arrive with part of your standing and earn the role again. One request an offseason.", lang))}</small></p>`
    + `<div class="reborn-ask-buttons">${buttons}</div>${teams}</section>`;
}

/** A click on the card. Returns null (not ours), { ui: true } (draw again) or { reborn } (a request was made: the new state). */
export function tradeClick(event, { reborn, year, rows, card, ui }) {
  const motive = event.target.closest("[data-trade-motive]");
  if (motive) { ui.motive = motive.dataset.tradeMotive; ui.pick = null; return { ui: true }; }
  const pick = event.target.closest("[data-trade-pick]");
  if (pick) { ui.pick = pick.dataset.tradePick; return { ui: true }; }
  if (!event.target.closest("[data-trade-ask]")) return null;
  if (!ui.pick || !ui.motive) return { ui: true };
  const out = requestTrade(reborn, { players: rows, year, card, motive: ui.motive, to: ui.pick });
  ui.motive = null;
  ui.pick = null;
  return { reborn: out.reborn };
}
