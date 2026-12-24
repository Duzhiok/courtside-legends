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
  const labels = focus.map((id) => `<span class="nowrap">${escapeHtml(NEED_LABELS[id][en ? 1 : 0])}</span>`).join(" · ");
  return `${en ? "Character (game inference)" : "性格倾向（游戏推断）"}: ${labels}`;
}
