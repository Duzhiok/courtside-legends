/**
 * Player Reborn jersey-exchange surface (J3): the pending offers, each with the real evidence behind it. Pure HTML builder;
 * the Reborn view owns state and clicks (data-jersey-accept / data-jersey-decline). Never promises a rating or a shot:
 * a jersey is a keepsake. It is also stated plainly that this is a game story, not a real signed object.
 *
 * Corrupt-input guards (B428): offers arrive from the save via pendingOffers, which only
 * guarantees a truthy id and pending status. Every other field is read defensively here:
 * a non-string id drops the card (no coerced action target), names/reasons must be real
 * strings (prototype keys are not reasons), evidence numbers must be finite non-negative
 * real numbers and `won` a real boolean, so a corrupt save falls back to the existing
 * empty section / default evidence instead of fabricating an offer or a scoreline.
 */
import { esc } from "../../core/html.js";
import { jerseyState, pendingOffers } from "../../collectibles/jerseyExchange.js";
import { jerseySvg } from "../collectibles/jerseySvg.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const REASON = Object.freeze({
  MUTUAL_RESPECT: Object.freeze(["彼此欣赏", "Mutual respect"]),
  RIVALRY: Object.freeze(["宿敌", "Rivals"]),
  DIRECT_MATCHUP: Object.freeze(["今晚正面对位", "Guarded you tonight"]),
  CHAMPIONSHIP: Object.freeze(["夺冠", "Title win"]),
});

const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const get = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const str = (v) => (typeof v === "string" ? v : "");
const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

const reasonLine = (offer, lang) => {
  const reasons = get(offer, "reasons");
  if (!Array.isArray(reasons)) return "";
  return reasons.slice(0, 20)
    .filter((r) => typeof r === "string" && r)
    .map((r) => (Object.hasOwn(REASON, r) ? L(REASON[r][0], REASON[r][1], lang) : esc(r)))
    .join(" · ");
};

function evidenceLine(offer, lang) {
  const raw = get(offer, "evidence");
  const e = isRecord(raw) ? raw : {};
  const meetings = num(get(e, "meetings")) ?? 0;
  const parts = [L(`交手 ${meetings} 次`, `${meetings} meetings`, lang)];
  const you = get(e, "you");
  const rival = get(e, "rival");
  const youPts = isRecord(you) ? num(get(you, "pts")) : null;
  const rivalPts = isRecord(rival) ? num(get(rival, "pts")) : null;
  if (youPts !== null && rivalPts !== null) parts.push(L(`那一晚你 ${youPts} 分，他 ${rivalPts} 分`, `That night: you ${youPts}, him ${rivalPts}`, lang));
  const margin = num(get(e, "margin"));
  if (margin !== null) parts.push(L(`${get(e, "won") === true ? "赢" : "输"} ${margin} 分`, `${get(e, "won") === true ? "won" : "lost"} by ${margin}`, lang));
  return parts.join(" · ");
}

/** One offer card. Caller guarantees a non-empty string id. */
function jerseyOfferCardHtml(offer, lang = "zh") {
  const id = get(offer, "id");
  const fromName = str(get(offer, "fromName"));
  const fromNameEn = str(get(offer, "fromNameEn"));
  const name = lang === "en" ? fromNameEn || fromName : fromName;
  return `<article class="reborn-jersey-offer" data-jersey-offer="${esc(id)}">
    <div class="reborn-jersey-art">${jerseySvg(get(offer, "template"), { size: 88, label: name })}</div>
    <div class="reborn-jersey-body">
      <strong>${esc(L(`${name} 想和你交换球衣`, `${name} wants to swap jerseys with you`, lang))}</strong>
      <div class="tiny">${esc(reasonLine(offer, lang))}</div>
      <div class="tiny">${esc(evidenceLine(offer, lang))}</div>
      <div class="tiny muted">${esc(L("这是游戏里的剧情：球衣没有签名，也不是现实中存在的实物。", "This is a game story: the jersey is not signed and not a real object.", lang))}</div>
      <div class="reborn-jersey-actions">
        <button type="button" class="btn small primary" data-jersey-accept="${esc(id)}">${esc(L("接受交换", "Accept", lang))}</button>
        <button type="button" class="btn small" data-jersey-decline="${esc(id)}">${esc(L("婉拒", "Decline", lang))}</button>
      </div>
    </div>
  </article>`;
}

/** The "jerseys offered to you" section, or "" when nothing is pending (an old save has none). */
export function jerseyOffersHtml(arg) {
  if (!isRecord(arg)) return "";
  const lang = get(arg, "lang") === "en" ? "en" : "zh";
  let offers;
  try {
    offers = pendingOffers(jerseyState(get(arg, "reborn")));
  } catch {
    return "";
  }
  if (!Array.isArray(offers)) return "";
  // A corrupt save can hold an unbounded pending list; scan/render caps keep
  // the section bounded (a real season holds a handful of offers).
  const usable = offers.slice(0, 1000)
    .filter((o) => isRecord(o) && typeof get(o, "id") === "string" && get(o, "id"))
    .slice(0, 100);
  if (!usable.length) return "";
  return `<section class="reborn-jersey-offers" aria-label="${esc(L("球衣交换邀请", "Jersey offers", lang))}">
    <h3>${esc(L("球衣交换邀请", "Jersey offers", lang))}</h3>
    <div class="tiny muted">${esc(L("不点就保持待处理，本赛季结束后失效。", "Leave it pending; it lapses when this season ends.", lang))}</div>
    ${usable.map((o) => jerseyOfferCardHtml(o, lang)).join("")}
  </section>`;
}
