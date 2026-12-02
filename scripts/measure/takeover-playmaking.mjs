// AS7b measurement: what does one playmaking stretch do now that it gives the two best off-ball men the plan's opt-in quality seam
// (AS5e: `gameplan.pnr = { quality: true, offBall }`, armed in armStretch next to the organize request)?
// Paired by seed, like takeover-kinds.mjs: the same game with the meter full at the start and the stretch taken when the automatic rule
// says so, against the same game where he always says "not yet". The runs diverge after the first possession of the stretch, so this is
// a rate comparison over many games, not a replay; read the +/- (one standard error of the difference).
// The hero is the best playmaking specialist on the ten teams (Nash, PHO 2005 in the AS7 run); the ship rule is the takeoverKind.js
// comment: assists and/or team scoring significantly positive AND opponent points not rising.
// Usage: node scripts/measure/takeover-playmaking.mjs [games=80] [sample=a]
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";
import { driveGame } from "../../js/reborn/season.js";
import { KINDS, kindScores, strongestKind } from "../../js/reborn/takeoverKind.js";
import { SURGE_FULL } from "../../js/reborn/surge.js";

const GAMES = Number(process.argv[2]) || 80;
const SAMPLE = process.argv[3] || "a";
const TEAMS = [["CHI", 1996], ["SEA", 1996], ["LAL", 2001], ["SAS", 1999], ["HOU", 1995], ["DET", 2004], ["BOS", 1986], ["UTA", 1997], ["PHO", 2005], ["LAL", 1987]];
const KIND = "playmaking";

const pool = [];
for (const [abbr, year] of TEAMS) {
  let t;
  try { t = realTeam(abbr, year); } catch { continue; }
  for (const p of t.players) {
    const kind = strongestKind(p, KINDS); // all five, shipped or not
    pool.push({ abbr, year, name: p.name, kind, scores: kindScores(p), score: kindScores(p)[kind] });
  }
}
const hero = pool.filter((p) => p.kind === KIND && p.abbr !== "CHI").sort((a, b) => b.score - a.score)[0]
  || pool.filter((p) => p.kind === KIND).sort((a, b) => b.score - a.score)[0];
if (!hero) { console.log("playmaking: nobody on these teams"); process.exit(0); }
console.log(`hero: ${hero.name} (${hero.abbr} ${hero.year})  playmaking=${Math.round(hero.scores.playmaking)} scoring=${Math.round(hero.scores.scoring)}`);

async function play(team, seed, { startLevel, hold }) {
  const home = realTeam(team[0], team[1]);
  const away = realTeam("CHI", 1996);
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(seed)), onEvent() {}, onTick() {}, onEnd() {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true });
  const id = sim.home.roster.find((p) => p.name === hero.name)?.id;
  if (!id) return null;
  const out = await driveGame(sim, id, { surge: { kind: KIND, startLevel, onSurge: hold ? async () => "hold" : null } });
  const me = sim.home.roster.find((p) => p.id === id);
  return {
    used: out.surge.uses.length,
    ast: Number(me.stats?.ast) || 0,
    pts: Number(me.stats?.pts) || 0,
    tov: Number(me.stats?.tov) || 0,
    teamPts: sim.score.home,
    oppPts: sim.score.away,
    diff: sim.score.home - sim.score.away,
  };
}
const mean = (a) => a.reduce((t, v) => t + v, 0) / (a.length || 1);
const variance = (a) => { const m = mean(a); return a.reduce((t, v) => t + (v - m) ** 2, 0) / Math.max(1, a.length - 1); };
const se = (a, b) => Math.sqrt((variance(a) / a.length) + (variance(b) / b.length));
const d = (on, off, k) => mean(on.map((r) => r[k])) - mean(off.map((r) => r[k]));
const s = (on, off, k) => se(on.map((r) => r[k]), off.map((r) => r[k]));

const team = [hero.abbr, hero.year];
const on = [], off = [];
for (let g = 0; g < GAMES; g++) {
  const seed = `tkpm-${SAMPLE}-${g}`;
  const a = await play(team, seed, { startLevel: SURGE_FULL, hold: false });
  const b = await play(team, seed, { startLevel: SURGE_FULL, hold: true });
  if (a) on.push(a);
  if (b) off.push(b);
}
const fmt = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
console.log(`one playmaking stretch, ${GAMES} paired games (taken in ${Math.round((100 * on.filter((r) => r.used).length) / on.length)}% of the full-start games)`);
console.log(`  hero assists ${mean(on.map((r) => r.ast)).toFixed(2)} vs ${mean(off.map((r) => r.ast)).toFixed(2)}  diff ${fmt(d(on, off, "ast"))} (±${s(on, off, "ast").toFixed(2)})`);
console.log(`  team points  ${mean(on.map((r) => r.teamPts)).toFixed(2)} vs ${mean(off.map((r) => r.teamPts)).toFixed(2)}  diff ${fmt(d(on, off, "teamPts"))} (±${s(on, off, "teamPts").toFixed(2)})`);
console.log(`  opp points   ${mean(on.map((r) => r.oppPts)).toFixed(2)} vs ${mean(off.map((r) => r.oppPts)).toFixed(2)}  diff ${fmt(d(on, off, "oppPts"))} (±${s(on, off, "oppPts").toFixed(2)})`);
console.log(`  final margin ${fmt(d(on, off, "diff"))} (±${s(on, off, "diff").toFixed(2)})   hero pts ${fmt(d(on, off, "pts"))}   hero tov ${fmt(d(on, off, "tov"))}`);
