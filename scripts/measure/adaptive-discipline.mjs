// B240 AC5 measurement: paired-seed real GameSim, same lineups and opponents,
// three arms per seed — adaptation discipline off / focal coach only / both
// coaches. Adaptive usage (AC2), defence plans (AC3) and tactic choice (AC4)
// are on for both sides in every arm; only the pacing layer toggles. The
// designated side is away and its assistant is off (autoOffense false), so
// the focal home coach is a CPU coach. Reported: cross-match set changes and
// their timing, cross-match live share, plan tactic switches and suppressed
// light switches, applied usage-multiplier jump size, points/margin/win with
// paired SE. No parameter was tuned to these numbers.
// Usage: node scripts/measure/adaptive-discipline.mjs [pairedSeeds] [startSeed]
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { COACHES } from "../../js/data/coaches.js";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";

const SEEDS = Number(process.argv[2] || 1500);
const START = Number(process.argv[3] || 1);
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;

// Same era coaches as the AC4 measurement (tactic choice needs a real pool).
const COACH_OF = {
  "GSW 2016": "kerr-2016-gsw", "LAL 2000": "phil-2000-lal",
  "ORL 1995": "overseas-hc-2020", "CHI 1996": "phil-1996-chi",
  "MIA 2013": "spo-2020-mia", "SAS 2014": "pop-2003-sas",
};

function team(code, season) {
  const players = ROWS.filter((r) => r.team === code && r.season === season)
    .map(seasonToCard).sort((a, b) => (b.ovr || 0) - (a.ovr || 0)).slice(0, 10);
  const starters = [];
  for (const pos of ["PG", "SG", "SF", "PF", "C"]) {
    const pick = players.find((p) => (p.playPos || p.pos) === pos && !starters.includes(p))
      || players.find((p) => !starters.includes(p));
    if (pick) starters.push(pick);
  }
  const coach = COACHES.find((c) => c.id === COACH_OF[`${code} ${season}`]) || null;
  return { name: `${code} ${season}`, players, starterIds: starters.map((p) => p.id), coach };
}

const PAIRS = [
  [team("GSW", 2016), team("LAL", 2000)],
  [team("ORL", 1995), team("CHI", 1996)],
  [team("MIA", 2013), team("SAS", 2014)],
];
const ARMS = [
  ["off", false],
  ["focal", { home: true, away: false }],
  ["both", { home: true, away: true }],
];

function play(seed, pair, adaptiveDiscipline) {
  const [home, away] = pair;
  const sim = new GameSim({
    home: structuredClone(home), away: structuredClone(away), youSide: "away",
    injuries: false, speed: 3,
    adaptiveCoaching: { home: true, away: true },
    adaptiveDefense: { home: true, away: true },
    adaptiveTactics: { home: true, away: true },
    adaptiveDiscipline,
    adaptivePersonality: false, adaptiveCoverage: false, adaptiveRotation: false, // AC6 pinned off so this script keeps measuring AC5 alone
    rng: seededStream(hashSeed(`adaptive-discipline|${seed}|${home.name}|${away.name}`)),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.autoRotation = true;
  // Instrument the focal (home) channels: applied usage jumps per possession
  // and cross-match set-change timing, read off the plans the engine applies.
  let prevMult = null;
  let jumpSum = 0;
  let jumpN = 0;
  let bigJumps = 0;
  const origUsage = sim.refreshAdaptivePlan.bind(sim);
  sim.refreshAdaptivePlan = (off, def, opts) => {
    const plan = origUsage(off, def, opts);
    if (plan && off === sim.home && opts?.advance) {
      if (prevMult) {
        let maxJump = 0;
        for (const [id, m] of Object.entries(plan.multipliers)) {
          if (prevMult[id] != null) maxJump = Math.max(maxJump, Math.abs(m - prevMult[id]));
        }
        jumpSum += maxJump;
        jumpN += 1;
        if (maxJump > 0.05) bigJumps += 1;
      }
      prevMult = { ...plan.multipliers };
    }
    return plan;
  };
  let prevCrossKey = null;
  const crossChangePoss = [];
  const origDefence = sim.refreshDefensePlan.bind(sim);
  sim.refreshDefensePlan = (def, off, opts) => {
    const plan = origDefence(def, off, opts);
    if (plan && def === sim.home && opts?.advance) {
      const key = JSON.stringify(plan.crossMatch || {});
      if (prevCrossKey !== null && key !== prevCrossKey) crossChangePoss.push(sim.tally.away.poss || 0);
      prevCrossKey = key;
    }
    return plan;
  };
  sim.runFast();
  const poss = sim.tally.home.poss || 1;
  const defPoss = sim.tally.away.poss || 1;
  return {
    crossChanges: crossChangePoss.length,
    crossFirstChange: crossChangePoss.length ? crossChangePoss[0] : null,
    crossEarlyShare: crossChangePoss.length
      ? crossChangePoss.filter((p) => p < 24).length / crossChangePoss.length : null,
    crossLiveShare: (sim.tally.home.crossMatchPoss || 0) / defPoss,
    tacticChanges: sim.tally.home.planTacticChanges || 0,
    tacticSuppressed: sim.tally.home.planTacticSuppressed || 0,
    usageJump: jumpN ? jumpSum / jumpN : 0,
    usageBigShare: jumpN ? bigJumps / jumpN : 0,
    poss, pts: sim.score.home, oppPts: sim.score.away, margin: sim.score.home - sim.score.away,
    won: sim.score.home > sim.score.away ? 1 : 0,
  };
}

const rows = Object.fromEntries(ARMS.map(([name]) => [name, []]));
const t0 = Date.now();
for (let i = 0; i < SEEDS; i += 1) {
  const seed = START + i;
  const pair = PAIRS[i % PAIRS.length];
  for (const [name, cfg] of ARMS) rows[name].push(play(seed, pair, cfg));
  if ((i + 1) % 250 === 0) console.error(`…${i + 1}/${SEEDS} paired seeds (${Math.round((Date.now() - t0) / 1000)}s)`);
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const se = (xs) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / xs.length);
};
const f = (x, d = 2) => (x == null ? "  n/a" : x.toFixed(d));
const KEYS = ["crossChanges", "crossFirstChange", "crossEarlyShare", "crossLiveShare",
  "tacticChanges", "tacticSuppressed", "usageJump", "usageBigShare", "poss", "pts", "oppPts", "margin", "won"];

console.log(`B240 adaptation discipline — ${SEEDS} paired seeds/arm, pairs ${PAIRS.map(([h, a]) => `${h.name} vs ${a.name}`).join("; ")}`);
console.log("AC2 usage + AC3 defence + AC4 tactics on for both sides in every arm; only AC5 pacing toggles. autoOffense off.");
console.log(`arm    ${KEYS.join(" ")}`);
for (const [name] of ARMS) {
  const r = rows[name];
  const col = (k) => {
    const xs = r.map((x) => x[k]).filter((v) => v != null);
    return xs.length ? f(mean(xs), k.endsWith("Share") || k === "won" || k === "usageJump" ? 4 : 2) : "n/a";
  };
  console.log([name.padEnd(6), ...KEYS.map(col)].join(" "));
}
for (const arm of ["focal", "both"]) {
  const parts = [];
  for (const k of KEYS) {
    const d = rows[arm].map((x, i) => (x[k] == null || rows.off[i][k] == null ? null : x[k] - rows.off[i][k]))
      .filter((v) => v != null);
    if (!d.length) continue;
    const dec = k.endsWith("Share") || k === "won" || k === "usageJump" ? 4 : 2;
    parts.push(`${k} ${mean(d) >= 0 ? "+" : ""}${f(mean(d), dec)}±${f(se(d), dec)}SE`);
  }
  console.log(`paired ${arm}-off (mean±SE): ${parts.join("  ")}`);
}
console.log("crossChanges/crossFirstChange/crossEarlyShare read off the applied focal cross-match set per defensive possession; usageJump is the mean per-possession max |applied multiplier change| on the focal side. No parameter was tuned to these numbers.");
