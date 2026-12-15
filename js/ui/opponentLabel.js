/**
 * The internal opponent key "SEA|2008" as a name a player can read: "2008 超音速" / "2008 SuperSonics".
 * An abbreviation with no known name stays as the abbreviation. Shared by the hosted-league panel and
 * the player detail page's hosted highlights section (B183 slice 5), which store the key, not prose.
 */
import { TEAM_NAMES_ZH } from "../data/legends.js";
import { teamNameL } from "../i18n.js";

export function opponentLabel(key, lang) {
  const [abbr, season] = String(key ?? "").split("|");
  const zh = TEAM_NAMES_ZH[abbr];
  const name = zh ? teamNameL(zh, lang) : abbr;
  return season ? `${season} ${name}` : name;
}
