/** Shared by the recruiting and networking tests (B400-R1/R2): the man to follow, and a career with real schedule nights and stat rows. */
import { card } from "./lockerRoomFixture.js";

export const MAN = "T0-p1"; // on T0, a CPU club; T3 is the user's.

/** A copy of the career with real schedule nights ([home, away, played]) and the stat rows the season engine writes ({club, bref, gp}). */
export function playing(career, { nights = [], rows = [], dayIndex = nights.length, year = career.season.year } = {}) {
  const next = structuredClone(career);
  next.season.year = year;
  next.season.dayIndex = dayIndex;
  next.season.schedule = nights.map((night) => night.map(([homeId, awayId, played]) => ({ homeId, awayId, played })));
  next.season.playerSeason = Object.fromEntries(rows.map(([teamId, bref, gp]) => [`${teamId}:${bref}`, { teamId, bref, stats: { gp, min: gp * 20, pts: gp * 10, reb: gp * 4, ast: gp * 2 } }]));
  return next;
}
export const faceT0 = { nights: [[["T3", "T0", true]]], rows: [["T0", MAN, 1]] };

/**
 * The same career with a league wide enough for the game to read a role baseline (12 more clubs of 10 men: the top five get 30 minutes in 30 games, ranks 6-8 get 20,
 * the rest 5), and the man `MAN` (rank 2 on T0) given `minutes` a game over 30 games. Keeps whatever rows the career already has.
 */
export function withBaseline(career, { minutes = 30 } = {}) {
  const next = structuredClone(career);
  const season = next.season;
  for (let t = 4; t < 16; t += 1) {
    const id = `T${t}`;
    season.teams[id] = { id, name: `Club ${id}`, isCpu: true, players: Array.from({ length: 10 }, (_, i) => ({ ...card(`${id}-p${i}`, 90 - i * 4), salary: 100 })) };
    season.league.teamIds = [...season.league.teamIds, id];
    season.standings[id] = { w: 0, l: 0, pf: 0, pa: 0, streak: 0, last10: [] };
  }
  const per = (rank) => (rank < 5 ? 30 : rank < 8 ? 20 : 5);
  for (const id of season.league.teamIds) {
    season.teams[id].players.forEach((player, rank) => {
      const key = `${id}:${player.id}`;
      if (season.playerSeason[key] && player.bref === MAN) return;
      season.playerSeason[key] = { teamId: id, bref: player.bref, stats: { gp: 30, min: 30 * per(rank), pts: 300, reb: 100, ast: 60 } };
    });
  }
  season.playerSeason[`T0:${MAN}`] = { teamId: "T0", bref: MAN, stats: { gp: 30, min: 30 * minutes, pts: 300, reb: 100, ast: 60 } };
  return next;
}
