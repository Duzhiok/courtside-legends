// B183 slice 11 measurement: how rare is a go-ahead basket, under which definition?
// The same 80 seeded 2016 games as slices 9-10 (scripts/measure/highlight-q4.mjs /
// highlight-signature.mjs), stepped possession by possession so every lead change can be
// reconstructed from the score and the scorer's points delta, and cross-checked against the
// production counter (p.goAhead, Q4/OT only) man for man.
//   node scripts/measure/highlight-goahead.mjs
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { seasonToCard, PLAYERS } from "../../js/data/players.js";
import { buildCpuTeamForYear } from "../../js/engine/season.js";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";

// The coach-golden setup (tests/helpers/coachGolden.js playGolden), stepped by hand instead of
// runFast so the score sequence is observable; the games themselves are the same.
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const YEAR = 2016;
if (!PLAYERS.some((p) => p.season === YEAR)) PLAYERS.push(...ROWS.filter((r) => r.season === YEAR).map(seasonToCard));
const TEAMS = historicalSeason(YEAR).teams;

function playStepped(game, onStep) {
  const rng = seededStream(hashSeed(`coach-golden|${game}`));
  const a = TEAMS[game % TEAMS.length];
  const b = TEAMS[(game * 7 + 3) % TEAMS.length === game % TEAMS.length ? (game + 1) % TEAMS.length : (game * 7 + 3) % TEAMS.length];
  Math.random = seededStream(hashSeed(`coach-golden-global|${game}`));
  const home = buildCpuTeamForYear(YEAR, a, new Set());
  const away = buildCpuTeamForYear(YEAR, b, new Set());
  home.coach = null; home.assistant = null;
  away.coach = null; away.assistant = null;
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng });
  sim.autoOffense = sim.autoDefense = sim.autoRotation = true;
  sim._quiet = true; sim.running = true; sim.paused = false; // runFast's own state, stepped manually
  let guard = 0;
  while (sim.running && guard++ < 8000) {
    const before = {
      q: sim.quarter, home: sim.score.home, away: sim.score.away,
      pts: new Map([["h", sim.home], ["a", sim.away]].flatMap(([k, side]) => side.roster.map((p) => [`${p.id}|${k}`, p.stats.pts]))),
    };
    sim.step();
    onStep(sim, before);
  }
  sim._quiet = false;
  return sim;
}

const rows = [];
let otGames = 0, crossEvents = 0, counterMismatch = 0;
for (let g = 0; g < 80; g++) {
  const events = []; // one per possession that took a team from tied-or-trailing to leading
  const sim = playStepped(g, (s, before) => {
    for (const [k, side, dScore, diffBefore] of [
      ["h", s.home, s.score.home - before.home, before.home - before.away],
      ["a", s.away, s.score.away - before.away, before.away - before.home],
    ]) {
      if (!(dScore > 0 && diffBefore <= 0 && diffBefore + dScore > 0)) continue;
      crossEvents += 1;
      const scorers = side.roster
        .map((p) => ({ key: `${p.id}|${k}`, d: p.stats.pts - (before.pts.get(`${p.id}|${k}`) || 0) }))
        .filter((x) => x.d > 0).sort((x, y) => y.d - x.d);
      events.push({ side: k, scorer: scorers[0]?.key, q: before.q, clock: s.clock, diffBefore });
    }
  });
  if (sim.quarter > 4) otGames += 1;
  const winner = sim.score.home > sim.score.away ? "h" : "a";
  const last = events.at(-1);
  for (const [k, side] of [["h", sim.home], ["a", sim.away]]) for (const p of side.roster) {
    const mine = events.filter((e) => e.scorer === `${p.id}|${k}`);
    const q4ot = mine.filter((e) => e.q >= 4).length;
    if (q4ot !== p.goAhead) counterMismatch += 1; // reconstruction vs the production counter
    if (!(p.stats.min > 0)) continue;
    rows.push({
      pts: p.stats.pts, q4: p.qpts[3], sig: p.sigMoments, counter: p.goAhead,
      any: mine.length, q4ot,
      q4otWin: k === winner ? q4ot : 0,
      last5: mine.filter((e) => e.q >= 4 && e.clock <= 300).length,
      last2: mine.filter((e) => e.q >= 4 && e.clock <= 120).length,
      last1: mine.filter((e) => e.q >= 4 && e.clock <= 60).length,
      finalAny: last?.scorer === `${p.id}|${k}` ? 1 : 0,
      finalQ4: last?.scorer === `${p.id}|${k}` && last.q >= 4 ? 1 : 0,
      finalLast2: last?.scorer === `${p.id}|${k}` && last.q >= 4 && last.clock <= 120 ? 1 : 0,
    });
  }
}
console.log("player-games played", rows.length, "otGames", otGames, "lead-change possessions", crossEvents, "counterMismatch", counterMismatch);
const show = (label, fn) => {
  const n = rows.filter(fn).length;
  console.log(`${label}: ${n} (${(100 * n / rows.length).toFixed(2)}% of played, ${(n / 80).toFixed(2)}/game both teams)`);
};
for (const t of [1, 2, 3]) show(`any-quarter go-ahead >=${t}`, (r) => r.any >= t);
for (const t of [1, 2]) show(`Q4/OT go-ahead >=${t}`, (r) => r.q4ot >= t);
show("Q4/OT go-ahead >=1, team won", (r) => r.q4otWin >= 1);
for (const t of [1, 2]) show(`last-5-min go-ahead >=${t}`, (r) => r.last5 >= t);
for (const t of [1, 2]) show(`last-2-min go-ahead >=${t}`, (r) => r.last2 >= t);
show("last-1-min go-ahead >=1", (r) => r.last1 >= 1);
show("final go-ahead of the game (any quarter)", (r) => r.finalAny === 1);
show("final go-ahead in Q4/OT", (r) => r.finalQ4 === 1);
show("final go-ahead in last 2 min", (r) => r.finalLast2 === 1);
console.log("distribution Q4/OT go-ahead:", [0, 1, 2, 3].map((t) => `${t}:${rows.filter((r) => r.q4ot === t).length}`).join(" "));
console.log("max Q4/OT go-ahead:", Math.max(...rows.map((r) => r.q4ot)));
// overlap with the slice-9/10 stories, for the precedence call when several are present
show("Q4/OT go-ahead and q4>=10", (r) => r.q4ot >= 1 && r.q4 >= 10);
show("Q4/OT go-ahead and sig>=3", (r) => r.q4ot >= 1 && r.sig >= 3);
show("all three richer stories", (r) => r.q4ot >= 1 && r.q4 >= 10 && r.sig >= 3);
