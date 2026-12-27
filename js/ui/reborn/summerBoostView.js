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

const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const UNREADABLE = Symbol("unreadable");
const read = (obj, key) => { try { return obj[key]; } catch { return UNREADABLE; } };

export function summerOfferHtml(offer, lang) {
  if (!isRecord(offer)) return "";
  const head = `<h4>${esc(TL(lang, "加练休赛期", "A bigger summer"))}</h4>`;
  // Only a real true is bought ("false" must not fabricate the bought panel);
  // the bought panel shows no price, so it renders whatever price says.
  if (read(offer, "bought") === true) return `${head}<p class="reborn-fragments-on" data-summer-on>${esc(TL(lang, `今年休赛期的成长点数 +${pct}%（已买）`, `This summer's growth points +${pct}% (bought)`))}</p>`;
  // A corrupt price or an unknown/prototype blocker cannot be drawn honestly
  // (BLOCKER["constructor"] is a function, BLOCKER["toString"] spreads into a
  // fabricated title): no panel, the existing no-offer shape.
  const price = read(offer, "price");
  const blocker = read(offer, "blocker");
  if (!Number.isSafeInteger(price) || price <= 0) return ""; // fragments are whole: 1.5 / 1e21 fabricate a price (B452)
  if (blocker === UNREADABLE || (blocker != null && !(typeof blocker === "string" && Object.hasOwn(BLOCKER, blocker)))) return "";
  const why = blocker ? (typeof BLOCKER[blocker] === "function" ? BLOCKER[blocker](price) : BLOCKER[blocker]) : null;
  const text = TL(lang, `每个赛季一次：本赛季休赛期的成长点数 +${pct}%（−${price} 碎片，年纪越小越贵但越值）。只是更快长，不会超过潜力上限。`, `Once a season: this summer's growth points +${pct}% (−${price} fragments; costs more when young, and is worth more). Faster, never past your potential.`);
  const rawGain = read(offer, "gain");
  const points = isRecord(rawGain) ? read(rawGain, "points") : undefined;
  const gain = Number.isSafeInteger(points) && points >= 0 && !blocker ? // growth points are whole budgets (B452)
     TL(lang, ` 预览：多 ${points} 点成长点数。`, ` Preview: ${points} more growth point${points === 1 ? "" : "s"}.`) : "";
  const why2 = blocker === "no-gain" ? TL(lang, ...BLOCKER["no-gain"]) : "";
  return `${head}<p class="tiny">${esc(text + gain)}</p>${why2 ? `<p class="muted">${esc(why2)}</p>` : ""}<button type="button" class="btn small" data-summer-boost ${blocker ? "disabled" : ""} title="${esc(why ? TL(lang, ...why) : "")}">${esc(TL(lang, `买下 (−${price})`, `Buy (−${price})`))}</button>`;
}
