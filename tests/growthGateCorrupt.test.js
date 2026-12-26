// B397: corrupt-input review of growthShape.js + growthPaths.js + competitiveGate.js.
// Corrupted saves / malformed inputs must never throw and never fabricate growth,
// ratings or unlocks; valid inputs stay byte-identical (anchor test first).
import test from "node:test";
import assert from "node:assert/strict";
import { validEpiphany, validGrowth } from "../js/career/growthShape.js";
import { applyGrowth } from "../js/data/growthPaths.js";
import {
  competitivePlayersNeeded,
  competitiveRosterCount,
  competitiveUnlocked,
} from "../js/data/competitiveGate.js";

const boom = () => { throw new Error("boom"); };
const throwing = (obj, key) => Object.defineProperty(obj, key, { enumerable: true, get: boom });

test("anchor: valid growth/epiphany shapes, growth application and gate counts unchanged", () => {
  assert.equal(validGrowth(undefined), true);
  assert.equal(validGrowth({}), true);
  assert.equal(validGrowth({ jamesle01: { year: 2026, xp: 40, levels: 1, deltas: { three: 1 } } }), true);
  assert.equal(validGrowth({ jamesle01: { year: 2026, xp: 0, levels: 0, deltas: {} } }), true);
  assert.equal(validEpiphany(undefined), true);
  assert.equal(validEpiphany({ a01: { form: [{ min: 30, pts: 1 }], learned: ["thief"] } }), true);
  const card = { three: 90, mid: 80, scoring: 99, pass: 70 };
  assert.equal(applyGrowth(card, { path: "shooter", levels: 3 }), card);
  assert.deepEqual(card, { three: 93, mid: 83, scoring: 100, pass: 70, growthLevel: 3 });
  const capped = { three: 50, mid: null, scoring: 50 };
  applyGrowth(capped, { path: "shooter", levels: 15 });
  assert.deepEqual(capped, { three: 60, mid: null, scoring: 60, growthLevel: 10 });
  const idle = { three: 50 };
  applyGrowth(idle, { path: "shooter", levels: 0 });
  applyGrowth(idle, null);
  applyGrowth(idle, { path: "nope", levels: 5 });
  assert.deepEqual(idle, { three: 50 });
  // Duplicate ids are legitimate copies (addCopy) and still count toward the roster.
  const copies = { playerIds: ["a", "a", "b", "c", "d", "e", "f", "g"] };
  assert.equal(competitiveRosterCount(copies), 8);
  assert.equal(competitiveUnlocked(copies), true);
  assert.equal(competitivePlayersNeeded({ playerIds: ["a", "b"] }), 6);
});

test("validGrowth/validEpiphany: throwing getters and proxies read as invalid, never throw", () => {
  assert.equal(validGrowth(throwing({}, "a01")), false);
  assert.equal(validGrowth({ a01: throwing({ year: 2026, levels: 0, deltas: {} }, "xp") }), false);
  assert.equal(validGrowth({ a01: { year: 2026, xp: 0, levels: 0, deltas: throwing({}, "three") } }), false);
  assert.equal(validEpiphany(throwing({}, "a01")), false);
  assert.equal(validEpiphany({ a01: throwing({ learned: [] }, "form") }), false);
  assert.equal(validEpiphany({ a01: { form: [throwing({}, "min")], learned: [] } }), false);
  const proxy = new Proxy({}, { ownKeys: boom });
  assert.equal(validGrowth(proxy), false);
  assert.equal(validEpiphany(proxy), false);
});

test("validEpiphany: an empty game line is not a game", () => {
  assert.equal(validEpiphany({ a01: { form: [{}], learned: [] } }), false);
  assert.equal(validEpiphany({ a01: { form: [{ min: 0 }], learned: [] } }), true);
});

test("applyGrowth: prototype-key and non-string paths fabricate nothing and never throw", () => {
  for (const path of ["constructor", "toString", "__proto__", "hasOwnProperty", 42, null, ["shooter"], { toString: () => "shooter" }]) {
    const card = { three: 90, mid: 80, scoring: 70 };
    assert.equal(applyGrowth(card, { path, levels: 5 }), card);
    assert.deepEqual(card, { three: 90, mid: 80, scoring: 70 }, String(path));
  }
});

test("applyGrowth: coerced levels fabricate no growth", () => {
  for (const levels of ["5", true, Infinity, [5], 2.5, { valueOf: () => 5 }, NaN]) {
    const card = { three: 90, mid: 80, scoring: 70 };
    applyGrowth(card, { path: "shooter", levels });
    assert.deepEqual(card, { three: 90, mid: 80, scoring: 70 }, String(levels));
  }
});

test("applyGrowth: coerced ratings are left untouched, real ratings still grow", () => {
  const card = { three: "90", mid: true, scoring: Infinity };
  applyGrowth(card, { path: "shooter", levels: 3 });
  assert.deepEqual(card, { three: "90", mid: true, scoring: Infinity, growthLevel: 3 });
  const nan = { three: NaN, mid: [80], scoring: -5 };
  applyGrowth(nan, { path: "shooter", levels: 3 });
  assert.equal(Number.isNaN(nan.three), true);
  assert.deepEqual(nan.mid, [80]);
  assert.equal(nan.scoring, -5);
});

test("applyGrowth: non-record/frozen/throwing players and growth never throw, no partial write", () => {
  assert.equal(applyGrowth(null, { path: "shooter", levels: 3 }), null);
  assert.equal(applyGrowth(undefined, { path: "shooter", levels: 3 }), undefined);
  assert.equal(applyGrowth("card", { path: "shooter", levels: 3 }), "card");
  const frozen = Object.freeze({ three: 90, mid: 80, scoring: 70 });
  assert.equal(applyGrowth(frozen, { path: "shooter", levels: 3 }), frozen);
  assert.deepEqual(frozen, { three: 90, mid: 80, scoring: 70 });
  const sealed = Object.seal({ three: 90, mid: 80, scoring: 70 });
  applyGrowth(sealed, { path: "shooter", levels: 3 });
  assert.deepEqual(sealed, { three: 90, mid: 80, scoring: 70 });
  const getterCard = throwing({ mid: 80, scoring: 70 }, "three");
  applyGrowth(getterCard, { path: "shooter", levels: 3 });
  assert.equal(getterCard.mid, 80);
  assert.equal("growthLevel" in getterCard, false);
  const card = { three: 90, mid: 80, scoring: 70 };
  applyGrowth(card, throwing({ levels: 3 }, "path"));
  applyGrowth(card, throwing({ path: "shooter" }, "levels"));
  assert.deepEqual(card, { three: 90, mid: 80, scoring: 70 });
});

test("competitiveGate: holes and non-string entries unlock nothing; throwing account reads locked", () => {
  assert.equal(competitiveRosterCount({ playerIds: new Array(8) }), 0);
  assert.equal(competitiveUnlocked({ playerIds: [null, null, null, null, null, null, null, null] }), false);
  assert.equal(competitiveUnlocked({ playerIds: [1, 2, 3, 4, 5, 6, 7, 8] }), false);
  assert.equal(competitiveUnlocked({ playerIds: ["", "", "", "", "", "", "", ""] }), false);
  assert.equal(competitiveRosterCount({ playerIds: ["a", null, "b", 3, ""] }), 2);
  assert.equal(competitivePlayersNeeded({ playerIds: new Array(8) }), 8);
  const acct = throwing({}, "playerIds");
  assert.equal(competitiveRosterCount(acct), 0);
  assert.equal(competitiveUnlocked(acct), false);
  assert.equal(competitivePlayersNeeded(acct), 8);
  const proxyIds = new Proxy([], { get: boom });
  assert.equal(competitiveRosterCount({ playerIds: proxyIds }), 0);
});
