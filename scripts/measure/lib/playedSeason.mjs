// Shared by the contract measurements: a real simulated season of one year, played until every club has `games` games, read as a contract-rule career.
// Math.random is seeded per (year, seed), so a rerun prints the same numbers.
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { seasonToCard, PLAYERS } = await import("../../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../../js/data/careerArc.js");
const { createSeason, buildCpuTeamForYear, simScheduledGame } = await import("../../../js/engine/season.js");
const { historicalSeason } = await import("../../../js/data/historicalSeasons.js");
const { createLeagueCareer } = await import("../../../js/modes/leagueCareer.js");

const ROWS = JSON.parse(readFileSync(new URL("../../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);

/** Make the year's players available (once). */
export function loadYear(year) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
}

/** Run `use(career, season)` on one played season with Math.random seeded, restoring it after. */
export function withPlayedSeason(year, s, games, use) {
  const real = Math.random;
  Math.random = seededStream(year * 100 + s);
  try {
    const meta = historicalSeason(year).teams[0];
    const st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed: year * 100 + s });
    const played = {};
    outer: for (const night of games > 0 ? st.schedule : []) { // games = 0: a fresh season, nothing played yet
      for (const g of night) {
        if (g.played) continue;
        simScheduledGame(st, g);
        for (const id of [g.homeId, g.awayId]) played[id] = (played[id] || 0) + 1;
      }
      if (Object.values(played).every((n) => n >= games)) break outer;
    }
    const career = createLeagueCareer({ kind: "franchise", careerId: `m${year}${s}`, season: st, contracts: true });
    return use(career, st);
  } finally { Math.random = real; }
}
