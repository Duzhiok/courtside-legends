// Coach Personality 3.0 AC1/AC2 (B240): matchup channels stay separate, usage
// redistribution is bounded and ability-gated, and manual offence is never
// re-weighted. AC3 is intentionally absent: GameSim has no per-side defence
// plan and pickDefender is a weighted draw, so there is no honest cross-match
// assignment to test yet (see docs/implementation/adaptive-coaching-design.md).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ADAPTIVE_USAGE, analyzeLineupMatchups, analyzeMatchup, usageAbilityGate } from "../js/engine/adaptiveCoaching.js";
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
  orders: { usage: "auto", action: "auto" }, stats: { pf: 0 },
  ...over,
});
const five = (over = {}) => ["PG", "SG", "SF", "PF", "C"].map((pos) => player(pos, over[pos] || {}));

test("AC1 keeps attack channels separate: a perimeter creator and a post scorer read differently", () => {
  const guard = player("PG", { handle: 94, speed: 92, three: 90, offDribble: 92, paint: 55, paintTend: 20, threeTend: 55 });
  const slowGuard = player("PG", { perimDef: 45, defense: 48, steal: 40, speed: 55, interiorDef: 80, block: 80, strength: 88 });
  const g = analyzeMatchup(guard, slowGuard);
  assert.ok(g.channels.perimeter > 0.45, `perimeter ${g.channels.perimeter}`);
  assert.ok(g.channels.speed > 0.8);
  assert.ok(g.channels.perimeter > g.channels.interior + 0.4, "not one generic offence score");

  const center = player("C", { paint: 94, strength: 95, heightCm: 218, paintTend: 80, threeTend: 5, handle: 45, speed: 55 });
  const weakCenter = player("C", { interiorDef: 45, defense: 48, block: 35, strength: 55, heightCm: 203, perimDef: 85, speed: 85 });
  const c = analyzeMatchup(center, weakCenter);
  assert.ok(c.channels.interior > 0.45, `interior ${c.channels.interior}`);
  assert.ok(c.channels.rim > 0.3 && c.channels.height > 0.5 && c.channels.strength > 0.8);
  assert.ok(c.channels.interior > c.channels.perimeter + 0.4);
});

test("AC1 reads defender quality, fatigue and foul risk from real live fields", () => {
  const scorer = player("SG", { scoring: 88, shotTend: 75, handle: 86, speed: 84, three: 86 });
  const elite = analyzeMatchup(scorer, player("SG", { perimDef: 96, defense: 95, steal: 88, speed: 88 }));
  const tired = analyzeMatchup(scorer, player("SG", { perimDef: 96, defense: 95, steal: 88, speed: 88, fatigue: 90, stats: { pf: 5 } }));
  assert.ok(elite.channels.defenderQuality < -0.6 && elite.edge < 0, "an elite defender is a real negative");
  assert.ok(tired.channels.fatigue > 0.9 && tired.channels.foulRisk > 0.8);
  assert.ok(tired.edge > elite.edge, "attack the tired, foul-troubled defender more");
});

test("AC2 multipliers are bounded and normalised: redistribution, not team inflation", () => {
  const offence = five({ PG: { scoring: 95, shotTend: 85, handle: 95, speed: 94, three: 94 } });
  const defence = five({ PG: { perimDef: 35, defense: 35, steal: 30, speed: 45 } });
  const { rows, multipliers } = analyzeLineupMatchups(offence, defence);
  for (const row of rows) {
    assert.ok(row.usageMultiplier >= ADAPTIVE_USAGE.minMultiplier && row.usageMultiplier <= ADAPTIVE_USAGE.maxMultiplier);
  }
  const geo = Math.exp(rows.reduce((s, r) => s + Math.log(r.usageMultiplier), 0) / rows.length);
  assert.ok(Math.abs(geo - 1) < 0.06, `geometric mean ${geo} stays near 1`);
  assert.ok(multipliers[offence[0].id] > 1.08, "the favourable matchup gains real weight");
});

test("AC2 low-scorer guard: matchup alone cannot make a hustle piece the primary scorer", () => {
  const rodmanLike = player("PF", { scoring: 52, shotTend: 18, paint: 80, strength: 95, rebound: 99, orders: { usage: "hustle", action: "crash" } });
  const weak = player("PF", { interiorDef: 35, defense: 35, block: 20, strength: 45, heightCm: 198 });
  assert.equal(usageAbilityGate(rodmanLike), 0);
  const offence = [player("PG"), player("SG"), player("SF"), rodmanLike, player("C")];
  const defence = [player("PG"), player("SG"), player("SF"), weak, player("C")];
  const { multipliers } = analyzeLineupMatchups(offence, defence);
  assert.ok(multipliers[rodmanLike.id] <= 1.001, `hustle man not boosted (${multipliers[rodmanLike.id]})`);
  const lowVolume = player("SG", { scoring: 58, shotTend: 20, three: 95, catchShoot: 95 });
  assert.ok(usageAbilityGate(lowVolume) < 0.2, "a low-volume shooter keeps a small gate");
});

function simGame(adaptiveCoaching) {
  const home = five({ PG: { scoring: 92, shotTend: 80, handle: 92, speed: 90, three: 90 } })
    .concat([player("PG"), player("C")]);
  const away = five({ PG: { perimDef: 38, defense: 40, steal: 35, speed: 50 } })
    .concat([player("SG"), player("PF")]);
  const coach = { id: "t", name: "T", specialTactics: [], preferred: [], buffs: {} };
  return new GameSim({
    home: { name: "H", players: home, starterIds: home.slice(0, 5).map((p) => p.id), coach },
    away: { name: "A", players: away, starterIds: away.slice(0, 5).map((p) => p.id), coach },
    youSide: "home", injuries: false, speed: 3, adaptiveCoaching,
    rng: seededStream(hashSeed("adaptive-test")), onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
}

test("AC2 control ownership: manual offence untouched, managed offence and CPU coach apply", () => {
  const sim = simGame(null);
  assert.equal(sim.adaptivePlanFor("home"), null, "your manual offence gets no plan");
  assert.ok(sim.adaptivePlanFor("away"), "the CPU coach coaches his own side");
  sim.autoOffense = true;
  const managed = sim.adaptivePlanFor("home");
  assert.ok(managed && managed.rows.length === 5, "managed offence gets the plan");
  assert.ok(managed.multipliers[sim.home.onCourt[0].id] > 1.03, "star guard vs weak defender gains weight");

  const off = simGame(false);
  off.autoOffense = true;
  assert.equal(off.adaptivePlanFor("home"), null);
  assert.equal(off.adaptivePlanFor("away"), null, "measurement arm is fully off");

  const online = simGame({ home: false, away: false });
  online.autoOffense = true;
  assert.equal(online.adaptivePlanFor("home"), null);
  assert.equal(online.adaptivePlanFor("away"), null, "two-human online: neither human is re-weighted");
});

test("AC2 protects manual orders, the named focus and the Reborn hero at multiplier 1", () => {
  const sim = simGame({ home: true, away: true });
  const [a, b, c] = sim.home.onCourt;
  a.ordersManual = true;
  b.rebornClone = true;
  sim.setOffenseFocus(c.id);
  const plan = sim.adaptivePlanFor("home");
  assert.equal(plan.multipliers[a.id], 1);
  assert.equal(plan.multipliers[b.id], 1);
  assert.equal(plan.multipliers[c.id], 1);
});

test("AC2 runs inside a real GameSim and is tallied as recorded possessions", () => {
  const sim = simGame({ home: true, away: true });
  sim.runFast();
  assert.ok(sim.tally.home.adaptivePoss > 50, `home adaptive possessions ${sim.tally.home.adaptivePoss}`);
  assert.ok(sim.tally.away.adaptivePoss > 50, `away adaptive possessions ${sim.tally.away.adaptivePoss}`);
  const off = simGame(false);
  off.runFast();
  assert.equal(off.tally.home.adaptivePoss, 0);
  assert.equal(off.tally.away.adaptivePoss, 0);
});

test("scout panel shows the real computed shift bilingually, with the control boundary", () => {
  const offence = five({ PG: { name: "Alpha Guard", scoring: 95, shotTend: 85, handle: 95, speed: 94, three: 94 } });
  const defence = five({ PG: { name: "Slow Guard", perimDef: 35, defense: 35, steal: 30, speed: 45 } });
  const adaptive = analyzeLineupMatchups(offence, defence).rows.map((row) => ({
    ...row,
    attackerName: offence.find((p) => p.id === row.attackerId).name,
    defenderName: defence.find((p) => p.id === row.defenderId).name,
  }));
  const plan = {
    id: "contain", ids: offence.map((p) => p.id), changesFive: false, native: true, tacticId: "balanced",
    counterEffect: 50, execution: 50, proficiency: 50, viable: true,
    tradeoffs: { gains: [], losses: [], benchedStars: [] },
    rotation: { defenders: [], secondUnitLeaderId: null },
  };
  const base = {
    scout: { name: "Opp", threats: [{ name: "Star", pos: "C", ovr: 90, kind: "interior", level: "high", from: "paint 90" }] },
    strategy: { plans: [plan], recommended: "contain", containViable: true },
    cards: offence, selected: "contain", adaptive,
  };
  const zh = matchupPlanHtml({ ...base, lang: "zh" });
  const en = matchupPlanHtml({ ...base, lang: "en" });
  assert.match(zh, /自适应球权/);
  assert.match(zh, /Alpha Guard 对 Slow Guard/);
  assert.match(zh, /手动进攻不改/);
  assert.match(en, /Adaptive usage/);
  assert.match(en, /manual offence is untouched/);
});

test("mode wiring: online protects both humans, season fast sim lets both coaches adapt", () => {
  const online = readFileSync(new URL("../server/online-server.mjs", import.meta.url), "utf8");
  const season = readFileSync(new URL("../js/engine/season.js", import.meta.url), "utf8");
  assert.match(online, /adaptiveCoaching: \{ home: false, away: false \}/);
  assert.match(season, /adaptiveCoaching: \{ home: true, away: true \}/);
});
