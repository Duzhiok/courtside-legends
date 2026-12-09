// B233 plan 3, step 1b: the ENGINE'S OWN league standard. Real era teams play each other in the real engine (the production automatic mode for both sides), and every rotation player's night
// (15+ minutes) is kept with the same box line the hero's report carries. The hero's games are then judged against what the engine's league produces per 36 in each dimension, not
// against the real NBA (the engine runs hot in some dimensions: custom playmakers post assist rates a real league never saw) and not against the corpus's own mix of archetypes.
// Usage: FL_OUT=/tmp/fleague node scripts/measure/fragment-league.mjs [gamesPerMatchup=30]
import { mkdirSync, writeFileSync } from "node:fs";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";

const GAMES = Number(process.argv[2]) || 30;
const MATCHUPS = [
  ["CHI", 1996, "SEA", 1996], ["HOU", 1994, "NYK", 1994], ["LAL", 2001, "PHI", 2001], ["SAS", 2003, "NJN", 2003],
  ["GSW", 2016, "CLE", 2016], ["DAL", 2011, "MIA", 2011], ["BOS", 1986, "HOU", 1986], ["LAL", 1987, "BOS", 1987],
  ["CHI", 1995, "ORL", 1995], ["LAL", 2008, "BOS", 2008], ["SAS", 2016, "OKC", 2016], ["MIL", 2023, "PHX", 2023], ["BOS", 2023, "GSW", 2023], ["DET", 2004, "LAL", 2004],
];
const rows = [];
let used = 0;
for (const [h, hy, a, ay] of MATCHUPS) {
  let home, away;
  try { home = realTeam(h, hy); away = realTeam(a, ay); } catch { console.log(`skip ${h} ${hy} / ${a} ${ay}`); continue; }
  used += 1;
  for (let g = 0; g < GAMES; g++) {
    const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng: seededStream(g * 53 + hy), onEvent() {}, onTick() {}, onEnd() {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, running: true });
    for (let i = 0; i < 6000 && sim.running; i++) sim.step();
    for (const p of [...sim.home.roster, ...sim.away.roster]) {
      const s = p.stats || {};
      if ((s.min || 0) < 15) continue;
      rows.push({
        min: s.min, pts: s.pts || 0, reb: (s.oreb || 0) + (s.dreb || 0), oreb: s.oreb || 0, ast: s.ast || 0, stl: s.stl || 0, blk: s.blk || 0, tov: s.tov || 0,
        fgm: s.fgm || 0, fga: s.fga || 0, tpm: s.tpm || 0, tpa: s.tpa || 0, ftm: s.ftm || 0, fta: s.fta || 0, pf: s.pf || 0,
        created: p.created ? { a: p.created.a, m: p.created.m } : null,
      });
    }
  }
}
if (process.env.FL_OUT) { mkdirSync(process.env.FL_OUT, { recursive: true }); writeFileSync(`${process.env.FL_OUT}/league.json`, JSON.stringify(rows)); }
console.log(`${used} matchups x ${GAMES} games: ${rows.length} rotation player-nights`);
