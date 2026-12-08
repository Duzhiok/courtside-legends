/**
 * B234 B: the "a bigger summer" offer, drawn in the two places the player meets his summer: the in-season fragments panel and the plan panel of the contract card (the
 * two never show together: the first is hidden once the season is done). One renderer; `offer` = { price, bought, blocker } from reborn/summerBoost.js summerBoostOffer.
 */
import { SUMMER_BOOST } from "../../reborn/summerBoost.js";
import { esc } from "../../core/html.js";
import { TL } from "../../i18n.js";

const BLOCKER = {
  "no-summer-growth": ["你下赛季有真实数据，休赛期不另算成长", "Your next season is real data: no separate summer growth"],
  already: ["这个休赛期已经买过了", "Already bought for this summer"],
  "no-gain": ["今年的成长点数太少，+10% 买不到任何东西", "This summer's budget is too small: +10% would buy nothing"],
  short: (price) => [`需要 ${price} 个碎片`, `Needs ${price} fragments`],
};
const pct = Math.round(SUMMER_BOOST * 100);

export function summerOfferHtml(offer, lang) {
  if (!offer) return "";
  const head = `<h4>${esc(TL(lang, "加练休赛期", "A bigger summer"))}</h4>`;
  if (offer.bought) return `${head}<p class="reborn-fragments-on" data-summer-on>${esc(TL(lang, `今年休赛期的成长点数 +${pct}%（已买）`, `This summer's growth points +${pct}% (bought)`))}</p>`;
  const why = offer.blocker ? (typeof BLOCKER[offer.blocker] === "function" ? BLOCKER[offer.blocker](offer.price) : BLOCKER[offer.blocker]) : null;
  const text = TL(lang, `每个赛季一次：本赛季休赛期的成长点数 +${pct}%（−${offer.price} 碎片，年纪越小越贵但越值）。只是更快长，不会超过潜力上限。`, `Once a season: this summer's growth points +${pct}% (−${offer.price} fragments; costs more when young, and is worth more). Faster, never past your potential.`);
  const gain = offer.gain && !offer.blocker ? TL(lang, ` 预览：多 ${offer.gain.points} 点成长点数。`, ` Preview: ${offer.gain.points} more growth point${offer.gain.points === 1 ? "" : "s"}.`) : "";
  const why2 = offer.blocker === "no-gain" ? TL(lang, ...BLOCKER["no-gain"]) : "";
  return `${head}<p class="tiny">${esc(text + gain)}</p>${why2 ? `<p class="muted">${esc(why2)}</p>` : ""}<button type="button" class="btn small" data-summer-boost ${offer.blocker ? "disabled" : ""} title="${esc(why ? TL(lang, ...why) : "")}">${esc(TL(lang, `买下 (−${offer.price})`, `Buy (−${offer.price})`))}</button>`;
}
