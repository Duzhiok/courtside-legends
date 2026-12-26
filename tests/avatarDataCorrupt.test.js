import test from "node:test";
import assert from "node:assert/strict";
import { agedHex, grayFraction, sanitizeAge } from "../js/data/avatarAge.js";
import { DEFAULT_BUILD, buildFromShape, sanitizeBuild, shapeFromBuild } from "../js/data/avatarBuild.js";
import { FACE_PARTS, sanitizeFace, withFacePart } from "../js/data/avatarFace.js";

const throwing = (key, rest = {}) => Object.defineProperty({ ...rest }, key, { enumerable: true, get() { throw new Error("boom"); } });

test("anchor: valid age/build/face inputs are unchanged", () => {
  assert.equal(sanitizeAge(41.6), 42);
  assert.equal(sanitizeAge(28), null);
  assert.equal(sanitizeAge(200), 65);
  assert.equal(grayFraction(34), 0);
  assert.ok(grayFraction(60) > 0);
  assert.equal(agedHex("#1b1b1b", 20), "#1b1b1b");
  assert.match(agedHex("#1B1B1B", 60), /^#[0-9a-f]{6}$/);
  assert.deepEqual(sanitizeBuild({ height: 999, shoulders: -5 }), { height: 220, shoulders: 0, waist: 50, arms: 50, legs: 50 });
  assert.equal(shapeFromBuild(DEFAULT_BUILD).shoulders, 0);
  assert.equal(shapeFromBuild({ ...DEFAULT_BUILD, shoulders: 100 }).shoulders, 0.24);
  assert.deepEqual(buildFromShape({ shoulders: 0.24, height: 0 }), { height: 185, shoulders: 100, waist: 50, arms: 50, legs: 50 });
  assert.deepEqual(sanitizeFace({ eyes: "b", nose: "default" }), { eyes: "b" });
  assert.deepEqual(withFacePart({ eyes: "b" }, "nose", "c"), { eyes: "b", nose: "c" });
});

test("sanitizeAge/grayFraction: coercion never fabricates an age", () => {
  for (const bad of [true, "60", "0x3c", "6e1", [60], { valueOf: () => 60 }, Symbol("a"), 10n]) {
    assert.equal(sanitizeAge(bad), null, String(typeof bad));
    assert.equal(grayFraction(bad), 0, String(typeof bad));
  }
  assert.equal(sanitizeAge(Infinity), null);
  assert.equal(grayFraction(Infinity), 0);
  assert.equal(grayFraction(NaN), 0);
});

test("agedHex: corrupt hex/target never throws or fabricates a colour", () => {
  assert.equal(agedHex(null, 60), null);
  assert.equal(agedHex("red", 60), "red");
  assert.equal(agedHex("#fff", 60), "#fff");
  assert.equal(agedHex("#zzzzzz", 60), "#zzzzzz");
  assert.equal(agedHex(0x1b1b1b, 60), 0x1b1b1b);
  assert.equal(agedHex("#1b1b1b", 60, "junk"), agedHex("#1b1b1b", 60));
  assert.equal(agedHex("#1b1b1b", "60"), "#1b1b1b");
});

test("sanitizeBuild: coercion, inherited and throwing fields fall back per-field", () => {
  assert.equal(sanitizeBuild({ height: "200", shoulders: true, waist: [80], arms: { valueOf: () => 80 }, legs: Symbol("x") }), null);
  assert.equal(sanitizeBuild(Object.create({ height: 200, shoulders: 90 })), null);
  assert.deepEqual(sanitizeBuild(throwing("height", { shoulders: 90 })), { ...DEFAULT_BUILD, shoulders: 90 });
  assert.equal(sanitizeBuild({ height: Infinity, shoulders: NaN }), null);
});

test("shapeFromBuild: corrupt/out-of-range build never fabricates deltas", () => {
  const neutral = { shoulders: 0, arms: 0, waist: 0, legs: 0, height: 0 };
  assert.deepEqual(shapeFromBuild(null), neutral);
  assert.deepEqual(shapeFromBuild("broad"), neutral);
  assert.deepEqual(shapeFromBuild([100, 100]), neutral);
  assert.deepEqual(shapeFromBuild({ shoulders: "100", arms: true, waist: Infinity, legs: NaN, height: "220" }), neutral);
  assert.deepEqual(shapeFromBuild(throwing("shoulders")), neutral);
  assert.equal(shapeFromBuild({ ...DEFAULT_BUILD, shoulders: 999 }).shoulders, 0.24);
  assert.equal(shapeFromBuild({ ...DEFAULT_BUILD, height: 9999 }).height, 220 / 185 - 1);
});

test("buildFromShape: coercion and throwing fields fall back to defaults", () => {
  assert.deepEqual(buildFromShape(null), DEFAULT_BUILD);
  assert.deepEqual(buildFromShape({ shoulders: "0.24", arms: true, waist: [0.14], legs: { valueOf: () => 0.3 }, height: "0.2" }), DEFAULT_BUILD);
  assert.deepEqual(buildFromShape(throwing("shoulders")), DEFAULT_BUILD);
  assert.deepEqual(buildFromShape(Object.create({ shoulders: 0.24 })), DEFAULT_BUILD);
});

test("sanitizeFace/withFacePart: inherited and throwing parts are dropped, tables frozen", () => {
  assert.equal(sanitizeFace(Object.create({ eyes: "b" })), null);
  assert.deepEqual(sanitizeFace(throwing("eyes", { nose: "c" })), { nose: "c" });
  assert.deepEqual(withFacePart(throwing("eyes", { nose: "c" }), "mouth", "b"), { nose: "c", mouth: "b" });
  assert.deepEqual(withFacePart("eyes", "nose", "c"), { nose: "c" });
  assert.deepEqual(withFacePart({ eyes: "b" }, "__proto__", "c"), { eyes: "b" });
  for (const part of FACE_PARTS) assert.ok(Object.isFrozen(part), part.id);
});
