// B240 AC4 measurement: paired-seed real GameSim, same lineups and opponents,
// three arms per seed — adaptive tactics off / focal coach only / both
// coaches. Adaptive usage (AC2) and defence plans (AC3) are on for both
// sides in every arm; only opponent-aware tactic choice toggles. The
// designated side is away and its assistant is off (autoOffense false), so
// the focal home coach is a CPU coach: the AC4 planner alone, without the
// designated-side-only tempo/philosophy levers the managed assistant has.
// Reported: plan tactic changes per game, share of focal possessions outside
// the coach's signature system, points/margin/win with paired SE.
// No parameter was tuned to these numbers.
// Usage: node scripts/measure/adaptive-tactics.mjs [pairedSeeds] [startSeed]
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { COACHES } from "../../js/data/coaches.js";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";

const SEEDS = Number(process.argv[2] || 1500);
const START = Number(process.argv[3] || 1);
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;

// Tactic choice needs a real coach pool: era coaches where COACHES has one,
// the closest standing entry otherwise (named here, not hidden).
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

function play(seed, pair, adaptiveTactics) {
  const [home, away] = pair;
  const sim = new GameSim({
    home: structuredClone(home), away: structuredClone(away), youSide: "away",
    injuries: false, speed: 3,
    adaptiveCoaching: { home: true, away: true },
    adaptiveDefense: { home: true, away: true },
    adaptiveTactics,
    adaptivePersonality: false, adaptiveCoverage: false, adaptiveRotation: false, // AC6 pinned off so this script keeps measuring AC4 alone
    rng: seededStream(hashSeed(`adaptive-tactics|${seed}|${home.name}|${away.name}`)),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.autoRotation = true;
  const signature = sim.home.tactic?.id || "balanced";
  sim.runFast();
  const sum = (teamObj, key) => teamObj.roster.reduce((s, p) => s + (p.stats?.[key] || 0), 0);
  const poss = sim.tally.home.poss || 1;
  const sigPoss = sim.tally.home.tactics?.[signature] || 0;
  const fga = sum(sim.home, "fga") || 1;
  return {
    changes: sim.tally.home.planTacticChanges || 0,
    oppChanges: sim.tally.away.planTacticChanges || 0,
    offSignatureShare: 1 - sigPoss / poss,
    threeShare: (sum(sim.home, "tpa") || 0) / fga,
    poss: sim.tally.home.poss || 0,
    pts: sim.score.home, oppPts: sim.score.away, margin: sim.score.home - sim.score.away,
    won: sim.score.home > sim.score.away ? 1 : 0,
    pf: sum(sim.home, "pf"), oppPf: sum(sim.away, "pf"),
    to: sum(sim.home, "to"),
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

console.log(`B240 adaptive tactics — ${SEEDS} paired seeds/arm, pairs ${PAIRS.map(([h, a]) => `${h.name} vs ${a.name}`).join("; ")}`);
console.log("AC2 usage + AC3 defence on for both sides in every arm; only tactic choice toggles. autoOffense off.");
console.log("arm    changes oppChanges offSigShare threeShare poss   pts   opp   margin win%");
for (const [name] of ARMS) {
  const r = rows[name];
  const col = (k, d = 2) => f(mean(r.map((x) => x[k])), d);
  console.log([
    name.padEnd(6), col("changes").padStart(7), col("oppChanges").padStart(10),
    col("offSignatureShare", 3).padStart(11), col("threeShare", 3).padStart(10),
    col("poss", 1).padStart(5), col("pts", 1).padStart(5), col("oppPts", 1).padStart(5),
    col("margin").padStart(7), f(mean(r.map((x) => x.won)) * 100, 1).padStart(5),
  ].join(" "));
}
for (const arm of ["focal", "both"]) {
  const parts = [];
  for (const k of ["changes", "offSignatureShare", "threeShare", "poss", "pts", "oppPts", "margin", "won", "pf", "oppPf", "to"]) {
    const d = rows[arm].map((x, i) => x[k] - rows.off[i][k]);
    const dec = k.endsWith("Share") || k === "won" ? 4 : 2;
    parts.push(`${k} ${mean(d) >= 0 ? "+" : ""}${f(mean(d), dec)}±${f(se(d), dec)}SE`);
  }
  console.log(`paired ${arm}-off (mean±SE): ${parts.join("  ")}`);
}
console.log("changes = plan-driven standing-system switches per game (tally.planTacticChanges); offSignatureShare = focal possessions run outside the coach's signature system. No parameter was tuned to these numbers.");
