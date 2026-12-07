/**
 * B219 C: the shelf, on the Reborn career screen (between games, never in a decision). It shows ONLY when it matters: a free awakening is waiting behind a full
 * card, or something is already on the shelf. Rules and the reasons live in js/reborn/skillShelf.js; this file only says them and turns a click into the next run.
 * It reuses the loadout panel's classes, so the list, the rows and the 44px buttons look like the panel above it.
 */
import { esc } from "../../core/html.js";
import { SKILL_PACKS, MAX_SKILL_SLOTS, nonDuoSkillCount } from "../../data/skills.js";
import { skillNameL } from "../../i18n.js";
import { shelfOf, shelvable, shelve, unshelve, unshelveBlocker, waitingForSlot } from "../../reborn/skillShelf.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const name = (id, lang) => skillNameL(SKILL_PACKS[id]?.name || id, lang === "en" ? "en" : "zh");

const WHY = {
  "slots-full": ["技能槽已满，先空出一个", "The card is full: free a slot first"],
  body: ["他的身体已经留不住这个技能", "His body no longer keeps this skill"],
};

export function shelfHtml({ reborn, card, lang = "zh" } = {}) {
  const waiting = waitingForSlot(reborn, card);
  const shelved = shelfOf(reborn);
  if (!waiting.length && !shelved.length) return "";
  const names = (ids) => ids.map((id) => esc(name(id, lang))).join(L("、", ", ", lang));
  const parts = [`<section class="reborn-loadout reborn-shelf" data-testid="shelf"><h3>${L("技能槽", "Skill slots", lang)} · ${nonDuoSkillCount(card || {})}/${MAX_SKILL_SLOTS}</h3>`];
  if (waiting.length) {
    parts.push(
      `<p data-testid="shelf-waiting">${L(
        `一个免费觉醒正在等技能槽：${names(waiting)}。你的 ${MAX_SKILL_SLOTS} 个技能槽已满。把一个技能搁置，它会在你下一场有足够出场时间的比赛里觉醒；被搁置的技能仍算已掌握（不退碎片），有空槽时随时可以放回来。`,
        `A free awakening is waiting for a slot: ${names(waiting)}. All ${MAX_SKILL_SLOTS} skill slots are full. Shelve one skill and it awakens in your next game with real minutes; the shelved skill stays mastered (no refund) and can come back whenever a slot is free.`,
        lang,
      )}</p>`,
    );
    const rows = shelvable(reborn, card).map(
      (id) => `<li data-skill="${esc(id)}"><strong>${esc(name(id, lang))}</strong> <button type="button" class="btn" data-shelf="shelve" data-skill="${esc(id)}">${L("搁置", "Shelve", lang)}</button></li>`,
    );
    if (rows.length) parts.push(`<h4>${L("可以搁置的技能", "Skills you can shelve", lang)}</h4><ul data-testid="shelf-candidates">${rows.join("")}</ul>`);
  }
  if (shelved.length) {
    const rows = shelved.map((id) => {
      const blocker = unshelveBlocker(reborn, card, id);
      const why = blocker ? L(...WHY[blocker], lang) : "";
      return `<li data-skill="${esc(id)}" data-shelved="true"><strong>${esc(name(id, lang))}</strong> <span class="reborn-loadout-status">${L("已搁置（仍算已掌握）", "Shelved (still mastered)", lang)}</span> `
        + `<button type="button" class="btn" data-shelf="unshelve" data-skill="${esc(id)}"${blocker ? ` disabled title="${esc(why)}"` : ""}>${blocker === "slots-full" ? L("槽位已满", "Slots full", lang) : L("放回", "Bring back", lang)}</button></li>`;
    });
    parts.push(`<h4>${L("搁置架", "On the shelf", lang)} · ${shelved.length}</h4><ul data-testid="shelf-list">${rows.join("")}</ul>`);
  }
  parts.push("</section>");
  return parts.join("");
}

/** A shelve / bring-back click -> the next run (the shelf lives on `reborn.player.skillShelf`), or null if it changed nothing. */
export function shelfClick(event, reborn, card) {
  const btn = event.target.closest?.("[data-shelf]");
  if (!btn || !reborn?.player || btn.disabled) return null;
  const id = btn.dataset.skill;
  const next = btn.dataset.shelf === "shelve" ? shelve(reborn, id) : unshelveBlocker(reborn, card, id) ? reborn : unshelve(reborn, card, id);
  return next === reborn ? null : next;
}
