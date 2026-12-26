/** Shared fixture for the free-agent window tests (B400): a four-club league, T3 the user's, every club with 10 men and room under the cap. */
import { createLeagueCareer } from "../../js/modes/leagueCareer.js";
import { openFreeAgency } from "../../js/modes/careerFreeAgency.js";
import { card } from "./lockerRoomFixture.js";

export const IDS = ["T0", "T1", "T2", "T3"];
export const YEAR = 2031;

/** A man who wants a winner: old, rated high, a winning player (what playerNeeds reads for "championship"). */
export const titleChaser = (id, ovr = 85) => ({ ...card(id, ovr), age: 33, intangibles: { winningImpact: 100 }, salary: 120 });
/** A man who wants money (ego high, team low: what playerNeeds reads for "financial"). */
export const moneyMan = (id, ovr = 85) => ({ ...card(id, ovr), age: 27, personality: { ego: 100, team: 0 }, salary: 120 });

const club = (id, { size = 10, salary = 100 } = {}) => ({
  id, name: `Club ${id}`, isCpu: id !== "T3",
  players: Array.from({ length: size }, (_, i) => ({ ...card(`${id}-p${i}`, 90 - i * 4), salary })),
});

/** The league as it stands when the new season opens: `sizes`/`salaries` shape each club, `free` are the men on the shelf. */
export function league({ sizes = {}, salaries = {}, free = [] } = {}) {
  return createLeagueCareer({
    kind: "franchise", careerId: "fa", contracts: true,
    season: {
      phase: "regular", year: YEAR, userTeamId: "T3", league: { teamIds: IDS },
      teams: Object.fromEntries(IDS.map((id) => [id, club(id, { size: sizes[id], salary: salaries[id] })])),
      standings: Object.fromEntries(IDS.map((id) => [id, { w: 0, l: 0, pf: 0, pa: 0, streak: 0, last10: [] }])),
      schedule: [], playerSeason: {}, tradeLog: [], freeAgents: free,
    },
  });
}

/** The league with the window open for `men` (each walked from `from[id]`), the clubs having won this share of last season. */
export function windowOpen(men, { from = {}, records = { T0: 0.8, T1: 0.6, T2: 0.4, T3: 0.2 }, ...options } = {}) {
  const career = league({ ...options, free: men });
  const working = structuredClone(career);
  return openFreeAgency(working, { leavers: men, from: Object.fromEntries(men.map((man) => [man.bref, from[man.id] ?? null])), records });
}
