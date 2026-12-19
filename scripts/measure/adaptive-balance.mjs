// B240 AC10 long-term balance re-measurement: paired-seed real GameSim, same
// lineups and opponents, arms all-off / focal-only / both-coaches for the
// WHOLE adaptive stack (AC2 usage, AC3 cross-match, AC4 tactic choice, AC5
// discipline, AC6 personality, AC7 PnR coverage, AC8 targeted rotation —
// all seven flags toggle together). This is the first whole-stack read: the
// per-slice scripts each toggled one channel against the rest, and the AC4
// script predates the pace-focus exclusion, so its possession/points drops
// were the leak that exclusion removed; here possessions and points are
// reported again post-exclusion. Also reported: the AC5 cross-match coverage
// cost as it stands in the full stack (live share vs the AC3-era 42.6%),
// the AC7 coverage footprint by kind, and AC8 targeted-sub counts by kind.
// The designated side is away with its assistant off, so the focal home
// coach is a CPU coach; auto-rotation on (as AC4-AC8 scripts). No parameter
// was tuned to these numbers.
// Usage: node scripts/measure/adaptive-balance.mjs [pairedSeeds] [startSeed]
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { COACHES } from "../../js/data/coaches.js";
import { GameSim } from "../../js/engine/sim.js";
import { threatWeight } from "../../js/engine/adaptiveCoaching.js";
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

// Pregame top threat the focal (home) coach is answering, per pair.
const THREAT = PAIRS.map(([, away]) => {
  const starters = away.starterIds.map((id) => away.players.find((p) => p.id === id)).filter(Boolean);
  const threat = [...starters].sort((a, b) => threatWeight(b) - threatWeight(a))[0];
  return { id: threat.id, name: threat.name };
});

const FLAGS = ["adaptiveCoaching", "adaptiveDefense", "adaptiveTactics", "adaptiveDiscipline",
  "adaptivePersonality", "adaptiveCoverage", "adaptiveRotation"];
const armFlags = (arm) => Object.fromEntries(FLAGS.map((f) => [f,
  arm === "off" ? false : arm === "focal" ? { home: true, away: false } : { home: true, away: true }]));

function play(seed, pair, threat, arm) {
  const [home, away] = pair;
  const sim = new GameSim({
    home: structuredClone(home), away: structuredClone(away), youSide: "away",
    injuries: false, speed: 3,
    ...armFlags(arm),
    rng: seededStream(hashSeed(`adaptive-balance|${seed}|${home.name}|${away.name}`)),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.autoRotation = true;
  sim.runFast();
  const t = sim.tally.home;
  const oppPoss = Math.max(1, sim.tally.away.poss || 0);
  const ownPoss = Math.max(1, t.poss || 0);
  const cov = t.coveragePoss || {};
  const kinds = t.targetedSubKinds || {};
  const threatPts = sim.away.roster.find((p) => p.id === threat.id)?.stats?.pts || 0;
  return {
    poss: t.poss || 0, oppPoss: sim.tally.away.poss || 0,
    pts: sim.score.home, oppPts: sim.score.away, margin: sim.score.home - sim.score.away,
    won: sim.score.home > sim.score.away ? 1 : 0,
    adaptiveShare: (t.adaptivePoss || 0) / ownPoss,
    crossShare: (t.crossMatchPoss || 0) / oppPoss,
    crossChanges: t.crossMatchChanges || 0,
    tacticChanges: t.planTacticChanges || 0,
    tacticSuppressed: t.planTacticSuppressed || 0,
    coverageShare: Object.values(cov).reduce((s, v) => s + v, 0) / oppPoss,
    blitzShare: (cov.blitz || 0) / oppPoss,
    dropShare: (cov.drop || 0) / oppPoss,
    hedgeShare: (cov.hedge || 0) / oppPoss,
    switchShare: (cov.switch || 0) / oppPoss,
    coverageChanges: t.coverageChanges || 0,
    targetedSubs: t.targetedSubs || 0,
    defenseSubs: kinds.defense || 0,
    shootingSubs: kinds.shooting || 0,
    threatPts,
    displacedPts: sim.score.away - threatPts,
  };
}

const KEYS = ["poss", "oppPoss", "pts", "oppPts", "margin", "won",
  "adaptiveShare", "crossShare", "crossChanges", "tacticChanges", "tacticSuppressed",
  "coverageShare", "blitzShare", "dropShare", "hedgeShare", "switchShare", "coverageChanges",
  "targetedSubs", "defenseSubs", "shootingSubs", "threatPts", "displacedPts"];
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
const dec = (k) => (k === "won" || k.endsWith("Share") ? 4 : 2);
const f = (x, d) => (x == null ? "n/a" : x.toFixed(d));
const colMean = (list, k) => f(mean(list.map((x) => x[k])), dec(k));

console.log(`B240 adaptive whole-stack balance — ${SEEDS} paired seeds/arm, pairs ${PAIRS.map(([h, a], i) => `${h.name} vs ${a.name} (top threat ${THREAT[i].name})`).join("; ")}`);
console.log("All seven adaptive flags toggle together (AC2-AC8): off / focal home only / both coaches. Designated side away, assistant off, auto-rotation on. Shares are of the relevant side's possessions (adaptiveShare of focal offence, cross/coverage shares of focal defence).");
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
console.log("threatPts is the pregame top threat's points, displacedPts everyone else on that team. No parameter was tuned to these numbers.");
