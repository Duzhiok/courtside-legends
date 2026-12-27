/**
 * The internal opponent key "SEA|2008" as a name a player can read: "2008 超音速" / "2008 SuperSonics".
 * An abbreviation with no known name stays as the abbreviation. Shared by the hosted-league panel and
 * the player detail page's hosted highlights section (B183 slice 5), which store the key, not prose.
 */
import { TEAM_NAMES_ZH } from "../data/legends.js";
import { teamNameL } from "../i18n.js";

export function opponentLabel(key, lang) {
  // B402: only a real string key labels an opponent — coercion (toString/array/
  // number/boolean/Symbol) must not fabricate a label and a throwing toString
  // must not propagate. Prototype keys ("__proto__"/"constructor"/"toString")
  // are unknown abbreviations, not names; only a 4-digit season segment (the
  // stored key shape, and nothing after it) prefixes the name.
  if (typeof key !== "string" || !key) return "";
  const parts = key.split("|");
  const abbr = parts[0];
  // B454: an abbreviation is a short word-character token; an unbounded,
  // whitespace-padded or HTML-carrying segment is corrupt, not a label.
  if (!/^[A-Za-z0-9_]{1,16}$/.test(abbr)) return "";
  const season = parts.length === 2 && /^\d{4}$/.test(parts[1]) ? parts[1] : "";
  const zh = Object.hasOwn(TEAM_NAMES_ZH, abbr) ? TEAM_NAMES_ZH[abbr] : null;
  const name = typeof zh === "string" && zh ? teamNameL(zh, lang) : abbr;
  return season ? `${season} ${name}` : name;
}
