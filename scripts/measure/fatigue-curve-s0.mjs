// Coach Personality 2.0 / balance B0 (read-only): what does the engine's fatigue actually do to a heavily-used star? Time-weighted over every possession of the home side:
// the fatigue of the five on the floor, how much of the time they sit past the soft (~60) and hard (~80) lines of fatiguePerfMult, and the performance multiplier they play at,
// by role (the minute leader, the next four, the rest) and by quarter. Two arms on the same seeds: the coach with and without his personality (UNSTYLED id), so the only
// difference is how many minutes the star plays.
// Usage: node scripts/measure/fatigue-curve-s0.mjs [coachId=thibs-2011-chi] [year=2016] [games=150]
import { COACHES } from "../../js/data/coaches.js";
import { fatiguePerfMult } from "../../js/engine/sim.js";
import { f, mean, playGames } from "./lib/coachGames.mjs";

const ID = process.argv[2] || "thibs-2011-chi";
const YEAR = Number(process.argv[3] || 2016);
const GAMES = Number(process.argv[4] || 150);

function arm(unstyled) {
  const coach = structuredClone(COACHES.find((c) => c.id === ID));
  if (unstyled) coach.id = `unstyled:${ID}`;
  const samples = [];   // { game, player, q, sec, fat, mult }
  let game = 0;
  const sims = playGames(YEAR, GAMES, coach, "fatcurve", (sim) => {
    const g = game++;
    const step = sim.step.bind(sim);
    sim.step = () => {
      const before = sim.elapsedSec || 0;
      const onCourt = sim.home.onCourt.map((p) => ({ p, fat: p.fatigue || 0, mult: fatiguePerfMult(p) }));
      const r = step();
      const sec = (sim.elapsedSec || 0) - before;
      if (sec > 0) for (const o of onCourt) samples.push({ g, id: o.p.id, q: Math.min(4, sim.quarter), sec, fat: o.fat, mult: o.mult });
      return r;
    };
  });
  // rank players of each game by the minutes they played
  const rows = { top1: [], next4: [], rest: [] };
  sims.forEach((s, g) => {
    const ranked = s.home.roster.map((p) => ({ id: p.id, min: p.stats?.min || 0 })).sort((a, b) => b.min - a.min);
    const role = new Map(ranked.map((r, i) => [r.id, i === 0 ? "top1" : i < 5 ? "next4" : "rest"]));
    for (const x of samples.filter((s2) => s2.g === g)) rows[role.get(x.id) || "rest"].push(x);
  });
  return { rows, star: mean(sims.map((s) => Math.max(...s.home.roster.map((p) => p.stats?.min || 0)))), wins: sims.filter((s) => s.score.home > s.score.away).length };
}
const wmean = (xs, k) => xs.reduce((a, x) => a + x[k] * x.sec, 0) / Math.max(1, xs.reduce((a, x) => a + x.sec, 0));
const share = (xs, pred) => xs.filter(pred).reduce((a, x) => a + x.sec, 0) / Math.max(1, xs.reduce((a, x) => a + x.sec, 0));

console.log(`${ID}, ${YEAR}, ${GAMES} fixed-seed games, home side only. fat = fatigue 0-100 (soft penalty from ~60, hard from ~80), mult = fatiguePerfMult (1 = fresh)`);
for (const [label, unstyled] of [["with personality", false], ["without personality", true]]) {
  const { rows, star, wins } = arm(unstyled);
  console.log(`\n${label}: star ${f(star)} min, wins ${wins}/${GAMES}`);
  console.log("role   fat(avg)  >=60   >=80   mult(avg)   by quarter: fat Q1 Q2 Q3 Q4 | mult Q1 Q2 Q3 Q4");
  for (const role of ["top1", "next4", "rest"]) {
    const xs = rows[role];
    const q = (k, n) => f(wmean(xs.filter((x) => x.q === n), k), k === "mult" ? 3 : 0);
    console.log(`${role.padEnd(6)} ${f(wmean(xs, "fat"), 1).padStart(6)}  ${f(100 * share(xs, (x) => x.fat >= 60), 0).padStart(3)}%  ${f(100 * share(xs, (x) => x.fat >= 80), 0).padStart(3)}%   ${f(wmean(xs, "mult"), 3)}      ${[1, 2, 3, 4].map((n) => q("fat", n)).join(" ")} | ${[1, 2, 3, 4].map((n) => q("mult", n)).join(" ")}`);
  }
}
