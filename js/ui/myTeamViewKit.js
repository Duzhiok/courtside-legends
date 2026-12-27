/** Small helpers shared by the My Team clubhouse views. Pure, no DOM. */
import { esc } from "../core/html.js";
export { esc };

// Only a real string is a name (B404): a corrupt non-string name must render
// empty, never coerced text ("123" / "[object Object]" / a toString result),
// and a throwing getter reads as missing so the en fallback still applies.
// B457: a name over 256 chars is corrupt too (real names are far shorter) and
// reads as missing rather than rendering unbounded text into every view.
const nameOf = (fn) => {
  try {
    const value = fn();
    return typeof value === "string" && value.length <= 256 ? value : "";
  } catch {
    return "";
  }
};


/**
 * A player's name as it should be drawn. NFC-normalised: some roster names are stored decomposed ("Jokic" + a combining
 * acute), which several fonts render as a stray "´" next to the letter instead of one "ć".
 */
export function displayName(card, lang) {
  const raw = (lang === "en" ? nameOf(() => card?.nameEn) : "") || nameOf(() => card?.name);
  return raw.normalize("NFC");
}
