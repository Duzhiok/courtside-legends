// Coach Personality 2.0 / A5 audit: of the offense/defense levers the engine already has (js/data/coaches.js TACTICS: threeRate, pace, offense, defense),
// how much of each survives the automatic coaching? A coach whose only special tactic is T (so the autopilot's pool is {balanced, T}), same rosters and seeds.
// Usage: node scripts/measure/tactic-levers-s0.mjs [year=2016] [games=100] [tactic,tactic,...]
import { playGames, lineOf, mean, f } from "./lib/coachGames.mjs";
import { TACTICS } from "../../js/data/coaches.js";

const YEAR = Number(process.argv[2] || 2016);
const GAMES = Number(process.argv[3] || 100);
const IDS = (process.argv[4] ? process.argv[4].split(",") : ["balanced", "pace_space", "five_out", "smallball", "corner", "motion", "transition", "grind", "post_up", "paint_attack", "twin_towers"]);
console.log(`year ${YEAR}, ${GAMES} fixed-seed games per tactic, home coach has special tactic T only, no buffs, no personality`);
console.log("tactic         threeRate pace | 3PA/FGA  poss.  pts   wins | tactic standing at the final buzzer");
for (const id of IDS) {
  const coach = { id: `lever:${id}`, name: id, nameEn: id, specialTactics: [id], preferred: [], buffs: {} };
  const sims = playGames(YEAR, GAMES, coach, "lever");
  const lines = sims.map((s) => lineOf(s.home, s.score.home, s.score.away));
  const standing = {};
  for (const s of sims) standing[s.home.tactic?.id] = (standing[s.home.tactic?.id] || 0) + 1;
  const t = TACTICS[id];
  console.log(`${id.padEnd(14)} ${String(t.threeRate).padStart(6)}  ${String(t.pace).padStart(5)} | ${f(100 * mean(lines.map((l) => l.tpaShare)))}%   ${f(mean(lines.map((l) => l.poss)), 0)}   ${f(mean(lines.map((l) => l.pts)))}   ${lines.filter((l) => l.won).length}/${GAMES} | ${Object.entries(standing).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k} ${n}`).join(", ")}`);
}
