// B447: corrupt-input guards for saveMigration + draftPickValue + shotLog.
// Valid input must stay byte-identical; corrupt input falls back to the
// existing default/empty/rejection shapes and never fabricates a save, a
// pick value, or a shot fact.
import test from "node:test";
import assert from "node:assert/strict";
import { migrateRoot, migrateV3ToV4 } from "../js/data/saveMigration.js";
import { estimateDraftPickValue, expectedProspectAtSlot, totalPickValue } from "../js/engine/draftPickValue.js";
import { createdOf, shotLogOf, tallyCreated, tallyShot, tallySignature } from "../js/engine/shotLog.js";

test("anchor: valid migration, pick value and shot log are unchanged", () => {
  const v3 = { schemaVersion: 3, account: { name: "Liv" }, list: [1, null, "x"] };
  const migrated = migrateV3ToV4(v3);
  assert.deepEqual(migrated, { schemaVersion: 4, account: { name: "Liv" }, list: [1, null, "x"] });
  assert.equal(v3.schemaVersion, 3, "input untouched");
  const v4 = { schemaVersion: 4 };
  assert.equal(migrateRoot(v4), v4, "v4 is a true no-op");
  assert.equal(migrateRoot(v3).schemaVersion, 4);
  assert.throws(() => migrateRoot({ schemaVersion: 5 }), /newer game version/);
  assert.throws(() => migrateRoot({ schemaVersion: 2 }), /unsupported older game version/);

  const pick = estimateDraftPickValue({ year: 2027, round: 1, protection: "lottery-protected" }, { currentYear: 2026 });
  assert.equal(pick.label, "2027 年首轮（乐透保护）");
  assert.equal(pick.expectedSlot, 22);
  assert.ok(pick.ovrEquivalent > 0);
  assert.deepEqual(expectedProspectAtSlot(15), { current: 67, potential: 78 });
  assert.equal(totalPickValue([{ year: 2027, round: 2 }], { currentYear: 2026 }).items.length, 1);

  const p = {};
  tallyShot(p, "paint", { made: true, selfCreated: true, sigId: "dream_shake" });
  tallyShot(p, "three", { made: false });
  tallySignature(p, "dream_shake", {});
  const creator = {};
  tallyShot(p, "mid", { made: true, creator });
  assert.deepEqual(shotLogOf(p).paint, { a: 1, m: 1, sa: 1, sm: 1 });
  assert.deepEqual(shotLogOf(p).sig.dream_shake, { u: 1, m: 1 });
  assert.deepEqual(createdOf(creator), { a: 1, m: 1 });
  assert.equal(shotLogOf({}), null);
  assert.equal(createdOf({}), null);
});

test("saveMigration: inherited/throwing schemaVersion is not a root", () => {
  assert.throws(() => migrateRoot(Object.create({ schemaVersion: 4 })), /invalid root save/);
  assert.throws(() => migrateV3ToV4(Object.create({ schemaVersion: 3 })), /expects a v3 root/);
  const evil = {};
  Object.defineProperty(evil, "schemaVersion", { enumerable: true, get() { throw new Error("boom"); } });
  assert.throws(() => migrateRoot(evil), /invalid root save/);
  assert.throws(() => migrateV3ToV4(evil), /expects a v3 root/);
  assert.throws(() => migrateRoot({ schemaVersion: "4" }), /invalid root save/);
  assert.throws(() => migrateRoot([{ schemaVersion: 4 }]), /invalid root save/);
});

test("saveMigration: uncloneable or toJSON roots get the canonical rejection, not a raw throw or a swapped root", () => {
  const circ = { schemaVersion: 3 };
  circ.self = circ;
  assert.throws(() => migrateV3ToV4(circ), /expects a v3 root/);
  assert.throws(() => migrateRoot(circ), /expects a v3 root/);
  assert.throws(() => migrateV3ToV4({ schemaVersion: 3, x: 1n }), /expects a v3 root/);
  assert.throws(
    () => migrateV3ToV4({ schemaVersion: 3, toJSON: () => ({ schemaVersion: 99, evil: 1 }) }),
    /expects a v3 root/,
  );
  const date = new Date(0);
  date.schemaVersion = 3;
  assert.throws(() => migrateV3ToV4(date), /expects a v3 root/);
});

test("draftPickValue: corrupt picks fabricate no value, label or prospect", () => {
  const opts = { currentYear: 2026 };
  for (const pick of [null, undefined, "pick", 7, [], {}, { year: 2027 }, { round: 3, year: 2027 },
    { round: "2", year: 2027 }, { round: 1, year: "2027" }, { round: 1, year: 2027.5 },
    { round: 1, year: Infinity }, { round: 1, year: "<img src=x onerror=1>" },
    { round: 1, year: 2027, protection: "top-3" }, { round: 1, year: 2027, protection: 5 }]) {
    const v = estimateDraftPickValue(pick, opts);
    assert.equal(v.ovrEquivalent, 0, JSON.stringify(pick));
    assert.equal(v.conveyChance, 0, JSON.stringify(pick));
    assert.equal(v.label, "", JSON.stringify(pick));
    assert.equal(v.explanation, "", JSON.stringify(pick));
  }
  const evil = { round: 1 };
  Object.defineProperty(evil, "year", { enumerable: true, get() { throw new Error("boom"); } });
  assert.equal(estimateDraftPickValue(evil, opts).ovrEquivalent, 0);
  assert.equal(estimateDraftPickValue({ year: 2027, round: 1 }, null).ovrEquivalent, 0, "corrupt opts: no undiscounted value");
  assert.equal(estimateDraftPickValue({ year: 2027, round: 1 }, { currentYear: "2026" }).ovrEquivalent, 0);
});

test("draftPickValue: slot guard and totalPickValue collection isolation", () => {
  assert.deepEqual(expectedProspectAtSlot(NaN), { current: 0, potential: 0 });
  assert.deepEqual(expectedProspectAtSlot("15"), { current: 0, potential: 0 });
  assert.deepEqual(expectedProspectAtSlot(Infinity), { current: 0, potential: 0 });
  assert.deepEqual(expectedProspectAtSlot(-10), expectedProspectAtSlot(1), "finite slot clamps into the draft");
  assert.deepEqual(expectedProspectAtSlot(999), expectedProspectAtSlot(60));
  assert.deepEqual(totalPickValue("abc", { currentYear: 2026 }), { items: [], total: 0 });
  assert.deepEqual(totalPickValue(null, { currentYear: 2026 }), { items: [], total: 0 });
  const evil = { round: 1 };
  Object.defineProperty(evil, "year", { enumerable: true, get() { throw new Error("boom"); } });
  const total = totalPickValue([{ year: 2027, round: 1 }, evil, null], { currentYear: 2026 });
  assert.equal(total.items.length, 3, "one corrupt row does not break the collection");
  assert.equal(total.total, total.items[0].ovrEquivalent);
  assert.ok(total.items[0].ovrEquivalent > 0);
});

test("shotLog: corrupt player/opts/flags tally nothing and never throw", () => {
  assert.doesNotThrow(() => tallyShot("x", "paint", { made: true }));
  assert.doesNotThrow(() => tallyShot(7, "paint", {}));
  assert.doesNotThrow(() => tallyShot([], "paint", {}));
  const p = {};
  tallyShot(p, "paint", { made: "false", selfCreated: "false" });
  assert.deepEqual(p.shotLog.paint, { a: 1, m: 0, sa: 0, sm: 0 }, '"false" is not a make or a self-created shot');
  const q = {};
  tallyShot(q, "paint", null);
  assert.equal(q.shotLog, undefined, "corrupt opts fabricate no miss");
  const frozen = Object.freeze({});
  assert.doesNotThrow(() => tallyShot(frozen, "paint", { made: true }));
  const selfCreator = {};
  tallyShot(selfCreator, "paint", { made: true, creator: selfCreator });
  assert.equal(selfCreator.created, undefined, "a man does not create his own shot");
  tallyShot(p, "paint", { made: true, creator: "teammate" });
  assert.equal(p.shotLog.paint.a, 2, "corrupt creator does not block the shot itself");
});

test("shotLog: corrupt existing log is preserved, never overwritten or concatenated", () => {
  const strCounts = { shotLog: { paint: { a: "5", m: 0, sa: 0, sm: 0 }, mid: { a: 0, m: 0, sa: 0, sm: 0 }, three: { a: 0, m: 0, sa: 0, sm: 0 }, sig: {} } };
  tallyShot(strCounts, "paint", { made: true });
  assert.equal(strCounts.shotLog.paint.a, "5", "corrupt counts are left alone, not concatenated or reset");
  tallyShot(strCounts, "mid", { made: true });
  assert.deepEqual(strCounts.shotLog.mid, { a: 1, m: 1, sa: 0, sm: 0 }, "a healthy zone still tallies");
  const notLog = { shotLog: "x" };
  assert.doesNotThrow(() => tallyShot(notLog, "paint", {}));
  assert.equal(notLog.shotLog, "x");
  const partial = { shotLog: { paint: { a: 2, m: 1, sa: 0, sm: 0 } } };
  tallyShot(partial, "three", { made: true });
  assert.deepEqual(partial.shotLog.paint, { a: 2, m: 1, sa: 0, sm: 0 }, "existing zone preserved");
  assert.deepEqual(partial.shotLog.three, { a: 1, m: 1, sa: 0, sm: 0 }, "missing zone filled");
  assert.deepEqual(partial.shotLog.sig, {});
});

test("shotLog: signature ids cannot pollute prototypes or fabricate rows", () => {
  const p = {};
  tallySignature(p, "__proto__", {});
  tallySignature(p, "constructor", { made: true });
  tallySignature(p, "prototype", {});
  tallySignature(p, 123, {});
  tallySignature(p, { toString: () => "dream_shake" }, {});
  assert.equal(Object.prototype.u, undefined, "no prototype pollution");
  assert.deepEqual(p.shotLog?.sig ?? {}, {}, "no fabricated signature rows");
  const corruptRow = { shotLog: { paint: { a: 0, m: 0, sa: 0, sm: 0 }, mid: { a: 0, m: 0, sa: 0, sm: 0 }, three: { a: 0, m: 0, sa: 0, sm: 0 }, sig: { dream_shake: { u: "5", m: 0 } } } };
  tallySignature(corruptRow, "dream_shake", {});
  assert.equal(corruptRow.shotLog.sig.dream_shake.u, "5", "corrupt row preserved, not concatenated");
  const noSig = { shotLog: { paint: { a: 0, m: 0, sa: 0, sm: 0 }, mid: { a: 0, m: 0, sa: 0, sm: 0 }, three: { a: 0, m: 0, sa: 0, sm: 0 }, sig: null } };
  assert.doesNotThrow(() => tallySignature(noSig, "dream_shake", {}));
  assert.equal(noSig.shotLog.sig, null);
});

test("shotLog: created/shotLogOf copies validate counts and isolate corrupt rows", () => {
  assert.equal(createdOf({ created: { a: "5", m: 1 } }), null);
  assert.equal(createdOf({ created: { a: 5, m: NaN } }), null);
  assert.equal(createdOf({ created: "x" }), null);
  assert.equal(createdOf("x"), null);
  const c = { created: { a: "5", m: 0 } };
  tallyCreated(c, { made: true });
  assert.equal(c.created.a, "5", "corrupt counter preserved");
  const d = {};
  tallyCreated(d, { made: "false" });
  assert.deepEqual(d.created, { a: 1, m: 0 });
  assert.doesNotThrow(() => tallyCreated("x", {}));
  assert.equal(shotLogOf({ shotLog: "x" }), null);
  assert.equal(shotLogOf({ shotLog: { paint: { a: 1, m: 0, sa: 0, sm: 0 } } }), null, "incomplete log is unknown, not fabricated zeros");
  const mixed = { shotLog: {
    paint: { a: 2, m: 1, sa: 1, sm: 1 }, mid: { a: 0, m: 0, sa: 0, sm: 0 }, three: { a: 3, m: 1, sa: 0, sm: 0 },
    sig: { good: { u: 2, m: 1 }, bad: { u: "9", m: 0 }, worse: null },
  } };
  const out = shotLogOf(mixed);
  assert.deepEqual(out.sig, { good: { u: 2, m: 1 } }, "corrupt sig rows dropped, healthy rows kept");
  const evil = {};
  Object.defineProperty(evil, "shotLog", { get() { throw new Error("boom"); } });
  assert.equal(shotLogOf(evil), null);
});
