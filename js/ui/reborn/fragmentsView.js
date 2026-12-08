/**
 * Career fragments in the Reborn screen (decision 4): the balance and the three ways to spend it (intensive training,
 * a one-week specialisation of a skill the player has, the season's legacy jersey) under the weekly training block,
 * and the fragment lines on the post-game report. Rules live in js/reborn/fragments.js.
 */
import {
  INTENSIVE_COST, INTENSIVE_XP_MULTIPLIER, LEGACY_COST, SPECIALIZE_COST, activeSpecialty, buyIntensive, buyLegacyJersey, buySpecialization,
  buyUnlock, fragmentLedger, intensiveBlocker, legacyBlocker, specializableSkills, specializeBlocker, unlockBlocker,
} from "../../reborn/fragments.js";
import { aimBlocker, aimable, buyAim } from "../../reborn/aim.js";
import { SUMMER_BOOST, buySummerBoost, summerBoostBlocker, summerBoostPrice } from "../../reborn/summerBoost.js";
import { STUDY_COST, STUDY_QUALIFYING, STUDY_XP_MULTIPLIER, activeStudy, buyStudy, studyBlocker, studyTargets } from "../../reborn/study.js";
import { mentorStudyHtml } from "./mentorshipView.js";
import { LEGACY_UNLOCKS, unlockLabel } from "../../collectibles/legacyCosmetics.js";
import { SKILL_PACKS } from "../../data/skills.js";
import { skillNameL } from "../../i18n.js";
import { esc } from "../../core/html.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

const REASON = {
  standout: { zh: "高光表现（超出角色预期）", en: "standout game (above your role's expectation)" },
  "rivalry-win": { zh: "宿敌对决获胜", en: "won a rivalry meeting" },
};

const BLOCKER = {
  "no-focus": { zh: "先选本周训练方向", en: "Pick this week's focus first" },
  already: { zh: "本周已开启", en: "Already on this week" },
  short: { zh: `需要 ${INTENSIVE_COST} 个碎片`, en: `Needs ${INTENSIVE_COST} fragments` },
};
const SPECIAL_BLOCKER = { ...BLOCKER, short: { zh: `需要 ${SPECIALIZE_COST} 个碎片`, en: `Needs ${SPECIALIZE_COST} fragments` } };
const LEGACY_BLOCKER = {
  already: { zh: "本赛季已兑换", en: "Already redeemed this season" },
  short: { zh: `需要 ${LEGACY_COST} 个碎片`, en: `Needs ${LEGACY_COST} fragments` },
  unrevealed: { zh: "真实身份揭晓后才能兑换（球衣上印着名字）", en: "Unlocks once your identity is revealed (the name is printed on it)" },
  "no-season": { zh: "赛季未开始", en: "No season yet" },
};
const ATTR = {
  pass: { zh: "传球", en: "passing" }, iq: { zh: "球商", en: "IQ" }, three: { zh: "三分", en: "three" }, mid: { zh: "中投", en: "mid-range" },
  scoring: { zh: "得分", en: "scoring" }, paint: { zh: "内线", en: "paint" }, strength: { zh: "力量", en: "strength" },
  rebound: { zh: "篮板", en: "rebounding" }, speed: { zh: "速度", en: "speed" }, stamina: { zh: "耐力", en: "stamina" }, clutch: { zh: "关键球", en: "clutch" }, block: { zh: "盖帽", en: "blocks" }, defense: { zh: "防守", en: "defense" }, steal: { zh: "抢断", en: "steals" },
};
const pick = (map, key, lang) => (map[key] ? map[key][lang === "en" ? "en" : "zh"] : key);
const skillName = (id, lang) => skillNameL(SKILL_PACKS[id]?.name || id, lang === "en" ? "en" : "zh");
const attrList = (attrs, lang) => attrs.map((a) => pick(ATTR, a, lang)).join(lang === "en" ? ", " : "、");

/** One-week specialisation: a button per skill the player has that can be specialised (none = no block at all). */
function specializeHtml(reborn, week, card, lang) {
  const skills = specializableSkills(card);
  if (!skills.length) return "";
  const on = fragmentLedger(reborn).specialAttrs ? null : activeSpecialty(reborn, week); // an AIMED week is aimHtml's to show
  const head = `<h4>${L("技能专精", "Skill specialisation", lang)}</h4><p class="tiny">${L(`本周训练的升级全部投向所选技能对应的能力（−${SPECIALIZE_COST} 碎片）。不增加升级次数，能力上限不变。`, `This week's training levels all go into the chosen skill's attributes (−${SPECIALIZE_COST} fragments). No extra levels; ceilings unchanged.`, lang)}</p>`;
  if (on) {
    const s = skills.find((x) => x.skillId === on);
    return `${head}<p class="reborn-fragments-on" data-specialty-on="${esc(on)}">${L(`本周专精：${skillName(on, lang)}（${attrList(s?.attributes || [], lang)}）`, `Specialising this week: ${skillName(on, lang)} (${attrList(s?.attributes || [], lang)})`, lang)}</p>`;
  }
  const buttons = skills.map((s) => {
    const blocker = specializeBlocker(reborn, week, card, s.skillId);
    const why = blocker ? pick(SPECIAL_BLOCKER, blocker, lang) : "";
    return `<button type="button" class="btn small" data-specialize="${esc(s.skillId)}" ${blocker ? "disabled" : ""} title="${esc(why)}">${esc(skillName(s.skillId, lang))} → ${esc(attrList(s.attributes, lang))}</button>`;
  }).join(" ");
  const blocker = specializeBlocker(reborn, week, card, skills[0].skillId);
  return `${head}<div class="reborn-specialize">${buttons}</div>${blocker && blocker !== "not-owned" ? `<small> ${pick(SPECIAL_BLOCKER, blocker, lang)}</small>` : ""}`;
}

/** B234: how many skills the aim lists at once (the nearest ones: the panel is not the skill tree). */
const AIM_SHOWN = 4;

/** Aim a week's training at a skill he does not have yet (js/reborn/aim.js): one button per skill his ceilings reach, with the ratings it would train. Nothing to aim at = no block. */
function aimHtml(reborn, week, card, lang) {
  const ledger = fragmentLedger(reborn);
  const head = `<h4>${L("瞄准一个技能", "Aim at a skill", lang)}</h4>`;
  if (ledger.specialAttrs && activeSpecialty(reborn, week)) {
    return `${head}<p class="reborn-fragments-on" data-aim-on="${esc(ledger.specialSkill)}">${L(`本周瞄准：${skillName(ledger.specialSkill, lang)}（训练升级投向${attrList(ledger.specialAttrs, lang)}）`, `Aiming this week: ${skillName(ledger.specialSkill, lang)} (training levels go to ${attrList(ledger.specialAttrs, lang)})`, lang)}</p>`;
  }
  const targets = aimable(reborn, card).slice(0, AIM_SHOWN);
  if (!targets.length) return "";
  const buttons = targets.map((t) => {
    const blocker = aimBlocker(reborn, week, card, t.skillId);
    return `<button type="button" class="btn small" data-aim="${esc(t.skillId)}" ${blocker ? "disabled" : ""} title="${esc(blocker ? pick(SPECIAL_BLOCKER, blocker, lang) : "")}">${esc(skillName(t.skillId, lang))} → ${esc(attrList(t.attributes, lang))}</button>`;
  }).join(" ");
  const first = aimBlocker(reborn, week, card, targets[0].skillId);
  return `${head}<p class="tiny">${L(`本周训练的升级投向你离某个技能门槛还差的那几项能力（−${SPECIALIZE_COST} 碎片）。不增加升级次数，能力上限不变；只列出你的上限够得着的技能。`, `This week's training levels go to the ratings you still lack for a skill you can reach (−${SPECIALIZE_COST} fragments). No extra levels, ceilings unchanged; only skills your ceilings reach are listed.`, lang)}</p><div class="reborn-specialize">${buttons}</div>${first ? `<small> ${pick(SPECIAL_BLOCKER, first, lang)}</small>` : ""}`;
}

const SUMMER_BLOCKER = {
  "no-summer-growth": { zh: "你下赛季有真实数据，休赛期不另算成长", en: "Your next season is real data: no separate summer growth" },
  already: { zh: "这个休赛期已经买过了", en: "Already bought for this summer" },
  short: (price) => ({ zh: `需要 ${price} 个碎片`, en: `Needs ${price} fragments` }),
};

/** B234 B: a bigger summer (js/reborn/summerBoost.js), once a season, priced by age. Shown only when the summer applies to him: a block he could never use is not offered. */
function summerHtml(reborn, card, applies, lang) {
  if (!applies) return "";
  const age = card?.age;
  const price = summerBoostPrice(age);
  const head = `<h4>${L("加练休赛期", "A bigger summer", lang)}</h4>`;
  if (fragmentLedger(reborn).summerBoost) return `${head}<p class="reborn-fragments-on" data-summer-on>${L(`今年休赛期的成长点数 +${Math.round(SUMMER_BOOST * 100)}%（已买）`, `This summer's growth points +${Math.round(SUMMER_BOOST * 100)}% (bought)`, lang)}</p>`;
  const blocker = summerBoostBlocker(reborn, { applies, age });
  const why = blocker === "short" ? SUMMER_BLOCKER.short(price) : SUMMER_BLOCKER[blocker];
  return `${head}<p class="tiny">${L(`每个赛季一次：本赛季休赛期的成长点数 +${Math.round(SUMMER_BOOST * 100)}%（−${price} 碎片，年纪越小越贵但越值）。只是更快长，不会超过潜力上限。`, `Once a season: this summer's growth points +${Math.round(SUMMER_BOOST * 100)}% (−${price} fragments; costs more when young, and is worth more). Faster, never past your potential.`, lang)}</p><button type="button" class="btn small" data-summer-boost ${blocker ? "disabled" : ""} title="${esc(why ? why[lang === "en" ? "en" : "zh"] : "")}">${L(`买下 (−${price})`, `Buy (−${price})`, lang)}</button>`;
}

const STUDY_BLOCKER = {
  already: { zh: "本周已经在专项训练", en: "Already studying this week" },
  short: { zh: `需要 ${STUDY_COST} 个碎片`, en: `Needs ${STUDY_COST} fragments` },
  "bad-target": { zh: "这个动作现在不能专项训练", en: "This move can't be studied now" },
  "no-week": { zh: "赛季未开始", en: "No season yet" },
};

/** Skill study (M3a): sharpen a move he has, or go for one he could awaken. Nothing grants a move: the evidence still has to come from games. `mentor` (from mentorshipView) adds the "learn from the mentor" group — same slot, same cost, provenance "mentor". */
function studyHtml(reborn, week, card, lang, mentor = null) {
  const { practice, learn } = studyTargets(reborn, card);
  if (!practice.length && !learn.length && !mentor?.teachable?.length && !mentor?.paused) return "";
  // One line up front, the detail folded: the buttons are what the player came for (a 7-line wall pushed them off a phone screen).
  const head = `<h4>${L("技能专项训练", "Skill study", lang)}</h4><p class="tiny">${L(`每周一次，−${STUDY_COST} 碎片。不会直接给你技能，进度仍然要靠比赛。`, `Once a week, −${STUDY_COST} fragments. It never hands you a skill: progress still has to come from games.`, lang)}</p><details data-testid="study-rules"><summary>${L("两种专项训练分别做什么", "What the two kinds do", lang)}</summary><p class="tiny">${L(`练已有的动作：本周熟练度经验 ×${STUDY_XP_MULTIPLIER}。冲击新动作：本周觉醒只需 ${STUDY_QUALIFYING} 场达标（关键表现和能力门槛不变）。`, `Sharpen a move you have: this week its proficiency XP ×${STUDY_XP_MULTIPLIER}. Go for a new move: this week it needs only ${STUDY_QUALIFYING} qualifying games (the key performance and the ability gate are unchanged).`, lang)}</p></details>`;
  const on = activeStudy(reborn, week);
  if (on) {
    const what = on.kind === "practice" ? L(`熟练度经验 ×${STUDY_XP_MULTIPLIER}`, `proficiency XP ×${STUDY_XP_MULTIPLIER}`, lang)
      : on.kind === "mentor" ? L(`觉醒只需 ${STUDY_QUALIFYING} 场达标（跟师傅学）`, `awakening needs only ${STUDY_QUALIFYING} qualifying games (learning from your mentor)`, lang)
      : L(`觉醒只需 ${STUDY_QUALIFYING} 场达标`, `awakening needs only ${STUDY_QUALIFYING} qualifying games`, lang);
    return `${head}<p class="reborn-fragments-on" data-study-on="${esc(on.skillId)}" data-study-kind="${on.kind}">${L(`本周专项：${skillName(on.skillId, lang)}（${what}）`, `Studying this week: ${skillName(on.skillId, lang)} (${what})`, lang)}</p>`;
  }
  const group = (ids, title) => (ids.length ? `<p><small>${title}</small></p><div class="reborn-specialize">${ids.map((id) => {
    const blocker = studyBlocker(reborn, week, card, id);
    return `<button type="button" class="btn small" data-study="${esc(id)}" ${blocker ? "disabled" : ""} title="${esc(blocker ? pick(STUDY_BLOCKER, blocker, lang) : "")}">${esc(skillName(id, lang))}</button>`;
  }).join(" ")}</div>` : "");
  const blocker = studyBlocker(reborn, week, card, practice[0] || learn[0]);
  return `${head}${group(practice, L("练熟已有的动作", "Sharpen a move you have", lang))}${group(learn, L("冲击新动作", "Go for a new move", lang))}${mentorStudyHtml({ reborn, week, card, mentor, lang })}${blocker && blocker !== "bad-target" ? `<small> ${pick(STUDY_BLOCKER, blocker, lang)}</small>` : ""}`;
}

/** The season's legacy jersey: the player's own jersey for the collection, once per season. */
function legacyHtml(reborn, year, lang) {
  const blocker = legacyBlocker(reborn, year);
  const head = `<h4>${L("传承球衣", "Legacy jersey", lang)}</h4>`;
  if (blocker === "already") return `${head}<p class="reborn-fragments-on" data-legacy-owned>${L(`${year} 赛季的传承球衣已进入你的球衣收藏，可以在「我的篮球人生」穿上。`, `Your ${year} legacy jersey is in your collection; wear it in My World.`, lang)}</p>`;
  return `${head}<button type="button" class="btn small" data-buy-legacy ${blocker ? "disabled" : ""}>${L(`兑换本赛季球衣（−${LEGACY_COST} 碎片，外观收藏，商城不卖）`, `Redeem this season's jersey (−${LEGACY_COST} fragments, cosmetic, never sold in the Shop)`, lang)}</button>${blocker ? `<small> ${pick(LEGACY_BLOCKER, blocker, lang)}</small>` : ""}`;
}

/** Career honours: a button per title / frame; one the run hasn't earned yet says what it needs instead. */
function honoursHtml(reborn, lang) {
  const rows = LEGACY_UNLOCKS.map((u) => {
    const blocker = unlockBlocker(reborn, u.id);
    const name = u.kind === "title"
      ? L(`称号「${unlockLabel(u, lang)}」`, `Title "${unlockLabel(u, lang)}"`, lang)
      : L(`头像框「${unlockLabel(u, lang)}」`, `Frame "${unlockLabel(u, lang)}"`, lang);
    if (blocker === "already") return `<li data-unlock-owned="${esc(u.id)}">${esc(name)} · ${L("已兑换，可在「我的篮球人生」使用", "redeemed: use it in My World", lang)}</li>`;
    const why = blocker === "not-earned" ? L(`需要先${u.needs.zh}`, `Needs: ${u.needs.en}`, lang) : blocker === "short" ? L(`需要 ${u.cost} 个碎片`, `Needs ${u.cost} fragments`, lang) : "";
    return `<li><button type="button" class="btn small" data-buy-unlock="${esc(u.id)}" ${blocker ? "disabled" : ""}>${esc(name)}${L(`（−${u.cost}）`, ` (−${u.cost})`, lang)}</button>${why ? `<small> ${esc(why)}</small>` : ""}</li>`;
  }).join("");
  return `<h4>${L("职业荣誉", "Career honours", lang)}</h4><p class="tiny">${L("称号要先在比赛里真的做到，碎片只负责兑换。纯外观，商城不卖。", "A title needs the real thing first; fragments only redeem it. Cosmetic, never sold in the Shop.", lang)}</p><ul class="reborn-honours">${rows}</ul>`;
}

/** Balance + what fragments buy. `week` is the current season week, `card` the player's current card, `year` the season. `mentor` is the mentorship study props from mentorshipView (null when the experiment is off or there is no mentor). */
export function fragmentsPanelHtml({ reborn, week, card = null, year = null, lang = "zh", mentor = null, summerApplies = false } = {}) {
  const ledger = fragmentLedger(reborn);
  const blocker = intensiveBlocker(reborn, week);
  const on = ledger.intensiveWeek === week && reborn?.player?.training?.week === week;
  const status = on
    ? `<p class="reborn-fragments-on">${L(`本周强化训练已开启：训练经验 ×${INTENSIVE_XP_MULTIPLIER}（能力上限不变）`, `Intensive training on this week: training XP ×${INTENSIVE_XP_MULTIPLIER} (ceilings unchanged)`, lang)}</p>`
    : `<button type="button" class="btn" data-buy-intensive ${blocker ? "disabled" : ""} title="${blocker ? BLOCKER[blocker][lang === "en" ? "en" : "zh"] : ""}">${L(`强化训练（−${INTENSIVE_COST} 碎片，本周训练经验 ×${INTENSIVE_XP_MULTIPLIER}）`, `Intensive training (−${INTENSIVE_COST} fragments, this week's training XP ×${INTENSIVE_XP_MULTIPLIER})`, lang)}</button>${blocker ? `<small> ${BLOCKER[blocker][lang === "en" ? "en" : "zh"]}</small>` : ""}`;
  return `<section class="reborn-fragments"><h3>${L("职业碎片", "Career fragments", lang)} <strong data-fragment-balance>${ledger.balance}</strong></h3><p>${L("只能靠比赛表现获得：高光表现、宿敌对决获胜。", "Earned only by play: standout games and rivalry wins.", lang)}</p>${status}${specializeHtml(reborn, week, card, lang)}${aimHtml(reborn, week, card, lang)}${studyHtml(reborn, week, card, lang, mentor)}${summerHtml(reborn, card, summerApplies, lang)}${legacyHtml(reborn, year, lang)}${honoursHtml(reborn, lang)}</section>`;
}

/** Post-game lines: what this game paid and whether it trained intensively. */
export function fragmentsReportLines(report, lang = "zh") {
  const lines = [];
  for (const reason of report?.fragments?.reasons || []) {
    lines.push(L(`职业碎片 +1：${REASON[reason]?.zh || reason}`, `Career fragment +1: ${REASON[reason]?.en || reason}`, lang));
  }
  if (report?.specialty) {
    const attrs = attrList(report.specialtyAttrs || specializableSkills({ skills: [report.specialty] })[0]?.attributes || [], lang);
    lines.push(L(`本周技能专精：${skillName(report.specialty, "zh")}（训练升级投向${attrs}）`, `This week's specialisation: ${skillName(report.specialty, "en")} (training levels go to ${attrs})`, lang));
  }
  if (report?.study) {
    const what = report.study.kind === "practice" ? L(`熟练度经验 ×${STUDY_XP_MULTIPLIER}`, `proficiency XP ×${STUDY_XP_MULTIPLIER}`, lang)
      : report.study.kind === "mentor" ? L(`觉醒只需 ${STUDY_QUALIFYING} 场达标（跟师傅学）`, `awakening needs only ${STUDY_QUALIFYING} qualifying games (learning from your mentor)`, lang)
      : L(`觉醒只需 ${STUDY_QUALIFYING} 场达标`, `awakening needs only ${STUDY_QUALIFYING} qualifying games`, lang);
    lines.push(L(`本周技能专项：${skillName(report.study.skillId, "zh")}（${what}）`, `This week's skill study: ${skillName(report.study.skillId, "en")} (${what})`, lang));
  }
  if (report?.intensive) lines.push(L(`强化训练：本场训练经验 ×${INTENSIVE_XP_MULTIPLIER}`, `Intensive training: this game's training XP ×${INTENSIVE_XP_MULTIPLIER}`, lang));
  return lines;
}

/** Click on the intensive-training button: the new reborn state, or null when the click wasn't for it / it's blocked. */
export function intensiveClick(event, reborn, week) {
  if (!event?.target?.closest?.("[data-buy-intensive]")) return null;
  try {
    return buyIntensive(reborn, week);
  } catch (e) {
    console.warn(e);
    return null;
  }
}

/** Click on a specialisation button: the new reborn state, or null. */
export function specializeClick(event, reborn, week, card) {
  const button = event?.target?.closest?.("[data-specialize]");
  if (!button) return null;
  try {
    return buySpecialization(reborn, week, card, button.dataset.specialize);
  } catch (e) {
    console.warn(e);
    return null;
  }
}

/** Click on an aim button: the new reborn state, or null. */
export function aimClick(event, reborn, week, card) {
  const button = event?.target?.closest?.("[data-aim]");
  if (!button) return null;
  try {
    return buyAim(reborn, week, card, button.dataset.aim);
  } catch (e) {
    console.warn(e);
    return null;
  }
}

/** Click on the summer-boost button: the new reborn state, or null. `applies` is whether this summer's development applies to him. */
export function summerClick(event, reborn, card, applies) {
  if (!event?.target?.closest?.("[data-summer-boost]")) return null;
  try {
    return buySummerBoost(reborn, { applies, age: card?.age });
  } catch (e) {
    console.warn(e);
    return null;
  }
}

/** Click on the legacy-jersey button: the new reborn state (the jersey is in its collection), or null. */
export function legacyClick(event, reborn, year, week) {
  if (!event?.target?.closest?.("[data-buy-legacy]")) return null;
  try {
    return buyLegacyJersey(reborn, year, { week }).reborn;
  } catch (e) {
    console.warn(e);
    return null;
  }
}

/** Click on a skill-study button: the new reborn state, or null. */
export function studyClick(event, reborn, week, card) {
  const button = event?.target?.closest?.("[data-study]");
  if (!button) return null;
  try {
    return buyStudy(reborn, week, card, button.dataset.study);
  } catch (e) {
    console.warn(e);
    return null;
  }
}

/** Click on a career-honour button: the new reborn state, or null. */
export function unlockClick(event, reborn, year) {
  const button = event?.target?.closest?.("[data-buy-unlock]");
  if (!button) return null;
  try {
    return buyUnlock(reborn, button.dataset.buyUnlock, year);
  } catch (e) {
    console.warn(e);
    return null;
  }
}
