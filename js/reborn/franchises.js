/**
 * Franchise lineage for Player Reborn's multi-season schedule.
 *
 * The Reborn schedule is built on the 29 team ids of the 1996-97 league (REBORN_TEAM_IDS), and those ids stay the stable identity of a
 * franchise for the whole run: standings, rivalry records and game ids all use them. The roster data, though, names a franchise by the
 * code it used THAT season. Once the run moves past 1997 the two disagree (the Bullets became the Wizards in 1998, the Grizzlies left
 * Vancouver in 2002, ...), and a roster looked up by the old id is EMPTY: the game is then played against nobody (0-0, no minutes).
 *
 * The table that says which roster code a stable id has from which season on is reborn/teamCodes.js (re-exported below); this file adds the
 * league layout (who is in the league, which conference) on top of it.
 */
import { REBORN_EAST_IDS, REBORN_WEST_IDS } from "./teamCodes.js";

// The lineage table itself lives in teamCodes.js (identity.js reads it too, and must not import this file).
export { FRANCHISE_CODES, rosterCode, stableTeamId } from "./teamCodes.js";

/**
 * Franchises that join the league AFTER 1997. They are scheduled only from `from` on and are never a starting team for a new run
 * (REBORN_TEAM_IDS stays the 29 franchises of 1996-97, which is what creation and identity validation use).
 * The roster data holds exactly one more club from 2005 on (30, then the stray "NBA" bucket, which is not a team).
 */
export const EXPANSION_FRANCHISES = Object.freeze([Object.freeze({ id: "CHA", from: 2005, conference: "east" })]);

/**
 * The 1996-97 franchises that did not exist yet before this season (roster.json season = end year). The league of 1985-86 has the other 23
 * clubs, grows to 25 in 1989, 27 in 1990 and is the full 29 from 1996: the same counts as the roster data and data/historicalSeasons.js.
 */
export const FOUNDING_SEASONS = Object.freeze({ CHH: 1989, MIA: 1989, MIN: 1990, ORL: 1990, TOR: 1996, VAN: 1996 });
const existsIn = (id, year) => year >= (Object.hasOwn(FOUNDING_SEASONS, id) ? FOUNDING_SEASONS[id] : 0);

/** The teams in the league in a season, in a stable order: the 29 of 1996-97 first (so schedules from 1996 are exactly what they were), then expansion teams. A season before 1996 simply has fewer of the 29. */
export function leagueLayout(season) {
  // B399: every caller passes an integer season year (REBORN_SEASON, seasonYear, year + 1).
  // A corrupt season ("1997", true, null, Infinity, 1997.5) must not coerce into a fabricated
  // league; it reads as the empty layout NaN already produced.
  if (!Number.isInteger(season)) return { teamIds: [], eastIds: [], westIds: [], confById: {} };
  const year = season;
  const joined = EXPANSION_FRANCHISES.filter((f) => year >= f.from);
  const eastIds = [...REBORN_EAST_IDS.filter((id) => existsIn(id, year)), ...joined.filter((f) => f.conference === "east").map((f) => f.id)];
  const westIds = [...REBORN_WEST_IDS.filter((id) => existsIn(id, year)), ...joined.filter((f) => f.conference === "west").map((f) => f.id)];
  const confById = Object.fromEntries([...eastIds.map((id) => [id, "east"]), ...westIds.map((id) => [id, "west"])]);
  return { teamIds: [...eastIds, ...westIds], eastIds, westIds, confById };
}
