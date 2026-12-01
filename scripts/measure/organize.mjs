// AS5 measurement: what does "I run the offence" (sim.requestedOrganize) do to the possession? Same game, alternating possessions of ours. BOTH groups give the ball to the hero
// (requestedBallHandlerId = the best PASSER on the floor), the treated group also asks him to organize (the engine's own kick-out path) - so the difference is that one request.
// Per possession: our points, a turnover, whether the kick-out happened, the hero's own shots, his assists.
// Usage: OZ_SEED=a [OZ_SKILL=dime_dropper] node scripts/measure/organize.mjs [games=30]
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";

const GAMES = Number(process.argv[2]) || 30;
const SEED = process.env.OZ_SEED || "a";
const SKILL = process.env.OZ_SKILL || ""; // e.g. dime_dropper: the hero owns it in BOTH groups, so the difference is still the request alone
const TEAMS = [["SEA", 1996], ["LAL", 2001], ["SAS", 1999], ["HOU", 1995], ["DET", 2004], ["BOS", 1986]];
const rows = { treated: [], control: [] };
const sum = (team, key) => team.roster.reduce((t, p) => t + (p.stats?.[key] || 0), 0);
let parity = 0;
for (const [abbr, year] of TEAMS) {
  try { realTeam(abbr, year); } catch { continue; }
  for (let g = 0; g < GAMES; g++) {
    const sim = new GameSim({ home: realTeam(abbr, year), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`oz-${SEED}-${abbr}-${g}`)), onEvent() {}, onTick() {}, onEnd() {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true });
    for (let guard = 0; guard < 4000 && sim.running; guard++) {
      if (sim.possession !== "home" || sim.clock < 30) { sim.step(); continue; }
      const hero = [...sim.home.onCourt].sort((a, b) => (Number(b.pass) || 0) - (Number(a.pass) || 0))[0];
      const row = sim.home.roster.find((p) => p.id === hero.id);
      if (SKILL) for (const p of [hero, row]) if (!(p.skills || []).includes(SKILL)) p.skills = [...(p.skills || []), SKILL];
      const s = row.stats;
      const treat = parity++ % 2 === 0;
      const before = { pts: sim.score.home, tov: sum(sim.home, "tov"), fga: s.fga || 0, ast: s.ast || 0 };
      sim.requestedBallHandlerId = hero.id;
      sim.requestedOrganize = treat ? hero.id : null;
      sim.organizeUsed = null;
      sim.step();
      sim.requestedBallHandlerId = null;
      const kicked = !!sim.organizeUsed;
      sim.requestedOrganize = null;
      sim.organizeUsed = null;
      rows[treat ? "treated" : "control"].push({ pts: sim.score.home - before.pts, tov: sum(sim.home, "tov") - before.tov > 0 ? 1 : 0, kick: kicked ? 1 : 0, heroShot: (s.fga || 0) - before.fga, heroAst: (s.ast || 0) - before.ast });
    }
  }
}
const mean = (l, k) => l.reduce((t, r) => t + r[k], 0) / Math.max(1, l.length);
const se = (l, k) => { const m = mean(l, k); return Math.sqrt(l.reduce((t, r) => t + (r[k] - m) ** 2, 0) / Math.max(1, l.length - 1) / Math.max(1, l.length)); };
console.log(`organize: possessions treated ${rows.treated.length}, control ${rows.control.length}; the kick-out reached him in ${(mean(rows.treated, "kick") * 100).toFixed(0)}% of the treated`);
for (const k of ["pts", "tov", "heroShot", "heroAst"]) {
  const t = mean(rows.treated, k), c = mean(rows.control, k);
  const e = Math.sqrt(se(rows.treated, k) ** 2 + se(rows.control, k) ** 2);
  console.log(`  ${k.padEnd(9)} treated ${t.toFixed(3)}  control ${c.toFixed(3)}  diff ${(t - c) >= 0 ? "+" : ""}${(t - c).toFixed(3)} (± ${e.toFixed(3)})${Math.abs(t - c) > 2 * e ? "  <- real" : ""}`);
}
