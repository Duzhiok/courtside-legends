// Player Game Highlights / B0: what do the engine's own facts say about a game, per player? The existing classifier (formRating.js
// rateGame + gameNote, one label per game) is run on real simulated games to see how many players get a story at all, and how big
// a stored row would be. No new classifier is measured here: this is what exists today.
// Usage: node scripts/measure/highlight-s0.mjs [year=2016] [games=80]
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { seasonToCard, PLAYERS } from "../../js/data/players.js";
import { buildCpuTeamForYear } from "../../js/engine/season.js";
import { GameSim } from "../../js/engine/sim.js";
import { rateGame, gameNote } from "../../js/engine/formRating.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const YEAR = Number(process.argv[2] || 2016);
const GAMES = Number(process.argv[3] || 80);
if (!PLAYERS.some((p) => p.season === YEAR)) PLAYERS.push(...ROWS.filter((r) => r.season === YEAR).map(seasonToCard));
const teams = historicalSeason(YEAR).teams;
const tally = {}; let players = 0, dnp = 0, played = 0;
for (let g = 0; g < GAMES; g++) {
  const rng = seededStream(hashSeed(`hl-s0|${YEAR}|${g}`));
  const a = teams[Math.floor(rng() * teams.length)];
  let b = teams[Math.floor(rng() * teams.length)];
  if (b === a) b = teams[(teams.indexOf(a) + 1) % teams.length];
  Math.random = seededStream(hashSeed(`hl-s0-global|${YEAR}|${g}`));
  const sim = new GameSim({ home: buildCpuTeamForYear(YEAR, a, new Set()), away: buildCpuTeamForYear(YEAR, b, new Set()), youSide: "home", injuries: false, speed: 3, rng });
  sim.autoOffense = sim.autoDefense = sim.autoRotation = true;
  sim.runFast();
  for (const side of [sim.home, sim.away]) for (const p of side.roster) {
    players++;
    const m = p.stats?.min || 0;
    if (!(m > 0)) { dnp++; continue; }
    played++;
    const label = gameNote(rateGame(p, p.stats));
    tally[label] = (tally[label] || 0) + 1;
  }
}
const pct = (n, d) => `${(100 * n / d).toFixed(1)}%`;
console.log(`year ${YEAR}, ${GAMES} games, ${players} player-games: ${pct(dnp, players)} did not play (min = 0), ${played} played.`);
for (const [k, n] of Object.entries(tally).sort((x, y) => y[1] - x[1])) console.log(`  ${k.padEnd(8)} ${String(n).padStart(5)}  ${pct(n, played)}`);
const row = { gameId: "g-2026-12-03-0123", opp: "SAS", w: 1, played: 1, min: 34, pts: 25, reb: 8, ast: 5, stl: 1, blk: 0, tov: 2, type: "scoringBurst", facts: { fgm: 10, fga: 17, tpm: 3 } };
const bytes = JSON.stringify(row).length;
console.log(`one stored row (stats + type + facts, no prose): ${bytes} bytes; a 15-man team x5 = ${(bytes * 75 / 1024).toFixed(1)} KB; 30 teams = ${(bytes * 75 * 30 / 1024).toFixed(0)} KB (localStorage budget is about 5000 KB).`);
