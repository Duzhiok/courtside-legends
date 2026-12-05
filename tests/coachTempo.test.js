// Coach Personality 2.0, A5 (b): how a coach moves the pace gear with the game. His starting pace is the pace of the system he stands on (tactic.pace, A5 a);
// the gear (push x1.32 / grind x0.7) is for the moment, not the whole game: see docs/implementation/coach-personality-design.md.
import test from "node:test";
import assert from "node:assert/strict";
import { COACHES } from "../js/data/coaches.js";
import { coachStyleFor, provenance, tempoLeanOf } from "../js/data/coachStyle.js";
import { chasePushDeficit, leadSlowMargin } from "../js/engine/coachBehavior.js";
import { OPP, SPACED, coachWith, planSim } from "./helpers/planSim.js";

const coach = (id) => structuredClone(COACHES.find((c) => c.id === id));
const FAST = "video-hc-2018";       // pace_space, pnr_spam, five_out: leans fast (82)
const SLOW = "overseas-hc-2020";    // grind, post_up, twin_towers: leans slow (15)
const plain = () => coachWith("balanced");   // no profile: the engine's old behaviour

test("the lean is read from the coach's own tactics, the same pace table the engine uses, and is labelled inferred", () => {
  assert.equal(tempoLeanOf({ specialTactics: ["pace_space"] }), 99, "the fastest tactic is as fast as a lean gets (1.15 x 330, rounded)");
  assert.equal(tempoLeanOf({ specialTactics: ["grind"] }), 10);
  assert.equal(tempoLeanOf({ specialTactics: ["balanced"] }), 50);
  assert.equal(tempoLeanOf({ specialTactics: [] }), 50);
  assert.equal(tempoLeanOf(null), 50);
  assert.equal(tempoLeanOf({ specialTactics: ["pace_space", "grind"] }), 50 + Math.round(330 * ((1.15 + 0.88) / 2 - 1)), "a mixed coach sits between");
  assert.ok(tempoLeanOf(coach(FAST)) > 75 && tempoLeanOf(coach(SLOW)) < 25);
  assert.ok(tempoLeanOf(coach("thibs-2011-chi")) < 40, "the slowest team of the A0 table is the slow coach");
  assert.ok(tempoLeanOf(coach("dantonio-2018-hou")) > 70);
  assert.equal(provenance("dantonio-2018-hou", "tempoLean"), "inferred");
  assert.equal(coachStyleFor(coach(FAST)).tempoLean, tempoLeanOf(coach(FAST)));
  assert.equal(coachStyleFor({ id: "unknown-coach", specialTactics: ["pace_space"] }), null, "a coach with no profile has no lean, whatever his tactics");
});

test("the dials: a fast coach waits for a bigger lead before he slows, a slow one pushes only when behind by more", () => {
  assert.equal(leadSlowMargin(null), 8);
  assert.equal(leadSlowMargin({ tempoLean: 100 }), 14);
  assert.equal(leadSlowMargin({ tempoLean: 0 }), 8, "a slow coach slows at the engine's old margin (the branch itself needs 8)");
  assert.equal(chasePushDeficit(null), 1);
  assert.equal(chasePushDeficit({ tempoLean: 100 }), 1);
  assert.equal(chasePushDeficit({ tempoLean: 0 }), 4);
});

function lateGame(coachObj, { mine, theirs, quarter = 4, clock = 100 }) {
  const sim = planSim(coachObj, SPACED, OPP);
  sim.quarter = quarter;
  sim.clock = clock;
  sim.score = { home: mine, away: theirs };
  return sim;
}

test("a fast coach slows only with a big lead; a slow coach does not push for a one-possession deficit; a neutral coach is exactly the old rule", () => {
  // Leading by 10 late: the old rule grinds at 8; a fast coach (margin 12) plays on.
  const neutral = lateGame(plain(), { mine: 70, theirs: 60, clock: 200 });
  neutral.managedOffensePlan({ light: false });
  assert.equal(neutral.you().gameplan.tempo, "grind");
  const fast = lateGame(coach(FAST), { mine: 70, theirs: 60, clock: 200 });
  fast.managedOffensePlan({ light: false });
  assert.notEqual(fast.you().gameplan?.tempo, "grind", "a fast coach does not slow at +10");
  const fastBig = lateGame(coach(FAST), { mine: 76, theirs: 60, clock: 200 });
  fastBig.managedOffensePlan({ light: false });
  assert.equal(fastBig.you().gameplan.tempo, "grind", "but he does at +16");
  // Behind by 2 with the clock running down: a neutral coach pushes, a slow one (needs 3) waits.
  const chaseN = lateGame(plain(), { mine: 58, theirs: 60 });
  chaseN.managedOffensePlan({ light: false });
  assert.equal(chaseN.you().gameplan.tempo, "push");
  const chaseSlow = lateGame(coach(SLOW), { mine: 58, theirs: 60 });
  chaseSlow.managedOffensePlan({ light: false });
  assert.notEqual(chaseSlow.you().gameplan?.tempo, "push", "a slow coach does not push at -2");
  const chaseSlow3 = lateGame(coach(SLOW), { mine: 57, theirs: 60 });
  chaseSlow3.managedOffensePlan({ light: false });
  assert.equal(chaseSlow3.you().gameplan.tempo, "push", "but he does at -3");
});

test("a coach with a personality returns to his own pace when the moment passes; a tempo the human chose is never taken back", () => {
  const sim = lateGame(coach(SLOW), { mine: 55, theirs: 60 });   // chasing by 5, a slow coach: pushes
  sim.managedOffensePlan({ light: false });
  assert.equal(sim.you().gameplan.tempo, "push");
  sim.quarter = 2; sim.clock = 500; sim.score = { home: 40, away: 40 };   // level in the second quarter: nothing asks for push any more
  sim.managedOffensePlan({ light: false });
  assert.equal(sim.you().gameplan.tempo, undefined, "the push is taken back: his pace is the system's pace again");
  // The human set push by hand: the autopilot's return does not touch it.
  const manual = planSim(coach(SLOW), SPACED, OPP);
  manual.setTempo("push");
  manual.quarter = 2; manual.clock = 500; manual.score = { home: 40, away: 40 };
  manual.managedOffensePlan({ light: false });
  assert.equal(manual.you().gameplan.tempo, "push");
  // The autopilot pushed, then the human took the wheel and chose grind: the return does not erase his choice.
  const taken = lateGame(coach(SLOW), { mine: 55, theirs: 60 });
  taken.managedOffensePlan({ light: false });
  assert.equal(taken.you().gameplan.tempo, "push");
  taken.setTempo("grind");
  taken.quarter = 2; taken.clock = 500; taken.score = { home: 40, away: 40 };
  taken.managedOffensePlan({ light: false });
  assert.equal(taken.you().gameplan.tempo, "grind", "his grind stands");
  // A coach without a profile keeps the engine's old sticky tempo.
  const old = lateGame(plain(), { mine: 58, theirs: 60 });
  old.managedOffensePlan({ light: false });
  old.quarter = 2; old.clock = 500; old.score = { home: 40, away: 40 };
  old.managedOffensePlan({ light: false });
  assert.equal(old.you().gameplan.tempo, "push", "sticky, as it always was");
});
