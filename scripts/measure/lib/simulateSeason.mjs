// Shared by the B401 measurements: a seeded full CPU season of a real year, optionally with one young development-minded top-8 man per club held back
// by hand (targetMinutes). Math.random is seeded per (year, seed), so a rerun prints the same numbers.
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

/** targets: the targetMinutes cycle handed to the clubs in turn (null = nobody is held back at that club). Returns { st, steered: {"club:playerId": target} }. */
export function simulateSeason({ year, seed, games = 82, targets = [null] }) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const real = Math.random;
  Math.random = seededStream(year * 100 + seed);
  try {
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
    for (const night of st.schedule) {
      for (const g of night) {
        if (g.played) continue;
        simScheduledGame(st, g);
        for (const id of [g.homeId, g.awayId]) played[id] = (played[id] || 0) + 1;
      }
      if (Object.values(played).every((n) => n >= games)) break;
    }
    return { st, steered };
  } finally { Math.random = real; }
}
