/**
 * Player age resolution (A-P2-6 residue): a pure data rule, not a mode rule.
 *
 * Moved verbatim from js/modes/playerDevelopment.js. The career layer
 * (gameGoals, playerGrowth) used to import `resolvedAge` from modes/, which
 * is the wrong direction for a shared pure helper — career and modes both
 * read it, so it lives in the data layer with the other pure player rules
 * (playerMinutes.js, epiphany.js). js/modes/playerDevelopment.js re-exports
 * it so that module's public API is unchanged.
 */
import { estimateAge } from "./careerArc.js";

/**
 * A player's age for growth/goal rules: the card's own `age` when present,
 * otherwise the estimate from their real career span (data/careerArc.js).
 */
export function resolvedAge(player) {
  // Only a positive finite number or a decimal numeric string ("31", pinned
  // behaviour) is an age: "" / " " / true / [] would coerce to 0/1, "0x1F" /
  // "1e2" to a fabricated 31/100, and a negative age is no age at all — all
  // fall back to the career-span estimate instead (B352, B408).
  let raw;
  try { raw = player?.age; } catch { raw = undefined; }
  const age = typeof raw === "number" ? raw
    : typeof raw === "string" && /^\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw)
    : NaN;
  if (Number.isFinite(age) && age > 0) return age;
  // The estimate itself can be poisoned by a corrupt card (a prototype bref
  // reads BIRTH_YEAR's inherited constructor and yields NaN; a throwing
  // bref/season getter throws): degrade to estimateAge's own default, 26.
  try {
    const estimate = estimateAge(player);
    return Number.isFinite(estimate) ? estimate : 26;
  } catch {
    return 26;
  }
}
