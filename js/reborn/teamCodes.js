/**
 * Team codes across seasons: the one table that says which roster code a stable Reborn team id has in a season, and back.
 *
 * Stable ids are the 29 franchises of 1996-97 (identity.js REBORN_TEAM_IDS) and stay a franchise's identity for a whole run: standings, rivalry
 * records and game ids use them. The roster data names a club by the code it used THAT season (the Bullets became the Wizards in 1998, the
 * Grizzlies left Vancouver in 2002, ...). Split out of franchises.js so identity.js can read it without a circular import.
 *
 * Derived from the roster data itself (the code whose previous-season players carried over) and checked against league history;
 * tests/rebornFranchises.test.js asserts every id has a full roster in every season from 1997 on, so a data change that breaks the table fails loudly.
 * Deliberately not js/data/franchises.js: that table is a year-less set of every code a modern club ever used (Legend Mode).
 */

/** 1996-97 alignment, the stable ids of the 29 franchises (roster.json season=1997 team codes). Clubs that joined later are in franchises.js. */
export const REBORN_EAST_IDS = Object.freeze([
  "ATL", "BOS", "CHH", "CHI", "CLE", "DET", "IND", "MIA", "MIL", "NJN", "NYK", "ORL", "PHI", "TOR", "WSB",
]);
export const REBORN_WEST_IDS = Object.freeze([
  "DAL", "DEN", "GSW", "HOU", "LAC", "LAL", "MIN", "PHO", "POR", "SAC", "SAS", "SEA", "UTA", "VAN",
]);
export const REBORN_TEAM_IDS = Object.freeze([...REBORN_EAST_IDS, ...REBORN_WEST_IDS]);

/** stable id -> [[first season (roster.json season = end year) of the code, code], ...] in order. */
const lineage = (steps) => Object.freeze(steps.map((step) => Object.freeze(step)));
export const FRANCHISE_CODES = Object.freeze({
  WSB: lineage([[1998, "WAS"]]),
  VAN: lineage([[2002, "MEM"]]),
  CHH: lineage([[2003, "NOH"], [2006, "NOK"], [2008, "NOH"], [2014, "NOP"]]),
  SEA: lineage([[2009, "OKC"]]),
  NJN: lineage([[2013, "BRK"]]),
  // The Charlotte expansion team (Bobcats, 2005; Hornets again from 2015). NOT the old Charlotte Hornets (CHH), which is the New Orleans line above.
  CHA: lineage([[2005, "CHA"], [2008, "CHR"], [2011, "CHA"], [2015, "CHO"]]),
});

/** The roster code of a Reborn team id in a season. An id with no lineage (or a season before its first change) is its own code. */
export function rosterCode(teamId, season) {
  // Only a real string id names a club (a coerced ["WSB"]/{toString} must not borrow WSB's lineage,
  // and a prototype key like "constructor" is an unknown id, not a lineage). A corrupt season
  // applies no lineage step, the same as a season before the first change.
  if (typeof teamId !== "string") return "";
  const steps = Object.hasOwn(FRANCHISE_CODES, teamId) ? FRANCHISE_CODES[teamId] : null;
  if (!steps) return teamId;
  const year = Number.isFinite(season) ? season : NaN;
  let code = teamId;
  for (const [from, next] of steps) if (year >= from) code = next;
  return code;
}

/**
 * The stable id of the club a roster row names in a season: the inverse of rosterCode. Rows of a season before any change already carry the
 * stable id; a code that no stable id uses that season (the stray "NBA" bucket, a club that is not in the 29) comes back unchanged.
 */
export function stableTeamId(code, season) {
  if (typeof code !== "string") return "";
  const own = Object.keys(FRANCHISE_CODES).find((id) => rosterCode(id, season) === code);
  return own || code;
}
