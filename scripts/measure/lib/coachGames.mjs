// Fixed-seed games for the coach measurements: the SAME two rosters and the SAME seeds for every arm, only the home coach differs.
// Both sides run the engine's automatic coaching (offense, defense, rotation), the way a hosted / quick-simmed game does.
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../../js/data/careerArc.js";
import { seasonToCard, PLAYERS } from "../../../js/data/players.js";
import { buildCpuTeamForYear } from "../../../js/engine/season.js";
import { GameSim } from "../../../js/engine/sim.js";
import { seededStream, hashSeed } from "../../../js/core/seededRandom.js";
import { historicalSeason } from "../../../js/data/historicalSeasons.js";

const ROWS = JSON.parse(readFileSync(new URL("../../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
export const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
export const f = (x, d = 1) => Number(x).toFixed(d);

/** `playGames(year, games, coach)` -> one finished sim per seeded game, the home side coached by `coach` (a fresh clone each game). */
export function playGames(year, games, coach, tag = "coach-s0", tweak = null) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const teams = historicalSeason(year).teams;
  const out = [];
  for (let g = 0; g < games; g += 1) {
    const rng = seededStream(hashSeed(`${tag}|${year}|${g}`));
    const a = teams[Math.floor(rng() * teams.length)];
    let b = teams[Math.floor(rng() * teams.length)];
    if (b === a) b = teams[(teams.indexOf(a) + 1) % teams.length];
    Math.random = seededStream(hashSeed(`${tag}-global|${year}|${g}`));
    const home = buildCpuTeamForYear(year, a, new Set());
    const away = buildCpuTeamForYear(year, b, new Set());
    home.coach = structuredClone(coach); home.assistant = null;
    const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng });
    sim.autoOffense = true; sim.autoDefense = true; sim.autoRotation = true;
    tweak?.(sim);   // measurement hook: e.g. set a profile dial on a side before the game is played
    sim.runFast();
    out.push(sim);
  }
  return out;
}

/** What one side of one finished game did with the ball. */
export function lineOf(side, score, oppScore) {
  const sum = (k) => side.roster.reduce((s, p) => s + (p.stats?.[k] || 0), 0);
  const fga = sum("fga");
  const tpa = side.roster.reduce((s, p) => s + (p.stats?.tpa ?? p.stats?.threeA ?? 0), 0);
  return { fga, tpaShare: fga ? tpa / fga : 0, poss: fga + sum("tov") + 0.44 * sum("fta"), pts: score, won: score > oppScore };
}
