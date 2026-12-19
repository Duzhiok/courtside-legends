// B240 AC2 measurement: paired-seed real GameSim, same lineups and opponents,
// three arms per seed — adaptive usage off / focal coach only / both coaches.
// The question is behavioural, not "does it buff win rate": does usage visibly
// move toward favourable matchups without unconditional team inflation?
// Usage: node scripts/measure/adaptive-coaching-usage.mjs [pairedSeeds] [startSeed]
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";

const SEEDS = Number(process.argv[2] || 1500);
const START = Number(process.argv[3] || 1);
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;

function team(code, season) {
  const players = ROWS.filter((r) => r.team === code && r.season === season)
    .map(seasonToCard).sort((a, b) => (b.ovr || 0) - (a.ovr || 0)).slice(0, 10);
  // Start a real five by position where the roster allows it, else best available.
  const starters = [];
  for (const pos of ["PG", "SG", "SF", "PF", "C"]) {
    const pick = players.find((p) => (p.playPos || p.pos) === pos && !starters.includes(p))
      || players.find((p) => !starters.includes(p));
    if (pick) starters.push(pick);
  }
  return { name: `${code} ${season}`, players, starterIds: starters.map((p) => p.id) };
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

function play(seed, pair, adaptiveCoaching) {
  const [home, away] = pair;
  const sim = new GameSim({
    home: structuredClone(home), away: structuredClone(away), youSide: "home",
    injuries: false, speed: 3, adaptiveCoaching,
    // Later slices pinned off so this script keeps measuring AC2 alone.
    adaptiveDefense: false, adaptiveTactics: false, adaptivePersonality: false, adaptiveCoverage: false, adaptiveRotation: false, // AC6 pinned off so this script keeps measuring AC2 alone
    rng: seededStream(hashSeed(`adaptive|${seed}|${home.name}|${away.name}`)),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.autoOffense = sim.autoDefense = sim.autoRotation = true;
  // Targets are named from the pregame plan before any dice: the starter the
  // coach would feed most, and the one he would move away from.
  const plan = sim.adaptivePlanFor("home") || (() => {
    const probe = new GameSim({
      home: structuredClone(home), away: structuredClone(away), youSide: "home",
      injuries: false, speed: 3, adaptiveCoaching: { home: true, away: false },
      rng: seededStream(1), onEvent: () => {}, onTick: () => {}, onEnd: () => {},
    });
    return probe.adaptivePlanFor("home");
  })();
  const sorted = [...plan.rows].sort((a, b) => b.usageMultiplier - a.usageMultiplier);
  const feedId = sorted[0].attackerId;
  const avoidId = sorted[sorted.length - 1].attackerId;
  sim.runFast();
  const sum = (teamObj, key) => teamObj.roster.reduce((s, p) => s + (p.stats?.[key] || 0), 0);
  const line = (id) => sim.home.roster.find((p) => p.id === id)?.stats || {};
  const homeFga = sum(sim.home, "fga") || 1;
  return {
    feedMult: sorted[0].usageMultiplier, avoidMult: sorted[sorted.length - 1].usageMultiplier,
    feedFgaShare: (line(feedId).fga || 0) / homeFga, feedPts: line(feedId).pts || 0,
    avoidFgaShare: (line(avoidId).fga || 0) / homeFga,
    pts: sim.score.home, oppPts: sim.score.away, margin: sim.score.home - sim.score.away,
    won: sim.score.home > sim.score.away ? 1 : 0,
    tov: sum(sim.home, "tov"), pf: sum(sim.home, "pf"), oppPf: sum(sim.away, "pf"),
    tpaShare: sum(sim.home, "tpa") / homeFga,
    endFatigue: sim.home.onCourt.reduce((s, p) => s + (p.fatigue || 0), 0) / Math.max(1, sim.home.onCourt.length),
    adaptivePoss: sim.tally.home.adaptivePoss || 0,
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
const f = (x, d = 2) => x.toFixed(d);

console.log(`B240 adaptive usage — ${SEEDS} paired seeds/arm, pairs ${PAIRS.map(([h, a]) => `${h.name} vs ${a.name}`).join("; ")}`);
console.log("arm    feedMult feedFGA% feedPts avoidFGA%  pts   opp   margin win%  tov   pf  oppPf 3PA% endFat adaptPoss");
for (const [name] of ARMS) {
  const r = rows[name];
  const col = (k, d = 2) => f(mean(r.map((x) => x[k])), d);
  console.log([
    name.padEnd(6), col("feedMult", 3).padStart(8), col("feedFgaShare", 3).padStart(8), col("feedPts", 1).padStart(7),
    col("avoidFgaShare", 3).padStart(9), col("pts", 1).padStart(5), col("oppPts", 1).padStart(5),
    col("margin").padStart(7), f(mean(r.map((x) => x.won)) * 100, 1).padStart(5), col("tov", 1).padStart(5),
    col("pf", 1).padStart(5), col("oppPf", 1).padStart(6), col("tpaShare", 3).padStart(6),
    col("endFatigue", 1).padStart(6), col("adaptivePoss", 0).padStart(9),
  ].join(" "));
}
for (const arm of ["focal", "both"]) {
  const parts = [];
  for (const k of ["feedFgaShare", "feedPts", "avoidFgaShare", "pts", "oppPts", "margin", "won", "tov", "pf", "oppPf", "tpaShare", "endFatigue"]) {
    const d = rows[arm].map((x, i) => x[k] - rows.off[i][k]);
    const dec = k.endsWith("Share") || k === "won" ? 4 : 2;
    parts.push(`${k} ${mean(d) >= 0 ? "+" : ""}${f(mean(d), dec)}±${f(se(d), dec)}SE`);
  }
  console.log(`paired ${arm}-off (mean±SE, n=${SEEDS}): ${parts.join("  ")}`);
}
console.log("Targets are the pregame highest/lowest-multiplier focal starters. No parameter was tuned to these numbers.");
