// Coach Personality 3.0 AC4 (B240): the CPU coach picks his standing system
// against the opposing five and the score, reusing chooseTactic and the
// managed assistant's offence plan per side. A manual side is never
// rewritten, two-human online keeps both systems human-called, B34 tactic
// protection holds for the CPU coach too, and adaptive-off draws no dice.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GameSim } from "../js/engine/sim.js";
import { AUTOPILOT_SWAPPABLE_GROUPS, neutralTacticChoice } from "../js/engine/tacticChoice.js";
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
const five = (over = {}) => ["PG", "SG", "SF", "PF", "C"].map((pos) => player(pos, over));
const team = (name, players, specialTactics) => ({
  name, players, starterIds: players.slice(0, 5).map((p) => p.id),
  coach: { id: name, name, specialTactics, preferred: [], buffs: {} },
});

function simGame({ adaptiveTactics = null, awayTactics = ["balanced", "smallball"], awayOver = { three: 80 } } = {}) {
  const home = five().concat([player("PG"), player("C")]);
  const away = five(awayOver).concat([player("SG"), player("PF")]);
  return new GameSim({
    home: team("H", home, ["balanced", "motion"]),
    away: team("A", away, awayTactics),
    youSide: "home", injuries: false, speed: 3,
    adaptiveCoaching: false, adaptiveDefense: false, adaptiveTactics,
    rng: seededStream(hashSeed("adaptive-tactics-test")),
    onEvent: () => {}, onTick: () => {}, onEnd: () => {},
  });
}

test("AC4 control ownership mirrors AC2/AC3 with the offence switch", () => {
  const sim = simGame();
  assert.equal(sim.adaptiveTacticsEnabled("away"), true, "CPU coach may pick his system");
  assert.equal(sim.adaptiveTacticsEnabled("home"), false, "manual offence is never rewritten");
  sim.autoOffense = true;
  assert.equal(sim.adaptiveTacticsEnabled("home"), true, "managed offence may be coached");

  const off = simGame({ adaptiveTactics: false });
  off.autoOffense = true;
  assert.equal(off.adaptiveTacticsEnabled("home"), false, "measurement arm is fully off");
  assert.equal(off.adaptiveTacticsEnabled("away"), false);

  const online = simGame({ adaptiveTactics: { home: false, away: false } });
  online.autoOffense = true;
  assert.equal(online.adaptiveTacticsEnabled("home"), false, "two-human online: neither human's system is switched");
  assert.equal(online.adaptiveTacticsEnabled("away"), false);
});

test("AC4 CPU coach plans against the opposing five at the first dead ball; manual side untouched", () => {
  const sim = simGame();
  sim.setTactic("motion", "home"); // the human's call, a swappable group
  assert.equal(sim.away.tactic.id, "balanced", "away opens in his signature");
  sim.maybeAdaptiveTactics();
  assert.equal(sim.away.tactic.id, "smallball", "three-plus shooters: he spaces against our five");
  assert.equal(sim.tally.away.planTacticChanges, 1, "the change is tallied, not assumed");
  assert.equal(sim.home.tactic.id, "motion", "manual side never rewritten");
  assert.equal(sim.tally.home.planTacticChanges, 0);
  // Breaks re-plan the CPU side only.
  sim.setTactic("balanced", "away");
  sim.adaptiveTacticsBreak();
  assert.equal(sim.away.tactic.id, "smallball");
  assert.equal(sim.home.tactic.id, "motion");
});

test("AC4 B34 protection: a defence/stance signature is never swapped away", () => {
  assert.ok(!AUTOPILOT_SWAPPABLE_GROUPS.has("defense"));
  const sim = simGame({ awayTactics: ["zone_drop", "smallball"] });
  assert.equal(sim.away.tactic.id, "zone_drop");
  sim.maybeAdaptiveTactics();
  sim.adaptiveTacticsBreak();
  assert.equal(sim.away.tactic.id, "zone_drop", "his defensive signature stands");
  assert.equal(sim.tally.away.planTacticChanges, 0);
});

test("AC4 score situation: a CPU coach chasing late goes to a chase system and focus", () => {
  const sim = simGame({ awayTactics: ["balanced", "pace_space", "five_out", "corner"] });
  sim.quarter = 4;
  sim.clock = 100;
  sim.score = { home: 100, away: 92 }; // away down 8 late: clutch chase
  sim.adaptiveTacticsBreak("away");
  assert.notEqual(sim.away.tactic.id, "balanced", "he does not sit in balanced down 8 late");
  assert.equal(sim.away.gameplan?.focusPlay?.id, "hunt_mismatch", "the chase focus rides his gameplan — pace focus plays stay the managed assistant's tempo lever, so pace_three becomes hunt_mismatch for a CPU coach");
  assert.equal(sim.focusPlay, null, "your focus play is not his");
});

test("AC4 fast-sim symmetry: explicit both-true gives your side no extra tempo/dial levers", () => {
  const sim = simGame({ adaptiveTactics: { home: true, away: true } });
  sim.quarter = 4;
  sim.clock = 100;
  sim.score = { home: 110, away: 92 }; // designated side protecting a big lead late
  const buffsBefore = JSON.stringify(sim.home.coach.buffs || {});
  sim.adaptiveTacticsBreak();
  assert.equal(sim.home.gameplan?.tempo, undefined, "tempo is the managed assistant's lever, not AC4's");
  assert.notEqual(sim.focusPlay?.id, "slow_pace", "slow_pace is tempo by another name: a fast-sim coach does not pick it either");
  assert.equal(JSON.stringify(sim.home.coach.buffs || {}), buffsBefore, "philosophy dials untouched without autoOffense");
  // With the assistant on, those levers are his again (pre-AC4 behaviour).
  sim.autoOffense = true;
  sim.managedOffensePlan({ light: false });
  assert.equal(sim.home.gameplan?.tempo, "grind");
});

test("AC4 cadence is bounded and adaptive-off draws the old game", () => {
  const sim = simGame({ adaptiveTactics: { home: true, away: true } });
  sim.runFast();
  const changes = sim.tally.home.planTacticChanges + sim.tally.away.planTacticChanges;
  assert.ok(changes > 0, "coach-run sides do re-plan");
  assert.ok(changes <= 40, `tactics do not thrash (${changes} changes in a game)`);

  const off = simGame({ adaptiveTactics: false });
  off.runFast();
  assert.equal(off.tally.home.planTacticChanges, 0);
  assert.equal(off.tally.away.planTacticChanges, 0);
  assert.equal(off.away.tactic.id, "balanced", "off arm keeps the signature all game");
  const again = simGame({ adaptiveTactics: false });
  again.runFast();
  assert.deepEqual(again.score, off.score, "same seed, off: exactly reproducible (no extra dice)");
});

test("AC4 save round-trip keeps the flag and planned state; old saves do not re-plan mid-game", () => {
  const sim = simGame({ adaptiveTactics: { home: false, away: true } });
  sim.maybeAdaptiveTactics();
  const restored = GameSim.fromSave(JSON.parse(JSON.stringify(sim.exportState())), {});
  assert.deepEqual(restored.adaptiveTactics, { home: false, away: true });
  assert.equal(restored._tacticsPlanned.away, true);

  const old = JSON.parse(JSON.stringify(sim.exportState()));
  delete old.adaptiveTactics;
  delete old.tacticsPlanned;
  const legacy = GameSim.fromSave(old, {});
  assert.equal(legacy.adaptiveTactics, null, "older save re-derives");
  assert.deepEqual(legacy._tacticsPlanned, { home: true, away: true }, "resuming an old game does not rewrite a system");
});

test("AC4 neutral choice is shared: scout panel opening system equals the engine pick", () => {
  const sim = simGame();
  const want = neutralTacticChoice({
    pool: new Set(["balanced", "smallball"]),
    coach: sim.away.coach, five: sim.away.onCourt, oppFive: sim.home.onCourt,
    current: "balanced", fitOf: () => 50,
  });
  assert.equal(want, "smallball");
});

test("AC4 scout surface shows their opening system bilingually, with the control boundary", () => {
  const plan = {
    id: "contain", ids: [], changesFive: false, native: true, tacticId: "balanced",
    counterEffect: 50, execution: 50, proficiency: 50, viable: true,
    tradeoffs: { gains: [], losses: [], benchedStars: [] },
    rotation: { defenders: [], secondUnitLeaderId: null },
  };
  const base = {
    scout: { name: "Opp", threats: [{ name: "Star", pos: "PG", ovr: 90, kind: "perimeter", level: "high", from: "handle 95" }] },
    strategy: { plans: [plan], recommended: "contain", containViable: true },
    cards: [], selected: "contain", adaptive: [], crossMatch: [],
    oppOpening: { tacticId: "smallball", signatureId: "balanced" },
  };
  const zh = matchupPlanHtml({ ...base, lang: "zh" });
  const en = matchupPlanHtml({ ...base, lang: "en" });
  assert.match(zh, /对方开场体系/);
  assert.match(zh, /你手动指挥的体系不被改写/);
  assert.match(en, /Their opening system/);
  assert.match(en, /a system you call yourself is never rewritten/);
});

test("AC4 mode wiring: online protects both humans, fast sims let both coaches pick systems", () => {
  const online = readFileSync(new URL("../server/online-server.mjs", import.meta.url), "utf8");
  const season = readFileSync(new URL("../js/engine/season.js", import.meta.url), "utf8");
  const three = readFileSync(new URL("../js/modes/halfCourt3v3.js", import.meta.url), "utf8");
  const hometown = readFileSync(new URL("../js/modes/hometownChallengeGame.js", import.meta.url), "utf8");
  assert.match(online, /adaptiveTactics: \{ home: false, away: false \}/);
  assert.match(season, /adaptiveTactics: \{ home: true, away: true \}/);
  assert.match(three, /adaptiveTactics: \{ home: true, away: true \}/);
  assert.match(hometown, /adaptiveTactics: \{ home: true, away: true \}/);
});
