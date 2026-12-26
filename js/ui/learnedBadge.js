// "已领悟" (skills learned from play, the C3 ledger) as a badge + a one-line list, for every place that shows a
// player row: the rotation board, the roster evaluation, the season market. Pure HTML builders.
import { MAX_EPIPHANY } from "../data/epiphany.js";
import { SKILL_PACKS } from "../data/skills.js";
import { TL, skillNameL } from "../i18n.js";
import { esc } from "./timeTravel/format.js";

const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Only string ids survive, minus prototype-chain keys ("constructor"/"toString"/"__proto__" would otherwise
 * read a function name off SKILL_PACKS' prototype and fabricate a skill name); unknown ids keep the existing
 * raw-id display. De-duplicated and capped at MAX_EPIPHANY so a corrupt ledger cannot fabricate a count past
 * the cap. Throwing entries are skipped.
 */
function sanitizeIds(ids) {
  if (!Array.isArray(ids)) return [];
  const out = [];
  for (let i = 0; i < ids.length && out.length < MAX_EPIPHANY; i += 1) {
    let id;
    try { id = ids[i]; } catch { continue; }
    if (typeof id === "string" && id && (!(id in SKILL_PACKS) || Object.hasOwn(SKILL_PACKS, id)) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Skill ids this player has learned from play (the C3 ledger, keyed by bref), junk filtered out. */
export function learnedSkillIds(ledger, bref) {
  if (!isRecord(ledger) || typeof bref !== "string" || !bref) return [];
  let entry;
  try { entry = Object.hasOwn(ledger, bref) ? ledger[bref] : null; } catch { return []; }
  if (!isRecord(entry)) return [];
  let list;
  try { list = entry.learned; } catch { return []; }
  return sanitizeIds(list);
}

const skillName = (id, lang) => (Object.hasOwn(SKILL_PACKS, id) && SKILL_PACKS[id]?.name ? skillNameL(SKILL_PACKS[id].name, lang) : id);

/** "✦ 已领悟 1/2" (hover or the second line names the skills). Nothing at all when he hasn't learned any. */
export function learnedBadgeHtml(ids, lang) {
  const clean = sanitizeIds(ids);
  if (!clean.length) return "";
  const names = clean.map((id) => skillName(id, lang)).join(" · ");
  return `<span class="learned-badge" title="${esc(names)}"><i aria-hidden="true">✦</i>${TL(lang, "已领悟", "Learned")} ${clean.length}/${MAX_EPIPHANY}</span>`;
}

/** The skills' names on their own line: a phone has no hover, so the badge alone would hide them. */
export function learnedLineHtml(ids, lang) {
  const clean = sanitizeIds(ids);
  return clean.length
    ? `<div class="learned-line">${TL(lang, "场上领悟：", "Learned in play: ")}${esc(clean.map((id) => skillName(id, lang)).join(" · "))}</div>`
    : "";
}
