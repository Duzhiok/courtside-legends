// Coach Personality 3.0 AC8 (B240): targeted rotation. A coach-run rotation
// may spend one bounded substitution on a real matchup need — a bench
// defender for the threat who is beating his nominal man, or a shooter
// against a real drop signal — priced over all five matchups both ways, so
// the offensive/defensive cost of the swap is charged, never free. The
// fatigue/foul/garbage-time/minute brain keeps every other substitution;
// manual rotation is never rewritten, protected men are never yanked, and
// rotation-off consumes no dice.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  TARGETED_ROTATION, adaptivePreferences, planTargetedRotation,
} from "../js/engine/adaptiveCoaching.js";
import { GameSim } from "../js/engine/sim.js";
import { seededStream, hashSeed } from "../js/core/seededRandom.js";
import { matchupPlanHtml } from "../js/ui/matchupPlanView.js";

let seq = 0;
const player = (pos, over = {}) => ({
  id: `p${seq += 1}`, name: `Player ${seq}`, pos, playPos: pos, ovr: 75,
  scoring: 62, three: 60, mid: 60, paint: 60, pass: 62, iq: 70, defense: 66,
  perimDef: 66, interiorDef: 66, steal: 58, block: 48, rebound: 64, speed: 72,
  strength: 68, stamina: 75, handle: 66, catchShoot: 60, offDribble: 60,
  heightCm: { PG: 188, SG: 196, SF: 203, PF: 208, C: 213 }[pos], weightKg: 95,
  shotTend: 50, threeTend: 32, midTend: 25, paintTend: 40, fatigue: 0,
  targetMinutes: 24,
  orders: { usage: "auto", action: "auto", defFocus: "auto" },
  stats: { pf: 0, pts: 0, min: 10 },
  ...over,
});
const five = (over = {}) => ["PG", "SG", "SF", "PF", "C"].map((pos) => player(pos, over[pos] || {}));

// Elite opposing guard, our nominal PG cannot guard him, a stopper waits.
const threatFive = () => five({
  PG: { scoring: 96, three: 92, mid: 90, handle: 92, speed: 90, offDribble: 92, shotTend: 85 },
});
const weakFive = () => five({ PG: { perimDef: 42, defense: 44, steal: 45, speed: 74, scoring: 80, three: 80, handle: 80, shotTend: 70 } });
const stopper = (over = {}) => player("PG", {
  perimDef: 93, defense: 91, steal: 86, speed: 82, scoring: 46, three: 42, catchShoot: 40, handle: 52, shotTend: 35, targetMinutes: 16, ...over,
});

test("AC8 planner answers a beaten matchup with the bench defender, cost charged", () => {
  const opp = threatFive();
  const mine = weakFive();
  const benchStopper = stopper();
  const plan = planTargetedRotation(mine, [benchStopper, player("C")], opp);
  assert.equal(plan.kind, "defense");
  assert.equal(plan.inId, benchStopper.id);
  assert.equal(plan.outId, mine[0].id, "the nominal defender being beaten sits");
  assert.equal(plan.threatId, opp[0].id);
  assert.ok(plan.edgeBefore >= TARGETED_ROTATION.minNominalEdge);
  assert.ok(plan.improvement >= TARGETED_ROTATION.minThreatImprovement);
  assert.ok(plan.net >= plan.minNet);
  assert.ok(plan.offensiveCost > 0, "the stopper's weaker offence is priced, not free");

  // A weak threat earns no targeted swap, and neither does a bench with no answer.
  const weakOpp = five({ PG: { scoring: 60, three: 55, handle: 58, shotTend: 45 } });
  assert.equal(planTargetedRotation(mine, [benchStopper], weakOpp), null);
  assert.equal(planTargetedRotation(mine, [player("PG", { perimDef: 50, defense: 50 })], opp), null);
  assert.equal(planTargetedRotation(mine, [], opp), null);
});

test("AC8 planner never yanks protected/core men and never spends an unusable answer", () => {
  const opp = threatFive();
  const mine = weakFive();
  // Protected outgoing (hero / status core / manual orders / caller lock).
  assert.equal(planTargetedRotation(mine, [stopper()], opp, { protectedIds: new Set([mine[0].id]) }), null);
  mine[0].ordersManual = true;
  assert.equal(planTargetedRotation(mine, [stopper()], opp), null);
  mine[0].ordersManual = false;
  mine[0].rebornClone = true;
  assert.equal(planTargetedRotation(mine, [stopper()], opp), null);
  mine[0].rebornClone = false;
  // Core minute load sits for nobody's matchup.
  mine[0].targetMinutes = TARGETED_ROTATION.coreTargetMinutes;
  assert.equal(planTargetedRotation(mine, [stopper()], opp), null);
  mine[0].targetMinutes = 24;
  // Unusable answers: core man (minute brain's job), hero, tired, 5 fouls,
  // past his minute budget, deep bench, wrong end of the lineup.
  assert.equal(planTargetedRotation(mine, [stopper({ targetMinutes: 34 })], opp), null);
  assert.equal(planTargetedRotation(mine, [stopper({ rebornClone: true })], opp), null);
  assert.equal(planTargetedRotation(mine, [stopper({ fatigue: 85 })], opp), null);
  assert.equal(planTargetedRotation(mine, [stopper({ stats: { pf: 5, pts: 0, min: 10 } })], opp), null);
  assert.equal(planTargetedRotation(mine, [stopper({ stats: { pf: 0, pts: 0, min: 26 } })], opp), null,
    "already past his minute budget plus slack");
  assert.equal(planTargetedRotation(mine, [stopper({ targetMinutes: 4 })], opp), null,
    "deep bench outside the rotation is not a specialist");
  assert.equal(planTargetedRotation(mine, [stopper({ pos: "C", playPos: "C", interiorDef: 95 })], opp), null,
    "a centre does not take the point-guard slot");
});

test("AC8 shooter answer needs a real drop signal", () => {
  const opp = five({ PG: { scoring: 62, shotTend: 45 } }); // no defensive need
  const mine = five({
    PG: { three: 52, catchShoot: 50, threeTend: 20 },
    SG: { three: 54, catchShoot: 52, threeTend: 22 },
    SF: { three: 50, catchShoot: 48, threeTend: 18 },
    PF: { three: 48, catchShoot: 46, threeTend: 15 },
    C: { three: 40, catchShoot: 38, threeTend: 8 },
  });
  const shooter = player("SF", {
    three: 91, catchShoot: 93, threeTend: 62, scoring: 72, shotTend: 65, targetMinutes: 18,
  });
  assert.equal(planTargetedRotation(mine, [shooter], opp), null, "no signal, no shooter swap");
  assert.equal(planTargetedRotation(mine, [shooter], opp, { oppCoverage: "switch" }), null);
  const plan = planTargetedRotation(mine, [shooter], opp, { oppCoverage: "drop" });
  assert.equal(plan.kind, "shooting");
  assert.equal(plan.inId, shooter.id);
  assert.equal(plan.channel, "spacing");
  assert.ok(plan.spacingGain >= TARGETED_ROTATION.minSpacingGain);
  assert.ok(plan.net >= plan.minNet);
});

test("AC8 personality willingness is bounded and neutral shifts nothing", () => {
  const opp = threatFive();
  const mine = weakFive();
  const neutral = planTargetedRotation(mine, [stopper()], opp, { prefs: adaptivePreferences(null) });
  assert.equal(neutral.minNet, TARGETED_ROTATION.minNetGain);
  const eager = adaptivePreferences({ defenseAggression: 100, foulCaution: 0, depth: 100, tempoLean: 100 });
  const reluctant = adaptivePreferences({ defenseAggression: 0, foulCaution: 100, depth: 0, tempoLean: 0 });
  const eagerPlan = planTargetedRotation(mine, [stopper()], opp, { prefs: eager });
  const reluctantPlan = planTargetedRotation(mine, [stopper()], opp, { prefs: reluctant });
  assert.ok(eagerPlan.minNet < neutral.minNet);
  assert.ok(reluctantPlan.minNet > neutral.minNet);
  assert.ok(Math.abs(eagerPlan.minNet - neutral.minNet) <= TARGETED_ROTATION.personalityShift + 1e-9);
});

function simGame({ adaptiveRotation = null } = {}) {
  const home = threatFive().concat([player("SG"), player("PF")]);
  const away = weakFive().concat([stopper(), player("PF")]);
  const sim = new GameSim({
    home: { name: "H", players: home, starterIds: home.slice(0, 5).map((p) => p.id) },
    away: { name: "A", players: away, starterIds: away.slice(0, 5).map((p) => p.id) },
    youSide: "home", injuries: false, speed: 3,
    adaptiveRotation,
    rng: seededStream(hashSeed("adaptive-rotation-test")),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
  // wrapTeam reshapes minute targets; pin the fixture's loads back.
  sim.away.onCourt[0].targetMinutes = 24;
  sim.away.bench[0].targetMinutes = 16;
  return sim;
}
// Away checks when (totalPoss + 2) % 4 === 0; evidence needs the threat to
// have produced (or a long sample). Park the clocks past both.
function armEvidence(sim, { homePoss = 30, awayPoss = 24, threatPts = 14 } = {}) {
  sim.tally.home.poss = homePoss;
  sim.tally.away.poss = awayPoss;
  sim.home.onCourt[0].stats.pts = threatPts;
}

test("AC8 control ownership: manual rotation never rewritten, CPU/managed may spend", () => {
  const sim = simGame();
  assert.equal(sim.adaptiveRotationEnabled("home"), false, "manual rotation is the human's");
  assert.equal(sim.adaptiveRotationEnabled("away"), true, "the CPU coach may answer a matchup");
  sim.autoRotation = true;
  assert.equal(sim.adaptiveRotationEnabled("home"), true, "managed rotation may spend");
  const online = simGame({ adaptiveRotation: { home: false, away: false } });
  assert.equal(online.adaptiveRotationEnabled("home"), false);
  assert.equal(online.adaptiveRotationEnabled("away"), false);
  const off = simGame({ adaptiveRotation: false });
  armEvidence(off);
  off.maybeAdaptiveRotation();
  assert.equal(off.tally.away.targetedSubs, 0, "off spends nothing");
});

test("AC8 live swap: evidence, production gate, cooldown, cap, hold", () => {
  const sim = simGame();
  const stopperId = sim.away.bench[0].id;
  let weakId = null; // the nominal defender being beaten (slot assignment is the engine's)

  // No evidence yet: the starting five stands.
  sim.maybeAdaptiveRotation();
  assert.equal(sim.tally.away.targetedSubs, 0);
  // Sample without production: the threat has not evidenced himself.
  armEvidence(sim, { homePoss: 14, awayPoss: 12, threatPts: 2 });
  sim.maybeAdaptiveRotation();
  assert.equal(sim.tally.away.targetedSubs, 0, "production gate holds the swap");
  // Evidence + production: the stopper checks in for the beaten man.
  armEvidence(sim);
  sim.maybeAdaptiveRotation();
  assert.equal(sim.tally.away.targetedSubs, 1);
  assert.equal(sim.tally.away.targetedSubKinds.defense, 1);
  assert.ok(sim.away.onCourt.some((p) => p.id === stopperId));
  weakId = sim.adaptation.away.rotationHold.outId;
  assert.ok(sim.away.bench.some((p) => p.id === weakId));
  assert.equal(sim.tally.home.targetedSubs, 0, "the manual side is untouched");

  // Hold: the rotation brain may not auto-restore the sat man while the
  // answer guards a threat who is still out there.
  assert.equal(sim.targetedHoldBlocks(sim.away, weakId), true);
  sim.away.onCourt.find((p) => p.id !== stopperId).fatigue = 95;
  sim.cpuAutoSub(sim.away, { aggressive: true });
  assert.ok(sim.away.bench.some((p) => p.id === weakId), "freshest-bench pick respects the hold");

  // Cooldown: even with the weak man put back by hand, no second spend yet.
  const backIn = sim.away.onCourt.find((p) => p.id === stopperId);
  assert.ok(sim.substitute(backIn.id, weakId, "away"), "a human sub is never blocked by the hold");
  sim.home.onCourt[0].stats.pts = 22;
  sim.maybeAdaptiveRotation();
  assert.equal(sim.tally.away.targetedSubs, 1, "cooldown separates targeted swaps");
  // Past the cooldown (and on cadence) the coach may spend again...
  sim.tally.home.poss += TARGETED_ROTATION.cooldownPoss;
  sim.tally.away.poss += TARGETED_ROTATION.cooldownPoss;
  sim.maybeAdaptiveRotation();
  assert.equal(sim.tally.away.targetedSubs, 2);
  // ...until the per-game cap, which discipline cannot waive.
  sim.adaptation.away.rotationCount = TARGETED_ROTATION.maxSwapsPerGame;
  const inNow = sim.away.onCourt.find((p) => p.id === stopperId);
  sim.substitute(inNow.id, weakId, "away");
  sim.tally.home.poss += TARGETED_ROTATION.cooldownPoss;
  sim.tally.away.poss += TARGETED_ROTATION.cooldownPoss;
  sim.maybeAdaptiveRotation();
  assert.equal(sim.tally.away.targetedSubs, 2, "cap binds");
});

test("AC8 garbage time and a close game's last two minutes stand", () => {
  const garbage = simGame();
  armEvidence(garbage);
  garbage.quarter = 4;
  garbage.score = { home: 60, away: 88 };
  garbage.maybeAdaptiveRotation();
  assert.equal(garbage.tally.away.targetedSubs, 0, "garbage-time subs own the bench");
  const clutch = simGame();
  armEvidence(clutch);
  clutch.quarter = 4;
  clutch.clock = 90;
  clutch.score = { home: 90, away: 88 };
  clutch.maybeAdaptiveRotation();
  assert.equal(clutch.tally.away.targetedSubs, 0, "the closing lineup stands");
});

test("AC8 rotation-off is deterministic and rotation-on is live in a real game", () => {
  const run = (adaptiveRotation) => {
    const sim = simGame({ adaptiveRotation });
    sim.autoRotation = true;
    sim.runFast();
    return sim;
  };
  const off = run(false);
  const offAgain = run({ home: false, away: false });
  assert.deepEqual(offAgain.score, off.score, "both off spellings play the same game (no dice consumed)");
  assert.deepEqual(offAgain.tally, off.tally);
  assert.equal(off.tally.away.targetedSubs, 0);
  const on = run(null);
  assert.ok(on.tally.away.targetedSubs > 0, "the CPU coach's targeted swap is live and counted");
  assert.ok(on.tally.away.targetedSubs <= TARGETED_ROTATION.maxSwapsPerGame, "and capped");
});

test("AC8 flag and pacing state ride the existing sim save; an older save re-derives", () => {
  const sim = simGame({ adaptiveRotation: { home: true, away: false } });
  sim.adaptation.home.rotationCount = 2;
  sim.adaptation.home.rotationCooldownUntil = 90;
  sim.adaptation.home.rotationHold = { outId: "x", inId: "y", threatId: "z", untilPoss: 120 };
  const saved = sim.exportState();
  assert.deepEqual(saved.adaptiveRotation, { home: true, away: false });
  const restored = GameSim.fromSave(structuredClone(saved), { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.deepEqual(restored.adaptiveRotation, { home: true, away: false });
  assert.equal(restored.adaptation.home.rotationCount, 2);
  assert.deepEqual(restored.adaptation.home.rotationHold, { outId: "x", inId: "y", threatId: "z", untilPoss: 120 });
  const legacy = structuredClone(saved);
  delete legacy.adaptiveRotation;
  delete legacy.adaptation.home.rotationCount;
  delete legacy.adaptation.home.rotationHold;
  const resumed = GameSim.fromSave(legacy, { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.equal(resumed.adaptiveRotation, null, "older save re-derives the flag");
  assert.equal(resumed.adaptiveRotationEnabled("away"), true, "CPU coach may spend again");
  assert.equal(resumed.adaptiveRotationEnabled("home"), false, "manual rotation stays manual");
  assert.equal(resumed.adaptation.home.rotationCount, 0);
  assert.equal(resumed.adaptation.home.rotationHold, null);
});

test("AC8 scout surface shows their targeted rotation bilingually, no Chinese in English", () => {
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
    oppRotation: { kind: "defense", channel: "perimeter", inName: "Stopper", outName: "Weak", threatName: "Handler" },
  };
  const zh = matchupPlanHtml({ ...base, lang: "zh" });
  const en = matchupPlanHtml({ ...base, lang: "en" });
  assert.match(zh, /对方定向换人/);
  assert.match(zh, /Stopper 可能上场对位 Handler/);
  assert.match(en, /Their targeted rotation<\/b>: Stopper may check in to guard Handler \(perimeter creation\), replacing Weak\./);
  assert.doesNotMatch(en, /[\u4e00-\u9fff]/, "no Chinese leaks into the English panel");
});

test("AC8 mode wiring: online protects both humans, fast sims let both coaches spend", () => {
  const online = readFileSync(new URL("../server/online-server.mjs", import.meta.url), "utf8");
  const season = readFileSync(new URL("../js/engine/season.js", import.meta.url), "utf8");
  const halfCourt = readFileSync(new URL("../js/modes/halfCourt3v3.js", import.meta.url), "utf8");
  const hometown = readFileSync(new URL("../js/modes/hometownChallengeGame.js", import.meta.url), "utf8");
  assert.match(online, /adaptiveRotation: \{ home: false, away: false \}/);
  assert.match(season, /adaptiveRotation: \{ home: true, away: true \}/);
  assert.match(halfCourt, /adaptiveRotation: \{ home: true, away: true \}/);
  assert.match(hometown, /adaptiveRotation: \{ home: true, away: true \}/);
});
