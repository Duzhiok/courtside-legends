/**
 * B396: corrupt-input guards for js/reborn/skillStage.js + js/reborn/activeSkills.js.
 * A prototype key, a coerced string/boolean/Infinity, a non-record/array/null entry, a throwing
 * getter or a frozen save must never fabricate a stage, a notice, a move, a boost, fatigue or a
 * value - and must never throw. Valid inputs stay bit-identical (the anchor test pins them).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { collectReadyNotices, masterySourceOf, noticeStateOf, skillStage } from "../js/reborn/skillStage.js";
import { boxFactor, createCooldowns, defenseMovesFor, defenseMovesOf, fatigueAfter, moveEngine, moveValue, offenseMovesFor, requestFor } from "../js/reborn/activeSkills.js";

const card = { skills: [], age: 22, heightCm: 211, speed: 80, stamina: 85, steal: 60, block: 80, strength: 88, paint: 72, rebound: 72, intangibles: { motor: 80 } };
const save = (extra = {}) => ({ player: { fragments: { balance: 5, history: [] }, ...extra } });
const boom = () => { throw new Error("boom"); };

test("anchor: valid inputs are bit-identical", () => {
  const r = save({ skillPrep: { version: 1, byId: { glove: { paid: 2 } } } });
  assert.deepEqual(skillStage(r, card, "glove"), { stage: "ready", paid: 2, cost: 2, left: 0, blocker: null });
  assert.deepEqual(collectReadyNotices(r, card), [{ skillId: "glove", paid: 2, cost: 2, left: 0 }]);
  assert.deepEqual(collectReadyNotices(r, card), [], "announced once");
  assert.deepEqual(r.player.skillNotice, { ready: ["glove"] });
  assert.equal(masterySourceOf(save({ skillTree: { unlocked: [{ skillId: "glove", source: "mentor" }] } }), "glove"), "mentor");
  assert.deepEqual(defenseMovesOf(["thief"]), [{ move: "press", skill: "thief", boost: 0.1 }]);
  assert.equal(offenseMovesFor(["dime_dropper"])[1].skill, "dime_dropper");
  assert.deepEqual(requestFor("h", { move: "press", skill: "thief", boost: 0.1 }), { playerId: "h", id: "press", skill: "thief", stealBoost: 0.1 });
  assert.equal(requestFor("h", { move: "box", skill: null, boost: 0.05 }, { defReb: 90 }).teamDelta, -0.05 * boxFactor(90));
  assert.equal(fatigueAfter(40, "press"), 45);
  assert.equal(fatigueAfter(98, "rim"), 100);
  assert.equal(boxFactor(90), 1.4);
  assert.equal(boxFactor(undefined), boxFactor(50));
  assert.equal(moveEngine("press"), "requestedDefense");
  const cd = createCooldowns();
  cd.start("press");
  assert.deepEqual([cd.ready("press"), cd.left("press")], [false, 8]);
  cd.tick();
  assert.equal(cd.left("press"), 7);
  assert.equal(moveValue("press", { stealRating: 50, fatigue: 0, fouls: 0, state: "" }, { boost: 0.1, applies: 0.8 }), 0.143);
});

test("skillStage: prototype / non-string / throwing skill ids are just unknown, never a fabricated node", () => {
  for (const id of ["__proto__", "toString", "constructor", "bogus", 5, null, undefined, true, Symbol("s"), { toString: boom }]) {
    assert.deepEqual(skillStage(save(), card, id), { stage: "blocked", paid: 0, cost: 0, left: 0, blocker: "unknown" }, String(typeof id));
  }
  assert.equal(masterySourceOf(save(), "__proto__"), null);
  assert.equal(masterySourceOf(null, "glove"), null);
});

test("noticeStateOf: throwing getters and non-record chains read as no notices, duplicates/empties dropped", () => {
  assert.deepEqual(noticeStateOf({ get player() { boom(); } }), { ready: [] });
  assert.deepEqual(noticeStateOf({ player: { skillNotice: { get ready() { boom(); } } } }), { ready: [] });
  assert.deepEqual(noticeStateOf({ player: [{ skillNotice: { ready: ["glove"] } }] }), { ready: [] }, "array player is no player");
  assert.deepEqual(noticeStateOf({ player: { skillNotice: ["glove"] } }), { ready: [] }, "array ledger is no ledger");
  assert.deepEqual(noticeStateOf({ player: { skillNotice: { ready: ["glove", "glove", "", 5, null, {}] } } }), { ready: ["glove"] });
  assert.deepEqual(noticeStateOf(null), { ready: [] });
});

test("collectReadyNotices: non-record / frozen / throwing saves announce nothing and never throw", () => {
  for (const reborn of [null, 5, "x", [], { player: "x" }, { player: 5 }, { player: [] }, { get player() { boom(); } }]) {
    assert.deepEqual(collectReadyNotices(reborn, card), []);
  }
  const frozen = { player: Object.freeze({ fragments: { balance: 5, history: [] }, skillPrep: { version: 1, byId: { glove: { paid: 2 } } } }) };
  assert.deepEqual(collectReadyNotices(frozen, card), [], "a notice that cannot be recorded is not announced (it would repeat every refresh)");
  const throwingCard = { ...card, get steal() { boom(); } };
  assert.deepEqual(collectReadyNotices(save({ skillPrep: { version: 1, byId: { glove: { paid: 2 } } } }), throwingCard), [], "an unreadable card isolates to no notices");
});

test("movesOf/For: non-array skills and prototype ids fabricate no move", () => {
  for (const skills of [5, {}, "thief", true]) {
    assert.deepEqual(defenseMovesOf(skills), []);
    assert.equal(offenseMovesFor(skills).every((m) => m.base), true);
    assert.equal(defenseMovesFor(skills).every((m) => m.base), true);
  }
  assert.deepEqual(defenseMovesOf(["__proto__", "toString", "constructor", null, 5, {}]), []);
  assert.equal(offenseMovesFor(["__proto__", "constructor"]).every((m) => m.base), true);
  assert.deepEqual(defenseMovesOf(["__proto__", "thief"]), [{ move: "press", skill: "thief", boost: 0.1 }]);
});

test("cooldowns: unknown/prototype moves start nothing and read as ready with 0 left", () => {
  const cd = createCooldowns();
  for (const move of ["bogus", "__proto__", "toString", "constructor", null, 5, {}]) {
    cd.start(move);
    assert.equal(cd.ready(move), true, String(move));
    assert.equal(cd.left(move), 0, String(move));
  }
  cd.start("press");
  assert.equal(cd.left("press"), 8, "real moves still cool down");
});

test("requestFor: unknown/prototype/non-record moves are no request; coerced boosts fabricate nothing", () => {
  for (const req of [null, undefined, 5, "press", [], { move: "bogus", skill: null, boost: 0.1 }, { move: "__proto__", skill: null, boost: 0.1 }, { move: "toString", skill: null, boost: 0.1 }, { move: "setscreen", skill: null, boost: 0 }]) {
    assert.equal(requestFor("h", req), null, JSON.stringify(req));
  }
  assert.deepEqual(requestFor("h", { move: "press", skill: null, boost: "0.1" }), { playerId: "h", id: "press", skill: null, stealBoost: 0 });
  assert.deepEqual(requestFor("h", { move: "press", skill: {}, boost: true }), { playerId: "h", id: "press", skill: null, stealBoost: 0 });
  assert.equal(requestFor("h", { move: "box", skill: null, boost: Infinity }, { defReb: 90 }).teamDelta, 0);
  assert.equal(requestFor("h", { move: "box", skill: null, boost: 0.05 }, { defReb: "90" }).teamDelta, -0.05 * boxFactor(50), "a string rating is an unknown rating");
  assert.equal(requestFor("h", { move: "crash", skill: null, boost: 0.05 }, { get offReb() { boom(); } }).teamDelta, 0.05 * boxFactor(50), "a throwing getter is an unknown rating");
  assert.equal(moveEngine("__proto__"), undefined);
  assert.equal(moveEngine("bogus"), undefined);
});

test("fatigueAfter/boxFactor: coerced numbers fabricate no fatigue and no glass factor", () => {
  assert.equal(fatigueAfter("50", "press"), 5);
  assert.equal(fatigueAfter(true, "press"), 5);
  assert.equal(fatigueAfter(Infinity, "press"), 5);
  assert.equal(fatigueAfter(-50, "press"), 5, "negative fatigue is no fatigue");
  assert.equal(fatigueAfter(40, "bogus"), 40, "an unknown move charges nothing");
  assert.equal(fatigueAfter(40, "__proto__"), 40);
  assert.equal(boxFactor("90"), boxFactor(50));
  assert.equal(boxFactor(true), boxFactor(50));
  assert.equal(boxFactor(Infinity), boxFactor(50));
  assert.equal(boxFactor(-Infinity), boxFactor(50));
});

test("moveValue: unknown moves, non-record facts/options and coerced numbers are worth the stay-home 0 / honest defaults", () => {
  const facts = { stealRating: 50, fatigue: 0, fouls: 0, state: "" };
  const opts = { boost: 0.1, applies: 0.8 };
  for (const move of ["bogus", "__proto__", "toString", null, 5]) assert.equal(moveValue(move, facts, opts), 0, String(move));
  assert.equal(moveValue("press", null, opts), moveValue("press", {}, opts));
  assert.equal(moveValue("press", facts, null), 0);
  assert.equal(moveValue("press", facts, { boost: "0.1", applies: "0.8" }), 0);
  assert.equal(moveValue("press", facts, { boost: Infinity, applies: 0.8 }), 0);
  assert.equal(moveValue("press", { stealRating: "90", fatigue: "80", fouls: "5" }, opts), 0.143, "string facts are unknown facts");
  assert.equal(moveValue("press", { ...facts, fouls: Infinity }, opts), 0.143);
  assert.equal(moveValue("press", { ...facts, fouls: 100 }, opts), moveValue("press", { ...facts, fouls: 6 }, opts), "fouls past a foul-out are capped there");
  assert.equal(moveValue("press", { get stealRating() { boom(); } }, opts), moveValue("press", {}, opts));
});
