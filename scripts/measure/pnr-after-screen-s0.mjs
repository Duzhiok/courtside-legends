// B229: what does the pick-and-roll "after the screen" choice (roll / pop / slip / ghost) really do to a game?
// Same random 1996 matchups and the SAME seeds for every arm; only the home team's pnr plan differs, so each arm's difference to "no plan" is PAIRED (its SE comes from the per-game differences).
// Upper bound by design: every home player is on the "pnr" action, so the plan is exercised as much as a game can. Two screener types, because pop only exists for a floor shooter:
//   big     = the team's best-paint C/PF who is NOT a floor shooter (the roll man);  shooter = the team's best floor shooter at SF/PF/C (the pop man).
// Usage: N=1500 node scripts/measure/pnr-after-screen-s0.mjs   (about 0.05 s a game: N=1500 is ~11 min; prints one table at the end, a heartbeat on stderr)
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { seasonToCard, PLAYERS } from "../../js/data/players.js";
import { buildCpuTeamForYear } from "../../js/engine/season.js";
import { GameSim } from "../../js/engine/sim.js";
import { isFloorShooter } from "../../js/engine/shooterType.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";

const N = +process.env.N || 1500;
const YEAR = +process.env.YEAR || 1996;
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
if (!PLAYERS.some((p) => p.season === YEAR)) PLAYERS.push(...ROWS.filter((r) => r.season === YEAR).map(seasonToCard));
const teams = historicalSeason(YEAR).teams;

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)); };
const f = (x, d = 2) => (x >= 0 ? "+" : "") + x.toFixed(d);
const best = (players, key) => players.reduce((a, p) => (!a || (p[key] || 0) > (a[key] || 0) ? p : a), null);

/** One game of seed g: the matchup is a function of g alone; `plan` is null (no plan) or { afterScreen }; `kind` picks the screener. Returns null when the home team has no such screener. */
function play(g, kind, plan) {
  const rng = seededStream(hashSeed(`pnr-s0|${YEAR}|${g}`));
  const a = teams[Math.floor(rng() * teams.length)];
  let b = teams[Math.floor(rng() * teams.length)];
  if (b === a) b = teams[(teams.indexOf(a) + 1) % teams.length];
  Math.random = seededStream(hashSeed(`pnr-s0-global|${YEAR}|${g}`));
  const home = buildCpuTeamForYear(YEAR, a, new Set());
  const away = buildCpuTeamForYear(YEAR, b, new Set());
  const top = [...home.players].sort((x, y) => (y.overall ?? 0) - (x.overall ?? 0)).slice(0, 9);
  const screener = kind === "big"
    ? best(top.filter((p) => ["C", "PF"].includes(p.playPos || p.pos) && !isFloorShooter(p)), "paint")
    : best(top.filter((p) => ["SF", "PF", "C"].includes(p.playPos || p.pos) && isFloorShooter(p)), "three");
  if (!screener) return null;
  for (const p of home.players) p.orders = { ...(p.orders || {}), action: "pnr" };
  if (plan) home.gameplan = { ...(home.gameplan || {}), pnr: { screenerId: screener.id, ...plan } };
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng, onEvent() {}, onTick() {}, onEnd() {} });
  sim.runFast();
  const h = sim.score.home, w = sim.score.away;
  return { margin: h - w, win: h > w ? 1 : h < w ? 0 : 0.5, pts: h, tov: sim.home.roster.reduce((s, p) => s + (p.stats.tov || 0), 0) };
}

const ARMS = [["none", null], ["roll", { afterScreen: "roll" }], ["pop", { afterScreen: "pop" }], ["slip", { afterScreen: "slip" }], ["ghost", { afterScreen: "ghost" }]];
for (const kind of ["big", "shooter"]) {
  const rows = Object.fromEntries(ARMS.map(([k]) => [k, []]));
  const t0 = Date.now();
  for (let g = 0; g < N; g += 1) {
    const base = play(g, kind, null);
    if (!base) continue; // no such screener on this team: the game is out of every arm
    rows.none.push(base);
    for (const [name, plan] of ARMS.slice(1)) rows[name].push(play(g, kind, plan));
    if (g % 100 === 99) process.stderr.write(`${kind} ${g + 1}/${N} (${((Date.now() - t0) / 1000).toFixed(0)}s)\n`);
  }
  const n = rows.none.length;
  console.log(`\n== screener: ${kind} (${YEAR}, ${n} games an arm, same seeds; differences are paired, +- is one standard error)`);
  console.log(`none   : home pts ${mean(rows.none.map((r) => r.pts)).toFixed(1)}, margin ${f(mean(rows.none.map((r) => r.margin)))}, win ${(100 * mean(rows.none.map((r) => r.win))).toFixed(1)}%, tov ${mean(rows.none.map((r) => r.tov)).toFixed(2)}`);
  const diff = (a, b, key) => { const d = rows[a].map((r, i) => r[key] - rows[b][i][key]); return [mean(d), sd(d) / Math.sqrt(d.length)]; };
  for (const [name] of [...ARMS.slice(1), ["pop vs roll"]]) {
    const [a, b] = name === "pop vs roll" ? ["pop", "roll"] : [name, "none"];
    const [m, ms] = diff(a, b, "margin"), [w, ws] = diff(a, b, "win"), [t, ts] = diff(a, b, "tov"), [p, ps] = diff(a, b, "pts");
    console.log(`${name.padEnd(12)} vs ${b.padEnd(4)}: pts ${f(p)} +-${ps.toFixed(2)} | margin ${f(m)} +-${ms.toFixed(2)} | win ${f(100 * w, 1)} +-${(100 * ws).toFixed(1)} pts | tov ${f(t)} +-${ts.toFixed(2)}`);
  }
}
