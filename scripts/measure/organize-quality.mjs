// AS5d measurement: does the QUALITY of a setup show in the points? Same game, rotating possessions of ours, every man on the floor in turn runs the offence (so every quality tier turns up):
//   counted (quality on)  |  noq (the same setup without it)  |  natural (the possession the engine plays).
// Per possession: our points, whether the kick-out reached the receiver, and the organizer's quality. Rows are written per team so the teams can run in parallel.
// Usage: OZ_TEAM=SEA OZ_OUT=/tmp/oz node scripts/measure/organize-quality.mjs 80      then      OZ_LOAD=/tmp/oz node scripts/measure/organize-quality.mjs
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { realTeam } from "../../tests/helpers/realGame.js";
import { playOrganizePossession } from "../../js/reborn/offenseMoves.js";
import { createCooldowns } from "../../js/reborn/activeSkills.js";
import { organizeQuality } from "../../js/engine/organizePlan.js";

const GAMES = Number(process.argv[2]) || 10;
const ALL = [["SEA", 1996], ["LAL", 2001], ["SAS", 1999], ["HOU", 1995], ["DET", 2004], ["BOS", 1986], ["PHO", 2005], ["UTA", 1997], ["LAL", 1987]];
const TEAMS = process.env.OZ_TEAM ? ALL.filter(([a]) => a === process.env.OZ_TEAM) : ALL;
let rows = { counted: [], noq: [], natural: [] };
let parity = 0;
for (const [abbr, year] of process.env.OZ_LOAD ? [] : TEAMS) {
  try { realTeam(abbr, year); } catch { continue; }
  for (let g = 0; g < GAMES; g++) {
    const sim = new GameSim({ home: realTeam(abbr, year), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`oz-${abbr}-${year}-${g}`)), onEvent() {}, onTick() {}, onEnd() {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true });
    for (let guard = 0; guard < 4000 && sim.running; guard++) {
      if (sim.possession !== "home" || sim.clock < 30) { sim.step(); continue; }
      const floor = sim.home.onCourt;
      // OZ_BEST=1: always the best passer on the floor (a playmaker takeover's real user: Nash, Stockton, Magic), otherwise every man in turn
      const hero = process.env.OZ_BEST ? [...floor].sort((a, b) => b.pass - a.pass)[0] : floor[parity % floor.length];
      const slot = process.env.OZ_BEST ? parity % 3 : Math.floor(parity / floor.length) % 3;
      parity++;
      const before = sim.score.home;
      const q = organizeQuality(hero, null, null);
      let reached = false;
      if (slot === 2) sim.step();
      else reached = !!playOrganizePossession(sim, { playerId: hero.id, cooldowns: createCooldowns(), quality: slot === 0, weight: Number(process.env.OZ_MULT) || 1 }).used;
      rows[["counted", "noq", "natural"][slot]].push({ pts: sim.score.home - before, q, reached: reached ? 1 : 0 });
    }
  }
}
if (process.env.OZ_OUT) writeFileSync(`${process.env.OZ_OUT}/${process.env.OZ_TEAM || "all"}.json`, JSON.stringify(rows));
if (process.env.OZ_LOAD) {
  rows = { counted: [], noq: [], natural: [] };
  for (const f of readdirSync(process.env.OZ_LOAD).filter((x) => x.endsWith(".json"))) {
    const r = JSON.parse(readFileSync(`${process.env.OZ_LOAD}/${f}`, "utf8"));
    for (const k of Object.keys(rows)) rows[k].push(...r[k]);
  }
}
if (process.env.OZ_LOAD || !process.env.OZ_OUT) {
  const stat = (l) => { const m = l.reduce((t, r) => t + r.pts, 0) / Math.max(1, l.length); return { m, se: Math.sqrt(l.reduce((t, r) => t + (r.pts - m) ** 2, 0) / Math.max(1, l.length - 1) / Math.max(1, l.length)), n: l.length }; };
  const diff = (a, b) => { const x = stat(a), y = stat(b); const d = x.m - y.m; const e = Math.hypot(x.se, y.se); return `${d >= 0 ? "+" : ""}${d.toFixed(3)} +/- ${e.toFixed(3)}`; };
  const used = (l) => l.filter((r) => r.reached);
  console.log(`possessions: counted ${rows.counted.length} (reached ${used(rows.counted).length}), noq ${rows.noq.length}, natural ${rows.natural.length}`);
  console.log(`setup (counted) vs natural: ${diff(rows.counted, rows.natural)};  noq vs natural: ${diff(rows.noq, rows.natural)};  counted vs noq: ${diff(rows.counted, rows.noq)}`);
  const all = [...rows.counted, ...rows.noq].map((r) => r.q).sort((a, b) => a - b);
  const lo = all[Math.floor(all.length / 3)], hi = all[Math.floor((2 * all.length) / 3)];
  for (const [name, f] of [["low", (r) => r.q < lo], ["mid", (r) => r.q >= lo && r.q < hi], ["high", (r) => r.q >= hi]]) {
    const c = rows.counted.filter(f), n = rows.noq.filter(f);
    console.log(`${name.padEnd(5)} n ${c.length}/${n.length} mean q ${(c.reduce((t, r) => t + r.q, 0) / Math.max(1, c.length)).toFixed(2)}  counted - noq ${diff(c, n)}`);
  }
}
