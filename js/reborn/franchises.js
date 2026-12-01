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
import { REBORN_EAST_IDS, REBORN_WEST_IDS } from "./identity.js";

// The lineage table itself lives in teamCodes.js (identity.js reads it too, and must not import this file).
export { FRANCHISE_CODES, rosterCode, stableTeamId } from "./teamCodes.js";

/**
 * Franchises that join the league AFTER 1997. They are scheduled only from `from` on and are never a starting team for a new run
 * (REBORN_TEAM_IDS stays the 29 franchises of 1996-97, which is what creation and identity validation use).
 * The roster data holds exactly one more club from 2005 on (30, then the stray "NBA" bucket, which is not a team).
 */
export const EXPANSION_FRANCHISES = Object.freeze([{ id: "CHA", from: 2005, conference: "east" }]);

/** The teams in the league in a season, in a stable order: the 29 of 1996-97 first (so schedules before any expansion are exactly what they were), then expansion teams. */
export function leagueLayout(season) {
  const year = Number(season);
  const joined = EXPANSION_FRANCHISES.filter((f) => year >= f.from);
  const eastIds = [...REBORN_EAST_IDS, ...joined.filter((f) => f.conference === "east").map((f) => f.id)];
  const westIds = [...REBORN_WEST_IDS, ...joined.filter((f) => f.conference === "west").map((f) => f.id)];
  const confById = Object.fromEntries([...eastIds.map((id) => [id, "east"]), ...westIds.map((id) => [id, "west"])]);
  return { teamIds: [...eastIds, ...westIds], eastIds, westIds, confById };
}
