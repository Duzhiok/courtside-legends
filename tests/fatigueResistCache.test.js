// B242: fatigueResist caches per player object against an input snapshot
// (stamina/intangibles/raw/name/bref/skills) because fatiguePerfMult reads it
// several times per possession and the name/regex work was ~3.6% of a
// fast-forwarded game. The cache must be invisible: every input change —
// including in-place mutation — recomputes to the exact pre-cache value.
import test from "node:test";
import assert from "node:assert/strict";
import { fatigueResist } from "../js/engine/sim.js";

const base = () => ({
  stamina: 80,
  intangibles: { motor: 60, toughness: 40 },
  raw: { spg: 1, apg: 5 },
  nameEn: "Test Player",
  name: "",
  bref: "test01",
  skills: [],
});
// 80*.5 + 60*.35 + 40*.15 + min(12, (1 + 5*.15) * 3) = 40 + 21 + 6 + 5.25
const BASE_VALUE = 72.25;

test("cached fatigueResist equals the exact formula and tracks every input mutation", () => {
  const p = base();
  assert.equal(fatigueResist(p), BASE_VALUE);
  assert.equal(fatigueResist(p), BASE_VALUE, "repeat call (cache hit)");

  p.stamina = 40;
  assert.equal(fatigueResist(p), 52.25, "stamina change misses");
  p.stamina = 80;
  assert.equal(fatigueResist(p), BASE_VALUE, "stamina restored");

  p.intangibles.motor = 100;
  assert.equal(fatigueResist(p), BASE_VALUE + 14, "intangibles.motor in-place change misses");
  p.intangibles = { motor: 60, toughness: 80 };
  assert.equal(fatigueResist(p), BASE_VALUE + 6, "intangibles replaced / toughness change misses");
  p.intangibles.toughness = 40;
  assert.equal(fatigueResist(p), BASE_VALUE);

  p.raw.spg = 10;
  p.raw.apg = 10;
  assert.equal(fatigueResist(p), 79, "raw spg/apg change misses (usage term caps at 12)");
  p.raw = { spg: 1, apg: 5 };
  assert.equal(fatigueResist(p), BASE_VALUE, "raw replaced");

  p.skills.push("iron_lungs");
  assert.equal(fatigueResist(p), 97, "in-place skills push misses");
  p.skills.length = 0;
  assert.equal(fatigueResist(p), BASE_VALUE, "in-place skills removal misses");
  p.skills = ["motor_engine"];
  assert.equal(fatigueResist(p), 91, "skills replaced");
  p.skills = [];
  assert.equal(fatigueResist(p), BASE_VALUE);

  p.nameEn = "Michael Jordan";
  assert.equal(fatigueResist(p), 92, "name change misses (iron-lung floor)");
  p.nameEn = "Test Player";
  p.bref = "westbru01";
  assert.equal(fatigueResist(p), 94, "bref change misses");
  p.bref = "test01";
  assert.equal(fatigueResist(p), BASE_VALUE, "identity restored");
});

test("distinct player objects never share a cached value", () => {
  const a = base();
  const b = { ...base(), stamina: 40 };
  assert.equal(fatigueResist(a), BASE_VALUE);
  assert.equal(fatigueResist(b), 52.25);
  assert.equal(fatigueResist(a), BASE_VALUE);
});
