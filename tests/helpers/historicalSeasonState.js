// A real historical season to simulate in tests (same setup as scripts/sim/b35-season-stats.mjs): the roster table's rows for `year` installed into PLAYERS, the first listed club as the user's.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { seasonToCard, PLAYERS } from "../../js/data/players.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { createSeason, buildCpuTeamForYear } from "../../js/engine/season.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROWS = JSON.parse(readFileSync(join(HERE, "../../js/data/roster.json"), "utf8")).players;
buildCareerSpanIndex(ROWS);

export function historicalSeasonState(year, seed = 1) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const teamMeta = historicalSeason(year).teams[0];
  const userTeam = buildCpuTeamForYear(year, teamMeta, new Set());
  return createSeason({ userTeamId: teamMeta.id, userTeamName: teamMeta.name, userTeam, mode: "historical", year, seed });
}
