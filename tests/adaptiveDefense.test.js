// Coach Personality 3.0 AC3 (B240): per-side defence plans and bounded
// cross-match primary defenders. The cross-match is honoured in pickDefender
// (not merely weighted), only when it still wins after the displaced matchup
// is reassessed, and manual defence / two-human online are never rewritten.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CROSS_MATCH, planCrossMatch } from "../js/engine/adaptiveCoaching.js";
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
  orders: { usage: "auto", action: "auto", defFocus: "auto" }, stats: { pf: 0 },
  ...over,
});
const STAR = { scoring: 95, shotTend: 85, handle: 95, speed: 94, three: 94, offDribble: 94 };
const WEAK_PERIM = { perimDef: 35, defense: 38, steal: 30, speed: 50 };
const ELITE_PERIM = { perimDef: 96, defense: 95, steal: 88, speed: 90 };
// Star PG + low-threat SF against a weak PG defender and an elite SF defender:
// the textbook cross-match, with the displaced SF falling to the weak PG.
const offenceFive = (over = {}) => ["PG", "SG", "SF", "PF", "C"].map((pos) => player(pos,
  over[pos] || (pos === "PG" ? STAR : pos === "SF" ? { scoring: 58, shotTend: 25, three: 55, handle: 55, speed: 62 } : {})));
const defenceFive = (over = {}) => ["PG", "SG", "SF", "PF", "C"].map((pos) => player(pos,
  over[pos] || (pos === "SF" ? ELITE_PERIM : WEAK_PERIM)));

test("AC3 planner cross-matches the elite wing onto the star guard and reassesses the displaced man", () => {
  const off = offenceFive();
  const def = defenceFive();
  const plan = planCrossMatch(off, def);
  assert.equal(plan.crossMatches.length, 1);
  const [cross] = plan.crossMatches;
  assert.equal(cross.attackerId, off[0].id, "the star PG is the threat");
  assert.equal(cross.defenderId, def[2].id, "the elite SF takes him (non-same-position)");
  assert.equal(cross.nominalDefenderId, def[0].id);
  assert.equal(cross.displacedAttackerId, off[2].id, "the SF he leaves is named");
  assert.equal(cross.displacedDefenderId, def[0].id, "and falls to the nominal PG defender");
  assert.equal(cross.channel, "perimeter", "the justifying channel is real and named");
  assert.ok(cross.edgeAfter < cross.edgeBefore - CROSS_MATCH.minImprovement);
  assert.ok(cross.net >= CROSS_MATCH.minNetGain, "net still wins after displaced cost");
  assert.ok(cross.displacedEdgeAfter <= CROSS_MATCH.maxDisplacedEdgeAfter);
  assert.equal(plan.assignments[off[0].id], def[2].id);
  assert.equal(plan.assignments[off[2].id], def[0].id);
  assert.ok(plan.totalEdgeAfter < plan.totalEdgeBefore, "threat-weighted total edge falls");
  // One-to-one table, everybody covered.
  assert.equal(new Set(Object.values(plan.assignments)).size, 5);
  assert.equal(Object.keys(plan.assignments).length, 5);
});

test("AC3 planner refuses a cross-match that loses more on the displaced matchup", () => {
  // Same defence, but the displaced SF is now a second star: moving the elite
  // defender off him costs more (threat-weighted) than it gains on the PG.
  const off = offenceFive({ SF: STAR });
  const def = defenceFive();
  const plan = planCrossMatch(off, def);
  assert.equal(plan.crossMatches.length, 0, "a losing swap does not happen");
  assert.deepEqual(plan.assignments, plan.baselineAssignments, "the same-position table stands");
});

test("AC3 planner is bounded and thresholded: no threat, no cross-match", () => {
  const low = { scoring: 62, shotTend: 35, handle: 65, speed: 68, three: 62, paint: 62 };
  const off = offenceFive({ PG: low, SG: low, SF: low, PF: low, C: low });
  const def = defenceFive({ PG: {}, SG: {}, PF: {}, C: {} });
  assert.equal(planCrossMatch(off, def).crossMatches.length, 0, "no real threat pulls no cross-match");
  const plan = planCrossMatch(offenceFive(), defenceFive());
  assert.ok(plan.crossMatches.length <= CROSS_MATCH.maxCrossMatches);
});

test("AC3 planner never rewrites locked pairs or moves a locked defender", () => {
  const off = offenceFive();
  const def = defenceFive();
  const lockedPair = planCrossMatch(off, def, { lockedAssignments: { [off[0].id]: def[0].id } });
  assert.equal(lockedPair.assignments[off[0].id], def[0].id, "the human's pair stands");
  assert.ok(!lockedPair.crossMatches.some((c) => c.attackerId === off[0].id || c.defenderId === def[0].id));
  const lockedDefender = planCrossMatch(off, def, { lockedDefenderIds: new Set([def[2].id]) });
  assert.ok(!lockedDefender.crossMatches.some((c) => c.defenderId === def[2].id), "the elite defender is not moved");
  assert.equal(lockedDefender.assignments[off[2].id], def[2].id, "he stays on his man");
});

function simGame({ adaptiveDefense = null, adaptiveCoaching = false } = {}) {
  // Home defends the star-PG offence; away defends an ordinary five.
  const home = defenceFive().concat([player("PG"), player("C")]);
  const away = offenceFive().concat([player("SG"), player("PF")]);
  const coach = { id: "t", name: "T", specialTactics: [], preferred: [], buffs: {} };
  return new GameSim({
    home: { name: "H", players: home, starterIds: home.slice(0, 5).map((p) => p.id), coach },
    away: { name: "A", players: away, starterIds: away.slice(0, 5).map((p) => p.id), coach },
    youSide: "home", injuries: false, speed: 3, adaptiveCoaching, adaptiveDefense,
    rng: seededStream(hashSeed("adaptive-defense-test")), onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
}

test("AC3 control ownership: manual defence untouched, managed defence and CPU coach plan per side", () => {
  const sim = simGame();
  const manual = sim.defensePlanFor("home");
  assert.equal(manual, sim.defensePlan, "your manual defence is your own plan object, unrewritten");
  assert.ok(!manual.crossMatch, "no cross-match is planned over a manual defence");
  const cpu = sim.defensePlanFor("away");
  assert.ok(cpu && Object.keys(cpu.assignments).length === 5, "the CPU side now has its own per-side plan");
  sim.autoDefense = true;
  const managed = sim.defensePlanFor("home");
  assert.equal(managed.crossMatches.length, 1, "managed defence cross-matches the elite wing onto the star");
  assert.equal(managed.crossMatch[sim.away.onCourt[0].id], sim.home.onCourt[2].id);

  const off = simGame({ adaptiveDefense: false });
  off.autoDefense = true;
  assert.ok(!off.defensePlanFor("home").crossMatch, "measurement arm is fully off");
  assert.equal(off.defensePlanFor("away"), null, "CPU side back to no plan when off");

  const online = simGame({ adaptiveDefense: { home: false, away: false } });
  online.autoDefense = true;
  assert.ok(!online.defensePlanFor("home").crossMatch, "two-human online: neither human's defence is rewritten");
  assert.equal(online.defensePlanFor("away"), null);
});

test("AC3 explicit manual assignments and defFocus orders win over the planner", () => {
  const sim = simGame({ adaptiveDefense: { home: true, away: true } });
  const star = sim.away.onCourt[0];
  const weakPg = sim.home.onCourt[0];
  const eliteSf = sim.home.onCourt[2];
  // Saved/manual table names the weak PG on the star: the planner must not steal either man.
  sim.defensePlan = { scheme: null, targetId: null, defenderId: null, assignments: { [star.id]: weakPg.id } };
  let plan = sim.defensePlanFor("home");
  assert.equal(plan.assignments[star.id], weakPg.id, "manual assignment wins");
  assert.ok(!plan.crossMatches.some((c) => c.attackerId === star.id));
  assert.deepEqual(sim.defensePlan.assignments, { [star.id]: weakPg.id }, "defensePlan itself is never written while manual");
  // A manual defFocus order pins the elite defender to his own man.
  sim.defensePlan = { scheme: null, targetId: null, defenderId: null, assignments: {} };
  eliteSf.ordersManual = true;
  eliteSf.orders = { ...eliteSf.orders, defFocus: "onball" };
  plan = sim.defensePlanFor("home");
  assert.ok(!plan.crossMatches.some((c) => c.defenderId === eliteSf.id), "manual defFocus defender is not moved");
  // A named focus defender/target pair is locked too.
  eliteSf.ordersManual = false;
  sim.defensePlan = { scheme: "focus", targetId: star.id, defenderId: weakPg.id, assignments: {} };
  plan = sim.defensePlanFor("home");
  assert.equal(plan.assignments[star.id], weakPg.id, "focus defender pair wins");
  assert.equal(plan.scheme, "focus", "the scheme itself is never touched by the planner");
});

test("AC3 primary defender is honoured deterministically in the defender pick", () => {
  const sim = simGame({ adaptiveDefense: { home: true, away: false } });
  const plan = sim.defensePlanFor("home");
  const star = sim.away.onCourt[0];
  const eliteSf = sim.home.onCourt[2];
  for (let i = 0; i < 50; i += 1) {
    assert.equal(sim._defenderFor(sim.home, star, plan).id, eliteSf.id, "the named primary picks him up every time");
  }
  assert.equal(sim.tally.home.crossTargetPicks, 50);
  assert.equal(sim.tally.home.crossHonoured, 50, "honour rate is recorded, not assumed");
});

test("AC3 plan stays current through substitutions", () => {
  const sim = simGame({ adaptiveDefense: { home: true, away: false } });
  const eliteSf = sim.home.onCourt[2];
  assert.equal(sim.defensePlanFor("home").crossMatches[0].defenderId, eliteSf.id);
  const bench = sim.home.bench[0];
  assert.ok(sim.substitute(eliteSf.id, bench.id, "home"));
  const plan = sim.defensePlanFor("home");
  const onCourtIds = new Set(sim.home.onCourt.map((p) => p.id));
  for (const defenderId of Object.values(plan.assignments)) {
    assert.ok(onCourtIds.has(defenderId), "no assignment points at a man on the bench");
  }
  assert.ok(!plan.crossMatches.some((c) => c.defenderId === eliteSf.id), "the cross-match is replanned without him");
});

test("AC3 runs inside a real GameSim, is tallied, and adaptive-off draws the old game", () => {
  const sim = simGame({ adaptiveDefense: { home: true, away: true }, adaptiveCoaching: { home: true, away: true } });
  sim.runFast();
  assert.ok(sim.tally.home.crossMatchPoss > 0, `home cross-match possessions ${sim.tally.home.crossMatchPoss}`);
  assert.ok(sim.tally.home.crossTargetPicks > 0);
  assert.equal(sim.tally.home.crossHonoured, sim.tally.home.crossTargetPicks, "every planned primary was honoured in-game");
  const off = simGame({ adaptiveDefense: false });
  off.runFast();
  assert.equal(off.tally.home.crossMatchPoss, 0);
  assert.equal(off.tally.away.crossMatchPoss, 0);
  assert.equal(off.defensePlans.home, null);
  assert.equal(off.defensePlans.away, null);
  // Same seed, defence off: the game is reproducible exactly (no extra dice).
  const again = simGame({ adaptiveDefense: false });
  again.runFast();
  assert.deepEqual(again.score, off.score);
});

test("AC3 scout surface shows the planned cross-match bilingually, with the control boundary", () => {
  const plan = {
    id: "contain", ids: [], changesFive: false, native: true, tacticId: "balanced",
    counterEffect: 50, execution: 50, proficiency: 50, viable: true,
    tradeoffs: { gains: [], losses: [], benchedStars: [] },
    rotation: { defenders: [], secondUnitLeaderId: null },
  };
  const base = {
    scout: { name: "Opp", threats: [{ name: "Star", pos: "PG", ovr: 90, kind: "perimeter", level: "high", from: "handle 95" }] },
    strategy: { plans: [plan], recommended: "contain", containViable: true },
    cards: [], selected: "contain", adaptive: [],
    crossMatch: [{
      attackerName: "Star Guard", defenderName: "Elite Wing", nominalDefenderName: "Weak Guard",
      displacedAttackerName: "Quiet Forward", channel: "perimeter",
    }],
  };
  const zh = matchupPlanHtml({ ...base, lang: "zh" });
  const en = matchupPlanHtml({ ...base, lang: "en" });
  assert.match(zh, /错位主防/);
  assert.match(zh, /Elite Wing 主防 Star Guard/);
  assert.match(zh, /手动防守与你指定的对位不改/);
  assert.match(en, /Cross-match/);
  assert.match(en, /Elite Wing takes Star Guard/);
  assert.match(en, /manual defence plus your named matchups are never rewritten/);
});

test("AC3 mode wiring: online protects both humans, fast sims let both coaches plan defence", () => {
  const online = readFileSync(new URL("../server/online-server.mjs", import.meta.url), "utf8");
  const season = readFileSync(new URL("../js/engine/season.js", import.meta.url), "utf8");
  const halfCourt = readFileSync(new URL("../js/modes/halfCourt3v3.js", import.meta.url), "utf8");
  const hometown = readFileSync(new URL("../js/modes/hometownChallengeGame.js", import.meta.url), "utf8");
  assert.match(online, /adaptiveDefense: \{ home: false, away: false \}/);
  assert.match(season, /adaptiveDefense: \{ home: true, away: true \}/);
  assert.match(halfCourt, /adaptiveDefense: \{ home: true, away: true \}/);
  assert.match(hometown, /adaptiveDefense: \{ home: true, away: true \}/);
});
