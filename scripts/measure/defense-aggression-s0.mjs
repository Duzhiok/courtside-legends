// Coach Personality 2.0 / A5 (c): does the managed defence's aggression dial do anything real? Same rosters and seeds; the home side's `defenseAggression` is set to 0 / 50 / 100
// (a profile with every other dial neutral), nothing else differs. Measures what the brief asks: points allowed, steals, fouls, fatigue, the schemes actually played.
// Usage: node scripts/measure/defense-aggression-s0.mjs [year=2016] [games=200] [dials=0,50,100]
import { NEUTRAL } from "../../js/data/coachStyle.js";
import { f, mean, playGames } from "./lib/coachGames.mjs";
import { DOUBLE_TEAM } from "../../js/engine/sim.js";

// LEAK="open,make": what a double costs the side that plays it (sim.js DOUBLE_TEAM); unset = 0,0, the engine as it was.
const [LEAK_OPEN, LEAK_MAKE] = (process.env.LEAK || "0,0").split(",").map(Number);
Object.assign(DOUBLE_TEAM, { leakOpen: LEAK_OPEN, leakMake: LEAK_MAKE });

const YEAR = Number(process.argv[2] || 2016);
const GAMES = Number(process.argv[3] || 200);
const coach = { id: "plain-defense-test", name: "T", nameEn: "T", specialTactics: ["balanced"], preferred: [], buffs: {} };
console.log(`double-team leak open +${LEAK_OPEN} make +${LEAK_MAKE}; year ${YEAR}, ${GAMES} fixed-seed games per arm; the home side's defenseAggression dial is the only difference`);
console.log("dial  opp pts  opp TOV  my stl  my pf  my fatigue  opp 3P%  opp FG%  wins | schemes played (per game): focus / double / bump");
for (const dialValue of (process.argv[4] ? process.argv[4].split(",").map(Number) : [0, 50, 100])) {
  const schemes = { focus: 0, double: 0, bump: 0 };
  const sims = playGames(YEAR, GAMES, coach, "defdial", (sim) => {
    sim.home.profile = { ...NEUTRAL, defenseAggression: dialValue };
    const set = sim.setDefenseScheme.bind(sim);
    sim.setDefenseScheme = (scheme, ...rest) => { if (scheme) schemes[scheme] += 1; return set(scheme, ...rest); };
  });
  const sum = (side, k) => side.roster.reduce((s, p) => s + (p.stats?.[k] || 0), 0);
  const rate = (side, made, att) => sum(side, att) ? sum(side, made) / sum(side, att) : 0;
  const rows = sims.map((s) => ({
    oppPts: s.score.away, oppTov: sum(s.away, "tov"), stl: sum(s.home, "stl"), pf: sum(s.home, "pf"),
    fat: mean(s.home.roster.filter((p) => (p.stats?.min || 0) > 10).map((p) => p.fatigue || 0)),
    opp3: rate(s.away, "tpm", "tpa") || rate(s.away, "threeM", "threeA"), oppFg: rate(s.away, "fgm", "fga"), won: s.score.home > s.score.away,
  }));
  console.log(`${String(dialValue).padStart(4)}  ${f(mean(rows.map((r) => r.oppPts)))}   ${f(mean(rows.map((r) => r.oppTov)))}     ${f(mean(rows.map((r) => r.stl)))}   ${f(mean(rows.map((r) => r.pf)))}   ${f(mean(rows.map((r) => r.fat)), 0)}        ${f(100 * mean(rows.map((r) => r.opp3)))}   ${f(100 * mean(rows.map((r) => r.oppFg)))}   ${rows.filter((r) => r.won).length}/${GAMES} | ${Object.values(schemes).map((n) => f(n / GAMES, 2)).join(" / ")}`);
}
