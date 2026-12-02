// AS5 measurement: what does an off-ball role do for the man who takes it? (`team.gameplan.pnr.offBall[hero] = "cut" | "spot"`, the engine's own plan field.)
// Same game, alternating possessions of ours. BOTH groups run the SAME pick and roll (best ball handler has it, a named screener who is not the hero), the treated group
// also tells the hero to cut / spot - so the difference is that one field and nothing else. (Control "natural" = what the engine plays with no plan, reported for scale.)
// Per possession: our points, a turnover, the hero's shots / points / threes, and whether the ball reached him (he took a shot or the possession's assist went to him).
// QUALITY=1 counts the quality of the move for either act (`plan.quality`, engine/pnrPlan.js offBallQuality); WHO=good|poor then picks the floor man whose move is the best / the worst of the floor
// (instead of the best finisher / shooter), so the same lever can be read for a man who is good at it and one who is not.
// Usage: OB=cut|spot OB_SEED=a [QUALITY=1 WHO=good|poor] node scripts/measure/off-ball.mjs [games=12]
import { GameSim } from "../../js/engine/sim.js";
import { offBallQuality } from "../../js/engine/pnrPlan.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";

const GAMES = Number(process.argv[2]) || 12;
const OB = process.env.OB === "spot" ? "spot" : "cut";
const SEED = process.env.OB_SEED || "a"; // a different value = an independent sample
const QUALITY = process.env.QUALITY === "1";
const WHO = process.env.WHO || "";
const TEAMS = [["SEA", 1996], ["LAL", 2001], ["SAS", 1999], ["HOU", 1995], ["DET", 2004], ["BOS", 1986]];
const rows = { treated: [], control: [] };
const sum = (team, key) => team.roster.reduce((t, p) => t + (p.stats?.[key] || 0), 0);
const handlerOf = (floor) => [...floor].sort((a, b) => (Number(b.handle) || 0) - (Number(a.handle) || 0))[0];
const heroScore = (p) => (OB === "cut" ? Number(p.paint) || 0 : Number(p.three) || 0);

let parity = 0;
for (const [abbr, year] of TEAMS) {
  try { realTeam(abbr, year); } catch { continue; }
  for (let g = 0; g < GAMES; g++) {
    const sim = new GameSim({ home: realTeam(abbr, year), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`ob-${OB}-${SEED}-${abbr}-${g}`)), onEvent() {}, onTick() {}, onEnd() {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true });
    for (let guard = 0; guard < 4000 && sim.running; guard++) {
      if (sim.possession !== "home" || sim.clock < 30) { sim.step(); continue; }
      const floor = sim.home.onCourt;
      const handler = handlerOf(floor);
      const rest = floor.filter((p) => p.id !== handler.id);
      const screener0 = [...rest].sort((a, b) => (Number(b.rebound) || 0) - (Number(a.rebound) || 0))[0];
      const pool = WHO ? rest.filter((p) => p.id !== screener0.id) : rest;
      const byQ = (a, b) => offBallQuality(b, OB) - offBallQuality(a, OB);
      const hero = WHO === "good" ? [...pool].sort(byQ)[0] : WHO === "poor" ? [...pool].sort(byQ).at(-1) : [...rest].sort((a, b) => heroScore(b) - heroScore(a))[0];
      const screener = WHO ? screener0 : [...rest].filter((p) => p.id !== hero.id).sort((a, b) => (Number(b.rebound) || 0) - (Number(a.rebound) || 0))[0];
      if (!hero || !screener) { sim.step(); continue; }
      const treat = parity++ % 2 === 0;
      const heroRow = sim.home.roster.find((p) => p.id === hero.id);
      const s = heroRow.stats;
      const before = { pts: sim.score.home, tov: sum(sim.home, "tov"), fga: s.fga || 0, hp: s.pts || 0, tp: s.tpa || 0, ast: s.ast || 0 };
      const natural = !treat && process.env.OB_VS === "natural"; // the control is the possession as the engine plays it (what "keep reading" is), not the same pick and roll without the cut
      if (natural) sim.step();
      else {
        const plan = sim.home.gameplan;
        const saveAuto = sim.autoOffense;
        sim.autoOffense = false;
        sim.home.gameplan = { ...(plan || {}), pnr: { screenerId: screener.id, afterScreen: "roll", offBall: treat ? { [hero.id]: OB } : {}, ...((treat && OB === "cut" && !process.env.OB_PLAIN) || QUALITY ? { quality: true } : {}) } };
        sim.setOffenseFocus(handler.id, { action: "pnr" });
        sim.requestedBallHandlerId = handler.id;
        sim.step();
        sim.requestedBallHandlerId = null;
        sim.autoOffense = saveAuto;
        sim.home.gameplan = plan;
        sim.setOffenseFocus(null);
      }
      rows[treat ? "treated" : "control"].push({ pts: sim.score.home - before.pts, tov: sum(sim.home, "tov") - before.tov > 0 ? 1 : 0, heroShot: (s.fga || 0) - before.fga, heroPts: (s.pts || 0) - before.hp, heroThree: (s.tpa || 0) - before.tp, heroAst: (s.ast || 0) - before.ast });
    }
  }
}
const mean = (l, k) => l.reduce((t, r) => t + r[k], 0) / Math.max(1, l.length);
const se = (l, k) => { const m = mean(l, k); return Math.sqrt(l.reduce((t, r) => t + (r[k] - m) ** 2, 0) / Math.max(1, l.length - 1) / Math.max(1, l.length)); };
console.log(`${OB}: possessions treated ${rows.treated.length}, control ${rows.control.length}`);
for (const k of ["pts", "tov", "heroShot", "heroPts", "heroThree", "heroAst"]) {
  const t = mean(rows.treated, k), c = mean(rows.control, k);
  const e = Math.sqrt(se(rows.treated, k) ** 2 + se(rows.control, k) ** 2);
  console.log(`  ${k.padEnd(10)} treated ${t.toFixed(3)}  control ${c.toFixed(3)}  diff ${(t - c) >= 0 ? "+" : ""}${(t - c).toFixed(3)} (± ${e.toFixed(3)})${Math.abs(t - c) > 2 * e ? "  <- real" : ""}`);
}
