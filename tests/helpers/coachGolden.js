// Fixed-seed whole games for the coach-profile tests: the same two rosters every time, only the home coach (and the seed) vary.
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { seasonToCard, PLAYERS } from "../../js/data/players.js";
import { buildCpuTeamForYear } from "../../js/engine/season.js";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const YEAR = 2016;
if (!PLAYERS.some((p) => p.season === YEAR)) PLAYERS.push(...ROWS.filter((r) => r.season === YEAR).map(seasonToCard));
const TEAMS = historicalSeason(YEAR).teams;

/** One quiet game; `coach(game)` returns the home coach object (or null). Returns the finished sim. */
export function playGolden(game, { coach = () => null, awayCoach = () => null, autopilot = true, adaptiveRotation = null } = {}) {
  const rng = seededStream(hashSeed(`coach-golden|${game}`));
  const a = TEAMS[game % TEAMS.length];
  const b = TEAMS[(game * 7 + 3) % TEAMS.length === game % TEAMS.length ? (game + 1) % TEAMS.length : (game * 7 + 3) % TEAMS.length];
  Math.random = seededStream(hashSeed(`coach-golden-global|${game}`));
  const home = buildCpuTeamForYear(YEAR, a, new Set());
  const away = buildCpuTeamForYear(YEAR, b, new Set());
  home.coach = coach(game); home.assistant = null;
  away.coach = awayCoach(game); away.assistant = null;
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng, adaptiveRotation });
  if (autopilot) sim.autoOffense = sim.autoDefense = sim.autoRotation = true;
  sim.runFast();
  return sim;
}

/** Every box line of both sides, in order: the thing that must not move on the neutral path. */
export function boxOf(sim) {
  const line = (p) => [p.id, ...Object.values(p.stats).map((v) => Math.round(v * 100) / 100)].join(",");
  return [sim.score.home, sim.score.away, ...sim.home.roster.map(line), ...sim.away.roster.map(line)].join("|");
}

export const checksum = (s) => { let h = 5381; for (let i = 0; i < s.length; i += 1) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h; };
