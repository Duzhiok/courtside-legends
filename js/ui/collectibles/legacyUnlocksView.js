/**
 * "Career honours" in My World: titles and portrait frames redeemed with Player Reborn career fragments
 * (js/collectibles/legacyCosmetics.js). Pure HTML builder; myWorldScreen owns the clicks:
 * a title -> data-mw-action="equip-title" / "unequip-title" (data-unlock); a frame reuses the owned-item row and its
 * "equip-owned" / "unequip-owned" actions, because it sits in the Shop's own portrait-frame slot.
 */
import { esc } from "../../core/html.js";
import { unlockById, unlockLabel } from "../../collectibles/legacyCosmetics.js";
import { ownedRow } from "../myWorldView.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

function titleRow({ unlock, worn }, lang) {
  const btn = worn
    ? `<button type="button" class="btn small ghost" data-mw-action="unequip-title">${esc(L("取下", "Take off", lang))}</button>`
    : `<button type="button" class="btn small mw-gold" data-mw-action="equip-title">${esc(L("设为称号", "Use as title", lang))}</button>`;
  return `<li class="mw-owned-row"><span class="mw-owned-name">「${esc(unlockLabel(unlock, lang))}」</span>${worn ? `<span class="mw-owned-state">${esc(L("✓ 正在使用", "✓ In use", lang))}</span>` : ""}<span class="mw-owned-actions" data-unlock="${esc(unlock.id)}">${btn}</span></li>`;
}

/**
 * Only real catalog honours render: the entry must name a LEGACY_UNLOCKS id (label and kind come from the
 * catalog, never from the entry), `worn` must be really true, duplicates collapse, and at most one title
 * and one frame can be worn. Corrupt entries are dropped one by one; a non-array list is not an account's
 * honours at all and stays hidden like a guest's.
 */
function cleanList(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  const seen = new Set();
  const wornKinds = new Set();
  let length;
  try { length = list.length; } catch { return null; }
  for (let i = 0; i < length; i += 1) {
    try {
      const entry = list[i];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const raw = entry.unlock;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const unlock = typeof raw.id === "string" ? unlockById(raw.id) : null;
      if (!unlock || seen.has(unlock.id)) continue;
      seen.add(unlock.id);
      let worn = entry.worn === true;
      if (worn && wornKinds.has(unlock.kind)) worn = false;
      if (worn) wornKinds.add(unlock.kind);
      out.push({ unlock, worn });
    } catch { /* one unreadable entry drops, the rest still render */ }
  }
  return out;
}

/** `list` = ownedUnlocks(account, equippedFrame) entries, or null for a guest (the section is hidden). */
export function legacyUnlocksHtml(list, lang = "zh") {
  const clean = cleanList(list);
  if (!clean) return "";
  const head = `<h3>${esc(L("职业荣誉", "Career Honours", lang))}</h3>`;
  if (!clean.length) {
    return `<section class="mw-card mw-honours">${head}<p class="mw-empty">${esc(L("还没有职业荣誉。在穿越生涯里用职业碎片兑换称号和头像框；称号要先在比赛里真的做到（觉醒、结成宿敌、总冠军）。", "No career honours yet. In a Reborn run, redeem titles and a portrait frame with career fragments; a title needs the real thing first (an awakening, a rivalry, a championship).", lang))}</p></section>`;
  }
  const titles = clean.filter((e) => e.unlock.kind === "title").map((e) => titleRow(e, lang)).join("");
  const frames = clean.filter((e) => e.unlock.kind === "frame").map((e) => ownedRow({ item: e.unlock, kind: "frame", equipped: e.worn }, lang)).join("");
  return `<section class="mw-card mw-honours">${head}
    <p class="tiny muted">${esc(L("用职业碎片兑换，商城不卖，不影响比赛能力。", "Redeemed with career fragments; never sold in the Shop; no effect on play.", lang))}</p>
    <ul class="mw-owned-list">${titles}${frames}</ul>
    <p class="mw-status" id="mw-honours-status" role="status" aria-live="polite"></p></section>`;
}
