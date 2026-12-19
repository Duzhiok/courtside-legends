// B240 AC7 measurement: paired-seed real GameSim, same lineups and opponents,
// arms coverage off / focal-only / both. AC2 usage, AC3 defence plans, AC4
// tactic choice, AC5 discipline and AC6 personality are on for both sides in
// every arm; only PnR coverage choice toggles. The designated side is away
// with its assistant off, so the focal home coach is a CPU coach. Reported:
// the focal coverage distribution (share of focal defensive possessions with
// each coverage set), coverage changes, the opposing PnR handler/screener
// threat's points (pregame read), the displaced cost (everyone else on that
// team), opponent points, margin and win, paired SE. No parameter was tuned
// to these numbers.
// Usage: node scripts/measure/adaptive-coverage.mjs [pairedSeeds] [startSeed]
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { COACHES } from "../../js/data/coaches.js";
import { GameSim } from "../../js/engine/sim.js";
import { planPnrCoverage } from "../../js/engine/adaptiveCoaching.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";

const SEEDS = Number(process.argv[2] || 1500);
const START = Number(process.argv[3] || 1);
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;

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

// Pregame PnR threat the focal (home) coach is answering, per pair.
const THREAT = PAIRS.map(([home, away]) => {
  const fiveOf = (t) => t.starterIds.map((id) => t.players.find((p) => p.id === id)).filter(Boolean);
  const planned = planPnrCoverage(fiveOf(away), fiveOf(home));
  return { handlerId: planned.handlerId, screenerId: planned.screenerId, coverage: planned.coverage };
});

function play(seed, pair, threat, arm) {
  const [home, away] = pair;
  const sim = new GameSim({
    home: structuredClone(home), away: structuredClone(away), youSide: "away",
    injuries: false, speed: 3,
    adaptiveCoaching: { home: true, away: true },
    adaptiveDefense: { home: true, away: true },
    adaptiveTactics: { home: true, away: true },
    adaptiveDiscipline: { home: true, away: true },
    adaptivePersonality: { home: true, away: true },
    adaptiveCoverage: arm === "off" ? false : arm === "focal" ? { home: true, away: false } : { home: true, away: true },
    adaptiveRotation: false, // AC8 pinned off so this script keeps measuring AC7 alone
    rng: seededStream(hashSeed(`adaptive-coverage|${seed}|${home.name}|${away.name}`)),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.autoRotation = true;
  sim.runFast();
  const defPoss = sim.tally.away.poss || 1;
  const cov = sim.tally.home.coveragePoss || {};
  const ptsOf = (id) => sim.away.roster.find((p) => p.id === id)?.stats?.pts || 0;
  const handlerPts = ptsOf(threat.handlerId);
  const screenerPts = ptsOf(threat.screenerId);
  return {
    covSwitchShare: (cov.switch || 0) / defPoss,
    covDropShare: (cov.drop || 0) / defPoss,
    covHedgeShare: (cov.hedge || 0) / defPoss,
    covBlitzShare: (cov.blitz || 0) / defPoss,
    covAnyShare: Object.values(cov).reduce((s, n) => s + n, 0) / defPoss,
    coverageChanges: sim.tally.home.coverageChanges || 0,
    handlerPts, screenerPts,
    displacedPts: sim.score.away - handlerPts - screenerPts,
    poss: sim.tally.home.poss || 0,
    pts: sim.score.home, oppPts: sim.score.away, margin: sim.score.home - sim.score.away,
    won: sim.score.home > sim.score.away ? 1 : 0,
  };
}

const KEYS = ["covSwitchShare", "covDropShare", "covHedgeShare", "covBlitzShare", "covAnyShare",
  "coverageChanges", "handlerPts", "screenerPts", "displacedPts", "poss", "pts", "oppPts", "margin", "won"];
const rows = { off: [], focal: [], both: [] };
const t0 = Date.now();
for (let i = 0; i < SEEDS; i += 1) {
  const seed = START + i;
  const pair = PAIRS[i % PAIRS.length];
  const threat = THREAT[i % PAIRS.length];
  for (const arm of Object.keys(rows)) rows[arm].push(play(seed, pair, threat, arm));
  if ((i + 1) % 250 === 0) console.error(`…${i + 1}/${SEEDS} paired seeds (${Math.round((Date.now() - t0) / 1000)}s)`);
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const se = (xs) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / xs.length);
};
const dec = (k) => (k.endsWith("Share") || k === "won" ? 4 : 2);
const f = (x, d) => (x == null ? "n/a" : x.toFixed(d));
const colMean = (list, k) => f(mean(list.map((x) => x[k])), dec(k));

console.log(`B240 adaptive PnR coverage — ${SEEDS} paired seeds/arm, pairs ${PAIRS.map(([h, a], i) => `${h.name} vs ${a.name} (pregame coverage ${THREAT[i].coverage || "none"})`).join("; ")}`);
console.log("AC2 usage + AC3 defence + AC4 tactics + AC5 discipline + AC6 personality on for both sides in every arm; only PnR coverage choice toggles. Designated side away, assistant off, auto-rotation on.");
console.log(`arm    ${KEYS.join(" ")}`);
for (const arm of Object.keys(rows)) {
  console.log([arm.padEnd(18), ...KEYS.map((k) => colMean(rows[arm], k))].join(" "));
}
for (const arm of ["focal", "both"]) {
  const parts = KEYS.map((k) => {
    const d = rows[arm].map((x, i) => x[k] - rows.off[i][k]);
    return `${k} ${mean(d) >= 0 ? "+" : ""}${f(mean(d), dec(k))}±${f(se(d), dec(k))}SE`;
  });
  console.log(`paired ${arm} minus off (mean±SE): ${parts.join("  ")}`);
}
console.log("cov*Share is the share of focal defensive possessions with that coverage set (a standing switch/drop tactic or named scheme leaves the chosen coverage unset); handler/screener are the pregame PnR threat read, displacedPts is everyone else on that team. No parameter was tuned to these numbers.");
