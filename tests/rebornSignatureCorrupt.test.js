/**
 * B325: corrupt-save guards for js/reborn/signature.js. The sim restore only checks
 * Number.isFinite(activeSignatureUses), so a damaged save can carry a negative or
 * fractional count; signaturesLeft must never report more than SIGNATURE_BUDGET, and
 * a non-array card.skills must read as "no skills", never throw or spread per character.
 * Valid inputs stay byte-identical.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { SIGNATURE_BUDGET, signaturesLeft, signaturesOf } from "../js/reborn/signature.js";

test("anchor: valid counts and skills are unchanged", () => {
  assert.equal(signaturesLeft({ activeSignatureUses: 0 }), SIGNATURE_BUDGET);
  assert.equal(signaturesLeft({ activeSignatureUses: 1 }), SIGNATURE_BUDGET - 1);
  assert.equal(signaturesLeft({ activeSignatureUses: 2 }), 0);
  assert.equal(signaturesLeft({ activeSignatureUses: 5 }), 0);
  assert.equal(signaturesLeft({}), SIGNATURE_BUDGET);
  assert.equal(signaturesLeft(null), SIGNATURE_BUDGET);
  assert.deepEqual(signaturesOf({ skills: ["dream_shake", "glove", "dream_shake", "fadeaway"] }), ["dream_shake", "fadeaway"]);
  assert.deepEqual(signaturesOf(null), []);
  assert.deepEqual(signaturesOf({}), []);
});

test("a negative or fractional use count cannot inflate the budget", () => {
  assert.equal(signaturesLeft({ activeSignatureUses: -5 }), SIGNATURE_BUDGET);
  assert.equal(signaturesLeft({ activeSignatureUses: -0.5 }), SIGNATURE_BUDGET);
  assert.equal(signaturesLeft({ activeSignatureUses: 0.5 }), SIGNATURE_BUDGET);
  assert.equal(signaturesLeft({ activeSignatureUses: 1.9 }), SIGNATURE_BUDGET - 1);
});

test("non-finite / string use counts fall back to a fresh budget", () => {
  assert.equal(signaturesLeft({ activeSignatureUses: NaN }), SIGNATURE_BUDGET);
  assert.equal(signaturesLeft({ activeSignatureUses: Infinity }), SIGNATURE_BUDGET);
  assert.equal(signaturesLeft({ activeSignatureUses: "1" }), SIGNATURE_BUDGET);
});

test("non-array skills read as no skills, never throw or spread per character", () => {
  assert.deepEqual(signaturesOf({ skills: {} }), []);
  assert.deepEqual(signaturesOf({ skills: "dream_shake" }), []);
  assert.deepEqual(signaturesOf({ skills: 42 }), []);
  assert.deepEqual(signaturesOf({ skills: ["dream_shake", null, "constructor", "__proto__", 7] }), ["dream_shake"]);
});
