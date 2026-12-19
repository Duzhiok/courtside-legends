// B240 AC6 measurement: paired-seed real GameSim, same lineups and opponents,
// three focal-coach personalities (aggressive / conservative / rookie) x
// preferences off/on per seed. The focal coach is a clone of the era coach
// (same tactics pool and buffs) registered with an ablated Personality 2.0
// profile, so his 2.0 minute-shaping is identical in the off and on arms and
// only the AC6 preference scaling toggles. Adaptive usage (AC2), defence
// plans (AC3), tactic choice (AC4) and discipline (AC5) are on for both
// sides in every arm; the away coach's preferences are off throughout. The
// designated side is away and its assistant is off, so the focal home coach
// is a CPU coach. Reported: applied usage-shift size and jump, cross-match
// live share / set changes / first change, plan tactic switches and
// suppressed light switches, points/margin/win with paired SE. The
// differentiation read is the difference of the paired on-off effects across
// personalities. No parameter was tuned to these numbers.
// Usage: node scripts/measure/adaptive-personality.mjs [pairedSeeds] [startSeed]
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { COACHES } from "../../js/data/coaches.js";
import { STYLE_ENTRIES } from "../../js/data/coachStyle.js";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";

const SEEDS = Number(process.argv[2] || 1500);
const START = Number(process.argv[3] || 1);
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;

const COACH_OF = {
  "GSW 2016": "kerr-2016-gsw", "LAL 2000": "phil-2000-lal",
  "ORL 1995": "overseas-hc-2020", "CHI 1996": "phil-1996-chi",
  "MIA 2013": "spo-2020-mia", "SAS 2014": "pop-2003-sas",
};

// Ablated 2.0 profiles: the same three shapes the AC6 tests pin.
const PROFILES = {
  aggressive: { coreLoad: 75, depth: 35, fatigueTolerance: 70, foulCaution: 35, rookieTrust: 40, garbageMargin: 35, tempoLean: 75, defenseAggression: 80 },
  conservative: { coreLoad: 40, depth: 60, fatigueTolerance: 35, foulCaution: 70, rookieTrust: 45, garbageMargin: 65, tempoLean: 30, defenseAggression: 35 },
  rookie: { coreLoad: 32, depth: 68, fatigueTolerance: 42, foulCaution: 47, rookieTrust: 88, garbageMargin: 62, tempoLean: 62, defenseAggression: 50 },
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

// Register one ablated clone per (pair, personality): same coach object
// (tactics, buffs), new id carrying only the ablated 2.0 profile.
for (const [home] of PAIRS) {
  for (const [name, profile] of Object.entries(PROFILES)) {
    const id = `ac6-${name}-${home.coach.id}`;
    const { tempoLean, ...inferred } = profile;
    STYLE_ENTRIES.set(id, { id, source: "template", template: name, tempoLean, inferred });
  }
}

function play(seed, pair, personality, on) {
  const [home, away] = pair;
  const focal = structuredClone(home);
  focal.coach = { ...structuredClone(home.coach), id: `ac6-${personality}-${home.coach.id}` };
  const sim = new GameSim({
    home: focal, away: structuredClone(away), youSide: "away",
    injuries: false, speed: 3,
    adaptiveCoaching: { home: true, away: true },
    adaptiveDefense: { home: true, away: true },
    adaptiveTactics: { home: true, away: true },
    adaptiveDiscipline: { home: true, away: true },
    adaptivePersonality: on ? { home: true, away: false } : false,
    adaptiveCoverage: false, adaptiveRotation: false, // AC7 pinned off so this script keeps measuring AC6 alone
    rng: seededStream(hashSeed(`adaptive-personality|${seed}|${home.name}|${away.name}`)),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  sim.autoRotation = true;
  // Instrument the focal (home) channels: applied usage-shift size and jumps,
  // cross-match set-change timing, read off the plans the engine applies.
  let prevMult = null;
  let shiftSum = 0;
  let shiftN = 0;
  let jumpSum = 0;
  let jumpN = 0;
  const origUsage = sim.refreshAdaptivePlan.bind(sim);
  sim.refreshAdaptivePlan = (off, def, opts) => {
    const plan = origUsage(off, def, opts);
    if (plan && off === sim.home && opts?.advance) {
      const mults = Object.values(plan.multipliers);
      shiftSum += mults.reduce((s, m) => s + Math.abs(m - 1), 0) / Math.max(1, mults.length);
      shiftN += 1;
      if (prevMult) {
        let maxJump = 0;
        for (const [id, m] of Object.entries(plan.multipliers)) {
          if (prevMult[id] != null) maxJump = Math.max(maxJump, Math.abs(m - prevMult[id]));
        }
        jumpSum += maxJump;
        jumpN += 1;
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
  const defPoss = sim.tally.away.poss || 1;
  return {
    usageShift: shiftN ? shiftSum / shiftN : 0,
    usageJump: jumpN ? jumpSum / jumpN : 0,
    crossLiveShare: (sim.tally.home.crossMatchPoss || 0) / defPoss,
    crossChanges: crossChangePoss.length,
    crossFirstChange: crossChangePoss.length ? crossChangePoss[0] : null,
    tacticChanges: sim.tally.home.planTacticChanges || 0,
    tacticSuppressed: sim.tally.home.planTacticSuppressed || 0,
    poss: sim.tally.home.poss || 0,
    pts: sim.score.home, oppPts: sim.score.away, margin: sim.score.home - sim.score.away,
    won: sim.score.home > sim.score.away ? 1 : 0,
  };
}

const KEYS = ["usageShift", "usageJump", "crossLiveShare", "crossChanges", "crossFirstChange",
  "tacticChanges", "tacticSuppressed", "poss", "pts", "oppPts", "margin", "won"];
const rows = {};
for (const name of Object.keys(PROFILES)) rows[name] = { off: [], on: [] };
const t0 = Date.now();
for (let i = 0; i < SEEDS; i += 1) {
  const seed = START + i;
  const pair = PAIRS[i % PAIRS.length];
  for (const name of Object.keys(PROFILES)) {
    rows[name].off.push(play(seed, pair, name, false));
    rows[name].on.push(play(seed, pair, name, true));
  }
  if ((i + 1) % 250 === 0) console.error(`…${i + 1}/${SEEDS} paired seeds (${Math.round((Date.now() - t0) / 1000)}s)`);
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const se = (xs) => {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / xs.length);
};
const dec = (k) => (k.endsWith("Share") || k === "won" || k.startsWith("usage") ? 4 : 2);
const f = (x, d) => (x == null ? "n/a" : x.toFixed(d));
const colMean = (list, k) => {
  const xs = list.map((x) => x[k]).filter((v) => v != null);
  return xs.length ? f(mean(xs), dec(k)) : "n/a";
};
const pairedDiff = (name, k) => rows[name].on
  .map((x, i) => (x[k] == null || rows[name].off[i][k] == null ? null : x[k] - rows[name].off[i][k]))
  .filter((v) => v != null);

console.log(`B240 adaptive personality — ${SEEDS} paired seeds/arm, pairs ${PAIRS.map(([h, a]) => `${h.name} vs ${a.name}`).join("; ")}`);
console.log("AC2 usage + AC3 defence + AC4 tactics + AC5 discipline on for both sides in every arm; only the focal coach's AC6 preferences toggle (away off). Focal coach is an ablated-profile clone of the era coach, so 2.0 minute-shaping is identical off/on. autoOffense off.");
console.log(`arm    ${KEYS.join(" ")}`);
for (const name of Object.keys(PROFILES)) {
  for (const arm of ["off", "on"]) {
    console.log([`${name}-${arm}`.padEnd(18), ...KEYS.map((k) => colMean(rows[name][arm], k))].join(" "));
  }
}
for (const name of Object.keys(PROFILES)) {
  const parts = KEYS.map((k) => {
    const d = pairedDiff(name, k);
    return d.length ? `${k} ${mean(d) >= 0 ? "+" : ""}${f(mean(d), dec(k))}±${f(se(d), dec(k))}SE` : null;
  }).filter(Boolean);
  console.log(`paired ${name} on-off (mean±SE): ${parts.join("  ")}`);
}
// Differentiation: aggressive effect minus conservative effect, paired by seed.
for (const [a, b] of [["aggressive", "conservative"], ["rookie", "conservative"]]) {
  const parts = KEYS.map((k) => {
    // Per-seed difference of the two on-off effects (nulls drop the seed from
    // both sides together, so the pairing never misaligns).
    const d = rows[a].on.map((x, i) => {
      const vals = [x[k], rows[a].off[i][k], rows[b].on[i][k], rows[b].off[i][k]];
      return vals.some((v) => v == null) ? null : (vals[0] - vals[1]) - (vals[2] - vals[3]);
    }).filter((v) => v != null);
    if (!d.length) return null;
    return `${k} ${mean(d) >= 0 ? "+" : ""}${f(mean(d), dec(k))}±${f(se(d), dec(k))}SE`;
  }).filter(Boolean);
  console.log(`differentiation ${a} minus ${b} (paired on-off effects, mean±SE): ${parts.join("  ")}`);
}
console.log("usageShift is the mean applied |multiplier-1| on the focal side; crossChanges/crossFirstChange read off the applied focal cross-match set per defensive possession. No parameter was tuned to these numbers.");
// Sharding aid: AC6_EMIT_JSON=1 also prints the raw rows so seed-range shards
// can be merged into the exact full-run table.
if (process.env.AC6_EMIT_JSON) console.log(`AC6_JSON ${JSON.stringify(rows)}`);
