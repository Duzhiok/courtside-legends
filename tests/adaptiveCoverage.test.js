// Coach Personality 3.0 AC7 (B240): PnR coverage/help. A coach-run defence
// chooses switch/drop/hedge/blitz (or none) against the opponent's actual
// PnR threat; hedge is a bounded show-and-recover lever through the existing
// open/keep/block channels, blitz is priced by the exact double-team cost
// model, and coverage-off consumes no dice. Manual defence, a standing
// switch/drop tactic, a named scheme and manual defFocus locks all win.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PNR_COVERAGE, adaptivePreferences, planPnrCoverage } from "../js/engine/adaptiveCoaching.js";
import {
  COVERAGE_TUNING, blockMult, coverageCtx, coverageMake, coverageOpen, screenKeep,
} from "../js/engine/defenseCoverage.js";
import { DOUBLE_TEAM, GameSim, calcMakeProb, calcOpenness } from "../js/engine/sim.js";
import { seededStream, hashSeed } from "../js/core/seededRandom.js";
import { matchupPlanHtml } from "../js/ui/matchupPlanView.js";

let seq = 0;
const player = (pos, over = {}) => ({
  id: `p${seq += 1}`, name: `Player ${seq}`, pos, playPos: pos, ovr: 75,
  scoring: 70, three: 65, mid: 65, paint: 65, pass: 65, iq: 70, defense: 68,
  perimDef: 68, interiorDef: 68, steal: 60, block: 50, rebound: 65, speed: 72,
  strength: 68, stamina: 75, handle: 70, catchShoot: 65, offDribble: 65,
  heightCm: { PG: 188, SG: 196, SF: 203, PF: 208, C: 213 }[pos], weightKg: 95,
  shotTend: 60, threeTend: 35, midTend: 25, paintTend: 40, fatigue: 0,
  orders: { usage: "auto", action: "auto", defFocus: "auto" }, stats: { pf: 0, pts: 0 },
  ...over,
});
const five = (over = {}) => ["PG", "SG", "SF", "PF", "C"].map((pos) => player(pos, over[pos] || {}));
const PNR_ORDER = { usage: "score", action: "pnr", defFocus: "auto" };

// Elite handler, nobody to kick to, ordinary screener: blitz him.
const blitzOff = () => five({
  PG: { scoring: 96, three: 92, mid: 90, handle: 92, speed: 90, offDribble: 92, pass: 55, orders: PNR_ORDER },
  SG: { three: 55, catchShoot: 52 }, SF: { three: 58, catchShoot: 55 },
  PF: { paint: 60, three: 50, catchShoot: 48 }, C: { paint: 62, three: 40, catchShoot: 40, speed: 60 },
});
const blitzDef = () => five({ PG: { steal: 85, perimDef: 88 }, C: { steal: 70, perimDef: 75, speed: 78 } });

test("AC7 coverage choice reads the PnR threat: blitz/drop/hedge/switch/none", () => {
  assert.equal(planPnrCoverage(blitzOff(), blitzDef()).coverage, "blitz");

  // Drive-first handler who cannot pull up, elite roll man, rim protector: drop.
  const dropOff = five({
    PG: { scoring: 84, three: 55, mid: 58, handle: 88, speed: 94, paint: 88, offDribble: 60, orders: PNR_ORDER },
    C: { paint: 92, speed: 80, strength: 88, three: 40, catchShoot: 40 },
  });
  const dropDef = five({ C: { interiorDef: 94, block: 92, speed: 55, perimDef: 50 } });
  assert.equal(planPnrCoverage(dropOff, dropDef).coverage, "drop");

  // Elite pull-up handler with a great kick-out shooter (blitz punished) and
  // a big who can show but not stay with him: hedge.
  const hedgeOff = five({
    PG: { scoring: 88, three: 90, mid: 88, handle: 90, speed: 94, offDribble: 90, pass: 84, orders: PNR_ORDER },
    SG: { three: 90, catchShoot: 92 }, C: { paint: 72, three: 58, catchShoot: 56, speed: 70 },
  });
  const hedgeDef = five({ PG: { strength: 60 }, C: { speed: 80, perimDef: 78, interiorDef: 74, block: 62 } });
  assert.equal(planPnrCoverage(hedgeOff, hedgeDef).coverage, "hedge");

  // Switchable defence (mobile big, strong guard) against a two-way threat: switch.
  const switchOff = five({
    PG: { scoring: 82, three: 84, mid: 82, handle: 84, speed: 84, offDribble: 84, pass: 80, orders: PNR_ORDER },
    SG: { three: 88, catchShoot: 90 }, C: { paint: 90, speed: 78, strength: 86, three: 78, catchShoot: 80 },
  });
  const switchDef = five({ PG: { strength: 86, interiorDef: 80 }, C: { speed: 90, perimDef: 88 } });
  assert.equal(planPnrCoverage(switchOff, switchDef).coverage, "switch");

  // A weak PnR threat gets no set coverage: regular defence stands.
  const weakOff = five({
    PG: { scoring: 58, three: 50, mid: 52, handle: 55, speed: 60, offDribble: 50 },
    C: { paint: 55, three: 40, catchShoot: 40 },
  });
  const weak = planPnrCoverage(weakOff, five());
  assert.equal(weak.coverage, null);
  assert.equal(weak.reason, "no-threat");
  assert.ok(Math.max(...Object.values(weak.utilities)) <= PNR_COVERAGE.minUtility);
});

test("AC7 a manual defFocus lock on either PnR defender vetoes the coverage", () => {
  const off = blitzOff();
  const def = blitzDef();
  const planned = planPnrCoverage(off, def);
  assert.equal(planned.coverage, "blitz");
  // Lock every defender: whichever two would play it, the human order wins.
  const locked = planPnrCoverage(off, def, { lockedDefenderIds: new Set(def.map((p) => p.id)) });
  assert.equal(locked.coverage, null);
  assert.equal(locked.reason, "locked-defender");
});

test("AC7 personality willingness is bounded and neutral shifts nothing", () => {
  const off = blitzOff();
  const def = blitzDef();
  const neutral = planPnrCoverage(off, def, { prefs: adaptivePreferences(null) });
  assert.deepEqual(neutral.utilities, planPnrCoverage(off, def).utilities);
  const eager = adaptivePreferences({ defenseAggression: 100, foulCaution: 0, depth: 100, tempoLean: 100 });
  const reluctant = adaptivePreferences({ defenseAggression: 0, foulCaution: 100, depth: 0, tempoLean: 0 });
  const eagerPlan = planPnrCoverage(off, def, { prefs: eager });
  const reluctantPlan = planPnrCoverage(off, def, { prefs: reluctant });
  assert.ok(eagerPlan.utilities.blitz > neutral.utilities.blitz);
  assert.ok(reluctantPlan.utilities.blitz < neutral.utilities.blitz);
  assert.ok(Math.abs(eagerPlan.utilities.blitz - neutral.utilities.blitz) <= PNR_COVERAGE.personalityShift + 1e-9);
  assert.equal(eagerPlan.utilities.switch, neutral.utilities.switch, "only the aggressive coverages shift");
});

test("AC7 hedge is a bounded show-and-recover lever; blitz is identity here (sim prices it)", () => {
  const handlerCtx = coverageCtx({ scheme: "pnr" });
  const kickCtx = coverageCtx({ scheme: "pnr", kickedOut: true });
  assert.equal(screenKeep("hedge", handlerCtx), COVERAGE_TUNING.hedgeScreenKeep);
  assert.ok(COVERAGE_TUNING.hedgeScreenKeep > COVERAGE_TUNING.switchScreenKeep
    && COVERAGE_TUNING.hedgeScreenKeep < 1, "delays the screen, does not cancel it");
  assert.equal(screenKeep("hedge", coverageCtx({ scheme: "pnr", pnr: { realScreen: false } })), 1, "a slip keeps its bonus");
  assert.equal(coverageOpen("hedge", handlerCtx, { zone: "mid" }), -COVERAGE_TUNING.hedgeHandlerOpen);
  assert.equal(coverageOpen("hedge", kickCtx, { zone: "three" }), COVERAGE_TUNING.hedgeKickOpen, "the roll/pop/kick-out window is the price");
  assert.equal(coverageMake("hedge", kickCtx, { zone: "paint" }), COVERAGE_TUNING.hedgeRollPaintMake);
  assert.equal(coverageMake("hedge", handlerCtx, { zone: "paint" }), 0);
  assert.equal(blockMult("hedge", kickCtx, "paint"), COVERAGE_TUNING.hedgeKickBlockMult);
  assert.equal(blockMult("hedge", handlerCtx, "paint"), COVERAGE_TUNING.hedgeHandlerBlockMult);
  assert.equal(coverageOpen("hedge", coverageCtx({ scheme: "iso" }), { zone: "mid" }), 0, "silent against an isolation");
  for (const ctx of [handlerCtx, kickCtx]) {
    assert.equal(screenKeep("blitz", ctx), 1);
    assert.equal(coverageOpen("blitz", ctx, { zone: "mid" }), 0);
    assert.equal(coverageMake("blitz", ctx, { zone: "paint" }), 0);
    assert.equal(blockMult("blitz", ctx, "paint"), 1);
  }
});

function simGame({ adaptiveCoverage = null, adaptiveDefense = null } = {}) {
  const home = blitzOff().concat([player("PG"), player("C")]);
  const away = blitzDef().concat([player("SG"), player("PF")]);
  return new GameSim({
    home: { name: "H", players: home, starterIds: home.slice(0, 5).map((p) => p.id) },
    away: { name: "A", players: away, starterIds: away.slice(0, 5).map((p) => p.id) },
    youSide: "home", injuries: false, speed: 3,
    adaptiveDefense, adaptiveCoverage,
    rng: seededStream(hashSeed("adaptive-coverage-test")),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
}

test("AC7 engine: a blitz pays the exact double-team price, handler and leak", () => {
  const sim = simGame();
  const off = sim.home;
  const def = sim.away;
  const handler = off.onCourt[0];
  const shooter = off.onCourt[1];
  const defender = def.onCourt[0];
  const pnrCtx = { scheme: "pnr", kickedOut: false, pnr: null };
  const kickCtx = { scheme: "pnr", kickedOut: true, organizerId: handler.id, pnr: null };
  const shot = { zone: "mid", pts: 2 };

  const openNone = calcOpenness(handler, defender, off, def, null, pnrCtx, shot);
  const openBlitz = calcOpenness(handler, defender, off, def, { pnrCoverage: "blitz" }, pnrCtx, shot);
  const openDouble = calcOpenness(handler, defender, off, def, { scheme: "double", targetId: handler.id }, pnrCtx, shot);
  assert.ok(Math.abs((openNone - openBlitz) - 0.14) < 1e-9, "handler pays the double-team -0.14 open");
  assert.equal(openBlitz, openDouble, "blitz and double price the handler identically");

  const leakNone = calcOpenness(shooter, defender, off, def, null, kickCtx, { zone: "three", pts: 3 });
  const leakBlitz = calcOpenness(shooter, defender, off, def, { pnrCoverage: "blitz" }, kickCtx, { zone: "three", pts: 3 });
  const leakDouble = calcOpenness(shooter, defender, off, def, { scheme: "double", targetId: handler.id }, kickCtx, { zone: "three", pts: 3 });
  assert.ok(leakBlitz > leakNone, "the man the second defender left leaks open");
  assert.equal(leakBlitz, leakDouble, "the leak is the double-team leak, not a cheaper one");
  assert.ok(leakBlitz - leakNone <= DOUBLE_TEAM.leakOpen * 1.5 + 1e-9);

  const make = (plan, ctx) => {
    Math.random = seededStream(hashSeed("ac7-make"));
    return calcMakeProb(handler, shot, 0.5, off, def, defender, plan, null,
      { scheme: "pnr", kickedOut: !!ctx.kickedOut, cov: coverageCtx(ctx) });
  };
  assert.ok(Math.abs((make(null, pnrCtx) - make({ pnrCoverage: "blitz" }, pnrCtx)) - 0.03) < 1e-9,
    "handler pays the double-team -0.03 make");
  // No PnR context, no blitz: an isolation is untouched.
  assert.equal(
    calcOpenness(handler, defender, off, def, { pnrCoverage: "blitz" }, { scheme: null }, shot),
    calcOpenness(handler, defender, off, def, null, { scheme: null }, shot),
  );
});

test("AC7 control ownership: manual never rewritten, CPU/managed choose, tactic/scheme/lock win", () => {
  const sim = simGame();
  assert.equal(sim.defensePlanFor("home"), sim.defensePlan, "manual defence is the human's own plan");
  assert.equal(sim.defensePlanFor("home").pnrCoverage, undefined, "no coverage is chosen for a manual side");
  assert.equal(sim.defensePlanFor("away").pnrCoverage, "blitz", "the CPU coach blitzes the elite handler");

  // A standing switch tactic is the coach's system: it stands, no chosen coverage.
  sim.away.tactic = { ...sim.away.tactic, id: "switch_all" };
  assert.equal(sim.defensePlanFor("away").pnrCoverage, null);
  sim.away.tactic = { ...sim.away.tactic, id: "balanced" };

  // Manual defFocus locks on the defending five veto the choice.
  for (const p of sim.away.onCourt) { p.ordersManual = true; p.orders = { ...p.orders, defFocus: "onball" }; }
  assert.equal(sim.defensePlanFor("away").pnrCoverage, null);
  for (const p of sim.away.onCourt) { p.ordersManual = false; p.orders = { ...p.orders, defFocus: "auto" }; }

  // Managed defence may choose; a named scheme then wins over the choice.
  sim.autoDefense = true;
  const managed = sim.defensePlanFor("home");
  assert.ok(managed && "pnrCoverage" in managed, "the managed side gets a coverage decision");
  sim.defensePlan = { ...sim.defensePlan, scheme: "double", targetId: sim.away.onCourt[0].id };
  assert.equal(sim.defensePlanFor("home").pnrCoverage, null, "a named scheme stands");

  // The flag never enables defence planning by itself.
  const noPlan = simGame({ adaptiveCoverage: { home: true, away: true }, adaptiveDefense: false });
  assert.equal(noPlan.defensePlanFor("away"), null, "adaptiveDefense off: no per-side plan, no coverage");
  const off = simGame({ adaptiveCoverage: false });
  assert.equal(off.defensePlanFor("away").pnrCoverage, null, "coverage off: plan stands, no chosen coverage");
  const online = simGame({ adaptiveCoverage: { home: false, away: false } });
  assert.equal(online.adaptiveCoverageEnabled("home"), false);
  assert.equal(online.adaptiveCoverageEnabled("away"), false);
});

test("AC7 coverage-off is deterministic and coverage-on is live in a real game", () => {
  const run = (adaptiveCoverage) => {
    const sim = simGame({ adaptiveCoverage });
    sim.autoRotation = true;
    sim.runFast();
    return sim;
  };
  const off = run(false);
  const offAgain = run({ home: false, away: false });
  assert.deepEqual(offAgain.score, off.score, "both off spellings play the same game (no dice consumed)");
  assert.deepEqual(offAgain.tally, off.tally);
  assert.deepEqual(off.tally.away.coveragePoss, {}, "no coverage is counted when off");
  const on = run(null);
  assert.ok((on.tally.away.coveragePoss.blitz || 0) > 0, "the CPU coach's blitz is live and counted");
  assert.ok(JSON.stringify(on.score) !== JSON.stringify(off.score)
    || JSON.stringify(on.tally) !== JSON.stringify(off.tally), "chosen coverage moves the game");
});

test("AC7 pacing: the pregame coverage stands until evidence and cooldown allow a change", () => {
  const sim = simGame();
  const plan = () => sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  assert.equal(plan().pnrCoverage, "blitz", "pregame plan stands at full strength");
  // The threat fades on paper (ratings drop), but the held coverage stands:
  // no evidence yet, cooldown running.
  const handler = sim.home.onCourt[0];
  handler.scoring = 60; handler.three = 55; handler.mid = 55; handler.offDribble = 55;
  assert.equal(plan().pnrCoverage, "blitz", "held through the evidence window");
  assert.equal(sim.tally.away.coverageChanges, 0);
  // Long sample + production + cooldown passed: the coach may move.
  sim.tally.home.poss = 40;
  handler.stats.pts = 20;
  const moved = plan();
  assert.notEqual(moved.pnrCoverage, "blitz");
  assert.equal(sim.tally.away.coverageChanges, 1);
  // Personnel is not thrash: the held threat leaves the floor, replan at once.
  const held = sim.adaptation.away.coverageHeld;
  const bench = sim.home.bench[0];
  const idx = sim.home.onCourt.findIndex((p) => p.id === held.handlerId);
  if (idx >= 0 && bench) {
    sim.home.onCourt[idx] = bench;
    plan();
    assert.notEqual(sim.adaptation.away.coverageHeld.handlerId, held.handlerId);
  }
});

test("AC7 flag and held coverage ride the existing sim save; an older save re-derives", () => {
  const sim = simGame({ adaptiveCoverage: { home: true, away: false } });
  sim.refreshDefensePlan(sim.away, sim.home, { advance: true });
  const saved = sim.exportState();
  assert.deepEqual(saved.adaptiveCoverage, { home: true, away: false });
  const restored = GameSim.fromSave(structuredClone(saved), { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.deepEqual(restored.adaptiveCoverage, { home: true, away: false });
  const legacy = structuredClone(saved);
  delete legacy.adaptiveCoverage;
  delete legacy.adaptation.away.coverageHeld;
  const resumed = GameSim.fromSave(legacy, { onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  assert.equal(resumed.adaptiveCoverage, null, "older save re-derives the flag");
  assert.equal(resumed.adaptiveCoverageEnabled("away"), true, "CPU coach may choose again");
  assert.equal(resumed.adaptiveCoverageEnabled("home"), false, "manual side stays manual");
  assert.equal(resumed.adaptation.away.coverageHeld, null, "held coverage re-derives from the current plan");
});

test("AC7 scout surface shows their chosen coverage bilingually, no Chinese in English", () => {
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
    oppCoverage: { coverage: "hedge", handlerName: "Handler", screenerName: "Screener" },
  };
  const zh = matchupPlanHtml({ ...base, lang: "zh" });
  const en = matchupPlanHtml({ ...base, lang: "en" });
  assert.match(zh, /对方挡拆覆盖/);
  assert.match(zh, /上抢延误/);
  assert.match(en, /Their pick-and-roll coverage<\/b>: hedge \(against the Handler \/ Screener pick-and-roll\)\./);
  assert.doesNotMatch(en, /[\u4e00-\u9fff]/, "no Chinese leaks into the English panel");
});

test("AC7 mode wiring: online protects both humans, fast sims let both coaches choose", () => {
  const online = readFileSync(new URL("../server/online-server.mjs", import.meta.url), "utf8");
  const season = readFileSync(new URL("../js/engine/season.js", import.meta.url), "utf8");
  const halfCourt = readFileSync(new URL("../js/modes/halfCourt3v3.js", import.meta.url), "utf8");
  const hometown = readFileSync(new URL("../js/modes/hometownChallengeGame.js", import.meta.url), "utf8");
  assert.match(online, /adaptiveCoverage: \{ home: false, away: false \}/);
  assert.match(season, /adaptiveCoverage: \{ home: true, away: true \}/);
  assert.match(halfCourt, /adaptiveCoverage: \{ home: true, away: true \}/);
  assert.match(hometown, /adaptiveCoverage: \{ home: true, away: true \}/);
});
