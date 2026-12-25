import test from "node:test";
import assert from "node:assert/strict";
import { hiddenPlayFactor, systemFitNote, systemFitScore } from "../js/data/intangibles.js";

// B374: B370 residual item 6 — systemFitScore/schemeHintBonus internal
// corrupt-input coercion (corrupt name/pos/raw/paint, coach style/note
// template coercion incl. throwing toString, string/Infinity/NaN/boolean
// numeric coercion fabricating fit score / scheme bonus), plus the same
// pattern in its two direct consumers in this file (systemFitNote /
// hiddenPlayFactor). Guards only: valid input is byte-identical, corrupt
// input falls back to the existing default/empty shape and never
// fabricates coach fit/score/bonus.

const base = () => ({
  name: "A",
  nameEn: "A",
  pos: "SF",
  archetype: "connector",
  intangibles: { systemAdapt: 50, winningImpact: 50, ceiling: 55 },
  raw: { ppg: 10 },
  paint: 50,
  three: 70,
  scoring: 50,
  iq: 50,
});
const embiid = () => ({ ...base(), nameEn: "Joel Embiid", pos: "C" });
const throwing = { toString: () => { throw new Error("boom"); } };

test("anchor: valid fit/note/factor behaviour is unchanged", () => {
  assert.equal(systemFitScore(base()), 50);
  assert.equal(systemFitScore(null), 50);
  assert.equal(systemFitScore(base(), { preferred: ["connector"] }, { needs: ["connector"] }), 84);
  assert.equal(systemFitScore({ ...base(), archetype: "shooter" }, null, { id: "smallball" }), 58);
  assert.equal(systemFitScore({ ...base(), archetype: "iso_scorer" }, { buffs: { offense: 20 } }), 57);
  assert.equal(systemFitScore({ ...base(), archetype: "iso_scorer" }, { buffs: { offense: 2 } }), 44);
  assert.equal(systemFitScore({ ...base(), valueArchetype: "bargain" }), 68);
  assert.equal(systemFitScore({ ...base(), valueArchetype: "overpaid" }), 38);
  assert.equal(systemFitScore(embiid(), null, { id: "grind" }), 72);
  assert.equal(systemFitScore(embiid(), null, { id: "smallball" }), 36);
  assert.equal(systemFitScore(embiid(), { style: "魔球体系" }, { id: "grind" }), 70);
  assert.equal(systemFitScore({ ...base(), pos: "C", three: 10 }, null, { id: "smallball" }), 44);
  assert.equal(systemFitScore({ ...base(), intangibles: { systemAdapt: 0 } }), 36);
  assert.equal(systemFitNote({ ...base(), valueArchetype: "overpaid" }), "A：体系不合，纸面强但效率受阻");
  assert.equal(systemFitNote(null), "");
  assert.equal(hiddenPlayFactor(base()), 1.02948);
});

test("systemFitScore: corrupt systemAdapt falls back to the 50 default, never fabricates", () => {
  for (const v of ["100", Infinity, -Infinity, true, NaN, [], { valueOf: () => 100 }]) {
    assert.equal(systemFitScore({ ...base(), intangibles: { systemAdapt: v } }), 50, String(v));
  }
  for (const p of ["x", 42, true, [], { intangibles: "x" }, { intangibles: ["x"] }]) {
    assert.equal(systemFitScore(p), 50, String(p));
  }
});

test("systemFitScore: corrupt archetype/preferred/needs never hit or throw", () => {
  assert.equal(systemFitScore({ ...base(), archetype: 42 }), 50);
  assert.equal(systemFitScore({ ...base(), archetype: ["shooter"] }, null, { id: "smallball" }), 50);
  assert.equal(systemFitScore({ ...base(), archetype: "iso" }, { preferred: "iso_scorer" }), 50);
  assert.equal(systemFitScore(base(), { preferred: 42 }), 50);
  assert.equal(systemFitScore({ ...base(), archetype: "iso" }, null, { needs: "iso_scorer" }), 50);
  assert.equal(systemFitScore(base(), null, { needs: 42 }), 50);
  assert.equal(systemFitScore({ ...base(), archetype: "" }, { preferred: [""] }, { needs: [""] }), 50);
  assert.equal(systemFitScore(base(), "coach", "tactic"), 50);
});

test("systemFitScore: corrupt coach buffs fall back to neutral 5", () => {
  const iso = { ...base(), archetype: "iso_scorer" };
  for (const v of ["20", "2", Infinity, true, NaN, []]) {
    assert.equal(systemFitScore(iso, { buffs: { offense: v } }), 50, String(v));
  }
  const pest = { ...base(), archetype: "pest" };
  for (const v of ["20", "2", Infinity, true]) {
    assert.equal(systemFitScore(pest, { buffs: { defense: v } }), 50, String(v));
  }
  assert.equal(systemFitScore(iso, { buffs: "x" }), 50);
});

test("schemeHintBonus: corrupt name/style/note never fabricate or throw", () => {
  assert.equal(systemFitScore({ ...base(), name: { toString: () => "Embiid" } }, null, { id: "grind" }), 50);
  assert.equal(systemFitScore({ ...base(), nameEn: { toString: () => "De'Aaron Fox" } }, null, { id: "pace_space" }), 50);
  assert.equal(systemFitScore({ ...base(), name: throwing }), 50);
  assert.equal(systemFitScore({ ...base(), nameEn: throwing }), 50);
  assert.equal(systemFitScore(embiid(), { style: { toString: () => "魔球" } }, { id: "grind" }), 72);
  assert.equal(systemFitScore(embiid(), { style: throwing }, { id: "grind" }), 72);
  assert.equal(systemFitScore(base(), { note: throwing }), 50);
  assert.equal(systemFitScore(embiid(), null, { id: ["grind"] }), 50);
});

test("schemeHintBonus: corrupt pos/raw/paint/three fall back to existing defaults", () => {
  const post = { ...base(), pos: "C", raw: { ppg: 30 }, paint: 90 };
  assert.equal(systemFitScore(post, null, { id: "grind" }), 72);
  assert.equal(systemFitScore({ ...post, raw: { ppg: "30" }, paint: "90" }, null, { id: "grind" }), 50);
  assert.equal(systemFitScore({ ...post, raw: { ppg: Infinity }, paint: Infinity }, null, { id: "grind" }), 50);
  assert.equal(systemFitScore({ ...post, raw: "x", paint: true }, null, { id: "grind" }), 50);
  assert.equal(systemFitScore({ ...post, pos: ["C"] }, null, { id: "grind" }), 50);
  // Missing three defaults to 0 (smallball big penalty); corrupt three is the same default.
  const big = { ...base(), pos: "C" };
  for (const v of ["90", Infinity, NaN, true, []]) {
    assert.equal(systemFitScore({ ...big, three: v }, null, { id: "smallball" }), 44, String(v));
  }
  // Corrupt playPos falls back to the natural pos instead of masking it.
  assert.equal(systemFitScore({ ...big, playPos: 42, three: 10 }, null, { id: "smallball" }), 44);
});

test("systemFitNote/hiddenPlayFactor: same-pattern corrupt fields never fabricate or throw", () => {
  assert.equal(systemFitNote({ ...base(), name: 42, valueArchetype: "overpaid" }), "：体系不合，纸面强但效率受阻");
  assert.equal(systemFitNote({ ...base(), name: throwing, valueArchetype: "overpaid" }), "：体系不合，纸面强但效率受阻");
  assert.equal(systemFitNote("x"), "");
  for (const v of ["99", Infinity, NaN, true, []]) {
    assert.equal(
      hiddenPlayFactor({ ...base(), intangibles: { winningImpact: v, ceiling: 55, systemAdapt: 50 } }),
      1.02948,
      String(v),
    );
    assert.equal(
      hiddenPlayFactor({ ...base(), intangibles: { winningImpact: 50, ceiling: v, systemAdapt: 50 } }),
      1.02948,
      String(v),
    );
  }
  assert.equal(hiddenPlayFactor(null), 1);
  assert.equal(hiddenPlayFactor(base(), null), 1.02948);
  const overpaid = { ...base(), valueArchetype: "overpaid", scoring: "90", paint: "90", iq: "90" };
  const ctx = { coach: { preferred: ["connector"] }, tactic: { id: "grind" } };
  assert.equal(hiddenPlayFactor(overpaid, ctx), hiddenPlayFactor({ ...overpaid, scoring: 50, paint: 50, iq: 50 }, ctx));
});
