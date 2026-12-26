// B398 corrupt-input review: bestCardIndex + leagueTierPref + shortfall.
// Valid input byte-identical; corrupt input falls back to the existing
// null / FIRST_CHOICE / 0 shape and never fabricates a card, tier or amount.
import test from "node:test";
import assert from "node:assert/strict";
import { createBestCardIndex } from "../js/data/bestCardIndex.js";
import { readTierPref, writeTierPref, FIRST_CHOICE } from "../js/myteam/leagueTierPref.js";
import { shortfall, shortfallLabel } from "../js/ui/shortfall.js";

const rate = (p) => p.r;

test("bestCardIndex anchor: highest rate wins, earlier card keeps a tie, unknown bref is null", () => {
  const a = { bref: "x01", r: 70 };
  const b = { bref: "x01", r: 80 };
  const c = { bref: "x01", r: 80 };
  const get = createBestCardIndex(() => [a, b, c], rate);
  assert.equal(get("x01"), b);
  assert.equal(get("nobody01"), null);
});

test("bestCardIndex: non-array / null / throwing library reads as empty, then recovers", () => {
  for (const junk of [null, undefined, 42, "abc", { length: 1 }]) {
    assert.equal(createBestCardIndex(() => junk, rate)("x01"), null, String(junk));
  }
  let list = null;
  const get = createBestCardIndex(() => list, rate);
  assert.equal(get("x01"), null);
  list = [{ bref: "x01", r: 70 }];
  assert.equal(get("x01").r, 70, "a later real library is picked up, no poisoned cache");
  const throwing = createBestCardIndex(() => { throw new Error("boom"); }, rate);
  assert.equal(throwing("x01"), null);
});

test("bestCardIndex: corrupt entries are skipped, real cards still indexed", () => {
  const good = { bref: "x01", r: 70 };
  const evil = {};
  Object.defineProperty(evil, "bref", { get() { throw new Error("boom"); } });
  const list = [null, undefined, 42, "x01", [], { bref: 42, r: 99 }, { bref: "", r: 99 }, { r: 99 }, evil, good];
  const get = createBestCardIndex(() => list, rate);
  assert.equal(get("x01"), good);
  assert.equal(get(42), null, "a numeric bref fabricates no card");
  assert.equal(get(""), null);
  assert.equal(get(null), null);
});

test("bestCardIndex: corrupt rates never win and never block a real card", () => {
  const nan = { bref: "x01", r: NaN };
  const inf = { bref: "x01", r: Infinity };
  const str = { bref: "x01", r: "99" };
  const real = { bref: "x01", r: 70 };
  assert.equal(createBestCardIndex(() => [nan, real], rate)("x01"), real);
  assert.equal(createBestCardIndex(() => [inf, real], rate)("x01"), real);
  assert.equal(createBestCardIndex(() => [str, real], rate)("x01"), real);
  assert.equal(createBestCardIndex(() => [real, inf], rate)("x01"), real);
  assert.equal(createBestCardIndex(() => [nan, inf], rate)("x01"), nan, "both corrupt: earlier keeps it, like a tie");
  const throwingRate = (p) => { if (p.r === "boom") throw new Error("boom"); return p.r; };
  const bad = { bref: "x01", r: "boom" };
  assert.equal(createBestCardIndex(() => [bad, real], throwingRate)("x01"), real);
  assert.equal(createBestCardIndex(() => [real, bad], throwingRate)("x01"), real);
});

test("leagueTierPref: corrupt storage shapes fall back, never throw, never fabricate a tier", () => {
  for (const junk of [null, undefined, 42, "legends", {}, { getItem: 42 }, { getItem: () => 42 }, { getItem: () => ["legends"] }]) {
    assert.equal(readTierPref(junk), FIRST_CHOICE, String(junk));
  }
  const evil = {};
  Object.defineProperty(evil, "getItem", { get() { throw new Error("boom"); } });
  assert.equal(readTierPref(evil), FIRST_CHOICE);
  for (const junk of [null, 42, "x", {}, { setItem: 42 }]) {
    assert.equal(writeTierPref("legends", junk), false, String(junk));
  }
  const evilWrite = {};
  Object.defineProperty(evilWrite, "setItem", { get() { throw new Error("boom"); } });
  assert.equal(writeTierPref("legends", evilWrite), false);
  assert.equal(writeTierPref(42, { setItem() { throw new Error("must not be called"); } }), false);
});

test("shortfall anchor: plain subtraction, rounding, missing gold is 0", () => {
  assert.equal(shortfall(447, 200), 247);
  assert.equal(shortfall(447.6, 200.4), 248);
  assert.equal(shortfall(100, undefined), 100);
  assert.equal(shortfallLabel(447, 200), "差钱 ¤247");
});

test("shortfall: corrupt price/gold fabricates no amount", () => {
  for (const junk of [NaN, Infinity, -Infinity, "447", true, {}, []]) {
    assert.equal(shortfall(junk, 0), 0, `price ${String(junk)}`);
    assert.equal(shortfallLabel(junk, 0), "差钱 ¤0");
  }
  for (const junk of [NaN, Infinity, "200", true, {}, []]) {
    assert.equal(shortfall(447, junk), 447, `gold ${String(junk)} reads as the existing missing-gold 0`);
  }
  assert.equal(shortfall(447, -50), 447, "negative gold does not inflate the shortfall past the price");
  assert.equal(shortfall(-100, -200), 0);
});
