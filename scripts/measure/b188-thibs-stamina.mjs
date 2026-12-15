// B188 leftover: does Thibodeau's stamina buff (-6, in the coach card since the initial commit) double-count
// the trait Coach Personality 2.0 now models directly (coreLoad/depth reshape target minutes,
// fatigueTolerance 85 lets his men stay on tired)? The -6 is a PENALTY, not a bonus: in sim.js
// applyPossessionFatigue, `load = off.coach.buffs.stamina < 0 ? 1.12 : > 4 ? 0.92 : 1` multiplies the
// fatigue burn of BOTH teams' on-court men on that possession (keyed to the OFFENSIVE team's coach).
// Thibodeau is the only coach with stamina < 0, so he is the only one who ever trips the 1.12 branch.
//
// Arms (same rosters, paired seeds, only the home coach differs; home = the managed/"you" side):
//   thibs      as-is (stamina -6)
//   thibs0     identical clone with buffs.stamina = 0 (in-process override only; load = 1)
//   rookie     rookie-hc-2024 baseline (stamina 4 -> load 1; coreLoad 35 / depth 65)
//   dantoni    other short-rotation coach for scale (stamina 2 -> load 1; fatigueTolerance 65)
// Two regimes, because they differ in whether -6 even survives tip-off:
//   auto       autoOffense on (hosted/quick-sim): managedOffensePlan rewrites buffs via applyPhilosophy
//              (stam -2..4 by game state) at quarter breaks/timeouts, erasing the -6.
//   manual     autoOffense off, autoRotation/autoDefense on: philosophy stays at the coach's own buffs,
//              the way a human-coached game starts (app.js seeds the sliders from coach.buffs).
// Usage: node scripts/measure/b188-thibs-stamina.mjs [year=2016] [games=240]
import { COACHES } from "../../js/data/coaches.js";
import { fatiguePerfMult } from "../../js/engine/sim.js";
import { f, lineOf, mean, playGames } from "./lib/coachGames.mjs";

const YEAR = Number(process.argv[2] || 2016);
const GAMES = Number(process.argv[3] || 240);
const clone = (id) => structuredClone(COACHES.find((c) => c.id === id));
const thibs0 = clone("thibs-2011-chi"); thibs0.buffs = { ...thibs0.buffs, stamina: 0 };
const ARMS = [
  ["thibs", clone("thibs-2011-chi")],
  ["thibs0", thibs0],
  ["rookie", clone("rookie-hc-2024")],
  ["dantoni", clone("dantonio-2018-hou")],
];
const sd = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const ci95 = (xs) => 1.96 * sd(xs) / Math.sqrt(xs.length);

function metrics(sim, acc) {
  const byMin = [...sim.home.roster].sort((a, b) => (b.stats?.min || 0) - (a.stats?.min || 0));
  const top5 = byMin.slice(0, 5);
  const awayTop5 = [...sim.away.roster].sort((a, b) => (b.stats?.min || 0) - (a.stats?.min || 0)).slice(0, 5);
  const line = lineOf(sim.home, sim.score.home, sim.score.away);
  const sum = (k) => sim.home.roster.reduce((s, p) => s + (p.stats?.[k] || 0), 0);
  return {
    starMin: byMin[0].stats?.min || 0,
    top5Min: mean(top5.map((p) => p.stats?.min || 0)),
    starFat: byMin[0].fatigue || 0,
    top5Fat: mean(top5.map((p) => p.fatigue || 0)),
    awayTop5Fat: mean(awayTop5.map((p) => p.fatigue || 0)),
    top5Perf: mean(top5.map((p) => fatiguePerfMult(p))),
    pts: line.pts, oppPts: sim.score.away, won: line.won ? 1 : 0,
    efg: (sum("fgm") + 0.5 * sum("tpm")) / Math.max(1, sum("fga")),
    endStamina: sim.home.coach?.buffs?.stamina,
    courtFat: acc.fat / acc.n, courtPerf: acc.perf / acc.n,
    q4Fat: acc.q4n ? acc.q4fat / acc.q4n : 0, q4Perf: acc.q4n ? acc.q4perf / acc.q4n : 0,
    awayCourtFat: acc.awayFat / acc.n,
  };
}

for (const regime of ["auto", "manual"]) {
  const perArm = {};
  for (const [name, coach] of ARMS) {
    const targets = [], accs = [];
    const sims = playGames(YEAR, GAMES, coach, "b188-thibs", (sim) => {
      targets.push(sim.home.roster.map((p) => p.targetMinutes ?? null).join(","));
      if (regime === "manual") sim.autoOffense = false;
      // End-of-game fatigue is ~0 after break recovery, so sample the on-court men after every step:
      // time-averaged fatigue / performance multiplier is the exposure the -6 could actually move.
      const acc = { n: 0, fat: 0, perf: 0, awayFat: 0, q4n: 0, q4fat: 0, q4perf: 0 };
      accs.push(acc);
      const step = sim.step.bind(sim);
      sim.step = () => {
        step();
        const court = sim.home.onCourt || [], away = sim.away.onCourt || [];
        if (!court.length) return;
        acc.n += 1;
        acc.fat += mean(court.map((p) => p.fatigue || 0));
        acc.perf += mean(court.map((p) => fatiguePerfMult(p)));
        acc.awayFat += mean(away.map((p) => p.fatigue || 0));
        if (sim.quarter >= 4) { acc.q4n += 1; acc.q4fat += mean(court.map((p) => p.fatigue || 0)); acc.q4perf += mean(court.map((p) => fatiguePerfMult(p))); }
      };
    });
    perArm[name] = { rows: sims.map((sim, i) => metrics(sim, accs[i])), targets };
  }
  console.log(`\n== regime ${regime} (year ${YEAR}, n=${GAMES} paired seeds/arm, home coach only differs) ==`);
  console.log(["arm".padEnd(8), "starMin", "top5Min", "courtFat", "q4Fat", "awayCourtFat", "courtPerf", "q4Perf", "pts", "oppPts", "wins", "eFG", "endStam"].join("  "));
  for (const [name] of ARMS) {
    const r = perArm[name].rows, col = (k, d = 1) => f(mean(r.map((x) => x[k])), d);
    const endStam = [...new Set(r.map((x) => x.endStamina))].sort((a, b) => a - b).join("/");
    console.log([name.padEnd(8), col("starMin"), col("top5Min"), col("courtFat"), col("q4Fat"), col("awayCourtFat"), col("courtPerf", 3), col("q4Perf", 3), col("pts"), col("oppPts"), `${r.reduce((s, x) => s + x.won, 0)}/${GAMES}`, col("efg", 3), endStam].join("  "));
  }
  // Neutralization check: thibs vs thibs0 must start from identical minute targets (same profile id).
  const sameTargets = perArm.thibs.targets.every((t, i) => t === perArm.thibs0.targets[i]);
  console.log(`targetMinutes identical thibs vs thibs0 in all ${GAMES} games: ${sameTargets}`);
  // Paired per-seed deltas, thibs - thibs0 (the isolated -6 effect) and thibs - rookie (total trait).
  for (const [label, other] of [["thibs-thibs0", "thibs0"], ["thibs-rookie", "rookie"]]) {
    const parts = [];
    for (const k of ["starMin", "top5Min", "courtFat", "q4Fat", "awayCourtFat", "courtPerf", "q4Perf", "pts", "oppPts", "won"]) {
      const d = perArm.thibs.rows.map((x, i) => x[k] - perArm[other].rows[i][k]);
      const dec = k.endsWith("Perf") || k === "won" ? 3 : 2;
      parts.push(`${k} ${mean(d) >= 0 ? "+" : ""}${f(mean(d), dec)}±${f(ci95(d), dec)}`);
    }
    console.log(`paired ${label} (mean±95%CI): ${parts.join("  ")}`);
  }
}
