// Coach Personality 2.0 / A5 (c) follow-up: is a double team worth it against a superstar and not worth it against a balanced team? That is what the cost has to do.
// The home side defends the OTHER side's best man (by overall) all game with: nothing / "focus" (shadow) / "double", same rosters and seeds in every arm. Opponents are split in
// thirds by how good that best man is. `LEAK="open,make"` sets what a double costs (sim.js DOUBLE_TEAM); the other arms are unaffected by it.
// Usage: LEAK=0.05,0.012 node scripts/measure/double-cost-s0.mjs [year=2016] [games=400]
import { overall } from "../../js/data/players.js";
import { DOUBLE_TEAM } from "../../js/engine/sim.js";
import { f, mean, playGames } from "./lib/coachGames.mjs";

const YEAR = Number(process.argv[2] || 2016);
const GAMES = Number(process.argv[3] || 400);
const [LEAK_OPEN, LEAK_MAKE] = (process.env.LEAK || "0,0").split(",").map(Number);
Object.assign(DOUBLE_TEAM, { leakOpen: LEAK_OPEN, leakMake: LEAK_MAKE });
const coach = { id: "plain-defense-test", name: "T", nameEn: "T", specialTactics: ["balanced"], preferred: [], buffs: {} };

const run = (scheme) => playGames(YEAR, GAMES, coach, "dbl", (sim) => {
  sim.autoDefense = false;
  if (!scheme) return;
  const star = [...sim.away.roster].sort((a, b) => overall(b) - overall(a))[0];
  sim.defensePlan = { scheme, targetId: star.id, defenderId: null, assignments: {} };
}).map((s) => ({ star: Math.max(...s.away.roster.map(overall)), oppPts: s.score.away, won: s.score.home > s.score.away }));

const arms = { none: run(null), focus: run("focus"), double: run("double") };
const order = arms.none.map((r, i) => [r.star, i]).sort((a, b) => a[0] - b[0]);
const third = Math.floor(order.length / 3);
const groups = { "balanced (weakest-star third)": order.slice(0, third), "middle third": order.slice(third, 2 * third), "superstar (strongest-star third)": order.slice(2 * third) };
console.log(`double costs the doubler: leak open +${LEAK_OPEN}, make +${LEAK_MAKE}; ${GAMES} games ${YEAR}; opponent's best man defended all game`);
console.log("opponent group                      star ovr | opp pts none / focus / double | double vs none: pts, wins");
for (const [name, idx] of Object.entries(groups)) {
  const pick = (arm) => idx.map(([, i]) => arms[arm][i]);
  const pts = (arm) => mean(pick(arm).map((r) => r.oppPts));
  const wins = (arm) => pick(arm).filter((r) => r.won).length;
  console.log(`${name.padEnd(34)} ${f(mean(idx.map(([s]) => s)), 0).padStart(5)}    | ${f(pts("none"))} / ${f(pts("focus"))} / ${f(pts("double"))}          | ${f(pts("double") - pts("none"))} pts, ${wins("double") - wins("none")} wins of ${idx.length}`);
}
