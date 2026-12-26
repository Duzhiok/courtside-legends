/**
 * B388: corrupt-input guards for js/reborn/skillPrep.js (the B387 recorded
 * residual: prepBlocker/paidOf prototype-key lookups exposed to direct
 * callers, plus the same-family audit of the whole file). Valid inputs stay
 * byte-identical; corrupt inputs fall back to the existing
 * default/empty/unknown/refusal shape and never fabricate a skill, level,
 * points, progress or blocker result.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  clearPrep,
  paidOf,
  prepBlocker,
  prepCost,
  prepare,
  preparedList,
  prepStateOf,
  refundOwnedPrep,
  refundPrep,
} from "../js/reborn/skillPrep.js";
import { fragmentLedger } from "../js/reborn/fragments.js";

const save = (balance = 5, extra = {}) => ({
  player: { fragments: { balance, history: [] }, ...extra },
});
const withPrep = (byId, balance = 5) => save(balance, { skillPrep: { version: 1, byId } });
const PROTO_KEYS = ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"];

test("anchor: valid preparation, blockers and refunds are unchanged", () => {
  const a = prepare(save(5), new Set(), "glove");
  assert.equal(paidOf(a, "glove"), 1);
  assert.equal(fragmentLedger(a).balance, 4);
  assert.deepEqual(preparedList(a), [{ skillId: "glove", paid: 1, cost: 2 }]);
  assert.equal(prepBlocker(a, new Set(["glove"]), "glove"), "owned");
  assert.equal(prepBlocker(save(0), new Set(), "glove"), "short");
  const full = prepare(a, new Set(), "glove");
  assert.equal(prepBlocker(full, new Set(), "glove"), "full");
  assert.equal(refundPrep(full, "glove"), 2);
  assert.equal(fragmentLedger(full).balance, 5, "the fragments come back once");
  assert.equal(refundPrep(full, "glove"), 0, "and only once");
  assert.equal(prepCost("glove"), 2);
  assert.equal(prepCost("not_a_skill"), 0);
});

test("prototype keys are unknown skills, never a fabricated full/prepared row", () => {
  for (const id of PROTO_KEYS) {
    assert.equal(prepBlocker(save(5), new Set(), id), "unknown", id);
    assert.equal(prepCost(id), 0, id);
    assert.equal(paidOf(save(5), id), 0, id);
    assert.throws(() => prepare(save(5), new Set(), id), /unavailable: unknown/, id);
  }
  const dirty = withPrep({ constructor: { paid: 2 }, toString: { paid: 2 }, glove: { paid: 1 } });
  Object.defineProperty(dirty.player.skillPrep.byId, "__proto__", { value: { paid: 2 }, enumerable: true });
  assert.deepEqual(prepStateOf(dirty), { version: 1, byId: { glove: { paid: 1 } } });
  assert.deepEqual(preparedList(dirty), [{ skillId: "glove", paid: 1, cost: 2 }]);
  assert.equal(clearPrep(dirty, "constructor"), 0);
  assert.equal(refundPrep(dirty, "toString"), 0);
});

test("paid only counts as a real whole number, never coerced", () => {
  for (const paid of ["2", true, Infinity, NaN, 2.5, -1, 0, null, [2], { valueOf: () => 2 }]) {
    assert.equal(paidOf(withPrep({ glove: { paid } }), "glove"), 0, String(paid));
  }
  assert.equal(prepBlocker(withPrep({ glove: { paid: "2" } }), new Set(), "glove"), null, "a string paid does not fabricate full");
  assert.equal(paidOf(withPrep({ glove: { paid: 99 } }), "glove"), 2, "overpay still clamps to the price");
  assert.deepEqual(preparedList(withPrep({ glove: { paid: "1" }, death_wrap: { paid: true } })), []);
});

test("a corrupt owned set fabricates no owned blocker and throws nothing", () => {
  for (const owned of [null, undefined, ["glove"], "glove", 42, {}]) {
    assert.equal(prepBlocker(save(5), owned, "glove"), null, String(owned));
  }
  const r = withPrep({ glove: { paid: 1 } });
  assert.deepEqual(refundOwnedPrep(r, null), []);
  assert.equal(paidOf(r, "glove"), 1, "nothing was refunded on corrupt ownership");
  assert.deepEqual(refundOwnedPrep(r, new Set(["glove"])), [{ skillId: "glove", paid: 1 }]);
});

test("non-string skill ids and throwing reads fall back, never fabricate", () => {
  for (const id of [123, true, null, undefined, { toString: () => "glove" }, ["glove"]]) {
    assert.equal(prepBlocker(save(5), new Set(), id), "unknown", String(id));
    assert.equal(prepCost(id), 0, String(id));
    assert.equal(paidOf(withPrep({ glove: { paid: 1 } }), id), 0, String(id));
  }
  const throwingId = { toString() { throw new Error("boom"); } };
  assert.equal(prepBlocker(save(5), new Set(), throwingId), "unknown");
  const throwingPlayer = { get player() { throw new Error("boom"); } };
  assert.deepEqual(prepStateOf(throwingPlayer), { version: 1, byId: {} });
  assert.equal(paidOf(throwingPlayer, "glove"), 0);
  assert.equal(prepBlocker(throwingPlayer, new Set(), "glove"), "short");
  const throwingPaid = withPrep({ glove: { get paid() { throw new Error("boom"); } }, death_wrap: { paid: 1 } });
  assert.deepEqual(preparedList(throwingPaid), [{ skillId: "death_wrap", paid: 1, cost: 4 }], "one throwing entry does not poison the rest");
});

test("arrays masquerading as records hold no preparation", () => {
  const rebornArray = [];
  rebornArray.player = { skillPrep: { byId: { glove: { paid: 1 } } } };
  assert.equal(paidOf(rebornArray, "glove"), 0);
  const playerArray = [];
  playerArray.skillPrep = { byId: { glove: { paid: 1 } } };
  playerArray.fragments = { balance: 5, history: [] };
  assert.equal(paidOf({ player: playerArray }, "glove"), 0);
  const byIdArray = [];
  byIdArray.glove = { paid: 1 };
  assert.equal(paidOf(save(5, { skillPrep: { byId: byIdArray } }), "glove"), 0);
  const entryArray = [];
  entryArray.paid = 1;
  assert.equal(paidOf(withPrep({ glove: entryArray }), "glove"), 0);
  assert.deepEqual(prepStateOf(null), { version: 1, byId: {} });
  assert.deepEqual(prepStateOf("save"), { version: 1, byId: {} });
});

test("uncloneable and frozen saves take the existing refusal shape", () => {
  assert.throws(() => prepare(save(5, { fn: () => 1 }), new Set(), "glove"), /unavailable: unknown/);
  const frozen = withPrep({ glove: { paid: 1 } });
  Object.freeze(frozen.player);
  assert.equal(clearPrep(frozen, "glove"), 0, "a frozen save clears nothing and throws nothing");
  assert.equal(refundPrep(frozen, "glove"), 0);
  assert.equal(fragmentLedger(frozen).balance, 5, "no fragments fabricated");
  assert.deepEqual(refundOwnedPrep(frozen, new Set(["glove"])), []);
});
