/**
 * B356: corrupt-input guards for the agency grading chain (executionQuality / decisionQuality /
 * evaluateDecision / gradeTakeover / combineGrades). A corrupt save or context must never fabricate
 * a trust/autonomy delta (string concat to the cap, NaN written back, prototype-key execution) and
 * never throw; it falls back to the existing refusal (null grade) or default shapes. Valid inputs
 * are byte-identical (anchor test).
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../js/reborn/agency.js";

test("anchor: valid grading inputs are unchanged", () => {
  assert.equal(A.executionQuality({ clutch: { attempted: true, made: true } }), 1);
  assert.equal(A.executionQuality({ clutch: { attempted: false, reason: "turnover" } }), -1);
  assert.equal(A.executionQuality({ points: 2 }), 1);
  assert.equal(A.decisionQuality({ drive: 1.25, pullup: 0.5, pass: 1 }, "drive"), 1);
  const g = A.evaluateDecision({ hadInstruction: true, followed: false, quality: 0.9, execution: 1, tolerance: 0.25 });
  assert.equal(g.verdict, "deviate_good_scored");
  assert.equal(g.trustDelta, 4);
  assert.equal(A.combineGrades([{ trustDelta: 2, autonomyDelta: 1, tier: "L3" }, { trustDelta: 2, autonomyDelta: 1, tier: "L3" }]).trustDelta, 4);
  assert.equal(A.combineGrades([]), null);
});

test("executionQuality: prototype reason, string booleans and corrupt points fabricate nothing", () => {
  for (const reason of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.equal(A.executionQuality({ clutch: { attempted: false, reason } }), 0, `reason=${reason} falls back to the unknown-reason 0`);
  }
  assert.equal(A.executionQuality({ clutch: { attempted: true, made: "false" } }), -0.4, "made only counts as boolean true");
  assert.equal(A.executionQuality({ clutch: { attempted: "false", reason: "turnover" } }), -1, "attempted only counts as boolean true");
  for (const points of ["2", Infinity, NaN, null, true]) {
    assert.equal(A.executionQuality({ points }), -0.4, `points=${String(points)} reads as the default 0`);
  }
});

test("decisionQuality: corrupt values/choice yield NaN (no fabricated quality), never throw", () => {
  assert.ok(Number.isNaN(A.decisionQuality(null, "drive")));
  assert.ok(Number.isNaN(A.decisionQuality(undefined, "drive")));
  assert.ok(Number.isNaN(A.decisionQuality({ drive: 1, pullup: 0.5, pass: 1 }, "constructor")));
  assert.ok(Number.isNaN(A.decisionQuality({ drive: 1, pullup: 0.5, pass: 1 }, "nope")));
  assert.ok(Number.isNaN(A.decisionQuality({ drive: "9", pullup: 0.5, pass: 1 }, "drive")), "string EV is not coerced into a great read");
  assert.equal(A.decisionQuality({ drive: 1, pullup: "x", pass: 1 }, "drive"), 0, "corrupt sibling EVs leave the median");
  assert.equal(A.decisionQuality({ drive: 1.25, pullup: 0.5, pass: 1 }, "drive", "0"), 1, "corrupt baseline falls back to the median default");
});

test("evaluateDecision: corrupt quality/execution/tolerance/leverage never yield NaN or cap-fabricated deltas", () => {
  const nan = A.evaluateDecision({ hadInstruction: false, followed: false, quality: NaN, execution: NaN });
  assert.equal(nan.verdict, "free_neutral");
  assert.equal(nan.trustDelta, 0);
  assert.equal(nan.autonomyDelta, 0);
  const str = A.evaluateDecision({ hadInstruction: false, followed: false, quality: "0.9", execution: "1" });
  assert.equal(str.verdict, "free_neutral", "string quality/execution are not coerced into a good scored read");
  assert.equal(str.trustDelta, 0);
  const lev = A.evaluateDecision({ hadInstruction: true, followed: true, quality: 0, execution: 1, leverage: Infinity });
  assert.ok(Number.isFinite(lev.trustDelta) && Number.isFinite(lev.autonomyDelta), "Infinity leverage does not fabricate the cap / NaN");
  assert.equal(lev.trustDelta, A.evaluateDecision({ hadInstruction: true, followed: true, quality: 0, execution: 1 }).trustDelta, "corrupt leverage reads as the default");
  const tol = A.evaluateDecision({ hadInstruction: true, followed: false, quality: -0.9, execution: -1, tolerance: "0.9" });
  assert.equal(tol.trustDelta, A.evaluateDecision({ hadInstruction: true, followed: false, quality: -0.9, execution: -1, tolerance: 0.5 }).trustDelta, "corrupt tolerance reads as the 0.5 default");
});

test("gradeTakeover: corrupt context refuses (null) instead of fabricating a grade; corrupt points read 0", () => {
  const ctx = { values: { drive: "9", pullup: 0.5, pass: 1 }, coachInstruction: null, playerState: { autonomy: 80 } };
  assert.equal(A.gradeTakeover({ context: ctx, choiceId: "drive", accepted: true, points: 3 }), null, "string EV fabricates no grade");
  const ok = { values: { drive: 1.25, pullup: 0.5, pass: 1 }, coachInstruction: null, playerState: { autonomy: "80" } };
  const g = A.gradeTakeover({ context: ok, choiceId: "drive", accepted: true, points: "3" });
  assert.equal(g.points, 0, "string points are not stored back");
  assert.ok(Number.isFinite(g.trustDelta) && Number.isFinite(g.autonomyDelta));
  assert.equal(A.gradeTakeover({ context: { ...ok, values: null }, choiceId: "drive", accepted: true }), null);
  assert.equal(A.gradeTakeover({ context: ok, choiceId: "constructor", accepted: true }), null);
});

test("combineGrades: non-array and corrupt entries never concat/NaN into capped trust", () => {
  assert.equal(A.combineGrades("x"), null);
  assert.equal(A.combineGrades({ length: 2 }), null);
  assert.equal(A.combineGrades(null), null);
  const str = A.combineGrades([{ trustDelta: "2", autonomyDelta: 0, tier: "L3" }, { trustDelta: "3", autonomyDelta: 0, tier: "L3" }]);
  assert.equal(str, null, "string deltas are dropped, not concatenated to the cap");
  const mixed = A.combineGrades([{ trustDelta: 2, autonomyDelta: 1, tier: "L3" }, { trustDelta: NaN, autonomyDelta: NaN }, null, "junk"]);
  assert.equal(mixed.trustDelta, 2, "the one valid grade survives unpoisoned");
  assert.equal(mixed.autonomyDelta, 1);
});

/**
 * B357: the B356 recorded findings 6-12 (autonomy/tolerance coercion, coachInstruction and
 * buildDecisionContext corrupt shapes, observe/autoAnswer empties, r() rating coercion).
 * Corrupt input falls back to the existing default/empty/refusal shape; nothing fabricates
 * autonomy, tolerance, an audible, a signature use or a decision.
 */
import { GameSim } from "../js/engine/sim.js";
import { seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";

function clutchSim() {
  const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(7), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  Object.assign(sim, { quarter: 4, clock: 60, possession: "home" });
  sim.score.home = 96;
  sim.score.away = 98;
  return sim;
}
const fakeSim = (you, opp) => ({ youSide: "home", home: { onCourt: you }, away: { onCourt: opp }, score: { home: 90, away: 90 }, clock: 60, timeouts: { home: 1, away: 1 } });
const man = (id, extra = {}) => ({ id, name: id, pos: "SG", playPos: "SG", three: 50, paint: 50, speed: 50, strength: 50, scoring: 50, defense: 50, block: 50, iq: 50, ...extra });

test("anchor B357: valid autonomy/tolerance/observe/autoAnswer inputs are unchanged", () => {
  assert.equal(A.autonomyTier(80).id, "commander");
  assert.equal(A.autonomyTier(0).id, "executor");
  assert.equal(A.clampAutonomy(80.4), 80);
  assert.equal(A.clampAutonomy(150), 100);
  assert.equal(A.coachTolerance({ playerAutonomy: 72 }), 0.72);
  assert.equal(A.coachTolerance({}), 0.5);
  assert.equal(A.coachTolerance(null), 0.5);
  const seen = A.observe({ drive: 1.4, pass: 1 }, { iq: 90, decisionId: "a" });
  assert.equal(seen.pick, "drive");
  assert.equal(seen.clarity, "sharp");
  assert.deepEqual(A.autoAnswer({ values: { drive: 1.4, pass: 1 }, options: ["drive", "pass"], decisionId: "a" }, 90), { choiceId: "drive" });
});

test("autonomyTier/clampAutonomy: string/Infinity autonomy fabricates no tier or 100", () => {
  for (const bad of ["80", Infinity, NaN, null, true, -5]) {
    assert.equal(A.autonomyTier(bad).id, "executor", `autonomy=${String(bad)} reads as the floor tier, never undefined`);
  }
  for (const bad of ["80", Infinity, NaN, null, true]) {
    assert.equal(A.clampAutonomy(bad), 0, `autonomy=${String(bad)} reads as the 0 default`);
  }
  assert.equal(A.clampAutonomy(-3), 0);
});

test("coachTolerance: corrupt playerAutonomy reads as the unknown-coach middle, never NaN/1", () => {
  for (const bad of ["abc", "80", Infinity, NaN, true]) {
    assert.equal(A.coachTolerance({ playerAutonomy: bad }), 0.5, `playerAutonomy=${String(bad)}`);
  }
});

test("coachInstruction: non-array specialTactics and null onCourt entries never throw", () => {
  const you = [man("me"), man("big", { pos: "C", playPos: "C", paint: 80 }), null, man("shooter", { three: 90 })];
  const sim = fakeSim(you, [man("d1")]);
  const call = A.coachInstruction(sim, { archetype: "tactician", specialTactics: "post_up" }, "me");
  assert.ok(call && typeof call.action === "string", "string specialTactics is not a tactic list");
  const call2 = A.coachInstruction(sim, { archetype: "tactician", specialTactics: ["post_up"] }, "me");
  assert.equal(call2.action, "post_entry", "a real tactic list still calls the post entry");
  assert.equal(A.coachInstruction(fakeSim([man("me"), null], []), { specialTactics: null }, "me"), null, "no teammate, no invented call");
});

test("optionValues: empty opposing floor and corrupt ratings fabricate no max look (r/rimProtection)", () => {
  const me = man("me");
  const neutral = A.optionValues(fakeSim([me], [man("d1", { playPos: "PG" })]), "me", null);
  const empty = A.optionValues(fakeSim([me], []), "me", null);
  assert.equal(empty.drive, neutral.drive, "no rim protector reads neutral 50, not -Infinity clamped to the max rim look");
  for (const bad of ["99", Infinity, true]) {
    const v = A.optionValues(fakeSim([man("me", { three: bad })], [man("d1")]), "me", null);
    assert.equal(v.pullup, neutral.pullup, `three=${String(bad)} reads as the 50 default rating`);
  }
});

test("buildDecisionContext: corrupt offenseMoves/autonomy/signatureLeft unlock nothing, never throw", () => {
  const sim = clutchSim();
  const me = sim.home.onCourt[0].id;
  const base = A.buildDecisionContext(sim, me, { coach: null, decisionId: "b357", offenseMoves: null });
  assert.ok(base.options.includes("pass"), "null offenseMoves is an empty move list");
  const withNull = A.buildDecisionContext(sim, me, { coach: null, decisionId: "b357", offenseMoves: [null, "junk", { move: "crash", boost: 0 }] });
  assert.ok(withNull.options.includes("pass"), "null move entries are dropped, not read");
  for (const bad of ["80", Infinity, NaN]) {
    const ctx = A.buildDecisionContext(sim, me, { coach: null, decisionId: "b357", autonomy: bad });
    assert.equal(ctx.audible, null, `autonomy=${String(bad)} unlocks no audible`);
    assert.ok(!ctx.options.includes("setup"));
    assert.equal(ctx.playerState.autonomy, A.AUTONOMY_START, "corrupt autonomy reads as the start default");
  }
  for (const bad of ["2", Infinity]) {
    const ctx = A.buildDecisionContext(sim, me, { coach: null, decisionId: "b357", signatureMoves: ["stepback"], signatureLeft: bad });
    assert.equal(ctx.signature, null, `signatureLeft=${String(bad)} grants no signature use`);
    assert.ok(!ctx.options.includes("signature"));
  }
  const ok = A.buildDecisionContext(sim, me, { coach: null, decisionId: "b357", signatureMoves: ["stepback"], signatureLeft: 2 });
  assert.equal(ok.signature?.left, 2, "a real remaining count still passes through");
});

test("observe: empty/corrupt values and iq fabricate no pick or sharp read", () => {
  assert.equal(A.observe({}, { iq: 90, decisionId: "x" }).pick, null);
  assert.equal(A.observe(null, { iq: 90, decisionId: "x" }).pick, null);
  assert.equal(A.observe(undefined).pick, null);
  for (const bad of ["90", NaN, Infinity]) {
    assert.equal(A.observe({ drive: 1, pass: 1 }, { iq: bad, decisionId: "x" }).clarity, "cloudy", `iq=${String(bad)} reads as the 50 default`);
  }
  assert.equal(A.observe({ drive: "9", pass: 1 }, { iq: 90, decisionId: "x" }).pick, "pass", "string EV is dropped, not concatenated into the best read");
});

test("autoAnswer: corrupt context falls back to pass, never throws", () => {
  for (const bad of [null, undefined, "junk", {}, { values: null, options: null }, { values: {}, options: "drive" }]) {
    assert.deepEqual(A.autoAnswer(bad, 90), { choiceId: "pass" }, `context=${JSON.stringify(bad)}`);
  }
});

/**
 * B358: B357 recorded residuals — you.onCourt null/malformed entries bare-read in
 * feedOffer/bestSetup/optionValues/buildDecisionContext and teamplay screenOffer/spotOffer,
 * playerState.trust passthrough, moves boost/skill passthrough. Corrupt entries are dropped,
 * corrupt trust/boost read as the 0 default, corrupt skill as the basic (null) shape; valid
 * inputs are byte-identical (anchor).
 */
import { screenOffer, spotOffer } from "../js/reborn/teamplay.js";

test("anchor B358: valid floor/trust/moves/offers are unchanged", () => {
  const sim = clutchSim();
  const me = sim.home.onCourt[0].id;
  const ctx = A.buildDecisionContext(sim, me, { coach: null, decisionId: "b358", trust: 42, wide: true, offenseMoves: [{ move: "organize", skill: "dime_dropper", boost: 0.4 }] });
  assert.equal(ctx.playerState.trust, 42);
  assert.deepEqual(ctx.moves, [{ move: "organize", skill: "dime_dropper", boost: 0.4 }]);
  assert.ok(screenOffer(sim, me)?.teammateId, "a real screen offer still comes from the planner");
  assert.ok(spotOffer(sim, me)?.teammateId, "a real spot offer still names the best passer");
});

test("optionValues: null/malformed onCourt entries (both floors) never throw, values match the clean floor", () => {
  const me = man("me");
  const mate = man("mate", { three: 80 });
  const instruction = { action: "find_shooter", targetId: "mate" };
  const offer = { teammateId: "mate", afterScreen: "roll", alt: "pop" };
  const clean = A.optionValues(fakeSim([me, mate], [man("d1")]), "me", instruction, offer);
  const dirty = A.optionValues(fakeSim([null, me, "junk", 7, mate, undefined], [null, man("d1"), "junk"]), "me", instruction, offer);
  assert.deepEqual(dirty, clean, "corrupt entries are dropped, not read or counted");
});

test("buildDecisionContext: null onCourt entries never throw (feed/bestSetup/target reads), trust corrupt reads 0", () => {
  const sim = clutchSim();
  const me = sim.home.onCourt[0].id;
  sim.timeouts = { home: 1, away: 1 };
  sim.home.onCourt.push(null, "junk");
  sim.away.onCourt.push(null);
  const coach = { id: "c", name: "C", nameEn: "C", archetype: "open", playerAutonomy: 72, specialTactics: [] };
  const ctx = A.buildDecisionContext(sim, me, { coach, decisionId: "b358", autonomy: 80, trust: "80" });
  assert.ok(ctx.options.includes("pass"), "a decision is still built from the real floor");
  assert.equal(ctx.playerState.trust, 0, "string trust is not passed through");
  for (const bad of [Infinity, NaN, true, null, {}]) {
    const c = A.buildDecisionContext(sim, me, { coach: null, decisionId: "b358", trust: bad });
    assert.equal(c.playerState.trust, 0, `trust=${String(bad)} reads as the 0 default`);
  }
});

test("buildDecisionContext: moves boost/skill corrupt values pass through as nothing (0 / basic null)", () => {
  const sim = clutchSim();
  const me = sim.home.onCourt[0].id;
  for (const bad of [{ skill: { evil: 1 }, boost: "9" }, { skill: 123, boost: Infinity }, { skill: true, boost: NaN }]) {
    const ctx = A.buildDecisionContext(sim, me, { coach: null, decisionId: "b358", wide: true, offenseMoves: [{ move: "organize", ...bad }] });
    assert.deepEqual(ctx.moves, [{ move: "organize", skill: null, boost: 0 }], `skill/boost=${JSON.stringify(bad)} fabricate no skill or boost`);
  }
});

test("teamplay screenOffer/spotOffer: null/malformed onCourt entries never throw, offers match the clean floor", () => {
  const sim = clutchSim();
  const me = sim.home.onCourt[0].id;
  const cleanScreen = screenOffer(sim, me);
  const cleanSpot = spotOffer(sim, me);
  sim.home.onCourt.push(null, "junk", 7);
  sim.away.onCourt.push(null, { pos: "C", stats: { pf: 9 } });
  assert.deepEqual(screenOffer(sim, me), cleanScreen, "corrupt entries (incl. a nameless foul-bait big) change no offer");
  assert.deepEqual(spotOffer(sim, me), cleanSpot);
  const glue = { strengthByPersonId: {}, build: "scorer", decisionId: "b358", routine: false };
  assert.ok(screenOffer(sim, me, glue)?.teammateId, "glue pool also drops corrupt entries");
  assert.ok(spotOffer(sim, me, glue)?.teammateId);
});

/**
 * B359: B358 recorded residuals — offenseMoves offers bare-read onCourt null/malformed
 * entries, teamplay execution paths (playScreenPossession/teamTotals/roster) bare-read
 * roster/onCourt entries, screen/spot offer iq/pass Number() coercion. Corrupt entries
 * are dropped, corrupt iq reads the 50 default, corrupt pass reads 0; valid inputs are
 * byte-identical (anchor). Nothing fabricates a player, score, turnover or decision.
 */
import { crashOffer, setScreenOffer, cutOffer, spaceOffer, organizeOffer, offenseFacts, playSpacePossession, playOrganizePossession, organizeValue } from "../js/reborn/offenseMoves.js";
import { playScreenPossession, playSpotPossession } from "../js/reborn/teamplay.js";

const b359Floor = () => [
  man("me", { pos: "C", playPos: "C", rebound: 80, offReb: 80, paint: 70, three: 40, handle: 40, pass: 40 }),
  man("handler", { pos: "PG", playPos: "PG", handle: 90, pass: 85, three: 70, paint: 60 }),
  man("scorer", { three: 90, paint: 80, handle: 60, pass: 60, iq: 66 }),
  man("wing", { pos: "SF", playPos: "SF", three: 85, threeTend: 50, paint: 65, handle: 50, pass: 55 }),
  man("big2", { pos: "PF", playPos: "PF", rebound: 75, paint: 65, handle: 30, pass: 35 }),
];
const b359Sim = (floor) => ({ youSide: "home", possession: "home", clock: 60, home: { onCourt: floor, roster: floor }, away: { onCourt: [man("d1")] }, score: { home: 90, away: 90 } });
const b359Offers = (sim) => [crashOffer(sim, "me"), setScreenOffer(sim, "me"), cutOffer(sim, "me"), spaceOffer(sim, "wing"), organizeOffer(sim, "handler"), offenseFacts(sim, "me")];

test("anchor B359: valid offense offers/facts are unchanged", () => {
  const [crash, setscreen, cut, space, organize, facts] = b359Offers(b359Sim(b359Floor()));
  assert.deepEqual(crash, { kind: "crash", rating: 80 });
  assert.equal(setscreen.teammateId, "scorer");
  assert.equal(setscreen.iq, 66);
  assert.equal(cut.teammateId, "handler");
  assert.equal(cut.screenerId, "big2");
  assert.equal(space.kind, "space");
  assert.deepEqual({ kind: organize.kind, rating: organize.rating }, { kind: "organize", rating: 85 });
  assert.deepEqual(facts, { fatigue: 0, fouls: 0, reboundRating: 80, state: "even" });
});

test("offenseMoves offers: null/malformed onCourt entries never throw, offers match the clean floor", () => {
  const clean = b359Offers(b359Sim(b359Floor()));
  const dirtyFloor = [null, ...b359Floor(), "junk", 7, undefined];
  assert.deepEqual(b359Offers(b359Sim(dirtyFloor)), clean, "corrupt entries are dropped, not read or counted toward the floor size");
  for (const badCourt of [null, "junk", 7, {}]) {
    const sim = b359Sim(badCourt);
    assert.deepEqual(b359Offers(sim), [null, null, null, null, null, null], `onCourt=${JSON.stringify(badCourt)} offers nothing, fabricates nobody`);
  }
  const noTeam = { youSide: "home", possession: "home", clock: 60, score: { home: 0, away: 0 } };
  assert.deepEqual(b359Offers(noTeam), [null, null, null, null, null, null], "missing team offers nothing");
});

test("screen/spot/setScreen iq and spot pass: corrupt values read the default, never coerce", () => {
  const floor = b359Floor();
  floor[2] = man("scorer", { three: 90, paint: 80, handle: 60, pass: 60, iq: "90" });
  assert.equal(setScreenOffer(b359Sim(floor), "me").iq, 50, "string iq is not coerced into a sharp screenee");
  floor[2] = man("scorer", { three: 90, paint: 80, handle: 60, pass: 60, iq: Infinity });
  assert.equal(setScreenOffer(b359Sim(floor), "me").iq, 50, "Infinity iq reads the 50 default");
  const spotFloor = [man("me"), man("fake", { pass: "99", iq: Infinity }), man("real", { pass: 80, iq: 70 })];
  const spot = spotOffer(b359Sim(spotFloor), "me");
  assert.equal(spot.teammateId, "real", "string pass does not make him the best passer");
  assert.equal(spot.iq, 70);
  const glue = { strengthByPersonId: {}, build: "shooter", decisionId: "b359", routine: false };
  assert.equal(spotOffer(b359Sim(spotFloor), "me", glue).teammateId, "real", "glue pool scores corrupt pass as 0 too");
  const screenFloor = b359Floor();
  screenFloor[0] = man("me", { pos: "C", playPos: "C", iq: "90" });
  assert.equal(screenOffer(b359Sim(screenFloor), "handler").iq, 50, "screen iq corrupt reads the 50 default");
});

test("teamplay execution: null roster/onCourt entries and corrupt tov never throw or fabricate a turnover", () => {
  const me = man("me", { stats: { tov: 1 } });
  const mate = man("mate", { stats: { tov: "5" } });
  const sim = {
    youSide: "home", score: { home: 90, away: 90 }, autoOffense: true, focusPlay: null, offenseFocusId: null,
    home: { onCourt: [null, me, "junk"], roster: [null, me, mate], gameplan: {} },
    away: { onCourt: [], roster: [] },
    setOffenseFocus() {},
    step() { this.score.home += 2; me.stats.tov = 2; },
  };
  const run = playScreenPossession(sim, { playerId: "me", screenerId: "mate", afterScreen: "roll" });
  assert.deepEqual(run, { points: 2, turnover: true }, "the real turnover counts; the string tov is not concatenated");
  const quiet = { ...sim, score: { home: 90, away: 90 }, home: { onCourt: [me], roster: [null, mate], gameplan: {} }, step() { this.score.home += 3; } };
  assert.deepEqual(playScreenPossession(quiet, { playerId: "me", screenerId: "mate", afterScreen: "roll" }), { points: 3, turnover: false }, "corrupt tov alone fabricates no turnover");
});

test("playSpotPossession: null roster entries never throw; absent man reads zeros, no fabricated passer", () => {
  const me = man("me", { stats: { fga: 0, fgm: 0, pts: 0, ast: 0, tov: 0 } });
  const passer = man("passer", { stats: { ast: 0, tov: 0 } });
  const sim = {
    youSide: "home", score: { home: 90, away: 90 },
    home: { onCourt: [me, passer], roster: [null, me, "junk", passer] },
    away: { onCourt: [], roster: [] },
    setPlayerOrders() {},
    step() { this.score.home += 3; me.stats.fga = 1; me.stats.fgm = 1; me.stats.pts = 3; passer.stats.ast = 1; },
  };
  const run = playSpotPossession(sim, { playerId: "me" });
  assert.equal(run.points, 3);
  assert.equal(run.shot, true);
  assert.equal(run.passer.id, "passer");
  const absent = { ...sim, score: { home: 90, away: 90 }, home: { onCourt: [], roster: [null, "junk"] }, step() {} };
  const none = playSpotPossession(absent, { playerId: "ghost" });
  assert.deepEqual({ points: none.points, shot: none.shot, made: none.made, myPoints: none.myPoints, turnover: none.turnover, passer: none.passer },
    { points: 0, shot: false, made: false, myPoints: 0, turnover: false, passer: null });
});

test("offenseMoves execution: null roster/onCourt entries never throw (space/organize)", () => {
  const floor = b359Floor();
  floor.forEach((p) => { p.stats = { fga: 0, ast: 0, tov: 0 }; p.fatigue = 0; });
  const sim = {
    ...b359Sim([null, ...floor, "junk"]),
    autoOffense: true, focusPlay: null, offenseFocusId: null,
    setOffenseFocus() {},
    step() { this.score.home += 2; floor[3].stats.fga = 1; },
  };
  sim.home.roster = [null, ...floor];
  const space = playSpacePossession(sim, { playerId: "wing", offer: { quality: 0.2 }, cooldowns: null });
  assert.equal(space.points, 2);
  assert.equal(space.touched, true);
  const orgSim = {
    ...b359Sim(floor), score: { home: 90, away: 90 },
    step() { this.score.home += 2; this.organizeUsed = true; floor[1].stats.ast = 1; },
  };
  orgSim.home.roster = [null, ...floor, "junk"];
  const org = playOrganizePossession(orgSim, { playerId: "handler", cooldowns: null });
  assert.deepEqual({ used: org.used, points: org.points, turnover: org.turnover, assisted: org.assisted },
    { used: true, points: 2, turnover: false, assisted: true });
});

/**
 * B360: B359 recorded residual — offenseMoves scorer/rating Number() coercion
 * (scorerScore/glassOf/paintOf/handleOf/passOf/three/rebound). String/Infinity/NaN
 * ratings read the existing default (0, or 50 for offenseFacts reboundRating);
 * valid inputs byte-identical (anchor). Engine quality functions out of scope.
 */
test("anchor B360: valid ratings and organizeValue are unchanged", () => {
  assert.deepEqual(crashOffer(b359Sim(b359Floor()), "me"), { kind: "crash", rating: 80 });
  assert.equal(organizeValue(0.5), 0.045);
  assert.equal(organizeValue(0), -0.015);
  assert.equal(setScreenOffer(b359Sim(b359Floor()), "me").afterScreen, "roll");
});

test("crash/glass + offenseFacts: corrupt offReb/rebound fabricate no eligibility or rating", () => {
  for (const bad of ["90", Infinity, NaN, true]) {
    const floor = [man("me", { offReb: bad, rebound: bad }), man("a", { rebound: 70 }), man("b", { rebound: 65 })];
    assert.equal(crashOffer(b359Sim(floor), "me"), null, `offReb=${String(bad)} is no rebounder`);
    assert.equal(offenseFacts(b359Sim(floor), "me").reboundRating, 50, `offReb=${String(bad)} reads the 50 default`);
  }
  const floor = [man("me", { pos: "C", playPos: "C", offReb: 40, rebound: 40 }), man("fake", { rebound: "99" }), man("inf", { rebound: Infinity }), man("real", { rebound: 90 })];
  assert.deepEqual(crashOffer(b359Sim(floor), "me"), { kind: "crash", rating: 40 }, "corrupt teammate glass does not push the big out of the top two");
});

test("setScreen: corrupt scorer three/paint picks no fake scorer; corrupt own three never pops", () => {
  for (const bad of ["99", Infinity]) {
    const floor = [man("me", { pos: "C", playPos: "C", three: "90", paint: 40 }), man("fake", { three: bad, paint: 0 }), man("real", { three: 90, paint: 80 })];
    const offer = setScreenOffer(b359Sim(floor), "me");
    assert.equal(offer.teammateId, "real", `three=${String(bad)} is not the best scorer`);
    assert.equal(offer.afterScreen, "roll", "string three does not make him a pop screener");
  }
});

test("cut: corrupt paint/handle/rebound fabricate no finisher, handler or screener", () => {
  for (const bad of ["90", Infinity]) {
    const floor = [man("me", { paint: bad, handle: 40 }), man("handler", { handle: 90, paint: 80 }), man("a", { paint: 75, rebound: 70 }), man("b", { paint: 70, rebound: 65 })];
    assert.equal(cutOffer(b359Sim(floor), "me"), null, `paint=${String(bad)} is no finisher`);
  }
  const floor = [man("me", { paint: 70, handle: "99" }), man("fake", { handle: "99", rebound: "99" }), man("handler", { handle: 90, rebound: 10 }), man("big", { handle: 30, rebound: 75 })];
  const offer = cutOffer(b359Sim(floor), "me");
  assert.equal(offer.teammateId, "handler", "string handle is not the ball handler; own string handle does not block the cut");
  assert.equal(offer.screenerId, "big", "string rebound is not the screener");
  assert.equal(offer.rating, 70);
});

test("organize: corrupt pass fabricates no organizer or rating", () => {
  for (const bad of ["90", Infinity, NaN]) {
    const floor = [man("me", { pass: bad }), man("a", { pass: 80 }), man("b", { pass: 75 })];
    assert.equal(organizeOffer(b359Sim(floor), "me"), null, `pass=${String(bad)} is no passer`);
  }
  const floor = [man("me", { pass: 40 }), man("fake", { pass: "99" }), man("inf", { pass: Infinity }), man("real", { pass: 50 })];
  const offer = organizeOffer(b359Sim(floor), "me");
  assert.deepEqual({ kind: offer.kind, rating: offer.rating }, { kind: "organize", rating: 40 }, "corrupt teammate pass does not push him out of the top two");
});

test("organizeValue: corrupt quality reads the 0 default, never coerces or Infinity", () => {
  for (const bad of ["0.5", Infinity, NaN, null, true]) {
    assert.equal(organizeValue(bad), -0.015, `quality=${String(bad)}`);
  }
});
