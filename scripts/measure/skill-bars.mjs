// AS6: where to set the evidence bars of the two new awakening rules, from the real engine instead of a guess.
//  (a) board_man: offensive rebounds per 36 minutes of the men who play (>= 8 min) - overall, and for rotation bigs with rebound >= 62.
//  (b) screen_master: a big who sets a screen on purpose every time the cooldown is ready (the Reborn move, offenseMoves.playSetScreenPossession) - how many of those possessions did the team score on, per game?
// Usage: node scripts/measure/skill-bars.mjs [games=10]
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";
import { createCooldowns } from "../../js/reborn/activeSkills.js";
import { playSetScreenPossession, setScreenOffer } from "../../js/reborn/offenseMoves.js";

const GAMES = Number(process.argv[2]) || 10;
const TEAMS = [["SEA", 1996], ["LAL", 2001], ["SAS", 1999], ["HOU", 1995], ["DET", 2004], ["BOS", 1986]];
const per36 = (n, min) => (min > 0 ? (n / min) * 36 : 0);
const isBig = (p) => ["C", "PF"].includes(p.playPos || p.pos);
const oreb = { all: [], bigs: [] };
const screens = [];

function game(abbr, year, g, mode) {
  const sim = new GameSim({ home: realTeam(abbr, year), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`bars-${mode}-${abbr}-${g}`)), onEvent() {}, onTick() {}, onEnd() {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true });
  return sim;
}

for (const [abbr, year] of TEAMS) {
  try { realTeam(abbr, year); } catch { continue; }
  for (let g = 0; g < GAMES; g++) {
    // (a) plain games
    const a = game(abbr, year, g, "a");
    for (let i = 0; i < 4000 && a.running; i++) a.step();
    for (const p of a.home.roster) {
      const min = p.stats?.min || 0;
      if (min < 8) continue;
      const v = per36(p.stats?.oreb || 0, min);
      oreb.all.push({ v, n: p.stats?.oreb || 0 });
      if (isBig(p) && (p.rebound || 0) >= 62) oreb.bigs.push({ v, n: p.stats?.oreb || 0 });
    }
    // (b) a big who screens whenever he can
    const b = game(abbr, year, g, "b");
    const cooldowns = createCooldowns();
    let used = 0, scored = 0, lastPoss = null, hero = null;
    for (let i = 0; i < 4000 && b.running; i++) {
      if (lastPoss === "home" && b.possession !== "home") cooldowns.tick();
      lastPoss = b.possession;
      hero = b.home.onCourt.find((p) => isBig(p) && (p.strength || 0) >= 0) || null;
      const offer = hero && b.possession === "home" && b.clock >= 30 && cooldowns.ready("setscreen") ? setScreenOffer(b, hero.id) : null;
      if (offer) {
        const run = playSetScreenPossession(b, { playerId: hero.id, offer, cooldowns });
        used += 1;
        if (run.points > 0 && !run.turnover) scored += 1;
      } else b.step();
    }
    if (used) screens.push({ used, scored });
  }
}
const share = (l, f) => (l.length ? (100 * l.filter(f).length) / l.length : 0).toFixed(1);
const mean = (l, k) => (l.reduce((t, r) => t + r[k], 0) / Math.max(1, l.length)).toFixed(2);
console.log(`oreb per 36, men with >= 8 min: n ${oreb.all.length}, mean ${mean(oreb.all, "v")}; share >= 2.5: ${share(oreb.all, (r) => r.v >= 2.5)}%  >= 4: ${share(oreb.all, (r) => r.v >= 4)}%  a 5+ game: ${share(oreb.all, (r) => r.n >= 5)}%`);
console.log(`oreb per 36, rotation bigs (rebound >= 62): n ${oreb.bigs.length}, mean ${mean(oreb.bigs, "v")}; share >= 2.5: ${share(oreb.bigs, (r) => r.v >= 2.5)}%  >= 4: ${share(oreb.bigs, (r) => r.v >= 4)}%  a 5+ game: ${share(oreb.bigs, (r) => r.n >= 5)}%`);
const p2 = screens.filter((r) => r.scored >= 2).length / Math.max(1, screens.length);
console.log(`set-a-screen every time it is ready: ${screens.length} games, ${mean(screens, "used")} screens a game, ${mean(screens, "scored")} scored on; share of games with >= 2 scored: ${(100 * p2).toFixed(1)}%  >= 3: ${share(screens, (r) => r.scored >= 3)}%  >= 4: ${share(screens, (r) => r.scored >= 4)}%`);
const binom = (p) => { let t = 0; for (let k = 3; k <= 5; k++) { let c = 1; for (let i = 0; i < k; i++) c = (c * (5 - i)) / (i + 1); t += c * p ** k * (1 - p) ** (5 - k); } return t; };
console.log(`3 of the last 5 games (if games were independent): screens at p=${p2.toFixed(2)} -> ${(100 * binom(p2)).toFixed(0)}%`);
