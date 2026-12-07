// B212 (read-only): is "pace by quarter" a coach STYLE worth a line in the coach report? Possessions of the home side per quarter over fixed-seed games, for coaches
// with very different pace, plus Kerr with his personality removed. Possessions come from the engine's own tally (differenced per quarter): nothing is added to the engine.
// Result (150 games, 2016): the share of possessions in Q1..Q4 is the same for every coach (about 26/25/24/24%); coaches differ only in the game total (106 / 99 / 94),
// which the report already shows as "pace N possessions". So a per-quarter line would repeat the same information.
// Usage: node scripts/measure/quarter-pace-s0.mjs [games=150] [year=2016]
import { COACHES } from "../../js/data/coaches.js";
import { f, mean, playGames } from "./lib/coachGames.mjs";

const GAMES = Number(process.argv[2] || 150);
const YEAR = Number(process.argv[3] || 2016);
const ARMS = [
  { label: "kerr-2016-gsw", id: "kerr-2016-gsw" },
  { label: "pop-2003-sas", id: "pop-2003-sas" },
  { label: "thibs-2011-chi", id: "thibs-2011-chi" },
  { label: "kerr, no personality", id: "kerr-2016-gsw", unstyled: true },
];

for (const arm of ARMS) {
  const coach = structuredClone(COACHES.find((c) => c.id === arm.id));
  if (arm.unstyled) coach.id = `unstyled:${arm.id}`;
  const perQuarter = [0, 0, 0, 0];
  const sims = playGames(YEAR, GAMES, coach, "qpace", (sim) => {
    const step = sim.step.bind(sim);
    let seen = 0;
    let quarter = 1;
    sim.step = () => {
      const result = step();
      const now = sim.tally?.home?.poss ?? 0;
      perQuarter[quarter - 1] += now - seen; // credited to the quarter the possession started in
      seen = now;
      quarter = Math.min(4, sim.quarter);
      return result;
    };
  });
  const sum = perQuarter.reduce((a, b) => a + b, 0);
  const total = mean(sims.map((s) => s.tally?.home?.poss ?? 0));
  console.log(
    arm.label.padEnd(22),
    "poss/game", f(total),
    "| per quarter", perQuarter.map((x) => f(x / GAMES)).join(" "),
    "| share", perQuarter.map((x) => `${f((100 * x) / sum, 0)}%`).join(" "),
  );
}
