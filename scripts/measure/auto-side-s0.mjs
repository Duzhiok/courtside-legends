// Audit: the engine's managed tactics / matchups / timeouts run for ONE side only (`you`); the other side gets only cpuAutoSub.
// Every CPU-vs-CPU game (Reborn league, hosted league) sets youSide:"home", so the home club is coached in-game and the road club is not.
// What is that worth? The same real games, same seeds, three ways: managed home (today), no autopilot at all, and the managed side on the ROAD.
// Usage: node scripts/measure/auto-side-s0.mjs [season=1997] [games=500]
import { readFileSync } from "node:fs";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { leagueSchedule } from "../../js/reborn/league.js";
import { autoCoach, bestFive, rosterCards } from "../../js/reborn/rosters.js";
import { gameCoach } from "../../js/reborn/agency.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const SEASON = Number(process.argv[2] || 1997);
const N = Number(process.argv[3] || 500);
const { games } = leagueSchedule("auto-side", SEASON);
const cache = new Map();
const cards = (id) => (cache.has(id) ? cache.get(id) : cache.set(id, rosterCards(ROWS, id, SEASON)).get(id));
const f = (x, d = 1) => Number(x).toFixed(d);

function play(g, { managed }) {
  const home = cards(g.homeId), away = cards(g.awayId);
  const sim = new GameSim({
    home: { name: g.homeId, players: home, starterIds: bestFive(home), coach: gameCoach(g.homeId, SEASON) },
    away: { name: g.awayId, players: away, starterIds: bestFive(away), coach: gameCoach(g.awayId, SEASON) },
    youSide: managed === "away" ? "away" : "home",
    injuries: false, speed: 3, rng: seededStream(hashSeed(`auto-side|${g.ordinal}`)), onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  if (managed) autoCoach(sim);
  const s = sim.runFast().score;
  return { home: s.home, away: s.away };
}
console.log(`season ${SEASON}, the first ${N} games of a seeded schedule, same seeds in every arm`);
console.log("who is coached in-game      home win%   home margin   points/team");
for (const [label, opt] of [["home (today)", { managed: "home" }], ["nobody", { managed: false }], ["road team", { managed: "away" }]]) {
  let w = 0, m = 0, p = 0;
  for (const g of games.slice(0, N)) { const r = play(g, opt); w += r.home > r.away ? 1 : 0; m += r.home - r.away; p += r.home + r.away; }
  console.log(`${label.padEnd(26)} ${f((100 * w) / N)}      ${f(m / N)}        ${f(p / (2 * N))}`);
}
