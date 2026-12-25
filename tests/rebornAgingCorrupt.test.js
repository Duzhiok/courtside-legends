import test from "node:test";
import assert from "node:assert/strict";
import { agingStep, agingTotal, ageCard } from "../js/reborn/aging.js";

// B338: fallback review of js/reborn aging/eras/reputation/review/
// playoffFlow/proficiency. aging.js read AGING_CLASS[attribute] bare, so a
// prototype key ("__proto__"/"constructor"/"toString") read an inherited
// value as the class and then crashed indexing AGING_PER_YEAR[klass][band];
// agingTotal looped to toAge unbounded, so Infinity (or -Infinity fromAge)
// hung forever; ageCard coerced ratings with Number(), so a corrupt null/""
// rating became 0 and was then written back as the floor 10 -- a fabricated
// rating -- and string ages were coerced and stored back as strings.

test("anchor: valid aging is unchanged", () => {
  assert.equal(agingStep("stamina", 30), -3.6);
  assert.equal(agingStep("stamina", 26), 0);
  assert.equal(agingStep("unknown", 30), 0);
  assert.equal(agingTotal("stamina", 27, 30), agingStep("stamina", 27) + agingStep("stamina", 28) + agingStep("stamina", 29));
  const card = ageCard({ age: 29, stamina: 70, iq: 70, skills: [] }, 29, 30);
  assert.equal(card.age, 30);
  assert.equal(card.stamina, 66);
  assert.equal(card.iq, 70);
});

test("prototype attribute keys read as unknown, never crash", () => {
  for (const attribute of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
    assert.equal(agingStep(attribute, 30), 0, attribute);
    assert.equal(agingTotal(attribute, 27, 36), 0, attribute);
  }
});

test("non-finite or string ages decline nothing and never hang", () => {
  for (const age of [Infinity, -Infinity, NaN, "30", null, undefined, {}]) {
    assert.equal(agingStep("stamina", age), 0, `age=${String(age)}`);
  }
  assert.equal(agingTotal("stamina", 27, Infinity), 0);
  assert.equal(agingTotal("stamina", -Infinity, 36), 0);
  assert.equal(agingTotal("stamina", "27", "30"), 0);
  assert.equal(agingTotal("stamina", NaN, NaN), 0);
  // A huge finite span still answers (bands end at 99) with the same sum.
  assert.equal(agingTotal("stamina", -1e9, 1e9), agingTotal("stamina", 27, 100));
});

test("ageCard with corrupt ages returns the card untouched", () => {
  for (const [fromAge, toAge] of [[29, Infinity], [-Infinity, 30], ["29", "30"], [NaN, 30], [30, 29]]) {
    const card = { age: 29, stamina: 70, skills: [] };
    assert.equal(ageCard(card, fromAge, toAge), card);
    assert.deepEqual(card, { age: 29, stamina: 70, skills: [] }, `${String(fromAge)}->${String(toAge)}`);
  }
  assert.equal(ageCard(null, 29, 30), null);
  assert.equal(ageCard("card", 29, 30), "card");
});

test("corrupt ratings are left alone, never fabricated to the floor", () => {
  const card = ageCard(
    { age: 29, stamina: null, speed: "", iq: "70", three: NaN, pass: Infinity, skills: [] },
    29,
    36,
  );
  assert.equal(card.age, 36);
  assert.equal(card.stamina, null);
  assert.equal(card.speed, "");
  assert.equal(card.iq, "70");
  assert.ok(Number.isNaN(card.three));
  assert.equal(card.pass, Infinity);
});
