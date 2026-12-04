/**
 * Skill-preparation stages and the one-time mastery feedback (Task B). Rules live in js/reborn/skillStage.js; this file is words and HTML only.
 *
 * Nothing here pops up or blocks: the banner sits in the same report area as the awakening banner, so fast-forward and auto mode just collect lines there and the
 * player reads them afterwards. A line is built from what changed in ONE settle or ONE click and the view drops it with the next game, so a refresh never repeats it.
 */
import { esc } from "../../core/html.js";
import { SKILL_PACKS } from "../../data/skills.js";
import { skillNameL } from "../../i18n.js";
import { masterySourceOf } from "../../reborn/skillStage.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const name = (id, lang) => esc(skillNameL(SKILL_PACKS[id]?.name || id, lang === "en" ? "en" : "zh"));
const effect = (id, lang) => esc(L(SKILL_PACKS[id]?.desc || "", SKILL_PACKS[id]?.descEn || "", lang));

/** Where an owned skill came from, in words (null source: innate or awakened before the tree existed). */
export function sourceLabel(source, lang = "zh") {
  if (source === "tree") return L("碎片解锁", "unlocked with fragments", lang);
  if (source === "evidence") return L("比赛证据觉醒", "awakened by play", lang);
  if (source === "mentor") return L("导师传承", "taught by a mentor", lang);
  return L("天生或早先觉醒", "innate or awakened earlier", lang);
}

/** The short status line under a skill in the tree: "" when there is nothing to say (nothing invested, or blocked: the reason line already says why). */
export function stageText(s, lang = "zh", { source = null } = {}) {
  if (!s) return "";
  switch (s.stage) {
    case "preparing": return L(`研习中 ${s.paid} / ${s.cost}`, `Preparing ${s.paid} / ${s.cost}`, lang);
    case "waiting-ability": return L("碎片已付清，等待能力达标", "Fully paid, waiting for the rating", lang);
    case "waiting-prerequisite": return L("等待前置技能", "Waiting for the earlier skill", lang);
    case "waiting-slot": return L("条件已齐，技能槽已满：碎片保留，空出槽位即可掌握", "All set, but the skill slots are full: your fragments stay, take it when a slot opens", lang);
    case "ready": return s.left > 0
      ? L(`条件已齐，再投 ${s.left} 碎片即可掌握`, `All set: ${s.left} more fragment${s.left === 1 ? "" : "s"} to take it`, lang)
      : L("条件已齐，可直接掌握，无需再付碎片", "All set: take it now, nothing more to pay", lang);
    case "owned": return `${L("已掌握", "Mastered", lang)} · ${L("来源：", "Source: ", lang)}${sourceLabel(source, lang)}`;
    default: return "";
  }
}

/** The empty note set a view keeps between games. */
export const emptySkillNotes = () => ({ mastered: [], refunded: [], ready: [], completed: [] });

/** True when there is something to say. */
export const hasSkillNotes = (n) => !!n && ["mastered", "refunded", "ready", "completed"].some((k) => n[k]?.length);

/**
 * The banner: `mastered` `[{ skillId, source, paid }]` (taken in the tree), `refunded` `[{ skillId, paid }]` (came by play / a mentor, prepared fragments given back),
 * `ready` `[{ skillId, left }]` (a prepared skill just became takeable), `completed` `[{ skillId, ready }]` (the last prepared fragment just went in).
 */
export function skillMasteryBannerHtml({ notes, reborn = null, lang = "zh" } = {}) {
  if (!hasSkillNotes(notes)) return "";
  const lines = [];
  for (const m of notes.mastered || []) {
    // Result first (that it is his, and which), the move's own words next, the money last: name and outcome are what a phone reader wants.
    const credit = m.paid > 0
      ? `<p class="skill-mastery-credit">${L(`研习抵扣：${m.paid} 枚预研习碎片已计入价格`, `Preparation credit: ${m.paid} prepared fragment${m.paid === 1 ? "" : "s"} counted toward the price`, lang)}</p>`
      : "";
    lines.push(`<div class="skill-mastery-card" data-testid="skill-mastered" data-skill="${esc(m.skillId)}">`
      + `<p class="skill-mastery-kicker">✦ ${L("已掌握新技能", "New skill mastered", lang)}</p>`
      + `<p class="skill-mastery-name"><strong>${name(m.skillId, lang)}</strong></p>`
      + `<p class="skill-mastery-desc">${effect(m.skillId, lang)}</p>`
      + `<p class="skill-mastery-source">${L("获取来源：", "Source: ", lang)}${sourceLabel(m.source || "tree", lang)}</p>${credit}</div>`);
  }
  for (const r of notes.refunded || []) {
    const road = sourceLabel(reborn ? masterySourceOf(reborn, r.skillId) : null, lang);
    const text = lang === "en"
      ? `Preparation refunded: ${name(r.skillId, lang)} ${r.paid} fragment${r.paid === 1 ? "" : "s"} (you got this skill another way: ${road})`
      : `研习碎片退回：${name(r.skillId, lang)} ${r.paid} 个（这个技能已通过${road}得到）`;
    lines.push(`<p data-testid="skill-refunded" data-skill="${esc(r.skillId)}">↩ ${text}</p>`);
  }
  for (const c of notes.completed || []) {
    lines.push(`<p data-testid="skill-prep-completed" data-skill="${esc(c.skillId)}">◎ ${L("研习完成：", "Preparation complete: ", lang)}${name(c.skillId, lang)} — ${c.ready ? L("条件已齐，可以直接掌握，无需再付碎片", "all set, take it now, nothing more to pay", lang) : L("碎片已付清，等能力和前置达标后即可掌握", "fully paid; it is yours once the rating and the earlier skill are there", lang)}</p>`);
  }
  for (const r of notes.ready || []) {
    lines.push(`<p data-testid="skill-ready" data-skill="${esc(r.skillId)}">◎ ${L("可以掌握：", "Ready to take: ", lang)}${name(r.skillId, lang)} — ${r.left > 0 ? L(`再投 ${r.left} 碎片`, `${r.left} more fragment${r.left === 1 ? "" : "s"}`, lang) : L("碎片已付清，无需再付", "already paid, nothing more to pay", lang)}</p>`);
  }
  return `<section class="reborn-skill-mastery" data-testid="skill-mastery-banner"><h3>${L("技能研习", "Skill preparation", lang)}</h3>${lines.join("")}</section>`;
}
