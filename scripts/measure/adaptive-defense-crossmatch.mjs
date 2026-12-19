// B240 AC3 measurement: paired-seed real GameSim, same lineups and opponents,
// three arms per seed — adaptive defence off / focal coach only / both
// coaches. Adaptive usage (AC2) is on for both sides in every arm, so the
// displaced matchup really can be hunted; only the defence planner toggles.
// Reported: cross-match frequency, primary-defender honour rate, the pregame
// threat's and displaced man's production, points/margin/win with paired SE.
// No parameter was tuned to these numbers.
// Usage: node scripts/measure/adaptive-defense-crossmatch.mjs [pairedSeeds] [startSeed]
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

function play(seed, pair, adaptiveDefense) {
  const [home, away] = pair;
  const sim = new GameSim({
    home: structuredClone(home), away: structuredClone(away), youSide: "home",
    injuries: false, speed: 3,
    adaptiveCoaching: { home: true, away: true }, adaptiveDefense,
    adaptiveTactics: false, // AC4 pinned off so this script keeps measuring AC3 alone
    adaptivePersonality: false, adaptiveCoverage: false, adaptiveRotation: false, // AC6 pinned off for the same reason
    rng: seededStream(hashSeed(`adaptive-defense|${seed}|${home.name}|${away.name}`)),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.autoOffense = sim.autoDefense = sim.autoRotation = true;
  // Pregame focal cross-match targets, named before any dice from a probe sim
  // (the off arm's own plan is null by design): the threat the focal coach
  // would cross-match, and the displaced man who falls to the nominal defender.
  const probe = new GameSim({
    home: structuredClone(home), away: structuredClone(away), youSide: "home",
    injuries: false, speed: 3,
    adaptiveCoaching: { home: true, away: true }, adaptiveDefense: { home: true, away: false },
    rng: seededStream(1), onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  const pregame = probe.defensePlanFor("home")?.crossMatches?.[0] || null;
  sim.runFast();
  const sum = (teamObj, key) => teamObj.roster.reduce((s, p) => s + (p.stats?.[key] || 0), 0);
  const line = (id) => sim.away.roster.find((p) => p.id === id)?.stats || {};
  const awayFga = sum(sim.away, "fga") || 1;
  const homeDefPoss = sim.tally.away.poss || 1; // possessions the focal side defended
  return {
    pregameCross: pregame ? 1 : 0,
    crossFreq: (sim.tally.home.crossMatchPoss || 0) / homeDefPoss,
    honourRate: sim.tally.home.crossTargetPicks
      ? sim.tally.home.crossHonoured / sim.tally.home.crossTargetPicks : null,
    crossPicks: sim.tally.home.crossTargetPicks || 0,
    threatPts: pregame ? line(pregame.attackerId).pts || 0 : null,
    threatFgaShare: pregame ? (line(pregame.attackerId).fga || 0) / awayFga : null,
    displacedPts: pregame ? line(pregame.displacedAttackerId).pts || 0 : null,
    displacedFgaShare: pregame ? (line(pregame.displacedAttackerId).fga || 0) / awayFga : null,
    pts: sim.score.home, oppPts: sim.score.away, margin: sim.score.home - sim.score.away,
    won: sim.score.home > sim.score.away ? 1 : 0,
    oppPf: sum(sim.away, "pf"), pf: sum(sim.home, "pf"),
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

console.log(`B240 adaptive defence cross-match — ${SEEDS} paired seeds/arm, pairs ${PAIRS.map(([h, a]) => `${h.name} vs ${a.name}`).join("; ")}`);
console.log("AC2 usage on for both sides in every arm; only the defence planner toggles.");
console.log("arm    pregameCross crossFreq honourRate crossPicks threatPts threatFGA% displacedPts displacedFGA%  pts   opp   margin win%");
for (const [name] of ARMS) {
  const r = rows[name];
  const col = (k, d = 2) => {
    const xs = r.map((x) => x[k]).filter((x) => x != null);
    return xs.length ? f(mean(xs), d) : "n/a";
  };
  console.log([
    name.padEnd(6), col("pregameCross", 3).padStart(12), col("crossFreq", 3).padStart(9),
    col("honourRate", 3).padStart(10), col("crossPicks", 1).padStart(10),
    col("threatPts", 1).padStart(9), col("threatFgaShare", 3).padStart(10),
    col("displacedPts", 1).padStart(12), col("displacedFgaShare", 3).padStart(13),
    col("pts", 1).padStart(5), col("oppPts", 1).padStart(5), col("margin").padStart(7),
    f(mean(r.map((x) => x.won)) * 100, 1).padStart(5),
  ].join(" "));
}
for (const arm of ["focal", "both"]) {
  const parts = [];
  for (const k of ["threatPts", "threatFgaShare", "displacedPts", "displacedFgaShare", "pts", "oppPts", "margin", "won", "pf", "oppPf"]) {
    const d = rows[arm].map((x, i) => (x[k] == null || rows.off[i][k] == null ? null : x[k] - rows.off[i][k]))
      .filter((x) => x != null);
    if (!d.length) continue;
    const dec = k.endsWith("Share") || k === "won" ? 4 : 2;
    parts.push(`${k} ${mean(d) >= 0 ? "+" : ""}${f(mean(d), dec)}±${f(se(d), dec)}SE (n=${d.length})`);
  }
  console.log(`paired ${arm}-off (mean±SE): ${parts.join("  ")}`);
}
console.log("Threat/displaced are the pregame focal cross-match pair where one exists; honour rate is per defender pick on the cross-matched threat. No parameter was tuned to these numbers.");
