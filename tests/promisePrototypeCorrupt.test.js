/**
 * B342: corrupt-save prototype keys in the promise stores. A coaching promise
 * whose kind is an Object.prototype member ("constructor", "toString", ...)
 * must read as an unknown kind and stay open -- never settle as a fabricated
 * "kept"/"broken", and never throw. effectsForType must fall back to the
 * documented "inbox" table for prototype keys, not return an inherited
 * function/prototype.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { settleCoachingPromises } from "../js/career/promiseEngine.js";
import { effectsForType, PROMISE_EFFECTS } from "../js/career/promiseEffects.js";

test("anchor: a real coaching kind still settles kept/broken exactly once", () => {
  const state = { promises: [{ id: "p1", kind: "star-touches", status: "open", threshold: 3, text: "t" }] };
  const kept = settleCoachingPromises(state, { starAttempts: 3 }, { at: 10 });
  assert.equal(kept.state.promises[0].status, "kept");
  assert.equal(kept.settled.length, 1);
  const broken = settleCoachingPromises(state, { starAttempts: 0 }, { at: 10 });
  assert.equal(broken.state.promises[0].status, "broken");
});

test("prototype kind is an unknown kind: stays open, settles nothing, never throws", () => {
  for (const kind of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"]) {
    const state = { promises: [{ id: "x", kind, status: "open", threshold: 3, text: "t" }] };
    const out = settleCoachingPromises(state, { starAttempts: 99, opponentPoints: 0, deficitChange: -99 }, { at: 10 });
    assert.equal(out.state.promises[0].status, "open", kind);
    assert.deepEqual(out.settled, [], kind);
    assert.deepEqual(out.unified, [], kind);
  }
});

test("effectsForType falls back to inbox for prototype keys, real types unchanged", () => {
  for (const type of ["constructor", "toString", "__proto__", "hasOwnProperty", "nope", null, undefined]) {
    assert.equal(effectsForType(type), PROMISE_EFFECTS.inbox, String(type));
  }
  assert.equal(effectsForType("relationship"), PROMISE_EFFECTS.relationship);
  assert.equal(effectsForType("coaching"), PROMISE_EFFECTS.coaching);
});
