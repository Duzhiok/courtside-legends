/**
 * B390: corrupt-input guards for js/reborn/loadout.js. Legal inputs stay bit-identical; corrupt ones fall back to the
 * existing empty/unknown/refusal shapes and never fabricate a skill, equipped slot, usage count or XP.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { equipSkill, equippedOf, loadoutOf, recordUsage, syncLoadout, unequipSkill, usageOf } from "../js/reborn/loadout.js";

const OWNED = ["dream_shake", "fadeaway", "stepback", "teardrop"];
const EMPTY = { version: 1, equipped: [], known: [], stats: {}, xp: {}, settled: [] };

test("1. anchor: a legal loadout round-trips bit-identical", () => {
  const player = { loadout: { version: 1, equipped: ["fadeaway"], known: ["fadeaway", "teardrop"], stats: { fadeaway: { u: 3, m: 2 } }, xp: { fadeaway: 40 }, settled: ["g1"] } };
  assert.deepEqual(loadoutOf(player), player.loadout);
  assert.deepEqual(equippedOf(player, OWNED), ["fadeaway", "dream_shake", "stepback"]);
  const l1 = recordUsage(loadoutOf(player), "g2", { fadeaway: { u: 1, m: 1 } });
  assert.deepEqual(usageOf(l1, "fadeaway"), { u: 4, m: 3 });
  assert.equal(l1.xp.fadeaway, 43);
  assert.deepEqual(l1.settled, ["g1", "g2"]);
});

test("2. prototype keys never become skills: equipped/known/stats/xp drop them, equip refuses them", () => {
  const player = { loadout: { equipped: ["__proto__", "constructor", "fadeaway"], known: ["toString", "fadeaway"],
    stats: JSON.parse('{"__proto__":{"u":5,"m":5},"constructor":{"u":2,"m":1},"fadeaway":{"u":1,"m":1}}'),
    xp: JSON.parse('{"__proto__":500,"constructor":300,"fadeaway":40}'), settled: [] } };
  const l = loadoutOf(player);
  assert.deepEqual(l.equipped, ["fadeaway"]);
  assert.deepEqual(l.known, ["fadeaway"]);
  assert.deepEqual(l.stats, { fadeaway: { u: 1, m: 1 } });
  assert.deepEqual(l.xp, { fadeaway: 40 });
  assert.equal(Object.getPrototypeOf(l.stats), Object.prototype);
  assert.deepEqual(equippedOf({}, ["__proto__", "constructor", "toString", "fadeaway"]), ["fadeaway"], "corrupt owned list equips no prototype key");
  assert.equal(equipSkill(l, ["__proto__"], "__proto__").ok, false);
  assert.equal(usageOf(l, "__proto__"), null);
  assert.equal(usageOf({ stats: JSON.parse('{"__proto__":{"u":5,"m":5}}') }, "__proto__"), null);
});

test("3. arrays impersonating player/loadout/stats/xp/sig hold nothing", () => {
  assert.deepEqual(loadoutOf(Object.assign([], { loadout: { equipped: ["fadeaway"] } })), EMPTY);
  assert.deepEqual(loadoutOf({ loadout: Object.assign([], { equipped: ["fadeaway"] }) }), EMPTY);
  assert.deepEqual(loadoutOf({ loadout: { stats: [{ u: 3, m: 2 }], xp: [400] } }), EMPTY, "no fabricated skill \"0\"");
  const settled = recordUsage({ settled: [], stats: {}, xp: {} }, "g1", [{ u: 2, m: 2 }]);
  assert.deepEqual(settled.stats, {});
  assert.deepEqual(settled.xp, {});
  assert.deepEqual(syncLoadout(Object.assign([], { equipped: ["fadeaway"] }), OWNED).equipped, ["dream_shake", "fadeaway", "stepback"]);
  assert.equal(recordUsage(Object.assign([], { settled: [] }), "g1", { fadeaway: { u: 1, m: 1 } }).stats, undefined, "array loadout settles nothing");
});

test("4. counts are real integers: fractions floor, string/boolean/Infinity/NaN makes never fabricate", () => {
  const l = loadoutOf({ loadout: { stats: { a: { u: 2.5, m: 1.5 }, b: { u: "5", m: 5 }, c: { u: 5, m: true }, d: { u: Infinity, m: 1 }, e: { u: -3, m: -1 } } } });
  assert.deepEqual(l.stats, { a: { u: 2, m: 1 }, e: { u: 0, m: 0 } });
  const r = recordUsage({ settled: [], stats: {}, xp: {} }, "g1",
    { a: { u: 2, m: "2" }, b: { u: 2, m: true }, c: { u: 2, m: Infinity }, d: { u: 2, m: NaN }, e: { u: 2.5, m: 1.5 }, f: { u: 0.5, m: 0.5 } });
  assert.deepEqual(r.stats, { a: { u: 2, m: 0 }, b: { u: 2, m: 0 }, c: { u: 2, m: 0 }, d: { u: 2, m: 0 }, e: { u: 2, m: 1 } });
  assert.deepEqual(r.xp, { a: 4, b: 4, c: 4, d: 4, e: 5 }, "XP follows the cleaned counts, f never fired");
  const before = recordUsage({ settled: [], stats: { a: { u: -5, m: -9 }, b: { u: "7", m: "7" }, c: { u: 2, m: 9 } }, xp: {} }, "g1",
    { a: { u: 1, m: 1 }, b: { u: 1, m: 1 }, c: { u: 1, m: 0 } });
  assert.deepEqual(before.stats, { a: { u: 1, m: 1 }, b: { u: 1, m: 1 }, c: { u: 3, m: 2 } }, "corrupt prior counts clamp, never negative or above uses");
});

test("5. duplicate/empty equipped ids cannot fill the slots; settled is deduped and capped", () => {
  assert.deepEqual(syncLoadout({ equipped: ["dream_shake", "dream_shake", "dream_shake"], known: ["dream_shake", "fadeaway"] }, OWNED).equipped,
    ["dream_shake", "stepback", "teardrop"], "one move, one slot; known-but-unequipped stays waiting, new moves take the free slots");
  assert.deepEqual(equippedOf({}, ["", "fadeaway"]), ["fadeaway"]);
  assert.equal(equipSkill(loadoutOf({}), ["fadeaway"], "").reason, "not-owned");
  assert.equal(unequipSkill(syncLoadout(loadoutOf({}), OWNED), OWNED, 42).reason, "not-equipped");
  const many = loadoutOf({ loadout: { settled: [...Array(200).fill("g"), "h"] } });
  assert.deepEqual(many.settled, ["g", "h"]);
});

test("6. a non-string gameKey settles nothing (it could never be remembered, so XP would double-count)", () => {
  const base = { settled: [], stats: {}, xp: {} };
  for (const key of [123, true, {}, { toString: () => "g1" }, null, undefined]) {
    assert.equal(recordUsage(base, key, { fadeaway: { u: 1, m: 1 } }), base, `gameKey ${String(key)} refused`);
  }
  const once = recordUsage(base, "g1", { fadeaway: { u: 1, m: 1 } });
  assert.equal(recordUsage(once, "g1", { fadeaway: { u: 1, m: 1 } }), once, "string key still idempotent");
});

test("7. throwing getters are isolated per field/entry, never thrown through", () => {
  const boom = { get() { throw new Error("boom"); } };
  assert.deepEqual(loadoutOf({ get loadout() { throw new Error("boom"); } }), EMPTY);
  const partial = loadoutOf({ loadout: { equipped: ["fadeaway"], get stats() { throw new Error("boom"); }, xp: { fadeaway: 40 } } });
  assert.deepEqual(partial.equipped, ["fadeaway"], "one bad field does not poison the rest");
  assert.deepEqual(partial.stats, {});
  assert.deepEqual(partial.xp, { fadeaway: 40 });
  const entry = loadoutOf({ loadout: { stats: { a: Object.defineProperty({}, "u", boom), fadeaway: { u: 1, m: 1 } } } });
  assert.deepEqual(entry.stats, { fadeaway: { u: 1, m: 1 } });
  assert.deepEqual(syncLoadout({ get equipped() { throw new Error("boom"); }, known: ["fadeaway"] }, OWNED).equipped,
    ["dream_shake", "stepback", "teardrop"]);
  const r = recordUsage({ settled: [], stats: {}, xp: {} }, "g1",
    { a: Object.defineProperty({}, "u", boom), fadeaway: { u: 1, m: 1 } });
  assert.deepEqual(r.stats, { fadeaway: { u: 1, m: 1 } });
  assert.equal(usageOf({ get stats() { throw new Error("boom"); } }, "fadeaway"), null);
});

test("8. usageOf returns only a real count record; frozen loadouts settle without mutation", () => {
  assert.equal(usageOf({ stats: { a: { u: "5", m: true } } }, "a"), null);
  assert.equal(usageOf({ stats: { a: "x" } }, "a"), null);
  assert.deepEqual(usageOf({ stats: { a: { u: 2.5, m: 9 } } }, "a"), { u: 2, m: 2 });
  const frozen = Object.freeze({ settled: Object.freeze([]), stats: Object.freeze({}), xp: Object.freeze({}), equipped: Object.freeze(["fadeaway"]), known: Object.freeze(["fadeaway"]) });
  const r = recordUsage(frozen, "g1", { fadeaway: { u: 1, m: 1 } });
  assert.deepEqual(r.stats, { fadeaway: { u: 1, m: 1 } });
  assert.deepEqual(syncLoadout(frozen, OWNED).equipped, ["fadeaway", "dream_shake", "stepback"]);
});
