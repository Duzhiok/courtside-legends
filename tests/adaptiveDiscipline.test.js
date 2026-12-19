// Coach Personality 3.0 AC5 (B240): in-game adaptation discipline —
// evidence thresholds, cooldowns and bounded gradual movement pacing the
// AC2 usage / AC3 cross-match / AC4 tactic channels. The pregame plan
// stands, in-game changes wait for evidence and respect a cooldown, usage
// ramps instead of teleporting, a manual side is never rewritten, and
// discipline-off reproduces the pre-AC5 game exactly (no dice consumed).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ADAPTATION_DISCIPLINE, crossChangeAllowed, rampMultiplier, tacticSwitchAllowed, usageEvidence,
} from "../js/engine/adaptiveCoaching.js";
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
// Home offence: star PG vs a weak PG defender. Away defence: elite SF for the cross-match.
const offenceFive = () => five({ PG: STAR, SF: { scoring: 58, shotTend: 25, three: 55, handle: 55, speed: 62 } });
const defenceFive = () => ["PG", "SG", "SF", "PF", "C"].map((pos) => player(pos, pos === "SF" ? ELITE_PERIM : WEAK_PERIM));

function simGame({ adaptiveDiscipline = null, awayTactics = ["balanced", "smallball"] } = {}) {
  const home = offenceFive().concat([player("PG", STAR), player("C")]);
  const away = defenceFive().concat([player("SG"), player("PF")]);
  return new GameSim({
    home: { name: "H", players: home, starterIds: home.slice(0, 5).map((p) => p.id), coach: { id: "h", name: "H", specialTactics: ["balanced", "motion"], preferred: [], buffs: {} } },
    away: { name: "A", players: away, starterIds: away.slice(0, 5).map((p) => p.id), coach: { id: "a", name: "A", specialTactics: awayTactics, preferred: [], buffs: {} } },
    youSide: "home", injuries: false, speed: 3,
    adaptiveCoaching: { home: true, away: true },
    adaptiveDefense: { home: true, away: true },
    adaptiveTactics: { home: true, away: true },
    adaptiveDiscipline,
    rng: seededStream(hashSeed("adaptive-discipline-test")),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
}

test("AC5 pure gates: evidence, ramp, cross-change and tactic-switch rules", () => {
  const d = ADAPTATION_DISCIPLINE;
  assert.equal(usageEvidence(5, 0), 5);
  assert.equal(usageEvidence(5, 8), 5, "a close game adds no evidence");
  assert.equal(usageEvidence(5, 14), 11, "a widening deficit is itself evidence");
  assert.equal(usageEvidence(5, -20), 5, "leading never unlocks early");
  assert.equal(rampMultiplier(1.0, 1.2), 1.0 + d.usageRampStep, "one bounded step");
  assert.equal(rampMultiplier(1.19, 1.2), 1.2, "lands exactly when within a step");
  assert.equal(rampMultiplier(1.2, 0.9), 1.2 - d.usageRampStep, "ramps down the same way");

  // Cross-match set changes: evidence threshold, then cooldown, then production.
  assert.equal(crossChangeAllowed({ defPoss: d.crossEvidenceDefPoss - 1, cooldownUntil: 0, newThreatPoints: [30] }), false, "tip-off noise cannot move the set");
  assert.equal(crossChangeAllowed({ defPoss: 20, cooldownUntil: 25, newThreatPoints: [30] }), false, "cooldown binds");
  assert.equal(crossChangeAllowed({ defPoss: 20, cooldownUntil: 12, newThreatPoints: [4] }), false, "a new cross-match needs the threat to have produced");
  assert.equal(crossChangeAllowed({ defPoss: 20, cooldownUntil: 12, newThreatPoints: [d.crossThreatPoints] }), true, "production evidence opens it");
  assert.equal(crossChangeAllowed({ defPoss: 20, cooldownUntil: 12, newThreatPoints: [] }), true, "dropping/swapping a held threat needs no production gate");
  assert.equal(crossChangeAllowed({ defPoss: d.crossProductionFreeDefPoss, cooldownUntil: 12, newThreatPoints: [0] }), true, "a long sample is its own evidence");
  assert.equal(crossChangeAllowed({ defPoss: 20, cooldownUntil: 12, deficit: 10, newThreatPoints: [0] }), true, "a double-digit deficit demands an answer");

  // Light tactic switches: evidence or a rout, and always the cooldown.
  assert.equal(tacticSwitchAllowed({ poss: 3, cooldownUntil: 0, deficit: 6 }), false, "early light noise cannot switch the system");
  assert.equal(tacticSwitchAllowed({ poss: 3, cooldownUntil: 0, deficit: 12 }), true, "an early rout is its own evidence");
  assert.equal(tacticSwitchAllowed({ poss: 30, cooldownUntil: 40, deficit: 20 }), false, "cooldown binds even in a rout");
  assert.equal(tacticSwitchAllowed({ poss: d.tacticEvidencePoss, cooldownUntil: 0, deficit: 0 }), true);
});

test("AC5 control ownership: discipline paces channels, never enables one; manual side untouched", () => {
  const sim = simGame();
  assert.equal(sim.adaptiveDisciplineEnabled("home"), true);
  assert.equal(sim.adaptiveDisciplineEnabled("away"), true);
  const off = simGame({ adaptiveDiscipline: false });
  assert.equal(off.adaptiveDisciplineEnabled("home"), false);
  assert.equal(off.adaptiveDisciplineEnabled("away"), false);
  assert.equal(off.adaptationStateFor("home"), null);
  const online = simGame({ adaptiveDiscipline: { home: false, away: false } });
  assert.equal(online.adaptiveDisciplineEnabled("home"), false, "two-human online: no pacing state either");
  // A manual side gets no plan at all, so there is nothing for discipline to pace.
  const manual = simGame();
  manual.adaptiveCoaching = null; // derive: home manual (autoOffense off), away CPU
  assert.equal(manual.adaptivePlanFor("home"), null, "manual offence is never re-weighted, disciplined or not");
  assert.ok(manual.adaptivePlanFor("away"), "the CPU coach's plan is paced, not blocked");
});

test("AC5 usage: pregame plan stands until the evidence threshold, then ramps in bounded steps", () => {
  const sim = simGame();
  const star = sim.home.onCourt.find((p) => p.pos === "PG");
  // First possession adopts the pregame snapshot at full strength.
  sim.tally.home.poss = 1;
  let plan = sim.refreshAdaptivePlan(sim.home, sim.away, { advance: true });
  const weakPg = sim.away.onCourt.find((p) => p.id === plan.rows.find((r) => r.attackerId === star.id).defenderId);
  const base = plan.multipliers[star.id];
  assert.ok(base > 1.03, `pregame plan feeds the star (${base})`);
  assert.equal(sim.adaptationStateFor("home").usageBase[star.id], base);
  // The matchup flips (the weak defender is suddenly elite): the target
  // wants much less, but before the threshold the applied plan stands.
  Object.assign(weakPg, ELITE_PERIM);
  sim.tally.home.poss = ADAPTATION_DISCIPLINE.usageEvidencePoss - 1;
  plan = sim.refreshAdaptivePlan(sim.home, sim.away, { advance: true });
  const row = plan.rows.find((r) => r.attackerId === star.id);
  assert.ok(row.targetMultiplier < base - 0.05, "target moved with the matchup");
  assert.equal(plan.multipliers[star.id], base, "applied stands at the pregame plan before the threshold");
  assert.equal(plan.discipline.unlocked, false);
  // Past the threshold: at most one ramp step per possession, converging on the target.
  let prev = base;
  for (let poss = ADAPTATION_DISCIPLINE.usageEvidencePoss; poss < ADAPTATION_DISCIPLINE.usageEvidencePoss + 12; poss += 1) {
    sim.tally.home.poss = poss;
    plan = sim.refreshAdaptivePlan(sim.home, sim.away, { advance: true });
    const applied = plan.multipliers[star.id];
    assert.ok(Math.abs(applied - prev) <= ADAPTATION_DISCIPLINE.usageRampStep + 1e-9,
      `poss ${poss}: applied moved ${applied - prev}, more than one ramp step`);
    prev = applied;
  }
  const finalRow = plan.rows.find((r) => r.attackerId === star.id);
  assert.ok(Math.abs(prev - finalRow.targetMultiplier) < 1e-9, "ramp converges on the target");
  // A read-only refresh never moves the applied state.
  Object.assign(weakPg, WEAK_PERIM);
  const before = sim.adaptationStateFor("home").usageApplied[star.id];
  sim.refreshAdaptivePlan(sim.home, sim.away);
  assert.equal(sim.adaptationStateFor("home").usageApplied[star.id], before, "display refresh is read-only");
});

test("AC5 usage: a deficit unlocks movement early; protection snaps to 1; entrants start halfway", () => {
  const sim = simGame();
  const star = sim.home.onCourt.find((p) => p.pos === "PG");
  const peek = sim.refreshAdaptivePlan(sim.home, sim.away); // read-only: learn his nominal defender
  const nominal = sim.away.onCourt.find((p) => p.id === peek.rows.find((r) => r.attackerId === star.id).defenderId);
  Object.assign(nominal, ELITE_PERIM); // pregame: star is contained
  sim.tally.home.poss = 1;
  const base = sim.refreshAdaptivePlan(sim.home, sim.away, { advance: true }).multipliers[star.id];
  Object.assign(nominal, WEAK_PERIM); // in-game: the matchup opens up, target rises
  sim.tally.home.poss = 4;
  sim.score = { home: 0, away: 20 }; // evidence 4 + 12 = 16 >= threshold
  let plan = sim.refreshAdaptivePlan(sim.home, sim.away, { advance: true });
  assert.equal(plan.discipline.unlocked, true, "the score is evidence");
  assert.ok(plan.multipliers[star.id] > base, "movement unlocked early, still one bounded step");
  assert.ok(plan.multipliers[star.id] - base <= ADAPTATION_DISCIPLINE.usageRampStep + 1e-9);
  // Protection is a hard rule, not an adjustment: it snaps immediately.
  star.ordersManual = true;
  plan = sim.refreshAdaptivePlan(sim.home, sim.away, { advance: true });
  assert.equal(plan.multipliers[star.id], 1, "manual orders snap to 1, no ramp");
  star.ordersManual = false;
  // A post-threshold entrant starts halfway to his target, then ramps.
  const benchStar = sim.home.bench[0];
  assert.ok(sim.substitute(star.id, benchStar.id, "home"));
  sim.tally.home.poss = 30;
  plan = sim.refreshAdaptivePlan(sim.home, sim.away, { advance: true });
  const row = plan.rows.find((r) => r.attackerId === benchStar.id);
  const halfway = 1 + (row.targetMultiplier - 1) * ADAPTATION_DISCIPLINE.entrantShare;
  assert.ok(Math.abs(plan.multipliers[benchStar.id] - halfway) <= ADAPTATION_DISCIPLINE.usageRampStep + 1e-9,
    "entrant starts halfway (plus at most one ramp step), not at full strength");
  assert.ok(Math.abs(plan.multipliers[benchStar.id] - 1) < Math.abs(row.targetMultiplier - 1),
    "entrant is not yet at his target");
});

test("AC5 cross-match: held set stands through noise, changes only past evidence + cooldown + production", () => {
  const sim = simGame();
  const star = sim.home.onCourt.find((p) => p.pos === "PG");
  const eliteSf = sim.away.onCourt.find((p) => p.pos === "SF");
  // Away defends home: pregame cross-match elite SF onto the star PG.
  sim.tally.home.poss = 0;
  let plan = sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  assert.equal(plan.crossMatches.length, 1, "pregame cross-match stands as computed");
  assert.equal(plan.crossMatches[0].defenderId, eliteSf.id);
  // The displaced SF becomes a second star: the planner now wants no
  // cross-match, but the held set stands inside the cooldown.
  const displaced = sim.home.onCourt.find((p) => p.pos === "SF");
  Object.assign(displaced, STAR);
  sim.tally.home.poss = 6;
  plan = sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  assert.equal(plan.crossMatches.length, 1, "held set stands before the evidence threshold");
  assert.equal(plan.assignments[star.id], eliteSf.id, "the held primary is still applied");
  assert.equal(sim.tally.away.crossMatchChanges, 0);
  // Past evidence + cooldown the drop is allowed (no production gate for dropping).
  sim.tally.home.poss = ADAPTATION_DISCIPLINE.crossCooldownDefPoss;
  plan = sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  assert.equal(plan.crossMatches.length, 0, "the set changes once evidence and cooldown allow");
  assert.equal(sim.tally.away.crossMatchChanges, 1, "the change is tallied, not assumed");
  // Personnel is not thrash: re-adopt, then the held defender leaving the
  // floor drops the pair at once, cooldown or not.
  Object.assign(displaced, { scoring: 58, shotTend: 25, three: 55, handle: 55, speed: 62 });
  sim.tally.home.poss = ADAPTATION_DISCIPLINE.crossProductionFreeDefPoss;
  plan = sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  assert.equal(plan.crossMatches.length, 1, "long sample: the cross-match returns");
  const bench = sim.away.bench[0];
  assert.ok(sim.substitute(eliteSf.id, bench.id, "away"));
  plan = sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  assert.ok(!plan.crossMatches.some((c) => c.defenderId === eliteSf.id), "held pair drops with its man, cooldown or not");
  const onCourtIds = new Set(sim.away.onCourt.map((p) => p.id));
  for (const defenderId of Object.values(plan.assignments)) assert.ok(onCourtIds.has(defenderId));
});

test("AC5 cross-match: adopting a NEW cross-match mid-game needs production evidence", () => {
  const sim = simGame();
  const star = sim.home.onCourt.find((p) => p.pos === "PG");
  const eliteSf = sim.away.onCourt.find((p) => p.pos === "SF");
  const displaced = sim.home.onCourt.find((p) => p.pos === "SF");
  Object.assign(displaced, STAR); // pregame: displaced man too good to leave, no cross-match
  sim.tally.home.poss = 0;
  let plan = sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  assert.equal(plan.crossMatches.length, 0, "pregame plan has no cross-match");
  // He cools off: the planner now wants one, but the threat has not produced.
  Object.assign(displaced, { scoring: 58, shotTend: 25, three: 55, handle: 55, speed: 62 });
  sim.tally.home.poss = ADAPTATION_DISCIPLINE.crossCooldownDefPoss;
  star.stats.pts = 2;
  plan = sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  assert.equal(plan.crossMatches.length, 0, "no production, no new cross-match yet");
  assert.equal(sim.tally.away.crossMatchChanges, 0);
  star.stats.pts = ADAPTATION_DISCIPLINE.crossThreatPoints;
  plan = sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  assert.equal(plan.crossMatches.length, 1, "the threat produced: the coach answers");
  assert.equal(plan.crossMatches[0].defenderId, eliteSf.id);
  assert.equal(sim.tally.away.crossMatchChanges, 1);
});

test("AC5 tactics: light switches respect evidence + cooldown; dead-ball full plans are never blocked", () => {
  // A one-system coach: his plan always wants "balanced", so any standing
  // "motion" is a switch the plan wants to make — deterministic gate test.
  const sim = simGame({ awayTactics: ["balanced"] });
  sim.score = { home: 30, away: 10 }; // away deficit 20: light checks engage
  // Evidence gate: no cooldown yet, but three possessions is tip-off noise.
  sim.setTactic("motion", "away");
  sim.tally.away.poss = 3;
  sim.score = { home: 16, away: 10 }; // deficit 6: light engages, not a rout
  sim.offensePlanFor(sim.away, { light: true });
  assert.equal(sim.away.tactic.id, "motion", "early light switch suppressed by the evidence threshold");
  assert.equal(sim.tally.away.planTacticSuppressed, 1, "suppression is tallied, not assumed");
  // A full dead-ball plan is the coach's right and switches immediately,
  // resetting the cooldown.
  sim.score = { home: 30, away: 10 };
  sim.offensePlanFor(sim.away, { light: false });
  assert.equal(sim.away.tactic.id, "balanced", "full plan switches at the dead ball");
  assert.equal(sim.adaptationStateFor("away").tacticCooldownUntil,
    3 + ADAPTATION_DISCIPLINE.tacticCooldownPoss, "the switch resets the cooldown");
  // Inside the cooldown a light check cannot flip the system back.
  sim.setTactic("motion", "away");
  sim.tally.away.poss = 6;
  sim.offensePlanFor(sim.away, { light: true });
  assert.equal(sim.away.tactic.id, "motion", "light switch suppressed inside the cooldown");
  assert.equal(sim.tally.away.planTacticSuppressed, 2);
  // Past the cooldown and the evidence threshold, a light switch is allowed.
  sim.tally.away.poss = 3 + ADAPTATION_DISCIPLINE.tacticCooldownPoss;
  sim.offensePlanFor(sim.away, { light: true });
  assert.equal(sim.away.tactic.id, "balanced", "light switch allowed once pacing permits");
});

test("AC5 discipline-off reproduces the pre-AC5 game exactly; discipline-on is live", () => {
  const run = (adaptiveDiscipline) => {
    const sim = simGame({ adaptiveDiscipline });
    sim.runFast();
    return sim;
  };
  const off = run(false);
  const offAgain = run(false);
  assert.deepEqual(offAgain.score, off.score, "same seed, same game (no dice consumed by pacing)");
  assert.equal(off.tally.home.crossMatchChanges, 0);
  assert.equal(off.tally.away.planTacticSuppressed, 0);
  assert.equal(off.adaptation.home.usageBase, null, "off means no pacing state is built");
  const on = run(null);
  assert.ok(on.adaptation.home.usageBase, "discipline-on adopted a pregame snapshot in a real game");
  assert.ok(on.tally.home.adaptivePoss > 50 && on.tally.away.crossMatchPoss >= 0);
});

test("AC5 state rides the existing sim save; an older save re-derives without jumping", () => {
  const sim = simGame();
  sim.tally.home.poss = 1;
  sim.refreshAdaptivePlan(sim.home, sim.away, { advance: true });
  sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  const saved = sim.exportState();
  assert.ok(saved.adaptation?.home?.usageBase, "pacing state is inside the sim save object");
  const restored = GameSim.fromSave(structuredClone(saved), { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.deepEqual(restored.adaptation.home.usageBase, saved.adaptation.home.usageBase);
  assert.deepEqual(restored.adaptation.away.crossHeld, saved.adaptation.away.crossHeld);
  assert.equal(restored.adaptiveDiscipline, null, "derived flag round-trips as derived");
  // Older save: no discipline fields at all.
  const legacy = structuredClone(saved);
  delete legacy.adaptiveDiscipline;
  delete legacy.adaptation;
  const resumed = GameSim.fromSave(legacy, { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.equal(resumed.adaptiveDisciplineEnabled("home"), true, "flag re-derives");
  const plan = resumed.refreshAdaptivePlan(resumed.home, resumed.away, { advance: true });
  assert.ok(plan && plan.multipliers[resumed.home.onCourt[0].id] > 1, "plan re-derives from the current floor, no jump, no crash");
  // Corrupt state sanitises instead of breaking the resume.
  const corrupt = structuredClone(saved);
  corrupt.adaptation = { home: { usageBase: { x: "no" }, usageApplied: [1], crossHeld: [{ attackerId: 3 }], crossCooldownUntil: -5 }, away: "junk" };
  const cleaned = GameSim.fromSave(corrupt, { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.deepEqual(cleaned.adaptation.home.usageBase, {});
  assert.deepEqual(cleaned.adaptation.home.crossHeld, []);
  assert.equal(cleaned.adaptation.home.crossCooldownUntil, 0);
});

test("AC5 scout surface states the pacing rule bilingually, with no Chinese in English", () => {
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
    adaptive: [{ attackerName: "Alpha", defenderName: "Slow", bestChannel: "perimeter", usageMultiplier: 1.12 }],
  };
  const zh = matchupPlanHtml({ ...base, lang: "zh" });
  const en = matchupPlanHtml({ ...base, lang: "en" });
  assert.match(zh, /局内调整有纪律/);
  assert.match(en, /In-game adjustments are paced/);
  assert.doesNotMatch(en, /[\u4e00-\u9fff]/, "no Chinese leaks into the English panel");
});

test("AC5 mode wiring: online protects both humans, fast sims pace both coaches", () => {
  const online = readFileSync(new URL("../server/online-server.mjs", import.meta.url), "utf8");
  const season = readFileSync(new URL("../js/engine/season.js", import.meta.url), "utf8");
  const halfCourt = readFileSync(new URL("../js/modes/halfCourt3v3.js", import.meta.url), "utf8");
  const hometown = readFileSync(new URL("../js/modes/hometownChallengeGame.js", import.meta.url), "utf8");
  assert.match(online, /adaptiveDiscipline: \{ home: false, away: false \}/);
  assert.match(season, /adaptiveDiscipline: \{ home: true, away: true \}/);
  assert.match(halfCourt, /adaptiveDiscipline: \{ home: true, away: true \}/);
  assert.match(hometown, /adaptiveDiscipline: \{ home: true, away: true \}/);
});
