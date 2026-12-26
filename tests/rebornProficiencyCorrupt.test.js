/**
 * B393: corrupt-input guards for js/reborn/proficiency.js. Corrupt/malformed
 * save or input data must never throw, never fabricate XP/level/boost, and
 * never coerce strings/booleans into numbers; legal inputs stay bit-identical.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  PROFICIENCY_LEVELS, addGameXp, boostOf, gameXp, levelOf, levelUps, levelsMap, progressOf,
} from "../js/reborn/proficiency.js";

const bomb = (obj, key) => Object.defineProperty(obj, key, { enumerable: true, get() { throw new Error("boom"); } });

test("anchor: legal inputs are bit-identical, prototype own keys keep their XP (B339)", () => {
  assert.equal(gameXp({ u: 2, m: 2 }), 6);
  assert.deepEqual(addGameXp({ a: 10 }, { a: { u: 2, m: 1 } }, { skillId: "a", multiplier: 1.5 }), { a: 18 });
  assert.deepEqual(addGameXp({}, { constructor: { u: 2, m: 2 } }), { constructor: 6 });
  const proto = addGameXp({}, JSON.parse('{"__proto__":{"u":2,"m":2}}'));
  assert.equal(Object.hasOwn(proto, "__proto__"), true);
  assert.equal(proto.__proto__, 6);
  assert.equal({}.polluted, undefined);
  assert.deepEqual(levelUps({ a: 90 }, { a: 100, b: 0 }), [{ skillId: "a", from: 1, to: 2 }]);
  assert.deepEqual(levelsMap({ a: 400 }, ["a", "b"]), { a: 3 });
  assert.equal(progressOf(130).boost, 0.01);
  assert.equal(boostOf(5), 0.04);
});

test("gameXp: string/boolean/Infinity counts coerce to nothing; throwing getters isolated per field", () => {
  for (const bad of [{ u: "2", m: 2 }, { u: true, m: true }, { u: Infinity, m: 2 }, { u: 2, m: "2" }, "x", 42, [2, 2]]) {
    assert.equal(gameXp(bad), bad?.u === 2 ? 4 : 0, JSON.stringify(bad));
  }
  assert.equal(gameXp(bomb({ m: 2 }, "u")), 0, "throwing u getter is no use, not a crash");
  assert.equal(gameXp(bomb({ u: 2 }, "m")), 4, "throwing m getter loses only the makes");
});

test("addGameXp: a corrupt multiplier is no boost — huge finite values neither wipe nor fabricate XP", () => {
  const sig = { a: { u: 2, m: 2 } };
  for (const multiplier of [Infinity, 1e308, 1e100, 100, "1.5", true, NaN, 0.5, -2]) {
    assert.deepEqual(addGameXp({ a: 100 }, sig, { skillId: "a", multiplier }), { a: 106 }, String(multiplier));
  }
  assert.deepEqual(addGameXp({ a: 100 }, sig, bomb({ skillId: "a" }, "multiplier")), { a: 106 }, "throwing multiplier getter");
  assert.deepEqual(addGameXp({ a: 100 }, sig, bomb({ multiplier: 1.5 }, "skillId")), { a: 106 }, "throwing skillId getter");
});

test("addGameXp: corrupt stored XP never eats a real gain; throwing entries isolated per entry", () => {
  assert.deepEqual(addGameXp({ a: -1000 }, { a: { u: 2, m: 2 } }), { a: 6 }, "negative stored XP clamps to 0 before the gain");
  assert.deepEqual(addGameXp({ a: "900" }, { a: { u: 2, m: 2 } }), { a: 6 }, "string stored XP is 0, not 900");
  const xp = bomb({ a: 10, b: 20 }, "b");
  assert.deepEqual(addGameXp(xp, { a: { u: 1, m: 0 } }), { a: 12 }, "throwing untouched entry dropped, the rest settles");
  const sig = bomb({ a: { u: 1, m: 0 } }, "b");
  assert.deepEqual(addGameXp({ a: 10 }, sig), { a: 12 }, "throwing sig entry skipped, the rest settles");
  assert.deepEqual(addGameXp(Object.freeze({ a: 10 }), { a: { u: 1, m: 0 } }), { a: 12 }, "frozen map settles into a new map");
  assert.deepEqual(addGameXp([10], { a: { u: 1, m: 0 } }), { a: 2 }, "array xp map is empty");
  assert.deepEqual(addGameXp({ a: 10 }, [{ u: 2, m: 2 }]), { a: 10 }, "array sig settles nothing");
});

test("levelUps/levelsMap: throwing getters never throw and never fabricate a level-up", () => {
  const after = bomb({ a: 1500 }, "b");
  assert.deepEqual(levelUps({ a: 0 }, after), [{ skillId: "a", from: 1, to: 5 }], "throwing after-entry skipped");
  const before = bomb({}, "a");
  assert.deepEqual(levelUps(before, { a: 1500 }), [], "unreadable before never fabricates an announcement");
  assert.deepEqual(levelUps({ a: "1500" }, { a: 100 }), [{ skillId: "a", from: 1, to: 2 }], "string XP is level 1");
  const xp = bomb({ a: 400 }, "b");
  assert.deepEqual(levelsMap(xp, ["a", "b"]), { a: 3 }, "throwing xp entry skipped");
  const owned = ["a", "b"];
  bomb(owned, "1");
  assert.deepEqual(levelsMap({ a: 400, b: 400 }, owned), { a: 3 }, "throwing owned element skipped");
  assert.deepEqual(levelsMap({ a: 400 }, "a"), {}, "string owned is not a list");
  assert.deepEqual(levelsMap({ a: "1500" }, ["a"]), {}, "string XP grants no level");
  assert.deepEqual(levelsMap(null, null), {});
});

test("levelOf/progressOf/boostOf: strings/booleans/Infinity never coerce into a level or boost", () => {
  for (const bad of ["1500", true, Infinity, NaN, null, undefined, {}, []]) {
    assert.equal(levelOf(bad), 1, String(bad));
    assert.equal(progressOf(bad).level, 1, String(bad));
    assert.equal(boostOf(bad), 0, String(bad));
  }
  assert.equal(boostOf("5"), 0);
});

test("the level table itself cannot be rewritten through a returned row", () => {
  for (const row of PROFICIENCY_LEVELS) assert.equal(Object.isFrozen(row), true);
  try { progressOf(0).name.xp = 0; } catch { /* frozen in strict mode */ }
  try { PROFICIENCY_LEVELS[4].xp = 0; } catch { /* frozen in strict mode */ }
  assert.equal(levelOf(0), 1);
  assert.equal(levelOf(1499), 4);
  assert.deepEqual(PROFICIENCY_LEVELS.map((l) => l.xp), [0, 100, 300, 700, 1500]);
});
