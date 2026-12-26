// #10 team offers, first playable slice (?exp=offers): the "teams that want you" card of the offseason
// (shown with the contract, before the next season starts, beside the trade card). The teams are read
// from the next season's real rosters; each offer shows the same facts the trade card shows —
// who is in his way, how much they lack his kind, how strong their best eight are — reusing
// tradeView.js's `factLine` wording, not a second copy. The rules live in js/reborn/teamOffers.js;
// this file only draws them and turns clicks into calls.
import { esc } from "../../core/html.js";
import { clubCode } from "../../reborn/clubLabel.js";
import { acceptOffer, declineOffer, declinedOfferTeams, offerBlocker, offerCandidates } from "../../reborn/teamOffers.js";
import { CHANCE, factLine } from "./tradeView.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

// Corrupt-input guards (B429): the save's offer records are only quotable when they are records naming a
// real club id — a coerced/blank `to` never fabricates an accepted/asked/struck line, and a corrupt
// argument renders no card at all (the experiment-off shape) instead of throwing or inventing "no offers".
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const quotable = (rec) => (isRecord(rec) && typeof rec.to === "string" && rec.to ? rec : null);
const chance = (t, lang) => L(CHANCE[t.interest][0], CHANCE[t.interest][1], lang);

/** The three fact lines behind an offer: who is in his way, how much they lack his kind, how strong they are. */
function offerFacts(t, lang) {
  return ["minutes", "fit", "contender"].map((m) => `<small>${esc(factLine(m, t, lang))}</small>`).join("<br>");
}

/** The card. `ui` is unused (offers need no pick state: every team carries its own accept/decline buttons); it is not part of the signature. */
export function offersHtml(arg) {
  try {
    if (!isRecord(arg)) return "";
    const { reborn, year, rows, card, lang } = arg;
    if (!isRecord(reborn) || !isRecord(reborn.player) || !Number.isInteger(year)) return "";
    const head = `<section class="reborn-ask reborn-offers" data-testid="offers"><h3>${esc(L("球队报价", "Teams that want you", lang))}</h3>`;
    const last = quotable(reborn.player.tradeRequest);
    const offer = quotable(reborn.player.teamOffer);
    const neg = quotable(reborn.player.negotiation);
    const struck = neg?.outcome === "struck" && neg.year === year;
    const blocker = offerBlocker(reborn, { year });
    if (blocker === "used" && (last || offer || struck)) {
      if (offer?.year === year) {
        return `${head}<p data-testid="offers-result">${esc(L(`${clubCode(offer.to, year + 1)} 向你报价，你接受了。下赛季开始时你会加入他们；你带着一部分地位过去，角色要重新争取，没有人保证你首发。`, `${clubCode(offer.to, year + 1)} offered, and you accepted. You join them when the next season starts; you bring part of your standing and earn the role again, and nobody promises you a start.`, lang))}</p></section>`;
      }
      if (last) {
        return `${head}<p data-testid="offers-result">${esc(L(`你已向 ${clubCode(last.to, year + 1)} 提出交易申请，这个休赛期不能再接受报价。`, `You already asked ${clubCode(last.to, year + 1)} for a trade, so you cannot accept an offer this offseason.`, lang))}</p></section>`;
      }
      // #9: a struck negotiation already signed this offseason's one contract — a re-sign has no offer to quote.
      return `${head}<p data-testid="offers-result">${esc(L(`你已经和 ${clubCode(neg.to, year)} 谈成了合同，这个休赛期不能再接受报价。`, `You already struck a negotiated deal with ${clubCode(neg.to, year)}, so you cannot accept an offer this offseason.`, lang))}</p></section>`;
    }
    if (blocker === "used") return ""; // slot used by a record too damaged to quote: no card, no invented result
    const declined = new Set(declinedOfferTeams(reborn, { year }));
    const list = offerCandidates(reborn, { players: rows, year, card });
    if (!Array.isArray(list)) return "";
    const cards = [];
    for (const t of list.slice(0, 100)) {
      try {
        if (!isRecord(t) || typeof t.teamId !== "string" || !t.teamId || !Object.hasOwn(CHANCE, t.interest)) continue;
        const declinedLine = declined.has(t.teamId)
          ? `<br><small>${esc(L("已婉拒", "Declined", lang))}</small>`
          : `<br><button type="button" class="btn" data-offer-accept="${esc(t.teamId)}">${esc(L("接受报价", "Accept the offer", lang))}</button> <button type="button" class="btn" data-offer-decline="${esc(t.teamId)}">${esc(L("婉拒", "Decline", lang))}</button>`;
        cards.push(`<div class="reborn-offer"><b>${esc(clubCode(t.teamId, year + 1))}</b> · ${esc(chance(t, lang))}<br>${offerFacts(t, lang)}${declinedLine}</div>`);
      } catch { /* one damaged candidate drops its card, never the whole section */ }
    }
    const teams = cards.length
      ? `<div class="reborn-ask-buttons" data-testid="offers-teams">${cards.join("")}</div>`
      : `<p><small>${esc(L("这个休赛期没有球队主动报价——要么是你这个赛季的表现还不够，要么是没有球队正好缺你这类球员。", "No team came calling this offseason — either your season did not prove enough yet, or no team happens to need what you do.", lang))}</small></p>`;
    return `${head}<p><small>${esc(L("这些球队主动找你：他们缺你这类球员，而你这个赛季打出了表现。接受就是球队的决定，不用再掷骰子；新球队不保证首发，角色要重新争取。每个休赛期只能动一次——接受报价和申请交易共用这个名额。", "These teams came to you: they lack what you do, and you proved it this season. Accepting is the team's decision — no second roll; a new team does not promise you a start, you earn the role again. One move an offseason — accepting an offer and asking for a trade share that slot.", lang))}</small></p>${teams}</section>`;
  } catch {
    return "";
  }
}

/** A click on the card. Returns null (not ours) or { reborn } (an offer was accepted or declined: the new state). */
export function offersClick(event, ctx) {
  try {
    if (!isRecord(event) || !isRecord(event.target) || typeof event.target.closest !== "function") return null;
    if (!isRecord(ctx) || !isRecord(ctx.reborn) || !Number.isInteger(ctx.year)) return null;
    const { reborn, year, rows, card } = ctx;
    const accept = event.target.closest("[data-offer-accept]");
    if (accept) {
      const to = isRecord(accept.dataset) ? accept.dataset.offerAccept : null;
      if (typeof to !== "string" || !to) return null;
      const out = acceptOffer(reborn, { players: rows, year, card, to });
      return isRecord(out) && isRecord(out.reborn) ? { reborn: out.reborn } : null;
    }
    const decline = event.target.closest("[data-offer-decline]");
    if (decline) {
      const to = isRecord(decline.dataset) ? decline.dataset.offerDecline : null;
      if (typeof to !== "string" || !to) return null;
      const out = declineOffer(reborn, { players: rows, year, card, to });
      return isRecord(out) && isRecord(out.reborn) ? { reborn: out.reborn } : null;
    }
    return null;
  } catch {
    return null; // a stale/corrupt target refuses as "not ours" instead of throwing out of the click handler
  }
}
