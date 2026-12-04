// Coach Personality 2.0 / A0: with the SAME two rosters and the SAME seeds, does swapping the home coach change how the game is coached?
// Both sides run the engine's automatic coaching (offense, defense, rotation), the way a hosted / quick-simmed game does.
// Usage: node scripts/measure/coach-rotation-s0.mjs [year=2016] [games=120]
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { seasonToCard, PLAYERS } from "../../js/data/players.js";
import { buildCpuTeamForYear } from "../../js/engine/season.js";
import { GameSim } from "../../js/engine/sim.js";
import { COACHES } from "../../js/data/coaches.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const YEAR = Number(process.argv[2] || 2016);
const GAMES = Number(process.argv[3] || 120);
const IDS = ["thibs-2011-chi", "pop-2003-sas", "dantonio-2018-hou", "kerr-2016-gsw", "phil-1996-chi", "doc-2008-bos", "rookie-hc-2024"];
if (!PLAYERS.some((p) => p.season === YEAR)) PLAYERS.push(...ROWS.filter((r) => r.season === YEAR).map(seasonToCard));
const teams = historicalSeason(YEAR).teams;
const f = (x, d = 1) => Number(x).toFixed(d);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

const rows = [];
for (const id of IDS) {
  const coach = COACHES.find((c) => c.id === id);
  const acc = { top1: [], top5: [], deep: [], sixth: [], tpaShare: [], poss: [], pf: [], young: [], wins: 0, pts: [] };
  for (let g = 0; g < GAMES; g++) {
    const rng = seededStream(hashSeed(`coach-s0|${YEAR}|${g}`));
    const a = teams[Math.floor(rng() * teams.length)];
    let b = teams[Math.floor(rng() * teams.length)];
    if (b === a) b = teams[(teams.indexOf(a) + 1) % teams.length];
    Math.random = seededStream(hashSeed(`coach-s0-global|${YEAR}|${g}`));
    const home = buildCpuTeamForYear(YEAR, a, new Set());
    const away = buildCpuTeamForYear(YEAR, b, new Set());
    home.coach = structuredClone(coach); home.assistant = null;
    if (process.env.UNSTYLED) home.coach.id = `unstyled:${coach.id}`;   // same buffs, tactics and autonomy; no personality (data/coachStyle.js is keyed by id)
    const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng });
    sim.autoOffense = true; sim.autoDefense = true; sim.autoRotation = true;
    sim.runFast();
    const side = sim.home;
    const mins = side.roster.map((p) => p.stats?.min || 0).sort((x, y) => y - x);
    acc.top1.push(mins[0]);
    acc.pf.push(Math.max(...side.roster.map((p) => p.stats?.pf || 0)));
    acc.young.push(side.roster.filter((p) => (p.age || 99) <= 22).reduce((s2, p) => s2 + (p.stats?.min || 0), 0));
    acc.top5.push(mean(mins.slice(0, 5)));
    acc.sixth.push(mins[5] || 0);
    acc.deep.push(mins.filter((m) => m >= 10).length);
    const fga = side.roster.reduce((s, p) => s + (p.stats?.fga || 0), 0);
    const tpa = side.roster.reduce((s, p) => s + (p.stats?.tpa ?? p.stats?.threeA ?? 0), 0);
    acc.tpaShare.push(fga ? tpa / fga : 0);
    acc.poss.push(fga + side.roster.reduce((s, p) => s + (p.stats?.tov || 0) + 0.44 * (p.stats?.fta || 0), 0));
    acc.pts.push(sim.score.home);
    if (sim.score.home > sim.score.away) acc.wins++;
  }
  rows.push([coach.nameEn.slice(0, 22).padEnd(22), f(mean(acc.top1)), f(mean(acc.top5)), f(mean(acc.sixth)), f(mean(acc.deep)), f(mean(acc.young)), f(100 * mean(acc.tpaShare), 1) + "%", f(mean(acc.poss), 0), f(mean(acc.pts), 1), `${acc.wins}/${GAMES}`]);
}
console.log(`year ${YEAR}, ${GAMES} fixed-seed games per coach, identical rosters and opponents; only the home coach differs. Both sides auto-coached.`);
console.log(["coach".padEnd(22), "star min", "top5 min", "6th man", "men>=10", "age<=22 min", "3PA/FGA", "poss.", "pts", "wins"].join("  "));
for (const r of rows) console.log(r.join("  "));
