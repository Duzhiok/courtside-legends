/** The My Team league-strength picker, shared by the clubhouse and the lineup page (both start a season). Pure markup; the screens own the click. */
import { TIER_ORDER } from "../engine/leagueTier.js";
import { readTierPref } from "../myteam/leagueTierPref.js";
import { esc } from "../core/html.js";
import { TL } from "../i18n.js";

const TEXT = {
  development: {
    name: ["成长联盟", "Development League"],
    line: ["适合刚开始收集球员、培养阵容的玩家。", "For players just starting to collect and develop a roster."],
  },
  professional: {
    name: ["职业联盟", "Professional League"],
    line: ["均衡的竞争环境，考验阵容搭配与战术。", "A balanced field that tests lineup fit and tactics."],
  },
  legends: {
    name: ["传奇联盟", "Legends League"],
    line: ["与历史巨星组成的强队竞争，挑战阵容上限。", "Face clubs of historic stars and test the ceiling of your roster."],
  },
};

export function tierName(id, lang) {
  // Only a real own tier id names a tier: prototype keys ("constructor",
  // "__proto__") and coercible ids (["legends"], toString objects) must not
  // fabricate — or crash on — a league name (B410).
  if (typeof id !== "string" || !Object.hasOwn(TEXT, id)) return "";
  const t = TEXT[id];
  return TL(lang, t.name[0], t.name[1]);
}

export function leagueTierPickerHtml(lang, selected = readTierPref()) {
  const opts = TIER_ORDER.map((id) => {
    const on = id === selected;
    return `<button type="button" class="mt-tier-opt${on ? " on" : ""}" role="radio" aria-checked="${on}" data-act="league-tier" data-tier="${esc(id)}">
      <strong>${esc(tierName(id, lang))}</strong><small>${esc(TL(lang, TEXT[id].line[0], TEXT[id].line[1]))}</small></button>`;
  }).join("");
  return `<div class="mt-tier" role="radiogroup" aria-label="${esc(TL(lang, "联盟强度", "League strength"))}">
    <p class="tiny mt-tier-title"><strong>${esc(TL(lang, "联盟强度", "League strength"))}</strong></p>
    <div class="mt-tier-opts">${opts}</div>
    <p class="tiny mt-tier-note">${esc(TL(lang, "联盟强度在赛季开始时确定。随着你的球队成长，对手不会自动变强；下一个赛季可以挑战更高强度的联盟。", "League strength is fixed when a season starts. Opponents do not get stronger as your team grows; pick a tougher league for the next season."))}</p>
  </div>`;
}
