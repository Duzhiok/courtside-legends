// Coach Personality 2.0 / balance B0 (read-only): what is a star's extra minute worth in this engine? Same rosters and seeds; the home side's two best players get +X minutes on their
// target (the rest of the rotation keeps its own targets, the autopilot rotates as it always does). If minutes cost nothing, wins climb with X.
// Usage: node scripts/measure/minutes-gradient-s0.mjs [year=2016] [games=300] [extra=0,3,6]
import { FATIGUE_TUNING } from "../../js/engine/sim.js";
import { f, mean, playGames } from "./lib/coachGames.mjs";

// FAT='{"halfFlat":25,"quarterFlat":10,"restScale":1.4}' moves the engine's recovery constants for the whole run (a measurement of a candidate, not a setting).
if (process.env.FAT) Object.assign(FATIGUE_TUNING, JSON.parse(process.env.FAT));

const YEAR = Number(process.argv[2] || 2016);
const GAMES = Number(process.argv[3] || 300);
const EXTRA = (process.argv[4] || "0,3,6").split(",").map(Number);
const coach = { id: "plain-minutes-test", name: "T", nameEn: "T", specialTactics: ["balanced"], preferred: [], buffs: {} };
console.log(`recovery ${JSON.stringify(FATIGUE_TUNING)}`);
console.log(`year ${YEAR}, ${GAMES} fixed-seed games per arm. +X = minutes added to the target of the home side's two best players (by rank)`);
console.log("extra  star min  top2 min  star pts  margin  wins   (95% half-width on wins about +-5.6 points of win%)");
for (const extra of EXTRA) {
  const sims = playGames(YEAR, GAMES, coach, "mingrad", (sim) => {
    const ranked = [...sim.home.roster].sort((a, b) => (b.ovr || 0) - (a.ovr || 0));
    for (const p of ranked.slice(0, 2)) p.targetMinutes = Math.min(42, (p.targetMinutes || 30) + extra);
  });
  const top = (s) => [...s.home.roster].sort((a, b) => (b.stats?.min || 0) - (a.stats?.min || 0));
  console.log(`${String(extra).padStart(5)}  ${f(mean(sims.map((s) => top(s)[0].stats.min)))}      ${f(mean(sims.map((s) => top(s).slice(0, 2).reduce((a, p) => a + p.stats.min, 0) / 2)))}      ${f(mean(sims.map((s) => top(s)[0].stats.pts || 0)))}      ${f(mean(sims.map((s) => s.score.home - s.score.away)))}    ${f(mean(sims.map((s) => s.score.home + s.score.away)) / 2)} pts/team  ${sims.filter((s) => s.score.home > s.score.away).length}/${GAMES}`);
}
