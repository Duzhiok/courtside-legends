/**
 * The one line that says what stands out about a player's character (GM1, B273). The development panel and the locker room both print it,
 * so it is built here once. It is always flagged as the game's inference, never a claim about the person.
 *
 * Each label is kept whole (class "nowrap", styled where the line is shown): on a phone a label would otherwise break in the middle of
 * itself ("Wants to | grow", "金钱 | 导向").
 */
import { esc as escapeHtml } from "../core/html.js";
import { NEED_LABELS } from "../engine/playerNeeds.js";

export function needsLineHtml(focus, lang) {
  const en = lang === "en";
  // Corrupt focus (B405): only real string ids naming a known need render a label; unknown/prototype/non-string
  // ids and unreadable entries are dropped, never coerced into a character claim. Nothing valid -> "" (no
  // prefix-only line), so callers print an empty slot instead of an inference about nobody.
  const labels = [];
  let count = 0;
  try { count = Array.isArray(focus) ? focus.length : 0; } catch { count = 0; }
  if (count > 0) {
    for (let i = 0; i < count; i++) {
      let id;
      try { id = focus[i]; } catch { continue; }
      if (typeof id === "string" && Object.hasOwn(NEED_LABELS, id)) {
        labels.push(`<span class="nowrap">${escapeHtml(NEED_LABELS[id][en ? 1 : 0])}</span>`);
      }
    }
  }
  if (!labels.length) return "";
  return `${en ? "Character (game inference)" : "性格倾向（游戏推断）"}: ${labels.join(" · ")}`;
}
