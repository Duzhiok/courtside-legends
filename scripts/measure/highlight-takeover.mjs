// B183 slice 12 measurement: how rare is a takeover stretch, under which definition?
// The same 80 seeded 2016 games as slices 9-11 (scripts/measure/highlight-q4.mjs /
// highlight-signature.mjs / highlight-goahead.mjs), stepped possession by possession so every
// man's made-shot streak can be reconstructed from his fgm/fga deltas, and cross-checked against
// the production counter (p.makeStreak, the longest run of consecutive made field goals) man for
// man. The audit variants beside it: the engine's hot state (the match-event takeover card's own
// condition is a top-2 star at hot >= 2), and the streak variants that also land in the rarity
// band (5+ straight with 12+ streak points, 5+ completed in the second half).
//   node scripts/measure/highlight-takeover.mjs
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { seasonToCard, PLAYERS } from "../../js/data/players.js";
import { buildCpuTeamForYear } from "../../js/engine/season.js";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";

// The coach-golden setup (tests/helpers/coachGolden.js playGolden), stepped by hand instead of
// runFast so the shot sequence is observable; the games themselves are the same.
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
      q: sim.quarter,
      line: new Map([["h", sim.home], ["a", sim.away]].flatMap(([k, side]) => side.roster.map((p) => [`${p.id}|${k}`,
        { fgm: p.stats.fgm, fga: p.stats.fga, pts: p.stats.pts, hot: p.hot || 0 }]))),
    };
    sim.step();
    onStep(sim, before);
  }
  sim._quiet = false;
  return sim;
}

const rows = [];
let counterMismatch = 0;
for (let g = 0; g < 80; g++) {
  const track = new Map(); // key -> reconstruction state
  const stars = new Set(); // each side's top-2 by overall: the match-event card's star pool
  const sim = playStepped(g, (s, before) => {
    if (!stars.size) for (const [k, side] of [["h", s.home], ["a", s.away]]) {
      [...side.roster].sort((x, y) => (y.overall || 0) - (x.overall || 0)).slice(0, 2)
        .forEach((p) => stars.add(`${p.id}|${k}`));
    }
    for (const [k, side] of [["h", s.home], ["a", s.away]]) for (const p of side.roster) {
      const key = `${p.id}|${k}`;
      if (!track.has(key)) track.set(key, { streak: 0, longest: 0, streakPts: 0, five12: false, fiveH2: false, maxHot: 0, starHot: false });
      const t = track.get(key);
      const b = before.line.get(key);
      const dFgm = p.stats.fgm - b.fgm, dFga = p.stats.fga - b.fga;
      if (dFga > 0) {
        if (dFgm >= dFga) { t.streak += dFgm; t.streakPts += p.stats.pts - b.pts; }
        else if (dFgm > 0) { t.streak = dFgm; t.streakPts = p.stats.pts - b.pts; }
        else { t.streak = 0; t.streakPts = 0; }
        t.longest = Math.max(t.longest, t.streak);
        if (t.streak >= 5 && t.streakPts >= 12) t.five12 = true;
        if (t.streak >= 5 && before.q >= 3) t.fiveH2 = true;
      }
      t.maxHot = Math.max(t.maxHot, p.hot || 0);
      if (stars.has(key) && (p.hot || 0) >= 2) t.starHot = true;
    }
  });
  for (const [k, side] of [["h", sim.home], ["a", sim.away]]) for (const p of side.roster) {
    const t = track.get(`${p.id}|${k}`);
    if (t.longest !== p.makeStreak) counterMismatch += 1; // reconstruction vs the production counter
    if (!(p.stats.min > 0)) continue;
    rows.push({
      longest: p.makeStreak, five12: t.five12, fiveH2: t.fiveH2, maxHot: t.maxHot, starHot: t.starHot,
      q4: p.qpts[3], sig: p.sigMoments, ga: p.goAhead,
    });
  }
}
console.log("player-games played", rows.length, "counterMismatch", counterMismatch);
const show = (label, fn) => {
  const n = rows.filter(fn).length;
  console.log(`${label}: ${n} (${(100 * n / rows.length).toFixed(2)}% of played, ${(n / 80).toFixed(2)}/game both teams)`);
};
for (const t of [4, 5, 6, 7]) show(`longest made-FG streak >=${t}`, (r) => r.longest >= t);
show("streak >=5 with >=12 streak points", (r) => r.five12);
show("streak >=5 completed in the second half", (r) => r.fiveH2);
show("reached hot >=2 (the card's heat, any man)", (r) => r.maxHot >= 2);
show("reached hot ==3 (nuclear)", (r) => r.maxHot >= 3);
show("top-2 star reached hot >=2 (the card's condition, both teams)", (r) => r.starHot);
console.log("distribution longest streak:", [0, 1, 2, 3, 4, 5, 6, 7].map((t) => `${t}:${rows.filter((r) => r.longest === t).length}`).join(" "),
  `8+:${rows.filter((r) => r.longest >= 8).length}`);
console.log("max longest streak:", Math.max(...rows.map((r) => r.longest)));
// overlap with the slice-9/10/11 stories, for the precedence call when several are present
show("streak >=6 and go-ahead >=1", (r) => r.longest >= 6 && r.ga >= 1);
show("streak >=6 and q4>=10", (r) => r.longest >= 6 && r.q4 >= 10);
show("streak >=6 and sig>=3", (r) => r.longest >= 6 && r.sig >= 3);
show("all four richer stories", (r) => r.longest >= 6 && r.ga >= 1 && r.q4 >= 10 && r.sig >= 3);
