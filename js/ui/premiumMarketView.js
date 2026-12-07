/**
 * Premium market panel (E2): the featured player slots plus the coach/skill guaranteed refreshes.
 * Pure HTML, no DOM, no `state`: the market screen in app.js mounts the string and wires
 * `data-prem-refresh="<kind>"` / `data-prem-buy="<kind>:<id>"`. All rules live in js/career/premiumMarket.js.
 *
 * Players (owner 2026-12-06): a premium refresh is an ordinary refresh PLUS one featured card of the band,
 * shown in the featured section at the top; the ordinary 8-card shelf is re-rolled by the same refresh.
 * Coaches and skills still show their guaranteed offer in the panel below (their featured turn comes next).
 */
import { coachStyleHtml } from "./coachStyleView.js";
import { compareToggleHtml } from "./coachCompareView.js";
import { esc } from "../core/html.js";
import { overall } from "../data/players.js";
import { offerFromPack } from "../data/skills.js";
import { PREMIUM_KINDS, bandCheapest, premiumBlocker, storedPremium } from "../career/premiumMarket.js";

const FEATURED_KINDS = ["player_allstar", "player_legend"];

const GROUPS = [
  { domain: "coach", zh: "教练", en: "Coaches", kinds: ["coach_famous", "coach_legend"] },
  { domain: "skill", zh: "技能包", en: "Skill packs", kinds: ["skill_premium", "skill_legend"] },
];

/** What a band means in the GAME. It is a rating/rarity class, not a claim about real honours. */
export const BAND_NOTE = {
  player_allstar: { zh: "游戏内 OVR 85–92", en: "In-game OVR 85–92" },
  player_legend: { zh: "游戏内 OVR ≥ 93", en: "In-game OVR 93+" },
  coach_famous: { zh: "有名号的教练（名人堂以下）", en: "Named coaches below hall-of-fame class" },
  coach_legend: { zh: "名人堂级教练", en: "Hall-of-fame class coaches" },
  skill_premium: { zh: "史诗技能", en: "Epic skills" },
  skill_legend: { zh: "传奇与神话技能", en: "Legendary and mythic skills" },
};

// offerFromPack().rarityLabel is Chinese only
const RARITY = { common: ["普通", "Common"], rare: ["稀有", "Rare"], epic: ["史诗", "Epic"], legendary: ["传奇", "Legendary"], mythic: ["神话", "Mythic"] };

const L = (lang, zh, en) => (lang === "en" ? en : zh);
const gold = (n) => `¤${Number(n) || 0}`;

/** Plain-language reason a refresh is off (null when it is on). */
export function blockerText(code, { fee, cheapest, left }, lang = "zh") {
  switch (code) {
    case "fee": return L(lang, `金币不足：这次刷新要 ${gold(fee)}`, `Not enough gold: this refresh costs ${gold(fee)}`);
    case "short":
      return L(
        lang,
        `刷新后买不起这一档的任何一张（最便宜 ${gold(cheapest)}，刷新后只剩 ${gold(left)}），所以不收费`,
        `After the fee you could not afford any card of this tier (cheapest ${gold(cheapest)}, you would have ${gold(left)}), so it is not charged`
      );
    case "band-exhausted": return L(lang, "这一档已经没有可招募的人选，不收费", "This tier has no one left to recruit, so it is not charged");
    case "not-career": return L(lang, "只在金币联赛的市场里可用", "Only available in the Gold League market");
    default: return null;
  }
}

function itemView(kind, x, lang) {
  const k = PREMIUM_KINDS[kind];
  if (k.domain === "player") {
    const p = x.item;
    const name = lang === "en" ? p.nameEn || p.name : p.name;
    return { title: name, sub: `${p.season ?? ""} · ${p.pos ?? ""} · OVR ${overall(p)}`, body: "" };
  }
  if (k.domain === "coach") {
    const co = x.item;
    const r = co.record || {};
    const note = lang === "en" ? r.noteEn || r.note : r.note;
    const sub = [co.season, co.team, Number.isFinite(r.wins) && Number.isFinite(r.losses) ? `${r.wins}-${r.losses}` : "", note].filter((v) => v !== "" && v != null).join(" · ");
    const body = lang === "en" ? [co.styleEn, co.specialtyEn] : [co.style, co.specialty];
    return { title: lang === "en" ? co.nameEn || co.name : co.name, sub, body: body.filter(Boolean).join(" · ") };
  }
  const o = offerFromPack(x.item, lang);
  return { title: o.name, sub: (RARITY[o.rarity] || [o.rarityLabel, o.rarity])[lang === "en" ? 1 : 0], body: o.desc || "" };
}

function offerHtml(kind, x, lang, { rosterFull, compared = null }) {
  const v = itemView(kind, x, lang);
  const isPlayer = PREMIUM_KINDS[kind].domain === "player";
  const isCoach = PREMIUM_KINDS[kind].domain === "coach";
  const why = !x.affordable ? L(lang, "买不起", "Can't afford it") : isPlayer && rosterFull ? L(lang, "名单已满 12 人", "Roster is full (12)") : "";
  return `<li class="prem-card${x.affordable ? "" : " is-dear"}" data-prem-card="${esc(kind)}:${esc(x.id)}">
    <div class="prem-card-main"><strong>${esc(v.title)}</strong><span class="tiny">${esc(v.sub)}</span>${v.body ? `<span class="tiny prem-desc">${esc(v.body)}</span>` : ""}${isCoach ? coachStyleHtml(x.item, lang) : ""}</div>
    <div class="prem-card-buy"><span class="prem-price">${gold(x.price)}</span>
      <button type="button" class="btn small" data-prem-buy="${esc(kind)}:${esc(x.id)}"${why ? " disabled" : ""}>${L(lang, "购买", "Buy")}</button>
      ${isCoach && compared ? compareToggleHtml(x.id, compared.has(x.id), lang) : ""}
      ${why ? `<span class="tiny prem-why">${esc(why)}</span>` : ""}</div></li>`;
}

function rowHtml(kind, c, lang, opts) {
  const k = PREMIUM_KINDS[kind];
  const code = premiumBlocker(kind, c, opts);
  const left = Math.max(0, (c.gold || 0) - k.fee);
  const why = blockerText(code, { fee: k.fee, cheapest: bandCheapest(kind, c, opts), left }, lang);
  const stored = storedPremium(c, kind, opts);
  const offers = stored?.items?.length ? `<ul class="prem-offers">${stored.items.map((x) => offerHtml(kind, x, lang, opts)).join("")}</ul>` : "";
  return `<div class="prem-row" data-prem-kind="${esc(kind)}">
    <div class="prem-row-head"><strong>${esc(lang === "en" ? k.en : k.zh)}</strong>
      <span class="tiny">${esc(BAND_NOTE[kind][lang === "en" ? "en" : "zh"])} · ${L(lang, `保底 ${k.count} 张`, `${k.count} guaranteed`)}</span></div>
    <div class="prem-row-act">
      <button type="button" class="btn small" data-prem-refresh="${esc(kind)}"${code ? " disabled" : ""}>${L(lang, `刷新 ${gold(k.fee)}`, `Refresh ${gold(k.fee)}`)}</button>
      <span class="tiny">${L(lang, `刷新后剩余 ${gold(left)}`, `${gold(left)} left after`)}</span></div>
    ${why ? `<p class="tiny prem-why" role="status">${esc(why)}</p>` : ""}
    ${offers}</div>`;
}

/** The whole panel. Empty string outside the Gold League market. `opts.pool` is for tests; `opts.rosterFull` disables player buys. */
export function premiumPanelHtml(c, lang = "zh", opts = {}) {
  if (c?.kind !== "career") return "";
  const featured = `<section class="prem-group prem-featured" data-prem-group="featured"><h5>${esc(L(lang, "特别招募", "Featured recruitment"))}</h5><p class="tiny">${esc(L(lang, "本次高级刷新额外提供", "Extra card from a premium refresh"))}</p>${FEATURED_KINDS.map((kind) => rowHtml(kind, c, lang, opts)).join("")}</section>`;
  const groups = GROUPS.map(
    (g) => `<section class="prem-group" data-prem-group="${g.domain}"><h5>${esc(L(lang, g.zh, g.en))}</h5>${g.kinds.map((kind) => rowHtml(kind, c, lang, opts)).join("")}</section>`
  ).join("");
  return `<div class="prem-head"><h4>${L(lang, "高级招募市场", "Premium recruiting")}</h4><span class="prem-gold">${gold(c.gold)}</span></div>
    <p class="tiny">${L(
      lang,
      "高级刷新 = 普通刷新 + 额外保底：先按普通刷新重摇 8 格货架，再额外给你这一档的一张，放在特别招募区；普通货架的概率不变。档位是游戏内的评分/稀有度分类，不代表这个人真实获得过全明星、名人堂等荣誉。",
      "A premium refresh is an ordinary refresh plus one extra guaranteed card: it re-rolls the 8-card shelf first, then adds one card of this tier in the featured slot; the ordinary shelf's odds are unchanged. Tiers are in-game rating / rarity classes, not a claim that the person won real All-Star or Hall of Fame honours."
    )}</p>${featured}${groups}`;
}
