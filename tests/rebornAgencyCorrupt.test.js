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
