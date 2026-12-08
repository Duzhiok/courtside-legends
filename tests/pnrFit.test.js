/**
 * B229: the four after-screen plays (roll, pop, slip, ghost) used to differ by a flat multiplier for whoever was named, so a roll man who could not finish and a pop man who could not shoot
 * were treated like the ones who could. A CHOSEN play (an explicit `afterScreen` on a named man on the floor) now asks how well the man's own ratings suit it, and the ball and the shot go to him
 * accordingly. Only weights move (who gets the ball, from where); no make probability is touched. Everything here is a pure function of ratings, so the cases are attribute archetypes, never names.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { PNR_TUNING, playFit, resolvePnrPlay, pnrKickMult, pnrShotMult } from "../js/engine/pnrPlan.js";
import { kickOutDamp } from "../js/engine/shooterType.js";

const mid = PNR_TUNING.fitMid;
const typical = (over = {}) => ({ id: "t", playPos: "PF", paint: mid, speed: mid, strength: mid, iq: mid, three: mid, mid, catchShoot: mid, threeTend: 40, ...over });
// the men the owner described, as ratings
const finisher = typical({ id: "finisher", playPos: "C", paint: 90, speed: 62, strength: 88, iq: 62, three: 25, mid: 55, catchShoot: 25, threeTend: 5 }); // a rim-runner who never shoots
const stretch = typical({ id: "stretch", playPos: "C", paint: 62, speed: 58, strength: 62, iq: 75, three: 88, mid: 78, catchShoot: 88, threeTend: 55 }); // a big who shoots
const diver = typical({ id: "diver", playPos: "PF", paint: 82, speed: 90, strength: 70, iq: 85, three: 30, mid: 55, catchShoot: 30, threeTend: 12 }); // fast, smart, finishes
const wing = typical({ id: "wing", playPos: "SF", paint: 50, speed: 70, strength: 55, iq: 70, three: 92, mid: 80, catchShoot: 92, threeTend: 60 });
const handler = typical({ id: "h", playPos: "PG" });
const floor = [handler, finisher, stretch, diver, wing];
const play = (plan) => resolvePnrPlay(plan, floor, handler);
const spread = (f) => PNR_TUNING.fitSpread ** f;

test("playFit: bounded, 0 for a typical man and for anything that is not a play, and each play reads its own ratings", () => {
  for (const after of ["roll", "pop", "slip", "ghost"]) {
    assert.equal(playFit(after, typical()), 0, `${after}: a typical rotation player is neither suited nor unsuited`);
    for (const p of [finisher, stretch, diver, wing]) assert.ok(Math.abs(playFit(after, p)) <= 1, `${after} stays inside [-1, 1]`);
  }
  assert.equal(playFit("dance", finisher), 0);
  assert.equal(playFit(null, finisher), 0);
  assert.equal(playFit("roll", null), 0);
  // each play moves with ITS ratings and not with the others'
  assert.ok(playFit("roll", typical({ paint: 90 })) > 0 && playFit("roll", typical({ paint: 40 })) < 0);
  assert.equal(playFit("roll", typical({ three: 99 })), 0, "a roll does not care how he shoots");
  assert.ok(playFit("pop", typical({ catchShoot: 90 })) > 0 && playFit("pop", typical({ catchShoot: 35 })) < 0);
  assert.equal(playFit("pop", typical({ paint: 99 })), 0, "a pop does not care how he finishes");
  assert.ok(playFit("slip", typical({ speed: 92 })) > 0 && playFit("slip", typical({ iq: 35 })) < 0, "a slip is a first step and timing");
  assert.ok(playFit("ghost", typical({ three: 92, catchShoot: 92 })) > 0, "a ghost is worth what his shot threatens");
  assert.equal(playFit("ghost", typical({ paint: 99, speed: 99, strength: 99 })), 0, "and nothing else about the body");
});

test("the right man for each play: a finisher rolls, a shooter pops, a fast smart big slips, a shooter ghosts", () => {
  assert.ok(playFit("roll", finisher) > playFit("roll", stretch), "roll: the rim-runner over the shooting big");
  assert.ok(playFit("pop", stretch) > playFit("pop", finisher), "pop: the shooting big over the rim-runner");
  assert.ok(playFit("pop", finisher) < 0 && playFit("roll", stretch) <= 0.05, "and each is the wrong man for the other's play");
  assert.ok(playFit("slip", diver) > playFit("slip", finisher), "slip: speed and IQ over strength");
  assert.ok(playFit("ghost", wing) > playFit("ghost", finisher), "ghost: the shooter's threat over the rim-runner's");
  assert.ok(playFit("ghost", finisher) < 0, "a ghost screen by a man nobody guards is only a cost");
});

test("the ball: a chosen roll or slip takes back the kick-out discount a non-shooting big carries; pop and ghost do not", () => {
  const damp = (p) => kickOutDamp(p);
  const effective = (p, afterScreen) => damp(p) * pnrKickMult(p, play({ screenerId: p.id, afterScreen }), { damp: damp(p) }); // what kickToTeammate's weight is multiplied by in the end
  assert.equal(damp(finisher), 0.18);
  const roll = effective(finisher, "roll");
  assert.ok(roll > 0.18 * PNR_TUNING.rollKick, "roll gives the rim-runner much more than the old discounted tier");
  assert.ok(Math.abs(roll - spread(playFit("roll", finisher))) < 1e-9, "the discount is taken back exactly: what is left is his own fit (his generic roll tier is in the weight kickToTeammate already built)");
  assert.ok(effective(finisher, "roll") > effective(stretch, "roll"), "and a finisher is the better target of a roll than a shooting big");
  // a shooter named to pop keeps his weight, scaled; a non-shooter named to pop is left with the discount (he rarely gets the ball: that is the price of the wrong choice)
  assert.ok(effective(stretch, "pop") > 1, "the shooting big who pops is a real target");
  assert.ok(effective(finisher, "pop") < 0.18, "the rim-runner who pops is not (the discount stays and his fit is negative)");
  // slip and roll both undo the discount; ghost keeps it
  assert.ok(effective(diver, "slip") > 1);
  const ghostBall = (p) => damp(p) * pnrKickMult(p, play({ screenerId: p.id, afterScreen: "ghost" }), { genericRollApplied: false, damp: damp(p) }); // a ghost nulls the scheme: that is how sim.js calls it
  assert.ok(Math.abs(ghostBall(wing) - spread(playFit("ghost", wing))) < 1e-9, "a ghosting shooter: his threat scales his ball; the drive-and-kick scheme he spaces for already gives every floor shooter its kick-out tier, so no second one here");
  assert.ok(Math.abs(ghostBall(finisher) - damp(finisher) * spread(playFit("ghost", finisher))) < 1e-9, "a ghosting non-shooter gets neither the tier nor the discount back: the play is simply wasted on him");
});

test("nothing changes unless the plan names a man on the floor AND picks the play", () => {
  const named = play({ screenerId: "finisher" }); // automatic: no afterScreen
  assert.equal(pnrKickMult(finisher, named, { damp: 0.18 }), 1, "a named man with no play chosen: the automatic game");
  assert.deepEqual(pnrShotMult(finisher, named, { kickedOut: true }), { w3: 1, wMid: 1, wPaint: 1 });
  const offFloor = play({ screenerId: "on-the-bench", afterScreen: "pop" });
  assert.equal(pnrKickMult(stretch, offFloor), 1, "a man who is not on the floor: the engine picks the screener itself, nothing is scaled");
  assert.deepEqual(pnrShotMult(stretch, offFloor, { kickedOut: true }), { w3: 1, wMid: 1, wPaint: 1 });
  // a plan can name a man who is not on the floor and still pick slip / ghost: nobody slipped, nobody ghosted for him, so the handler pays and gains nothing
  const gone = { screenerId: "on-the-bench" };
  assert.deepEqual(pnrShotMult(handler, play({ ...gone, afterScreen: "slip" })), { w3: 1, wMid: 1, wPaint: 1 }, "slip by a man who is not there costs the handler nothing");
  assert.deepEqual(pnrShotMult(handler, play({ ...gone, afterScreen: "ghost" })), pnrShotMult(handler, play({ afterScreen: "ghost" })), "ghost by a man who is not there is the plain ghost, no threat counted");
  const noScreener = pnrShotMult(handler, play({ afterScreen: "ghost" })); // ghost with no named man: the old isolation weights, no threat to scale
  assert.ok(Math.abs(noScreener.wPaint * PNR_TUNING.baseHandlerPaint - 1) < 1e-9, "no named ghost: the handler is exactly the old plain isolation");
});

test("the shot: a pop moves a man from the rim to range by how well he shoots; a roll or slip by how well he finishes", () => {
  const pop = (p) => pnrShotMult(p, play({ screenerId: p.id, afterScreen: "pop" }), { kickedOut: true });
  assert.ok(pop(stretch).wPaint < 1 && pop(finisher).wPaint < 1, "popping spends fewer shots at the rim, for anyone");
  assert.equal(pop(wing).wPaint, PNR_TUNING.popPaint, "exactly the tuning for a man who was not the generic roll man (a big also loses that tier, which would hide it)");
  assert.ok(pop(stretch).w3 > 1 && pop(stretch).wMid > 1, "a shooter who pops takes more from range");
  assert.ok(pop(stretch).w3 > pop(finisher).w3 && pop(stretch).wMid > pop(finisher).wMid, "and far more than a man who cannot shoot");
  assert.ok(pop(finisher).w3 < PNR_TUNING.popThree, "the man who cannot shoot gets less than the base pop weight");
  const roll = (p) => pnrShotMult(p, play({ screenerId: p.id, afterScreen: "roll" }), { kickedOut: true });
  assert.ok(roll(finisher).wPaint > roll(stretch).wPaint, "a roll goes to the rim for the finisher more than for the shooter");
  assert.equal(roll(finisher).w3, 1, "a roll never changes the three");
  const slip = (p) => pnrShotMult(p, play({ screenerId: p.id, afterScreen: "slip" }), { kickedOut: true });
  assert.ok(slip(diver).wPaint > slip(finisher).wPaint, "a slip finishes for the one with the first step");
});

test("the handler: a ghost finds the lane by how much his screener threatens; a slip costs him part of his pocket", () => {
  const ghost = (p) => pnrShotMult(handler, play({ screenerId: p.id, afterScreen: "ghost" }));
  assert.ok(ghost(wing).wPaint > ghost(finisher).wPaint && ghost(wing).wMid > ghost(finisher).wMid, "a shooter's ghost helps the handler more than a rim-runner's");
  assert.ok(ghost(wing).wPaint > 1 / PNR_TUNING.baseHandlerPaint, "a real threat gives back more than the screen cost him");
  assert.ok(ghost(finisher).wPaint < 1 / PNR_TUNING.baseHandlerPaint, "a ghost by someone nobody guards gives him less than the plain isolation");
  const rollH = pnrShotMult(handler, play({ screenerId: "finisher", afterScreen: "roll" }));
  const slipH = pnrShotMult(handler, play({ screenerId: "finisher", afterScreen: "slip" }));
  assert.ok(Math.abs(slipH.wMid * PNR_TUNING.slipHandlerMid - rollH.wMid) < 1e-9, "a slip takes exactly the pocket share the tuning says");
});

test("the kick-out discount itself: post players and non-shooting bigs x0.18, modest shooters x0.45, shooters untouched", () => {
  assert.equal(kickOutDamp({ threeTend: 5 }), 0.18);
  assert.equal(kickOutDamp({ threeTend: 60, offenseStyle: "post" }), 0.18);
  assert.equal(kickOutDamp({ threeTend: 25 }), 0.45);
  assert.equal(kickOutDamp({ threeTend: 30 }), 1);
  assert.equal(kickOutDamp({}), 1, "no tendency recorded reads as 30: untouched");
  assert.equal(kickOutDamp(null), 1);
});

test("a ghost spaces the floor (runs as a drive-and-kick) only when his man is a real threat and is on the floor", () => {
  const spacing = (plan) => plan.spacing;
  assert.equal(spacing(play({ screenerId: "wing", afterScreen: "ghost" })), true, "a shooter ghosting: spacing");
  assert.equal(spacing(play({ screenerId: "finisher", afterScreen: "ghost" })), false, "a rim-runner ghosting is no threat: the plain ghost, all of its cost");
  assert.equal(spacing(play({ screenerId: "on-the-bench", afterScreen: "ghost" })), false, "nobody on the floor to space it");
  assert.equal(spacing(play({ afterScreen: "ghost" })), false, "no man named");
  for (const after of ["roll", "pop", "slip"]) assert.equal(spacing(play({ screenerId: "wing", afterScreen: after })), false, `${after} is a screen, not a spacing play`);
});
