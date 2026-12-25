/**
 * B361: corrupt-input guards for js/reborn/trust.js (clampTrust / roleForTrust /
 * expectedGameScore / nextTier / updateTrust / describeTrustChange). A corrupt
 * save or context must never fabricate trust, a rotation role/minutes, or a
 * training/takeover/agency delta (NaN reading as starter, "80" concatenating
 * to the cap, "false" paying training), and never throw; it falls back to the
 * existing defaults (trust 0 / bench expectation 4 / no delta). Valid inputs
 * are byte-identical (anchor test).
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../js/reborn/trust.js";

test("anchor: valid trust inputs are unchanged", () => {
  assert.equal(T.clampTrust(50.5), 51);
  assert.equal(T.clampTrust(-3), 0);
  assert.equal(T.clampTrust(140), 100);
  assert.equal(T.roleForTrust(74), "rotation");
  assert.equal(T.roleForTrust(74, { vacancy: true }), "starter");
  assert.equal(T.roleForTrust(10), "dnp");
  assert.deepEqual(T.nextTier(74), { role: "starter", at: 75, missing: 1 });
  assert.equal(T.nextTier(90), null);
  assert.equal(T.expectedGameScore("starter"), 10);
  assert.equal(T.expectedGameScore("nope"), 4);
  assert.equal(T.roleRank("bench"), 2);
  assert.equal(T.roleRank("nope"), -1);
  assert.equal(T.tierFloor("rotation"), 50);
  assert.equal(T.trainingTrust("dnp"), 4);
  const u = T.updateTrust(50, { gameScore: 10, role: "bench", trainingDone: true, minutes: 20 });
  assert.deepEqual(u, {
    trust: 59, delta: 9, role: "bench",
    parts: [
      { kind: "performance", delta: 7, gameScore: 10, expected: 4 },
      { kind: "training", delta: 2 },
    ],
  });
  assert.equal(T.describeNextTier(74, "en"),
    "Next: Starter at trust 75 (1 to go). Finish the week's training (+2 a week); good minutes move it faster.");
  assert.match(T.describeTrustChange(u), /^信任 \+9：/);
});

test("clampTrust/roleForTrust/nextTier: corrupt trust reads 0/dnp, never starter, never throws", () => {
  for (const bad of [NaN, Infinity, -Infinity, "80", true, [80], null, undefined, {}, ""]) {
    assert.equal(T.clampTrust(bad), 0, `clampTrust(${String(bad)})`);
    assert.equal(T.roleForTrust(bad), "dnp", `roleForTrust(${String(bad)}) fabricates no minutes`);
  }
  assert.deepEqual(T.nextTier(NaN), { role: "garbage", at: 15, missing: 15 });
  assert.equal(T.roleForTrust(20, null), "garbage", "null opts do not throw");
  assert.equal(T.roleForTrust(20, { vacancy: "false" }), "garbage", "vacancy only counts as boolean true");
  assert.equal(T.roleForTrust(20, { vacancy: 1 }), "garbage");
});

test("expectedGameScore: prototype keys fall back to the bench expectation", () => {
  for (const role of ["constructor", "__proto__", "toString", "hasOwnProperty", null, 5]) {
    assert.equal(T.expectedGameScore(role), 4, `role=${String(role)}`);
  }
});

test("updateTrust: corrupt gameScore/trust/opts fabricate no delta and never throw", () => {
  assert.equal(T.updateTrust(50, null).delta, -5, "null opts read as the defaults, no throw");
  for (const gs of [Infinity, "20", true, [20]]) {
    const u = T.updateTrust(50, { gameScore: gs, role: "bench" });
    assert.equal(u.parts[0].gameScore, 0, `gameScore=${String(gs)} reads as the default 0`);
    assert.equal(u.delta, -5);
  }
  const nan = T.updateTrust(50, { gameScore: NaN, role: "bench" });
  assert.ok(Number.isFinite(nan.trust) && Number.isFinite(nan.delta), "NaN gameScore writes no NaN trust");
  assert.equal(T.updateTrust("80", { gameScore: 4, role: "bench" }).trust, 0, '"80" does not concatenate to the cap');
  assert.equal(T.updateTrust(NaN, { gameScore: 4, role: "bench" }).trust, 0);
  assert.equal(T.updateTrust(Infinity, { gameScore: 4, role: "bench" }).trust, 0);
});

test("updateTrust: string booleans and corrupt agency/decided pay nothing", () => {
  const base = { gameScore: 4, role: "bench" };
  assert.equal(T.updateTrust(50, { ...base, trainingDone: "false" }).delta, 0);
  assert.equal(T.updateTrust(50, { ...base, takeover: { attempted: "false", made: "false" } }).delta, 0);
  assert.equal(T.updateTrust(50, { ...base, takeover: { attempted: true, made: "false" } }).delta, -2,
    "made only counts as boolean true");
  assert.equal(T.updateTrust(50, { ...base, agency: { trustDelta: "5", verdict: "x" } }).delta, 0);
  assert.equal(T.updateTrust(50, { ...base, agency: { trustDelta: Infinity } }).delta, 0);
  assert.equal(T.updateTrust(50, { ...base, agency: "false" }).delta, 0);
  const dec = T.updateTrust(50, { ...base, minutes: 20, decided: { minutes: "10", gameScore: "20" } });
  assert.equal(dec.delta, 0, "corrupt decided line is ignored, judged normally");
  assert.equal(dec.parts[0].decided, undefined);
  const decNan = T.updateTrust(50, { ...base, minutes: 20, decided: { minutes: 10, gameScore: NaN } });
  assert.ok(Number.isFinite(decNan.trust) && Number.isFinite(decNan.delta));
});

test("describeTrustChange: corrupt change/parts render the neutral line, never throw", () => {
  assert.equal(T.describeTrustChange(null), "信任 +0：");
  assert.equal(T.describeTrustChange({ delta: 1, parts: 5 }), "信任 +1：");
  assert.equal(T.describeTrustChange({ delta: NaN, parts: [null, "x", 7] }), "信任 +0：");
  const line = T.describeTrustChange({
    delta: 1, role: "constructor",
    parts: [{ kind: "performance", gameScore: "9", expected: NaN, delta: "1", decided: { minutes: "x" } }],
  });
  assert.ok(!line.includes("NaN") && !line.includes("undefined"), line);
  assert.equal(T.describeTrustChange({ delta: -2, parts: [{ kind: "takeover", made: "false", delta: -2 }] }),
    "信任 -2：关键回合没打成 -2");
});

test("ROLE_MINUTES/ROLE_LABEL are frozen against pollution", () => {
  assert.ok(Object.isFrozen(T.ROLE_MINUTES));
  assert.ok(Object.isFrozen(T.ROLE_LABEL));
  assert.ok(Object.isFrozen(T.ROLE_LABEL.bench));
  assert.equal(T.ROLE_MINUTES.starter, 30);
});
