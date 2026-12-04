// Coach Personality 2.0 / A0: with the SAME two rosters and the SAME seeds, does swapping the home coach change how the game is coached?
// Both sides run the engine's automatic coaching (offense, defense, rotation), the way a hosted / quick-simmed game does.
// Usage: [UNSTYLED=1] node scripts/measure/coach-rotation-s0.mjs [year=2016] [games=120]   (UNSTYLED: same buffs/tactics/autonomy, no personality)
import { COACHES } from "../../js/data/coaches.js";
import { f, lineOf, mean, playGames } from "./lib/coachGames.mjs";

const YEAR = Number(process.argv[2] || 2016);
const GAMES = Number(process.argv[3] || 120);
const IDS = ["thibs-2011-chi", "pop-2003-sas", "dantonio-2018-hou", "kerr-2016-gsw", "phil-1996-chi", "doc-2008-bos", "rookie-hc-2024"];

const rows = [];
for (const id of IDS) {
  const coach = structuredClone(COACHES.find((c) => c.id === id));
  if (process.env.UNSTYLED) coach.id = `unstyled:${coach.id}`;
  const sims = playGames(YEAR, GAMES, coach);
  const lines = sims.map((s) => lineOf(s.home, s.score.home, s.score.away));
  const mins = sims.map((s) => s.home.roster.map((p) => p.stats?.min || 0).sort((x, y) => y - x));
  const young = sims.map((s) => s.home.roster.filter((p) => (p.age || 99) <= 22).reduce((t, p) => t + (p.stats?.min || 0), 0));
  rows.push([coach.nameEn.slice(0, 22).padEnd(22), f(mean(mins.map((m) => m[0]))), f(mean(mins.map((m) => mean(m.slice(0, 5))))), f(mean(mins.map((m) => m[5] || 0))), f(mean(mins.map((m) => m.filter((x) => x >= 10).length))), f(mean(young)), `${f(100 * mean(lines.map((l) => l.tpaShare)))}%`, f(mean(lines.map((l) => l.poss)), 0), f(mean(lines.map((l) => l.pts))), `${lines.filter((l) => l.won).length}/${GAMES}`]);
}
console.log(`year ${YEAR}, ${GAMES} fixed-seed games per coach, identical rosters and opponents; only the home coach differs. Both sides auto-coached.`);
console.log(["coach".padEnd(22), "star min", "top5 min", "6th man", "men>=10", "age<=22 min", "3PA/FGA", "poss.", "pts", "wins"].join("  "));
for (const r of rows) console.log(r.join("  "));
