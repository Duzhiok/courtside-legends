/**
 * Which value badge a player may show, and to whom.
 *
 * 妖人 (a bargain) and 高薪低能 (an overpaid let-down) are both hidden facts. Print either on
 * a card you can still pick or buy and the game is solved: nobody picks the let-down, and the
 * bargain stops being a find. So:
 *   - not owned, not scouted  → nothing
 *   - not owned, scout bought → the scout reveals what it can see: the finds, and the traps
 *   - owned                   → you have found out: the let-down is shown
 */
import { scoutLabel, valueLabel } from "../data/intangibles.js";

export function valueBadge(player, options = {}) {
  // Corrupt player/options (null options used to throw on destructure, a throwing
  // valueArchetype getter penetrated via valueLabel) show no badge, never a fabricated one.
  try {
    return valueBadgeInner(player, options);
  } catch {
    return null;
  }
}

function valueBadgeInner(player, options) {
  if (!player || typeof player !== "object") return null;
  const { owned = false, scouted = false, lang = "zh" } =
    options && typeof options === "object" ? options : {};
  const trap = valueLabel(player, lang);
  const trapBadge = trap ? { text: trap, cls: player.valueArchetype } : null;
  if (owned) return trapBadge;
  if (!scouted) return null;
  const find = scoutLabel(player, lang);
  // Same mapping as before (bargain → "bargain", otherwise "bench-bandit"),
  // keyed on the archetype instead of the Chinese label text so it survives translation.
  if (find) return { text: find, cls: player.valueArchetype === "bargain" ? "bargain" : "bench-bandit" };
  return trapBadge;
}

// The only cls/text pairs valueBadge can produce (css: .value-badge.* in style.css;
// text from valueLabel/scoutLabel). Anything else is corrupt input: render nothing
// rather than a fabricated "undefined" span or unsanitized cls/text injection.
const BADGE_CLASSES = new Set(["overpaid", "bargain", "bench-bandit"]);
const BADGE_TEXTS = new Set(["高薪低能", "妖人", "板凳匪徒", "Overpaid", "Gem", "Bench bandit"]);

export function valueBadgeHtml(badge) {
  try {
    if (!badge || typeof badge !== "object") return "";
    if (!BADGE_CLASSES.has(badge.cls) || !BADGE_TEXTS.has(badge.text)) return "";
    return `<span class="value-badge ${badge.cls}">${badge.text}</span>`;
  } catch {
    return "";
  }
}
