// Coach Personality 3.0 AC6 (B240): adaptive personality preferences derived
// only from the Personality 2.0 profile, scaling the AC2 usage shift, AC3
// cross-match thresholds, AC4 tactic stickiness and AC5 pacing inside their
// existing bounds. Neutral/no profile is the AC2-AC5 baseline exactly,
// preferences-off consumes no dice, a manual side is never rewritten, and
// rookie archetypes are distinct (fast and restless, small shifts), not
// merely weaker.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ADAPTATION_DISCIPLINE, ADAPTIVE_PERSONALITY_BOUNDS, ADAPTIVE_USAGE, CROSS_MATCH,
  adaptivePreferences, analyzeLineupMatchups, crossChangeAllowed, crossThresholds,
  planCrossMatch, tacticSwitchAllowed,
} from "../js/engine/adaptiveCoaching.js";
import { chooseTactic, STAY_BONUS } from "../js/engine/tacticChoice.js";
import { ARCHETYPE_STYLES, NEUTRAL, coachStyleFor } from "../js/data/coachStyle.js";
import { COACHES } from "../js/data/coaches.js";
import { GameSim } from "../js/engine/sim.js";
import { seededStream, hashSeed } from "../js/core/seededRandom.js";
import { matchupPlanHtml } from "../js/ui/matchupPlanView.js";

let seq = 0;
const player = (pos, over = {}) => ({
  id: `p${seq += 1}`, name: `Player ${seq}`, pos, playPos: pos, ovr: 75,
  scoring: 75, three: 70, mid: 70, paint: 70, pass: 65, iq: 70, defense: 68,
  perimDef: 68, interiorDef: 68, steal: 60, block: 50, rebound: 65, speed: 72,
  strength: 68, stamina: 75, handle: 70, catchShoot: 70, offDribble: 70,
  heightCm: { PG: 188, SG: 196, SF: 203, PF: 208, C: 213 }[pos], weightKg: 95,
  shotTend: 60, threeTend: 35, midTend: 25, paintTend: 40, fatigue: 0,
  orders: { usage: "auto", action: "auto", defFocus: "auto" }, stats: { pf: 0, pts: 0 },
  ...over,
});
const STAR = { scoring: 95, shotTend: 85, handle: 95, speed: 94, three: 94, offDribble: 94 };
const WEAK_PERIM = { perimDef: 35, defense: 38, steal: 30, speed: 50 };
const ELITE_PERIM = { perimDef: 96, defense: 95, steal: 88, speed: 90 };
const five = (over = {}) => ["PG", "SG", "SF", "PF", "C"].map((pos) => player(pos, over[pos] || {}));
const offenceFive = () => five({ PG: STAR, SF: { scoring: 58, shotTend: 25, three: 55, handle: 55, speed: 62 } });
const defenceFive = () => ["PG", "SG", "SF", "PF", "C"].map((pos) => player(pos, pos === "SF" ? ELITE_PERIM : WEAK_PERIM));

const AGGRESSIVE = { coreLoad: 75, depth: 35, fatigueTolerance: 70, foulCaution: 35, rookieTrust: 40, garbageMargin: 35, tempoLean: 75, defenseAggression: 80 };
const CONSERVATIVE = { coreLoad: 40, depth: 60, fatigueTolerance: 35, foulCaution: 70, rookieTrust: 45, garbageMargin: 65, tempoLean: 30, defenseAggression: 35 };
const ROOKIE = { coreLoad: 32, depth: 68, fatigueTolerance: 42, foulCaution: 47, rookieTrust: 88, garbageMargin: 62, tempoLean: 62, defenseAggression: 50 };

test("AC6 neutral or missing profile is the AC2-AC5 baseline exactly", () => {
  for (const profile of [null, undefined, NEUTRAL, {}]) {
    const prefs = adaptivePreferences(profile);
    assert.equal(prefs.usageScale, 1);
    assert.equal(prefs.tacticStayBonus, STAY_BONUS);
    assert.deepEqual(prefs.cross, { ...CROSS_MATCH });
    assert.deepEqual(prefs.discipline, { ...ADAPTATION_DISCIPLINE });
    assert.deepEqual(prefs.axes, { speed: 0, magnitude: 0, crossWillingness: 0, stickiness: 0 });
  }
  const off = offenceFive();
  const def = defenceFive();
  assert.deepEqual(
    analyzeLineupMatchups(off, def, { usageScale: 1 }).multipliers,
    analyzeLineupMatchups(off, def).multipliers,
    "scale 1 reproduces the pre-AC6 multipliers bit-for-bit",
  );
  assert.deepEqual(
    planCrossMatch(off, def, { crossPrefs: adaptivePreferences(null).cross }).crossMatches,
    planCrossMatch(off, def).crossMatches,
    "neutral cross thresholds reproduce the AC3 plan",
  );
});

test("AC6 axes differentiate: aggressive fast/big/eager, conservative slow/small/reluctant/sticky", () => {
  const agg = adaptivePreferences(AGGRESSIVE);
  const cons = adaptivePreferences(CONSERVATIVE);
  assert.ok(agg.axes.speed > 0.15 && cons.axes.speed < -0.15);
  assert.ok(agg.usageScale > 1.04 && cons.usageScale < 0.97);
  assert.ok(agg.cross.minImprovement < CROSS_MATCH.minImprovement);
  assert.ok(cons.cross.minImprovement > CROSS_MATCH.minImprovement);
  assert.ok(agg.cross.minNetGain < cons.cross.minNetGain);
  assert.ok(agg.discipline.usageEvidencePoss < cons.discipline.usageEvidencePoss);
  assert.ok(agg.discipline.usageRampStep > cons.discipline.usageRampStep);
  assert.ok(agg.discipline.crossCooldownDefPoss < cons.discipline.crossCooldownDefPoss);
  assert.ok(agg.discipline.tacticCooldownPoss < cons.discipline.tacticCooldownPoss);
  assert.ok(cons.tacticStayBonus > agg.tacticStayBonus, "the conservative coach holds his system harder");
  assert.deepEqual(agg.style, { speed: "fast", magnitude: "big", cross: "eager", stickiness: "balanced" });
  assert.deepEqual(cons.style, { speed: "patient", magnitude: "small", cross: "reluctant", stickiness: "sticky" });
});

test("AC6 rookie archetype is distinct, not just weaker: fast and restless, small shifts, selective cross-match", () => {
  const rookie = adaptivePreferences(ROOKIE);
  const agg = adaptivePreferences(AGGRESSIVE);
  const cons = adaptivePreferences(CONSERVATIVE);
  assert.ok(rookie.axes.speed > 0.15, "he adjusts fast");
  assert.ok(rookie.discipline.usageEvidencePoss <= agg.discipline.usageEvidencePoss, "as quick to move as the aggressive veteran");
  assert.ok(rookie.usageScale < 0.97 && rookie.usageScale < agg.usageScale, "but in small doses");
  assert.ok(rookie.tacticStayBonus < agg.tacticStayBonus && rookie.tacticStayBonus < cons.tacticStayBonus, "and restless with systems");
  assert.ok(rookie.cross.minImprovement > agg.cross.minImprovement
    && rookie.cross.minImprovement < cons.cross.minImprovement, "cross-matching stays selective, between the two");
  assert.deepEqual(rookie.style, { speed: "fast", magnitude: "small", cross: "selective", stickiness: "restless" });
  // The shipped rookie templates read the same way through coachStyleFor.
  for (const id of ["rookie-hc-2024", "gleague-hc-2019"]) {
    const prefs = adaptivePreferences(coachStyleFor(COACHES.find((c) => c.id === id)));
    assert.equal(prefs.style.speed, "fast", id);
    assert.equal(prefs.style.magnitude, "small", id);
    assert.equal(prefs.style.stickiness, "restless", id);
  }
});

test("AC6 every shipped profile stays inside the hard bounds; safety caps never move", () => {
  const profiles = [
    ...COACHES.map((c) => coachStyleFor(c)),
    ...Object.values(ARCHETYPE_STYLES).map((s) => ({ ...s, tempoLean: 50 })),
    AGGRESSIVE, CONSERVATIVE, ROOKIE,
    // Extreme corners of the 2.0 space.
    { coreLoad: 100, depth: 0, fatigueTolerance: 100, foulCaution: 0, rookieTrust: 100, garbageMargin: 0, tempoLean: 100, defenseAggression: 100 },
    { coreLoad: 0, depth: 100, fatigueTolerance: 0, foulCaution: 100, rookieTrust: 0, garbageMargin: 100, tempoLean: 0, defenseAggression: 0 },
  ];
  const b = ADAPTIVE_PERSONALITY_BOUNDS;
  for (const profile of profiles) {
    const prefs = adaptivePreferences(profile);
    assert.ok(prefs.usageScale >= b.usageScale[0] && prefs.usageScale <= b.usageScale[1]);
    assert.ok(prefs.tacticStayBonus >= b.tacticStayBonus[0] && prefs.tacticStayBonus <= b.tacticStayBonus[1]);
    assert.equal(prefs.cross.maxCrossMatches, CROSS_MATCH.maxCrossMatches);
    assert.equal(prefs.cross.minThreatGate, CROSS_MATCH.minThreatGate);
    assert.ok(prefs.cross.maxDisplacedEdgeAfter <= CROSS_MATCH.maxDisplacedEdgeAfter, "displaced rout cap never rises");
    for (const key of Object.keys(b)) {
      if (key === "usageScale" || key === "tacticStayBonus") continue;
      assert.ok(prefs.discipline[key] >= b[key][0] && prefs.discipline[key] <= b[key][1], `${key} bounded`);
    }
  }
  // Even a wild caller cannot widen the cross-match safety caps.
  const wild = crossThresholds({ minImprovement: 0, minNetGain: -1, maxDisplacedEdgeAfter: 0.99, minNominalEdge: -1 });
  assert.ok(wild.minImprovement >= 0.1 && wild.minNetGain >= 0.03 && wild.minNominalEdge >= 0.04);
  assert.equal(wild.maxDisplacedEdgeAfter, CROSS_MATCH.maxDisplacedEdgeAfter);
});

test("AC6 usage scale moves the shift but never past the caps, the ability gate or protection", () => {
  const off = offenceFive();
  const def = defenceFive();
  const base = analyzeLineupMatchups(off, def);
  const big = analyzeLineupMatchups(off, def, { usageScale: 1.2 });
  const small = analyzeLineupMatchups(off, def, { usageScale: 0.8 });
  const starId = off[0].id;
  assert.ok(big.multipliers[starId] > base.multipliers[starId], "bold coach feeds the matchup harder");
  assert.ok(small.multipliers[starId] < base.multipliers[starId], "gentle coach feeds it less");
  for (const plan of [big, small]) {
    for (const row of plan.rows) {
      assert.ok(row.usageMultiplier >= ADAPTIVE_USAGE.minMultiplier);
      assert.ok(row.usageMultiplier <= Math.min(ADAPTIVE_USAGE.maxMultiplier, 1 + ADAPTIVE_USAGE.maxPositiveShift * row.abilityGate) + 1e-9,
        "gate and clamp bind after scaling");
    }
  }
  const protectedPlan = analyzeLineupMatchups(off, def, { usageScale: 1.2, protectedIds: new Set([starId]) });
  assert.equal(protectedPlan.multipliers[starId], 1, "a protected man stays at exactly 1");
});

test("AC6 tactic stickiness and pacing gates read the coach's constants", () => {
  const fiveShooters = five({ PG: { three: 85, pass: 85 }, SG: { three: 85 } });
  const ctx = { pool: new Set(["motion", "corner"]), coach: { specialTactics: [] }, five: fiveShooters, current: "corner", fitOf: () => 50 };
  assert.equal(chooseTactic(["motion", "corner", "balanced"], { ...ctx, stayBonus: 0.18 }), "corner", "sticky coach holds the standing system");
  assert.equal(chooseTactic(["motion", "corner", "balanced"], { ...ctx, stayBonus: 0.06 }), "motion", "restless coach takes the situation's first system");
  assert.equal(chooseTactic(["motion", "corner", "balanced"], { ...ctx, stayBonus: 99 }), "corner", "stickiness is clamped, not unbounded");

  const agg = adaptivePreferences(AGGRESSIVE).discipline;
  const cons = adaptivePreferences(CONSERVATIVE).discipline;
  assert.equal(crossChangeAllowed({ defPoss: agg.crossEvidenceDefPoss, cooldownUntil: 0, newThreatPoints: [agg.crossThreatPoints], discipline: agg }), true);
  assert.equal(crossChangeAllowed({ defPoss: agg.crossEvidenceDefPoss, cooldownUntil: 0, newThreatPoints: [agg.crossThreatPoints], discipline: cons }), false,
    "the same evidence does not move the conservative coach yet");
  assert.equal(tacticSwitchAllowed({ poss: agg.tacticEvidencePoss, cooldownUntil: 0, deficit: 0, discipline: agg }), true);
  assert.equal(tacticSwitchAllowed({ poss: agg.tacticEvidencePoss, cooldownUntil: 0, deficit: 0, discipline: cons }), false);
});

function simGame({ adaptivePersonality = null } = {}) {
  const home = offenceFive().concat([player("PG", STAR), player("C")]);
  const away = defenceFive().concat([player("SG"), player("PF")]);
  const coachOf = (id) => structuredClone(COACHES.find((c) => c.id === id));
  return new GameSim({
    home: { name: "H", players: home, starterIds: home.slice(0, 5).map((p) => p.id), coach: coachOf("thibs-2011-chi") },
    away: { name: "A", players: away, starterIds: away.slice(0, 5).map((p) => p.id), coach: coachOf("rookie-hc-2024") },
    youSide: "home", injuries: false, speed: 3,
    adaptiveCoaching: { home: true, away: true },
    adaptiveDefense: { home: true, away: true },
    adaptiveTactics: { home: true, away: true },
    adaptiveDiscipline: { home: true, away: true },
    adaptivePersonality,
    rng: seededStream(hashSeed("adaptive-personality-test")),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
}

test("AC6 control ownership mirrors AC2-AC5: manual never rewritten, CPU/managed shaped, online off", () => {
  const sim = simGame();
  sim.adaptiveCoaching = null; // derive: home manual (autoOffense off), away CPU
  sim.adaptiveDefense = null;
  assert.equal(sim.adaptivePlanFor("home"), null, "manual offence gets no plan, personality or not");
  assert.equal(sim.defensePlanFor("home"), sim.defensePlan, "manual defence is the human's own plan object");
  const cpuPlan = sim.adaptivePlanFor("away");
  assert.equal(cpuPlan.personality.speed, "fast", "the CPU rookie coach adapts in his style");
  assert.equal(cpuPlan.personality.magnitude, "small");
  sim.autoOffense = true;
  const managed = sim.adaptivePlanFor("home");
  assert.equal(managed.personality.magnitude, "big", "the managed side's coach shapes the assistant's plan");
  assert.equal(managed.personality.cross, "eager");

  const off = simGame({ adaptivePersonality: false });
  assert.equal(off.adaptivePreferencesFor("home"), null);
  assert.equal(off.adaptivePreferencesFor("away"), null);
  assert.equal(off.adaptivePlanFor("away").personality, undefined, "preferences-off plans carry no personality");
  const online = simGame({ adaptivePersonality: { home: false, away: false } });
  assert.equal(online.adaptivePersonalityEnabled("home"), false, "two-human online: neither human is personality-shaped");
  assert.equal(online.adaptivePersonalityEnabled("away"), false);
});

test("AC6 preferences-off is deterministic and preferences-on is live in a real game", () => {
  const run = (adaptivePersonality) => {
    const sim = simGame({ adaptivePersonality });
    sim.autoRotation = true;
    sim.runFast();
    return sim;
  };
  const off = run(false);
  const offAgain = run({ home: false, away: false });
  assert.deepEqual(offAgain.score, off.score, "both off spellings play the same game (no dice consumed)");
  assert.deepEqual(offAgain.tally, off.tally);
  const on = run(null);
  assert.ok(
    JSON.stringify(on.score) !== JSON.stringify(off.score)
      || JSON.stringify(on.tally) !== JSON.stringify(off.tally),
    "personality-shaped preferences move a profiled-coach game",
  );
  assert.equal(on.adaptationStateFor("away").personality.speed, "fast");
});

test("AC6 flag rides the existing sim save; an older save re-derives", () => {
  const sim = simGame({ adaptivePersonality: { home: true, away: false } });
  const saved = sim.exportState();
  assert.deepEqual(saved.adaptivePersonality, { home: true, away: false });
  const restored = GameSim.fromSave(structuredClone(saved), { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.deepEqual(restored.adaptivePersonality, { home: true, away: false });
  assert.equal(restored.adaptivePreferencesFor("away"), null);
  assert.ok(restored.adaptivePreferencesFor("home"), "preferences re-derive from the coach profile, nothing else stored");
  const legacy = structuredClone(saved);
  delete legacy.adaptivePersonality;
  const resumed = GameSim.fromSave(legacy, { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.equal(resumed.adaptivePersonality, null, "older save re-derives the flag");
  assert.equal(resumed.adaptivePersonalityEnabled("home"), true);
});

test("AC6 scout surface shows their coach's adaptive style bilingually, no Chinese in English", () => {
  const plan = {
    id: "contain", ids: [], changesFive: false, native: true, tacticId: "balanced",
    counterEffect: 50, execution: 50, proficiency: 50, viable: true,
    tradeoffs: { gains: [], losses: [], benchedStars: [] },
    rotation: { defenders: [], secondUnitLeaderId: null },
  };
  const base = {
    scout: { name: "Opp", threats: [{ name: "Star", pos: "PG", ovr: 90, kind: "interior", level: "high", from: "handle 95" }] },
    strategy: { plans: [plan], recommended: "contain", containViable: true },
    cards: [],
    oppStyle: adaptivePreferences(ROOKIE).style,
  };
  const zh = matchupPlanHtml({ ...base, lang: "zh" });
  const en = matchupPlanHtml({ ...base, lang: "en" });
  assert.match(zh, /对方教练适应风格/);
  assert.match(zh, /调整快/);
  assert.match(en, /Their coach's adaptive style<\/b>: adjusts fast, small usage shifts, selective cross-matching, restless with systems\./);
  assert.doesNotMatch(en, /[\u4e00-\u9fff]/, "no Chinese leaks into the English panel");
});

test("AC6 mode wiring: online protects both humans, fast sims shape both coaches", () => {
  const online = readFileSync(new URL("../server/online-server.mjs", import.meta.url), "utf8");
  const season = readFileSync(new URL("../js/engine/season.js", import.meta.url), "utf8");
  const halfCourt = readFileSync(new URL("../js/modes/halfCourt3v3.js", import.meta.url), "utf8");
  const hometown = readFileSync(new URL("../js/modes/hometownChallengeGame.js", import.meta.url), "utf8");
  assert.match(online, /adaptivePersonality: \{ home: false, away: false \}/);
  assert.match(season, /adaptivePersonality: \{ home: true, away: true \}/);
  assert.match(halfCourt, /adaptivePersonality: \{ home: true, away: true \}/);
  assert.match(hometown, /adaptivePersonality: \{ home: true, away: true \}/);
});
