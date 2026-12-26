// B399 corrupt-input review: reborn/franchises + data/playerPrefs.
// Valid input byte-identical; corrupt input falls back to the existing
// empty-layout / null / unchanged-player / stored-map shape and never
// fabricates a team, player, preference or minutes target.
import test from "node:test";
import assert from "node:assert/strict";
import { leagueLayout, EXPANSION_FRANCHISES, FOUNDING_SEASONS } from "../js/reborn/franchises.js";
import { extractPlayerPrefs, applyPlayerPrefs, mergePlayerPrefs } from "../js/data/playerPrefs.js";

const EMPTY = { teamIds: [], eastIds: [], westIds: [], confById: {} };
const throwing = (key) => {
  const o = {};
  Object.defineProperty(o, key, { enumerable: true, get() { throw new Error("boom"); } });
  return o;
};

test("franchises anchor: founding/expansion seasons unchanged", () => {
  assert.equal(leagueLayout(1986).teamIds.length, 23);
  assert.equal(leagueLayout(1989).teamIds.length, 25);
  assert.equal(leagueLayout(1990).teamIds.length, 27);
  assert.equal(leagueLayout(1997).teamIds.length, 29);
  assert.equal(leagueLayout(2005).teamIds.length, 30);
  assert.ok(leagueLayout(2005).teamIds.includes("CHA"));
  assert.equal(leagueLayout(2005).confById.CHA, "east");
});

test("franchises: corrupt seasons read as the empty layout, never a fabricated league", () => {
  for (const junk of ["1997", "2005", true, false, null, undefined, NaN, Infinity, -Infinity, 1997.5, "abc", [], {}, [2005]]) {
    assert.deepEqual(leagueLayout(junk), EMPTY, String(junk));
  }
});

test("franchises: lineage tables are deep-frozen, entries cannot be rewritten in-process", () => {
  assert.ok(Object.isFrozen(EXPANSION_FRANCHISES));
  assert.ok(Object.isFrozen(EXPANSION_FRANCHISES[0]));
  assert.ok(Object.isFrozen(FOUNDING_SEASONS));
  assert.throws(() => { EXPANSION_FRANCHISES[0].from = 1900; }, TypeError);
  assert.ok(!leagueLayout(1997).teamIds.includes("CHA"));
});

test("playerPrefs anchor: hand-set fields round-trip, auto stores nothing", () => {
  const p = { id: "x01", playPosManual: true, playPos: "C", ordersManual: true, orders: { usage: "score" }, _roleManual: true, roleExpectation: "alpha", targetMinutes: 40 };
  assert.deepEqual(extractPlayerPrefs(p), { playPos: "C", orders: { usage: "score" }, roleExpectation: "alpha", targetMinutes: 40 });
  assert.equal(extractPlayerPrefs({ id: "x01" }), null);
  const q = {};
  applyPlayerPrefs(q, { playPos: "C", orders: { usage: "organize" }, roleExpectation: "starter", targetMinutes: 40 });
  assert.deepEqual(q, { playPos: "C", playPosManual: true, orders: { usage: "organize" }, ordersManual: true, roleExpectation: "starter", _roleManual: true, targetMinutes: 40 });
});

test("extract: non-record player / corrupt fields store nothing fabricated", () => {
  for (const junk of [null, undefined, 42, "abc", [], true]) assert.equal(extractPlayerPrefs(junk), null, String(junk));
  assert.equal(extractPlayerPrefs({ ordersManual: true, orders: "score" }), null, "string orders must not spread into a char map");
  assert.equal(extractPlayerPrefs({ ordersManual: true, orders: ["score"] }), null);
  assert.equal(extractPlayerPrefs({ playPosManual: true, playPos: 42 }), null);
  assert.equal(extractPlayerPrefs({ playPosManual: true, playPos: "" }), null);
  assert.equal(extractPlayerPrefs({ _roleManual: true, roleExpectation: { x: 1 } }), null);
  assert.equal(extractPlayerPrefs(throwing("playPosManual")), null, "throwing getter reads as no prefs, not a crash");
  const mixed = { playPosManual: true, playPos: "SF", ordersManual: true, orders: "score" };
  assert.deepEqual(extractPlayerPrefs(mixed), { playPos: "SF" }, "one corrupt field does not kill the real ones");
});

test("extract/apply: minutes outside the hand-set range [8,48] are dropped, never clamped into existence", () => {
  for (const m of [-5, 0, 7, 49, 9999, NaN, Infinity, "40", null]) {
    assert.equal(extractPlayerPrefs({ targetMinutes: m }), null, String(m));
    const p = {};
    applyPlayerPrefs(p, { targetMinutes: m });
    assert.deepEqual(p, {}, String(m));
  }
  assert.equal(extractPlayerPrefs({ targetMinutes: 8 }).targetMinutes, 8);
  assert.equal(extractPlayerPrefs({ targetMinutes: 48 }).targetMinutes, 48);
});

test("apply: corrupt prefs / frozen player leave the player untouched, no partial write", () => {
  for (const junk of [null, undefined, 42, "abc", [], true]) {
    const p = { playPos: "PG" };
    assert.equal(applyPlayerPrefs(p, junk), p);
    assert.deepEqual(p, { playPos: "PG" }, String(junk));
  }
  const p = {};
  applyPlayerPrefs(p, { playPos: 42, orders: "score", roleExpectation: ["alpha"] });
  assert.deepEqual(p, {}, "corrupt fields fabricate no prefs or manual flags");
  const frozen = Object.freeze({ playPos: "PG" });
  assert.equal(applyPlayerPrefs(frozen, { playPos: "C", targetMinutes: 40 }), frozen);
  assert.deepEqual(frozen, { playPos: "PG" });
  const q = { playPos: "PG" };
  const evilPrefs = throwing("playPos");
  evilPrefs.targetMinutes = 40;
  applyPlayerPrefs(q, evilPrefs);
  assert.equal(q.playPos, "PG", "throwing getter field is dropped");
  assert.equal(q.targetMinutes, 40, "real fields still apply");
  assert.equal(applyPlayerPrefs(null, { playPos: "C" }), null);
  assert.equal(applyPlayerPrefs("abc", { playPos: "C" }), "abc");
});

test("merge: corrupt stored map / players list read as empty, real entries survive", () => {
  const manual = { id: "x01", playPosManual: true, playPos: "C" };
  for (const junk of [null, undefined, 42, "abc", [{ playPos: "C" }], true]) {
    assert.deepEqual(mergePlayerPrefs(junk, [manual]), { x01: { playPos: "C" } }, String(junk));
  }
  assert.deepEqual(mergePlayerPrefs({ y01: { playPos: "SF" } }, "abc"), { y01: { playPos: "SF" } });
  assert.deepEqual(mergePlayerPrefs({ y01: { playPos: "SF" } }, null), { y01: { playPos: "SF" } });
  assert.deepEqual(mergePlayerPrefs({}, [null, undefined, 42, "x01", manual]), { x01: { playPos: "C" } });
});

test("merge: missing / non-string / __proto__ ids write no key and pollute no prototype", () => {
  assert.deepEqual(mergePlayerPrefs({}, [{ playPosManual: true, playPos: "C" }]), {});
  assert.deepEqual(mergePlayerPrefs({}, [{ id: 42, playPosManual: true, playPos: "C" }]), {});
  assert.deepEqual(mergePlayerPrefs({}, [{ id: "", playPosManual: true, playPos: "C" }]), {});
  const out = mergePlayerPrefs({}, [{ id: "__proto__", playPosManual: true, playPos: "C" }]);
  assert.deepEqual(Object.keys(out), []);
  assert.equal({}.playPos, undefined);
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
  const stored = JSON.parse('{"__proto__":{"playPos":"C"},"y01":{"playPos":"SF"}}');
  const next = mergePlayerPrefs(stored, []);
  assert.deepEqual(Object.keys(next), ["y01"]);
  assert.equal({}.playPos, undefined);
  const evil = throwing("id");
  assert.deepEqual(mergePlayerPrefs({}, [evil]), {}, "throwing id getter skips the entry");
});
