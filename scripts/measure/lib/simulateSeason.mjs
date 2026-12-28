// Shared by the B401 measurements: a seeded full CPU season of a real year, optionally with one young development-minded top-8 man per club held back
// by hand (targetMinutes). Math.random is seeded per (year, seed) and the same stream continues across steps, so a rerun prints the same numbers.
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { seasonToCard, PLAYERS } = await import("../../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../../js/data/careerArc.js");
const { createSeason, buildCpuTeamForYear, simScheduledGame } = await import("../../../js/engine/season.js");
const { historicalSeason } = await import("../../../js/data/historicalSeasons.js");
const { standsOutFor } = await import("../../../js/engine/playerNeeds.js");
const { rankedRoster } = await import("../../../js/career/lockerRoom.js");
const { resolvedAge } = await import("../../../js/data/playerAge.js");

const ROWS = JSON.parse(readFileSync(new URL("../../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);

/**
 * Starts a season and returns { st, steered, playTo(n) }. targets: the targetMinutes cycle handed to the clubs in turn (null = nobody is held back at that club).
 * steered: {"club:playerId": target}. playTo(n) plays on until every club has n games (it can be called again with a larger n).
 */
export function startSeason({ year, seed, targets = [null] }) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const stream = seededStream(year * 100 + seed);
  const withStream = (fn) => {
    const real = Math.random;
    Math.random = stream;
    try { return fn(); } finally { Math.random = real; }
  };
  return withStream(() => {
    const meta = historicalSeason(year).teams[0];
    const st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed: year * 100 + seed });
    const steered = {};
    st.league.teamIds.forEach((id, clubIndex) => {
      const pick = rankedRoster(st.teams[id].players).find((p, rank) => rank < 8 && resolvedAge(p) <= 22 && standsOutFor(p, "development"));
      if (!pick) return;
      const target = targets[clubIndex % targets.length];
      steered[`${id}:${pick.id}`] = target;
      if (target !== null) st.teams[id].players.find((p) => p.id === pick.id).targetMinutes = target;
    });
    const played = {};
    let night = 0;
    const everyClubHas = (games) => st.league.teamIds.every((id) => (played[id] || 0) >= games);
    const playTo = (games) => withStream(() => {
      while (night < st.schedule.length && !everyClubHas(games)) {
        for (const g of st.schedule[night]) {
          if (g.played) continue;
          simScheduledGame(st, g);
          for (const id of [g.homeId, g.awayId]) played[id] = (played[id] || 0) + 1;
        }
        night += 1;
      }
    });
    return { st, steered, playTo };
  });
}

/** One whole season: startSeason, then play `games`. */
export function simulateSeason({ games = 82, ...options }) {
  const run = startSeason(options);
  run.playTo(games);
  return { st: run.st, steered: run.steered };
}
