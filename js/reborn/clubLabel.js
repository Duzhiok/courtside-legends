/**
 * What a player SEES for a club in a season: its abbreviation and its name that year.
 *
 * The engine, the save and the schedule use the stable team id (the franchise of 1996-97: WSB, VAN, CHH, ...); the roster data uses the code
 * a club had that season (teamCodes.js). Neither is what a fan calls the club in a given year, so every text a player reads goes through here:
 * the Wizards are the Bullets (WSB) up to 1997 and the Wizards (WAS) from 1998; the Grizzlies are in Vancouver (VAN) up to 2001 and in Memphis
 * (MEM) from 2002; and so on. Display only: nothing here changes an identity, a save or a game id.
 *
 * Only franchises that moved or were renamed need rows; every other club keeps its id as abbreviation and its nickname from data/franchises.js.
 * The roster data's own team names are not used for the moved clubs: they are wrong in places (the 2005-2013 Charlotte Bobcats are labelled
 * "Hornets", the New Orleans club is "黄蜂/鹈鹕" for ten years).
 */
import { FRANCHISES } from "../data/franchises.js";

/**
 * stable id -> [[first season (roster.json season = end year), abbreviation, English name, Chinese name], ...] in order. Same season keys as
 * FRANCHISE_CODES (teamCodes.js), except that a club renamed with no change of roster code gets a row of its own.
 */
export const CLUB_HISTORY = Object.freeze(Object.fromEntries(Object.entries({
  WSB: [[0, "WSB", "Washington Bullets", "华盛顿子弹"], [1998, "WAS", "Washington Wizards", "华盛顿奇才"]],
  VAN: [[0, "VAN", "Vancouver Grizzlies", "温哥华灰熊"], [2002, "MEM", "Memphis Grizzlies", "孟菲斯灰熊"]],
  CHH: [
    [0, "CHH", "Charlotte Hornets", "夏洛特黄蜂"],
    [2003, "NOH", "New Orleans Hornets", "新奥尔良黄蜂"],
    [2006, "NOK", "New Orleans/Oklahoma City Hornets", "新奥尔良/俄克拉荷马城黄蜂"],
    [2008, "NOH", "New Orleans Hornets", "新奥尔良黄蜂"],
    [2014, "NOP", "New Orleans Pelicans", "新奥尔良鹈鹕"],
  ],
  SEA: [[0, "SEA", "Seattle SuperSonics", "西雅图超音速"], [2009, "OKC", "Oklahoma City Thunder", "俄克拉荷马城雷霆"]],
  NJN: [[0, "NJN", "New Jersey Nets", "新泽西篮网"], [2013, "BRK", "Brooklyn Nets", "布鲁克林篮网"]],
  // The Charlotte expansion club: the Bobcats 2005-2014, the Hornets again from 2015. Its roster codes (CHA, CHR, CHA, CHO) differ, its abbreviation does not.
  CHA: [[0, "CHA", "Charlotte Bobcats", "夏洛特山猫"], [2015, "CHA", "Charlotte Hornets", "夏洛特黄蜂"]],
}).map(([id, rows]) => [id, Object.freeze(rows.map((row) => Object.freeze(row)))])));

const NICKNAMES = Object.freeze(Object.fromEntries(FRANCHISES.map((f) => [f.id, Object.freeze({ en: f.nameEn || f.id, zh: f.name })])));

// Corrupt-input guards (B415): only a real string id names a club (["WSB"] / toString objects / numbers /
// Symbols fabricate nothing), table lookups are own-key (constructor/__proto__/toString are unknown clubs,
// not inherited values), and only a real finite season picks an era — a coerced season reads as no season.
function rowFor(teamId, season) {
  if (typeof teamId !== "string" || !Object.hasOwn(CLUB_HISTORY, teamId)) return null;
  const rows = CLUB_HISTORY[teamId];
  let hit = rows[0];
  if (typeof season === "number" && Number.isFinite(season)) for (const row of rows) if (season >= row[0]) hit = row;
  return hit;
}

/** The abbreviation a player sees for a stable team id in a season. Without a season (or for an unknown id) the id itself. */
export function clubCode(teamId, season) {
  if (typeof teamId !== "string" || !teamId) return "";
  return rowFor(teamId, season)?.[1] || teamId;
}

/** The club's name that season ("Washington Bullets", "温哥华灰熊"); a club that never moved is its nickname ("Lakers"); anything unknown is its code. */
export function clubName(teamId, season, lang = "en") {
  if (typeof teamId !== "string" || !teamId) return "";
  const row = rowFor(teamId, season);
  if (row) return lang === "zh" ? row[3] : row[2];
  const nick = Object.hasOwn(NICKNAMES, teamId) ? NICKNAMES[teamId] : null;
  const name = nick ? (lang === "zh" ? nick.zh : nick.en) : null;
  return typeof name === "string" && name ? name : teamId;
}
