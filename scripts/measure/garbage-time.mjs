// B160 C2 measurement. Real Reborn rookies x a full schedule, the SAME seeds played twice: garbage time off (how Reborn has always
// run: the engine's "up 20+ in the 4th, starters sit" is live-games-only) and on. What changes, for whom, and what stays put?
// Usage: node scripts/measure/garbage-time.mjs [heroes=12]
import { readFileSync } from "node:fs";
import { createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { GameSim } from "../../js/engine/sim.js";

// SYMMETRIC=1: what if the TRAILING team's starters sat too (a coach down 20+ in the 4th pulls them as well)? The engine today benches
// only the leader's. Patched here, in the measurement only, to see the effect before anyone decides to build it.
if (process.env.SYMMETRIC) {
  GameSim.prototype.isGarbageTime = function (team) {
    if (!team || (this._quiet && !this.garbageTimeQuiet) || this.quarter < 4) return false;
    return Math.abs((this.score?.home || 0) - (this.score?.away || 0)) >= 20;
  };
}

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const HEROES = Number(process.argv[2]) || 12;
const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : "n/a");
const avg = (xs) => (xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(2) : "n/a");

async function season(h, garbageTime) {
  let reborn = createRebornState(`garbage-measure-${h}`, ROWS);
  const s = { ...buildSeason(reborn, ROWS), league: false };
  const rows = [];
  for (let i = 0; i < s.games.length; i++) {
    const out = await playGame(reborn, s, ROWS, { garbageTime });
    if (!out) break;
    reborn = out.reborn;
    const r = out.report;
    rows.push({ hero: h, min: r.line.min, role: r.roleBefore, margin: r.margin, won: r.won, delta: r.trustDelta, trustAfter: r.trustAfter,
      decMin: r.decided?.minutes || 0, decGs: r.decided?.gameScore ?? null, gs: r.gameScore, pts: r.line.pts,
      perf: r.trustParts?.find((x) => x.kind === "performance") || null });
  }
  return rows;
}

const off = [];
const on = [];
for (let h = 1; h <= HEROES; h++) {
  off.push(...(await season(h, false)));
  on.push(...(await season(h, true)));
}
const total = (rows, f) => rows.reduce((s, r) => s + f(r), 0);
console.log(`${HEROES} real rookies x a full schedule: ${off.length} games each way (same seeds)`);
for (const [label, rows] of [["OFF (as Reborn has always run)", off], ["ON  (engine garbage time in Reborn)", on]]) {
  const played = rows.filter((r) => r.min >= 8);
  console.log(`\n${label}`);
  console.log(`  games with 8+ minutes: ${pct(played.length, rows.length)};  DNP-ish (<1 min): ${pct(rows.filter((r) => r.min < 1).length, rows.length)};  avg minutes ${avg(rows.map((r) => r.min))}`);
  console.log(`  games where he was on the floor once it was decided: ${pct(rows.filter((r) => r.decMin > 0).length, rows.length)};  minutes decided / all: ${pct(total(rows, (r) => r.decMin), total(rows, (r) => r.min))}`);
  console.log(`  wins ${pct(rows.filter((r) => r.won).length, rows.length)};  mean final margin ${avg(rows.map((r) => r.margin))}`);
  console.log(`  avg trust change per game ${avg(rows.map((r) => r.delta))};  final trust (mean of heroes) ${avg(Array.from({ length: HEROES }, (_, i) => rows.filter((r) => r.hero === i + 1).at(-1)?.trustAfter ?? 0))}`);
}
console.log("\nBy the standing he starts the game at (same seed, same game index):");
for (const role of ["dnp", "garbage", "bench", "rotation", "starter"]) {
  const a = off.filter((r) => r.role === role);
  const b = on.filter((r) => r.role === role);
  if (a.length + b.length < 12) continue;
  console.log(`  ${role.padEnd(8)} minutes ${avg(a.map((r) => r.min))} -> ${avg(b.map((r) => r.min))}   (${a.length} / ${b.length} games)`);
}
// A game that is NOT decided must be untouched: pair up the games by (hero, index) and compare the ones that stayed within 15 either way.
const pair = off.map((r, i) => ({ a: r, b: on[i] })).filter(({ a, b }) => a.hero === b.hero);
const close = pair.filter(({ a, b }) => a.margin < 15 && b.margin < 15);
console.log(`\nGames that stayed close both ways (${close.length} of ${pair.length}): identical minutes ${pct(close.filter(({ a, b }) => a.min === b.min).length, close.length)}, identical result ${pct(close.filter(({ a, b }) => a.won === b.won).length, close.length)}`);
console.log(`Result flipped anywhere: ${pair.filter(({ a, b }) => a.won !== b.won).length} of ${pair.length} games`);

// The trust weighting, on the games that actually had decided time: what the performance part moved trust by, against what it would have
// moved it by had the whole game counted in full (the old rule).
const naive = (p) => Math.max(-5, Math.min(7, Math.round((p.gameScore - p.expected) * 1.2)));
const withDec = on.filter((r) => r.perf?.decided);
console.log(`\nGames with decided time on the floor (ON): ${withDec.length}. Of them his team won ${pct(withDec.filter((r) => r.won).length, withDec.length)}; decided minutes in wins ${avg(withDec.filter((r) => r.won).map((r) => r.decMin))} vs losses ${avg(withDec.filter((r) => !r.won).map((r) => r.decMin))} per game`);
console.log(`  performance trust per game: ${avg(withDec.map((r) => r.perf.delta))} with the half weight vs ${avg(withDec.map((r) => naive(r.perf)))} had it counted in full;  positive games ${avg(withDec.filter((r) => naive(r.perf) > 0).map((r) => r.perf.delta))} vs ${avg(withDec.filter((r) => naive(r.perf) > 0).map((r) => naive(r.perf)))}, negative games ${avg(withDec.filter((r) => naive(r.perf) < 0).map((r) => r.perf.delta))} vs ${avg(withDec.filter((r) => naive(r.perf) < 0).map((r) => naive(r.perf)))}`);
console.log(`  games where the weighting changed the trust point at all: ${pct(withDec.filter((r) => r.perf.delta !== naive(r.perf)).length, withDec.length)}`);
