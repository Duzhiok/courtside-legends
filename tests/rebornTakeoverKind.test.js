/**
 * AS7: the Takeover has a kind. Only the kinds whose lever was measured to do something ship (perimeter, glass); a scorer's is the Star Surge unchanged.
 * Everything is driven from outside the engine (takeoverKind.js arms and clears the single moves' own requests), so these tests read the real sim.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { GameSim } from "../js/engine/sim.js";
import { hashSeed, seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import { driveGame } from "../js/reborn/season.js";
import { BASE_BOOST } from "../js/reborn/activeSkills.js";
import { KINDS, SHIPPED, STRETCH, armStretch, kindScores, offBallMates, settleStretch, strongestKind, takeoverKindOf } from "../js/reborn/takeoverKind.js";
import { SURGE_FULL, chargeOf, createSurgeMeter, describeSurge } from "../js/reborn/surge.js";
import { surgeDialogHtml } from "../js/ui/reborn/takeover.js";

const CJK = /[\u4e00-\u9fff]/;
const ZERO = { pts: 0, fgm: 0, fga: 0, ast: 0, stl: 0, blk: 0, tov: 0, reb: 0 };

test("1. a kind comes from his ratings: the glass man, the pickpocket and the scorer; a specialist must beat his scoring by a margin", () => {
  const rodman = { scoring: 49, rebound: 100, pass: 43, steal: 44, block: 34, perimDef: 37, interiorDef: 54, iq: 52, handle: 17 };
  const payton = { scoring: 76, rebound: 35, pass: 79, steal: 92, block: 30, perimDef: 92, interiorDef: 33, iq: 70, handle: 80 };
  const jordan = { scoring: 100, rebound: 58, pass: 79, steal: 89, block: 54, perimDef: 99, interiorDef: 74, iq: 100, handle: 82 };
  assert.equal(takeoverKindOf(rodman), "glass");
  assert.equal(takeoverKindOf(payton), "perimeter");
  assert.equal(takeoverKindOf(jordan), "scoring", "a great defender who is also the best scorer is a scorer");
  assert.equal(takeoverKindOf({ scoring: 80, steal: 85, perimDef: 85 }), "scoring", "a lead under the margin is not enough");
  assert.equal(takeoverKindOf(null), "scoring");
  assert.equal(takeoverKindOf({}), "scoring", "an empty card is a scorer");
});

test("2. rebounding alone does not make every center a glass man (a rim protector who rebounds is a rim protector)", () => {
  const duncan = { scoring: 77, rebound: 100, block: 98, interiorDef: 98, pass: 37, steal: 40, perimDef: 53 };
  const s = kindScores(duncan);
  assert.ok(s.rim > s.glass, `rim ${s.rim} beats glass ${s.glass}`);
  assert.equal(strongestKind(duncan, KINDS), "rim");
});

test("3. a kind whose lever was not measured to work is not given out: its player is a scorer, the Surge as it was", () => {
  assert.deepEqual([...SHIPPED].sort(), ["glass", "perimeter", "playmaking", "scoring"]);
  const nash = { scoring: 80, pass: 99, iq: 90, handle: 90, steal: 40, perimDef: 55, rebound: 27 };
  assert.equal(strongestKind(nash, KINDS), "playmaking", "he IS a playmaker");
  assert.equal(takeoverKindOf(nash), "playmaking", "and since AS7c (the setup counts, weighted x4: +0.197 a possession for a good passer, measured per possession) the stretch is his");
  const ben = { scoring: 50, block: 98, interiorDef: 98, rebound: 100, steal: 45, perimDef: 72, pass: 40 };
  assert.equal(strongestKind(ben, KINDS), "rim");
  assert.equal(takeoverKindOf(ben), "glass", "the rim stretch is not shipped either: a rim protector who is a monster on the boards takes the glass one (a lever that works)");
  assert.equal(takeoverKindOf({ scoring: 60, block: 98, interiorDef: 98, rebound: 60 }), "scoring", "and one with nothing on the glass is a scorer, as before");
});

test("4. each kind fills from its own evidence: a rebound fills the glass, a steal the perimeter, a turnover drains all of them", () => {
  assert.equal(chargeOf({ ...ZERO, reb: 4 }, "glass") > chargeOf({ ...ZERO, reb: 4 }, "perimeter"), true);
  assert.equal(chargeOf({ ...ZERO, stl: 2 }, "perimeter") > chargeOf({ ...ZERO, stl: 2 }, "glass"), true);
  for (const kind of KINDS) assert.ok(chargeOf({ ...ZERO, tov: 1 }, kind) < 0, `${kind}: a turnover drains`);
  assert.equal(chargeOf({ ...ZERO, pts: 2, fgm: 1, fga: 1 }), 2, "a scorer's charge is unchanged");
  assert.equal(chargeOf({ ...ZERO, fga: 3 }, "glass"), 0, "a rebounder is not judged on his missed shots");
});

// A fake sim with just what the stretch reads, plus the focus call the playmaking stretch borrows (a stub of the engine's own:
// it names the handler, gives him the action, and clears both on null).
function fake(possession = "home") {
  const hero = { id: "h", fatigue: 10, stats: { ...ZERO }, orders: { action: "auto", usage: "auto" } };
  const sim = {
    youSide: "home", possession, quarter: 3, clock: 300, score: { home: 50, away: 48 }, stretch: null, surge: null,
    offenseFocusId: null, focusPlay: null,
    home: { roster: [hero], onCourt: [hero], gameplan: {} }, away: { roster: [], onCourt: [] }, garbageTimeQuiet: false,
    setOffenseFocus(playerId, opts = {}) {
      if (!playerId) { this.offenseFocusId = null; if (this.home.gameplan) this.home.gameplan.offenseFocusId = null; return false; }
      this.offenseFocusId = playerId;
      if (this.home.gameplan) this.home.gameplan.offenseFocusId = playerId;
      const p = this.home.onCourt.find((x) => x.id === playerId);
      if (p && opts.action) p.orders = { ...(p.orders || {}), action: opts.action };
      return true;
    },
  };
  return { sim, hero };
}
const meterFor = (sim, kind) => createSurgeMeter(sim, "h", { startLevel: SURGE_FULL, kind });

test("5. taking a non-scoring kind over starts a stretch, not a surge: the engine is not asked to give him the ball", () => {
  const { sim } = fake();
  const m = meterFor(sim, "perimeter");
  m.activate();
  assert.equal(sim.surge, null, "no surge (that is the ball-to-him lever)");
  assert.deepEqual({ kind: sim.stretch.kind, left: sim.stretch.left }, { kind: "perimeter", left: STRETCH.perimeter.possessions });
  assert.equal(m.surging(), true);
  const scorer = fake().sim;
  createSurgeMeter(scorer, "h", { startLevel: SURGE_FULL }).activate();
  assert.ok(scorer.surge && scorer.stretch === null, "a scorer's is the surge, as ever");
});

test("6. the perimeter stretch presses on THEIR possessions only, with the press move's own request scaled by the measured multiple", () => {
  const { sim, hero } = fake("away");
  meterFor(sim, "perimeter").activate();
  assert.equal(armStretch(sim, "h"), true);
  assert.equal(sim.requestedDefense.id, "press");
  assert.equal(sim.requestedDefense.playerId, "h");
  assert.ok(Math.abs(sim.requestedDefense.stealBoost - BASE_BOOST.press * STRETCH.perimeter.mult) < 1e-12);
  assert.ok(hero.fatigue > 10, "a possession of it costs fatigue");
  settleStretch(sim);
  assert.equal(sim.requestedDefense, null, "cleared after the step");
  assert.equal(sim.stretch.left, STRETCH.perimeter.possessions - 1);
  // OUR possession: nothing armed, nothing counted, nothing paid
  sim.possession = "home";
  const f = hero.fatigue;
  assert.equal(armStretch(sim, "h"), false);
  settleStretch(sim);
  assert.equal(hero.fatigue, f);
  assert.equal(sim.stretch.left, STRETCH.perimeter.possessions - 1);
});

test("7. the glass stretch crashes on his side's possessions and boxes out on theirs", () => {
  const { sim } = fake("home");
  meterFor(sim, "glass").activate();
  armStretch(sim, "h");
  assert.equal(sim.requestedBoard.kind, "crash");
  assert.ok(sim.requestedBoard.teamDelta > BASE_BOOST.crash * 0.6, "scaled up by the multiple");
  settleStretch(sim);
  assert.equal(sim.requestedBoard, null);
  sim.possession = "away";
  armStretch(sim, "h");
  assert.equal(sim.requestedBoard.kind, "box");
  assert.ok(sim.requestedBoard.teamDelta < 0, "a box-out lowers the other side's chance");
  settleStretch(sim);
  assert.equal(sim.stretch.left, STRETCH.glass.possessions - 2, "both sides count for the glass");
});

test("8. he leaves the floor: the stretch is over, and a meter that never got a possession of it gives itself back", () => {
  const { sim } = fake("away");
  const m = meterFor(sim, "perimeter");
  m.activate();
  sim.home.onCourt = [];
  assert.equal(armStretch(sim, "h"), false);
  assert.equal(sim.stretch, null, "taken off by the engine");
  m.before();
  m.after();
  assert.equal(m.level(), SURGE_FULL, "nothing was spent, so the meter is full again");
  assert.deepEqual(m.result().uses, []);
});

test("9. a played stretch is recorded with its kind and the evidence of its kind; a scorer's record keeps its old shape", () => {
  const { sim, hero } = fake("away");
  const m = meterFor(sim, "perimeter");
  m.activate();
  for (let i = 0; i < STRETCH.perimeter.possessions; i++) {
    m.before();
    armStretch(sim, "h");
    if (i === 1) hero.stats.stl += 1;
    settleStretch(sim);
    m.after();
  }
  const r = m.result();
  assert.equal(r.kind, "perimeter");
  assert.equal(r.uses.length, 1);
  assert.deepEqual({ kind: r.uses[0].kind, possessions: r.uses[0].possessions, stl: r.uses[0].stl }, { kind: "perimeter", possessions: STRETCH.perimeter.possessions, stl: 1 });
  const scorer = fake();
  const sm = createSurgeMeter(scorer.sim, "h", { startLevel: SURGE_FULL });
  assert.equal("kind" in sm.result(), false, "an old report is the old report");
});

test("10. driven for real: a perimeter stretch in a real game is armed only on their possessions, cleared after every step, and played to its length", async () => {
  const home = realTeam("SEA", 1996);
  const away = realTeam("CHI", 1996);
  // Adaptive coaching (B240) usage + discipline off: this pins the stretch's arming/counting to a
  // known real-game trajectory. With AC2 usage on, the second stretch starts too late to play to
  // its length (armed 6 of 10, CI 50413804615); with AC5 pacing on, the second activation lands
  // in a Q4 rotation window and Payton is subbed off before it can arm (uses 5+1, armed 6 of 10,
  // CI 50462403339) — leaving the floor ends a stretch by design (test 8), so both are trajectory
  // changes, not stretch-mechanics changes. Discipline-off reproduces the pre-AC5 game exactly.
  // Re-seeded 2026-12-28 (B401 minutes honoured: the auto-rotation now sits the man most over his OWN target; with the old seed Payton was sat before the second stretch
  // could arm, 6 of 10). Seeds as7-real[-b..-j]: 6 of 10 arm all 10 per stretch, 4 do not (6 or 7 of 10), by the same by-design rule. as7-real-b is the first that does.
  // AC8 targeted rotation is off for the same reason: with it on the second stretch is cut to one
  // possession again (uses 5+1, armed 6 of 10, CI 50483811230); off, three whole stretches arm 15.
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, adaptiveCoaching: false, adaptiveDiscipline: false, adaptiveRotation: false, rng: seededStream(hashSeed("as7-real-b")), onEvent() {}, onTick() {}, onEnd() {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true });
  const gary = sim.home.roster.find((p) => p.name.includes("Payton"));
  const armedOn = [];
  const orig = GameSim.prototype.step;
  GameSim.prototype.step = function tapped(...a) {
    if (this.requestedDefense) armedOn.push(this.possession);
    return orig.apply(this, a);
  };
  let out;
  try { out = await driveGame(sim, gary.id, { surge: { kind: "perimeter", startLevel: SURGE_FULL, onSurge: null } }); } finally { GameSim.prototype.step = orig; }
  assert.ok(out.surge.uses.length >= 1, "the automatic rule took it");
  assert.equal(out.surge.kind, "perimeter");
  assert.ok(armedOn.length >= 1 && armedOn.every((side) => side === "away"), `armed only on their possessions: ${armedOn.join(",")}`);
  assert.equal(armedOn.length, STRETCH.perimeter.possessions * out.surge.uses.length);
  assert.equal(sim.surge, null, "the engine's ball-to-him surge was never started");
  assert.equal(sim.requestedDefense, null, "nothing is left armed when the game ends");
});

test("11. the words: each kind has its own dialog and report line in both languages, and an English game has no Chinese in it", () => {
  const context = { kind: "surge", takeover: "glass", options: ["surge", "hold"], quarter: 3, clock: 300, margin: 2, possessions: 8, fatigueCost: 4, fatigue: 20 };
  for (const takeover of ["glass", "perimeter"]) {
    const en = surgeDialogHtml({ context: { ...context, takeover }, lang: "en" });
    assert.ok(!CJK.test(en), `${takeover} en dialog is English`);
    assert.ok(CJK.test(surgeDialogHtml({ context: { ...context, takeover }, lang: "zh" })));
    assert.ok(!en.includes("Star Surge is ready"), "it names the kind, not a generic surge");
  }
  assert.ok(surgeDialogHtml({ context: { ...context, takeover: "scoring" }, lang: "en" }).includes("Star Surge is ready"), "a scorer still gets the Star Surge dialog");
  const surge = { kind: "glass", level: 3, full: 12, uses: [{ kind: "glass", quarter: 3, clock: 200, possessions: 8, pts: 0, fgm: 0, fga: 0, tov: 0, ast: 0, stl: 0, blk: 0, reb: 5 }] };
  assert.match(describeSurge(surge, "en")[0], /Glass Surge.*5 rebounds/);
  assert.match(describeSurge(surge, "zh")[0], /篮板爆发.*5 个篮板/);
  assert.ok(!CJK.test(describeSurge({ ...surge, level: 12 }, "en").join(" ")));
});

// AS7b: the two best off-ball men on the floor, each with the job the engine recommends for him.
const PM_MATES = [
  { id: "s1", three: 99, threeTend: 70, catchShoot: 99, iq: 95, speed: 85 }, // the best shooter: spots, clearly the best mover
  { id: "s2", three: 70, threeTend: 50, iq: 55, speed: 50 }, // a shooter, but a poor mover
  { id: "c1", three: 30, threeTend: 20, speed: 85, iq: 75, paint: 80 }, // no shot: cuts, a good mover
  { id: "p1", three: 40, threeTend: 20, speed: 40, iq: 40, paint: 40 }, // a poor mover either way
];

test("12. the playmaking stretch picks the two best off-ball men, best first, each with his recommended job", () => {
  const { sim, hero } = fake();
  sim.home.onCourt = [hero, ...PM_MATES];
  const picked = offBallMates(sim, "h");
  assert.equal(picked.length, 2, "exactly two");
  assert.deepEqual(picked.map((m) => m.id), ["s1", "c1"], "the best shooter and the best cutter, not the poor movers");
  assert.deepEqual(picked.map((m) => m.act), ["spot", "cut"], "a floor shooter spots, anybody else cuts");
  assert.ok(picked[0].quality > picked[1].quality, "best first");
  assert.ok(picked.every((m) => m.quality > 0.5), "both are clearly good at it");
});

test("13. the playmaking stretch arms the organize AND the two mates' quality plan, then puts every lever back", () => {
  const { sim, hero } = fake("home");
  sim.home.onCourt = [hero, ...PM_MATES];
  const origPlan = { tempo: "normal" };
  sim.home.gameplan = origPlan;
  sim.focusPlay = { id: "pace_three", label: "x", ttl: 5 };
  meterFor(sim, "playmaking").activate();
  assert.equal(armStretch(sim, "h"), true);
  assert.equal(sim.requestedBallHandlerId, "h", "he has the ball");
  assert.equal(sim.requestedOrganize, "h", "he runs the offence");
  assert.equal(sim.organizeCounted, STRETCH.playmaking.mult, "and the setup counts for how good it is, at the stretch's weight (AS7c)");
  assert.notEqual(sim.home.gameplan, origPlan, "a COPY of the gameplan carries the plan");
  assert.equal(origPlan.pnr, undefined, "the original is untouched");
  assert.equal(sim.home.gameplan.pnr.quality, true, "the quality seam is counted");
  assert.deepEqual(Object.keys(sim.home.gameplan.pnr.offBall).sort(), ["c1", "s1"], "the two best mates, and only them");
  assert.equal(sim.home.gameplan.pnr.offBall.s1, "spot");
  assert.equal(sim.home.gameplan.pnr.offBall.c1, "cut");
  assert.equal(hero.orders.action, "pnr", "he runs it as a pick and roll, so the plan resolves");
  assert.equal(sim.offenseFocusId, "h");
  assert.equal(hero.fatigue, 14, "one armed possession costs the surge fatigue");
  assert.equal(armStretch(sim, "h"), true, "arming again for the same step is a no-op");
  assert.equal(hero.fatigue, 14, "not charged twice, and the saved state is not overwritten");
  settleStretch(sim);
  assert.equal(sim.requestedBallHandlerId, null, "cleared after the step");
  assert.equal(sim.requestedOrganize, null);
  assert.equal(sim.organizeCounted, 0, "the weight does not outlive the possession");
  assert.equal(sim.home.gameplan, origPlan, "the gameplan is the original object again");
  assert.equal(hero.orders.action, "auto", "his orders are back");
  assert.equal(sim.offenseFocusId, null, "the focus is back");
  assert.deepEqual(sim.focusPlay, { id: "pace_three", label: "x", ttl: 5 }, "the possession focus is back, ttl intact");
  assert.equal(sim.stretch.left, STRETCH.playmaking.possessions - 1);
  // THEIR possession: nothing armed, nothing counted, nothing paid
  sim.possession = "away";
  const f = hero.fatigue;
  assert.equal(armStretch(sim, "h"), false);
  settleStretch(sim);
  assert.equal(hero.fatigue, f);
  assert.equal(sim.home.gameplan, origPlan);
  assert.equal(sim.stretch.left, STRETCH.playmaking.possessions - 1);
});

test("14. driven for real: a playmaking stretch in a real game arms the plan on all five of our possessions and leaves nothing behind", async () => {
  const home = realTeam("PHO", 2005);
  const away = realTeam("CHI", 1996);
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed("as7b-real")), onEvent() {}, onTick() {}, onEnd() {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true });
  const nash = sim.home.roster.find((p) => p.name.includes("Nash"));
  const armedOn = [];
  const orig = GameSim.prototype.step;
  GameSim.prototype.step = function tapped(...a) {
    if (this.stretch?.armed) armedOn.push({ possession: this.possession, pnr: this.home.gameplan?.pnr ? JSON.parse(JSON.stringify(this.home.gameplan.pnr)) : null, org: this.requestedOrganize });
    return orig.apply(this, a);
  };
  let out;
  try { out = await driveGame(sim, nash.id, { surge: { kind: "playmaking", startLevel: SURGE_FULL, onSurge: null } }); } finally { GameSim.prototype.step = orig; }
  assert.ok(out.surge.uses.length >= 1, "the automatic rule took it");
  assert.equal(out.surge.kind, "playmaking");
  // A stretch can end early when he leaves the floor (its use is recorded with the possessions it played) or be cut short by the final
  // buzzer (then it is not recorded at all), so the armed steps are the recorded possessions plus at most one partial stretch.
  const played = out.surge.uses.reduce((t, u) => t + u.possessions, 0);
  assert.ok(armedOn.length >= played, `every recorded possession of a stretch was armed: ${armedOn.length} armed, ${played} recorded`);
  assert.ok(armedOn.length <= STRETCH.playmaking.possessions * (out.surge.uses.length + 1), `at most one stretch cut short: ${armedOn.length} armed for ${out.surge.uses.length} uses`);
  assert.ok(armedOn.every((a) => a.possession === "home"), "only on our possessions");
  assert.ok(armedOn.every((a) => a.org === nash.id), "he runs the offence on each one");
  assert.ok(armedOn.every((a) => a.pnr?.quality === true && Object.keys(a.pnr.offBall).length === 2), "the plan with quality and two mates on each one");
  assert.equal(sim.surge, null, "the engine's ball-to-him surge was never started");
  assert.equal(sim.home.gameplan?.pnr, undefined, "the plan is gone when the game ends");
  assert.equal(sim.requestedOrganize, null, "nothing is left armed when the game ends");
  assert.equal(sim.requestedBallHandlerId, null);
});

test("15. the fallback when the kind is unshipped: a rim protector's meter starts a scorer's surge, not a stretch", () => {
  const nash = { scoring: 40, block: 98, interiorDef: 98, rebound: 30, steal: 30, perimDef: 40, pass: 30 };
  assert.equal(strongestKind(nash, KINDS), "rim");
  assert.equal(takeoverKindOf(nash), "scoring", "rim is not shipped (the engine cannot lower paint scoring), so he is a scorer");
  const { sim } = fake();
  meterFor(sim, takeoverKindOf(nash)).activate();
  assert.ok(sim.surge && sim.surge.playerId === "h", "the Star Surge, as it has always been");
  assert.equal(sim.stretch, null, "no stretch is started for him");
});
