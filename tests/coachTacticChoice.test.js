// Coach Personality 2.0, A5 (a): the autopilot picks a standing system with the coach's own taste, the lineup, the opponent and the situation in the room.
import test from "node:test";
import assert from "node:assert/strict";
import { BIGS, OPP, SPACED, coachWith, planSim } from "./helpers/planSim.js";
import { FIRST_OWN_BONUS, OWN_BONUS, canRun, chooseTactic, matchupPush } from "../js/engine/tacticChoice.js";

const P = (o) => ({ pos: "SF", playPos: "SF", three: 50, speed: 50, stamina: 50, paint: 50, block: 40, perimDef: 50, pass: 50, rebound: 50, defense: 50, strength: 50, ...o });
const shooter = (o) => P({ pos: "SG", playPos: "SG", three: 80, ...o });
const passer = () => P({ pos: "PG", playPos: "PG", pass: 85 });
const center = (o) => P({ pos: "C", playPos: "C", rebound: 85, paint: 82, block: 75, strength: 85, three: 30, ...o });
const wing = (o) => P(o);
const flat = () => 0;   // a fit that never decides

test("each system with a gate asks for the player it needs", () => {
  const spaced = [shooter(), shooter(), shooter(), passer(), wing()];
  const bigs = [center(), center(), wing(), wing(), P({ pos: "PG", playPos: "PG" })];
  assert.equal(canRun("corner", spaced), true);
  assert.equal(canRun("corner", bigs), false, "no shooters, no corner threes");
  assert.equal(canRun("corner", [shooter(), wing(), wing(), wing(), passer()]), false, "one shooter is not a corner");
  assert.equal(canRun("five_out", spaced), true);
  assert.equal(canRun("five_out", bigs), false);
  assert.equal(canRun("pace_space", spaced), true);
  assert.equal(canRun("pace_space", bigs), false);
  assert.equal(canRun("smallball", spaced), true);
  assert.equal(canRun("smallball", bigs), false);
  assert.equal(canRun("smallball", [shooter(), shooter(), center(), center(), wing()]), false, "two true centers are not small-ball");
  assert.equal(canRun("twin_towers", bigs), true);
  assert.equal(canRun("twin_towers", spaced), false);
  assert.equal(canRun("twin_towers", [center(), wing(), wing(), wing(), wing()]), false, "one big is not two towers");
  assert.equal(canRun("post_up", bigs), true);
  assert.equal(canRun("post_up", spaced), false);
  assert.equal(canRun("paint_attack", bigs), true);
  assert.equal(canRun("paint_attack", spaced), false);
  const fast = [P({ speed: 80, stamina: 75 }), P({ speed: 78, stamina: 70 }), P({ speed: 70, stamina: 70 }), P({ speed: 66, stamina: 65 }), P({ speed: 62, stamina: 60 })];
  assert.equal(canRun("transition", fast), true);
  assert.equal(canRun("transition", bigs), false, "slow, tired legs cannot run all game");
  assert.equal(canRun("motion", []), true, "a system with no gate is always runnable");
});

test("a coach's own system wins among reasonable ones, and a system the lineup cannot run never does", () => {
  const spaced = [shooter(), shooter(), shooter(), passer(), wing()];
  const bigs = [center(), center(), wing(), wing(), P({ pos: "PG", playPos: "PG" })];
  const ctx = (five, own, pool = new Set(own)) => ({ pool, coach: { specialTactics: own }, five, fitOf: flat });
  // The neutral list names motion first; a coach who owns corner takes it when the five can run it.
  assert.equal(chooseTactic(["motion", "pnr_spam", "balanced", "horns", "corner"], ctx(spaced, ["corner"])), "corner");
  // Not the Shaq-Duncan-Rodman problem: the same coach with a team of bigs does not force the spacing system on them.
  assert.equal(chooseTactic(["motion", "pnr_spam", "balanced", "horns", "corner"], ctx(bigs, ["corner"])), "balanced");
  assert.equal(chooseTactic(["pace_space", "balanced"], ctx(bigs, ["pace_space", "five_out"])), "balanced", "a spacing coach with no shooters plays balanced");
  // His own system is considered even when the situation did not list it.
  assert.equal(chooseTactic(["motion", "pnr_spam", "balanced"], ctx(bigs, ["twin_towers"])), "twin_towers");
  // A tactic outside his pool is never chosen, however well it ranks.
  assert.equal(chooseTactic(["post_up", "balanced"], { ...ctx(bigs, []), pool: new Set() }), "balanced");
  // No coach, no own systems: the old answer.
  assert.equal(chooseTactic(["motion", "balanced"], { pool: new Set(), coach: null, five: bigs, fitOf: flat }), "balanced");
});

test("the situation still leads: between two of his own, the one the moment asks for first wins; fit and the opponent move it only a little", () => {
  const five = [shooter(), shooter(), shooter(), passer(), wing()];
  const pool = new Set(["pace_space", "five_out", "motion"]);
  const own = ["motion", "pace_space"];
  const base = { pool, coach: { specialTactics: own }, five, fitOf: flat };
  assert.equal(chooseTactic(["pace_space", "five_out", "motion", "balanced"], base), "pace_space", "chasing the game asks for pace first");
  assert.equal(chooseTactic(["motion", "pace_space", "balanced"], base), "motion", "a calm moment asks for motion first");
  // Fit: the engine's own lineupFit, one yardstick. A big positive gap lifts a lower-ranked system over the top one, within its cap.
  const fit = (id) => ({ pace_space: 30, motion: 0, balanced: 0 }[id] || 0);
  assert.equal(chooseTactic(["motion", "pace_space", "balanced"], { ...base, fitOf: fit }), "pace_space");
  const slightFit = (id) => ({ pace_space: 4 }[id] || 0);
  assert.equal(chooseTactic(["motion", "pace_space", "balanced"], { ...base, fitOf: slightFit }), "motion", "a small fit gap does not overturn the situation");
});

test("the opponent's weak spot pushes a system and a strength pulls it; the standing system is sticky", () => {
  const softRim = Array.from({ length: 5 }, () => P({ block: 30, pos: "SF" }));
  const wall = [P({ block: 90, pos: "C", playPos: "C" }), ...Array.from({ length: 4 }, () => P({ block: 40 }))];
  assert.ok(matchupPush("paint_attack", softRim) > 0 && matchupPush("paint_attack", wall) < 0);
  const loose = Array.from({ length: 5 }, () => P({ perimDef: 40 }));
  assert.ok(matchupPush("corner", loose) > 0);
  const slow = Array.from({ length: 5 }, () => P({ speed: 40 }));
  assert.ok(matchupPush("transition", slow) > 0);
  assert.ok(matchupPush("twin_towers", softRim) > 0 && matchupPush("twin_towers", [center(), center(), wing(), wing(), wing()]) < 0);
  assert.equal(matchupPush("motion", wall), 0, "a system with no read has no push");
  assert.equal(matchupPush("corner", null), 0);
  assert.ok(Math.abs(matchupPush("paint_attack", wall)) <= 0.15, "bounded");
  // Stickiness: with two near-equal systems the standing one stays.
  const five = [shooter(), shooter(), shooter(), passer(), wing()];
  const pool = new Set(["motion", "corner"]);
  const near = { pool, coach: { specialTactics: ["corner", "motion"] }, five, fitOf: flat };
  assert.equal(chooseTactic(["motion", "corner", "balanced"], { ...near, current: "motion" }), "motion");
  assert.equal(chooseTactic(["corner", "motion", "balanced"], { ...near, current: "corner" }), "corner");
});

test("in the choice itself: the opponent can tip two close systems, and the standing system is kept when they are tied", () => {
  const fast = [shooter({ speed: 82, stamina: 75 }), shooter({ speed: 80, stamina: 75 }), shooter({ speed: 78, stamina: 70 }), P({ pos: "PG", playPos: "PG", pass: 85, speed: 80, stamina: 75 }), P({ speed: 80, stamina: 75 })];
  const base = { pool: new Set(["corner", "transition"]), coach: { specialTactics: ["corner", "transition"] }, five: fast, fitOf: flat };
  assert.equal(chooseTactic(["corner", "transition", "balanced"], base), "corner", "no read on the opponent: the situation's order stands");
  const tightAndSlow = [P({ perimDef: 85, speed: 30 }), P({ perimDef: 85, speed: 30 }), P({ perimDef: 85, speed: 30 }), P({ perimDef: 85, speed: 30 }), P({ perimDef: 85, speed: 30 })];
  assert.equal(chooseTactic(["corner", "transition", "balanced"], { ...base, oppFive: tightAndSlow }), "transition", "a tight perimeter takes the corner threes away and a slow team cannot get back");
  // Two systems that tie: the one already standing stays.
  const tie = { pool: new Set(["corner", "motion"]), coach: { specialTactics: ["motion", "corner"] }, five: fast, fitOf: flat };
  assert.equal(chooseTactic(["corner", "motion", "balanced"], tie), "corner", "a tie goes to the head of the list");
  assert.equal(chooseTactic(["corner", "motion", "balanced"], { ...tie, current: "motion" }), "motion", "but the standing system is kept");
});

test("the weights keep the order of things: owning a tactic is worth more than one place in the list, less than two systems' worth of fit", () => {
  assert.ok(OWN_BONUS > 0.06 && FIRST_OWN_BONUS < OWN_BONUS);
});

test("managed offence now plays the dead systems when the lineup can run them, and falls back when it cannot", () => {
  // Two real centers on the floor: the twin-towers coach plays twin towers.
  const towers = planSim(coachWith("twin_towers"), [["duncati01", 2003], ["goberru01", 2019], ["paulch01", 2015], ["bryanko01", 2009], ["jamesle01", 2013]], OPP);
  towers.managedOffensePlan({ light: false });
  assert.equal(towers.you().tactic.id, "twin_towers");
  // One center: he does not.
  const one = planSim(coachWith("twin_towers"), [["duncati01", 2003], ["curryst01", 2016], ["thompkl01", 2016], ["bryanko01", 2009], ["paulch01", 2015]], OPP);
  one.managedOffensePlan({ light: false });
  assert.notEqual(one.you().tactic.id, "twin_towers");
  // A corner coach with shooters and a passer plays corner; handed Shaq, Duncan and Rodman he does not force it on them.
  const corner = planSim(coachWith("corner"), SPACED, OPP);
  corner.managedOffensePlan({ light: false });
  assert.equal(corner.you().tactic.id, "corner");
  const bigsCorner = planSim(coachWith("corner"), BIGS, OPP);
  bigsCorner.managedOffensePlan({ light: false });
  assert.notEqual(bigsCorner.you().tactic.id, "corner");
  // A coach who owns no system the situation names stays balanced (the old behaviour).
  const plain = planSim(coachWith("balanced"), BIGS, OPP);
  plain.managedOffensePlan({ light: false });
  assert.equal(plain.you().tactic.id, "balanced");
});
