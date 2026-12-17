import test from "node:test";
import assert from "node:assert/strict";
import { advancePlayerOneYear } from "../js/engine/develop.js";
import { rookieClassForYear, PROSPECT_GENERATOR } from "../js/engine/leagueDraft.js";
import { ATTRIBUTES } from "../js/engine/prospectGenerator.js";
import { seededRandom } from "../js/engine/draftRandom.js";
import { completeProspectCard } from "../js/data/prospectCard.js";
import { overall } from "../js/data/players.js";

/**
 * B236-C: type-aware Career ageing. A ceilinged card (a generated prospect) grows in his own specialisation
 * and declines on the measured Reborn per-attribute curves (js/reborn/aging.js), level-scaled so what he built
 * his game on is what he loses; a card without ceilings keeps the pre-B236 arithmetic bit-for-bit (the golden
 * in tests/prospectPotential.test.js). Cohort numbers: scripts/measure/prospect-ageing-c.mjs
 * (docs/implementation/prospect-ageing-c.txt): peak mean 64.9 -> 64.5 (real rotation 64.3), stars y5/y8/y11
 * 5/6/6% -> 5/5/2%, own-attribute rank kept y15 0.86 -> 0.93, growth y1->y5 own top-3 vs bottom-3
 * 3.4/0.5 -> 4.5/0.0, athletic- vs skill-leaning drop peak->y15 3.0/2.9 (both 95% kept) -> 5.8/5.1.
 */

const ovrOf = (p) => { const { ovr2k: _ovr2k, ratingSource: _ratingSource, raw: _raw, archetype: _archetype, twilight: _twilight, ...ratings } = p; return overall(ratings); };
const card = (attrs, extra = {}) => completeProspectCard({
  id: "ageing-1", bref: "ageing-1", name: "Ageing", pos: "SF", season: 2026, age: 20, heightCm: 201, weightKg: 100,
  scoring: 55, three: 55, mid: 55, paint: 55, defense: 55, rebound: 55, pass: 55,
  speed: 55, strength: 55, stamina: 55, iq: 55, clutch: 55, steal: 55, block: 55,
  ...attrs, ...extra,
});
const ceilingsAt = (p, room) => Object.fromEntries(ATTRIBUTES.map((a) => [a, Math.min(99, p[a] + room)]));

test("growth concentrates in the specialisation: strengths grow fast, holes stay holes", () => {
  const specialist = card({ three: 88, rebound: 35 });
  specialist.ceilings = ceilingsAt(specialist, 11);
  const after = advancePlayerOneYear(specialist, { rng: () => 0.5 });
  assert.ok(after.three - 88 >= 4, `his strength grows fast (three 88 -> ${after.three})`);
  assert.equal(after.rebound, 35, `his hole does not fill (rebound 35 -> ${after.rebound})`);
  // Control: the same man without ceilings grows on the old fixed set, slower in his strength.
  const plain = advancePlayerOneYear(card({ three: 88, rebound: 35 }), { rng: () => 0.5 });
  assert.ok(after.three > plain.three, `type-aware growth beats the fixed set in his strength (${after.three} vs ${plain.three})`);
  // An athletic strength grows too (the old set never grew rebound/steal/block/strength at all).
  const athlete = card({ speed: 88, stamina: 88, steal: 85, rebound: 85 });
  athlete.ceilings = ceilingsAt(athlete, 11);
  let grown = athlete;
  for (let y = 0; y < 3; y++) grown = advancePlayerOneYear(grown, { rng: () => 0.5 });
  assert.ok(grown.rebound > 85 && grown.steal > 85, `athletic strengths grow (rebound ${grown.rebound}, steal ${grown.steal})`);
});

test("ceilings still cap type-aware growth; decline is not capped", () => {
  const specialist = card({ three: 88 });
  specialist.ceilings = { ...ceilingsAt(specialist, 11), three: 90 };
  let p = specialist;
  for (let y = 0; y < 5; y++) {
    p = advancePlayerOneYear(p, { rng: () => 0.9 });
    assert.ok(p.three <= 90, `year ${y + 1}: three ${p.three} past its ceiling 90`);
  }
  assert.equal(p.three, 90, "he fills exactly to his ceiling");
  const old = card({ speed: 85, stamina: 85 }, { age: 33 });
  old.ceilings = ceilingsAt(old, 0);
  const aged = advancePlayerOneYear(old, { rng: () => 0.5 });
  assert.ok(aged.speed < 85 && aged.stamina < 85, `a ceiling never protects him from decline (speed ${aged.speed}, stamina ${aged.stamina})`);
});

test("athletic and skill men age differently: legs and wind go, shooting and mind hold", () => {
  const athletic = card({ speed: 90, stamina: 90, steal: 88, rebound: 85, three: 55, iq: 55, pass: 55, mid: 55 }, { age: 32 });
  athletic.ceilings = ceilingsAt(athletic, 5);
  const skill = card({ speed: 55, stamina: 55, steal: 55, rebound: 55, three: 90, iq: 88, pass: 88, mid: 88 }, { age: 32 });
  skill.ceilings = ceilingsAt(skill, 5);
  let a = athletic, s = skill;
  for (let y = 0; y < 4; y++) { a = advancePlayerOneYear(a, { rng: () => 0.5 }); s = advancePlayerOneYear(s, { rng: () => 0.5 }); }
  assert.ok(90 - a.speed >= 5, `the athletic man's legs go (speed 90 -> ${a.speed})`);
  assert.ok(90 - a.stamina >= 10, `his wind goes first and furthest (stamina 90 -> ${a.stamina})`);
  assert.ok(90 - s.three <= 3, `the skill man's shot holds (three 90 -> ${s.three})`);
  assert.ok(88 - s.iq <= 4, `his mind holds (iq 88 -> ${s.iq})`);
  // The family each man built his game on: the athletic family collapses, the skill family barely moves.
  // (OVR itself falls near-parallel for two such men — the shared skill-class attributes dominate it; the
  // cohort OVR gap is modest too, 5.8 vs 5.1 peak->y15. The differentiation lives in the attributes.)
  const famDrop = (before, after, keys) => keys.reduce((sum, k) => sum + before[k] - after[k], 0) / keys.length;
  const athleticDrop = famDrop(athletic, a, ["speed", "stamina", "steal", "rebound"]);
  const skillDrop = famDrop(skill, s, ["three", "iq", "pass", "mid"]);
  assert.ok(athleticDrop >= 10 && skillDrop <= 5.5 && athleticDrop - skillDrop >= 6,
    `athletic family drop ${athleticDrop.toFixed(1)} vs skill family ${skillDrop.toFixed(1)} over 4 summers`);
});

test("no ceilings, no change: a veteran without ceilings still grows iq the old way", () => {
  const plain = card({}, { age: 30 });
  const afterPlain = advancePlayerOneYear(plain, { rng: () => 0.9 });
  assert.ok(afterPlain.iq > 55, `old arithmetic: veteran iq grows (55 -> ${afterPlain.iq})`);
  const ceilinged = card({}, { age: 30 });
  ceilinged.ceilings = ceilingsAt(ceilinged, 5);
  const afterCeilinged = advancePlayerOneYear(ceilinged, { rng: () => 0.9 });
  assert.ok(afterCeilinged.iq <= 55, `type-aware: ageing never raises a rating (iq 55 -> ${afterCeilinged.iq})`);
});

test("a veteran with ratings under 35 ages to finite numbers, never NaN", () => {
  const frail = card({ three: 25, speed: 28, stamina: 30, steal: 22, rebound: 33 }, { age: 34 });
  frail.ceilings = ceilingsAt(frail, 5);
  let p = frail;
  for (let y = 0; y < 5; y++) {
    p = advancePlayerOneYear(p, { rng: () => 0.5 });
    for (const a of ATTRIBUTES) assert.ok(Number.isFinite(p[a]) && p[a] >= 10, `year ${y + 1} ${a} = ${p[a]}`);
  }
});

test("cohort acceptance: peak and stars stay near slice B, specialisation survives", () => {
  const cohort = [];
  for (const year of [2026, 2031]) {
    for (let n = 0; n < 10; n++) {
      for (const w of rookieClassForYear(year, { seed: `s3-${n}`, minimumSize: 30, players: [], generator: PROSPECT_GENERATOR })) {
        cohort.push({ ...completeProspectCard(structuredClone(w.player)), age: w.player.age ?? 20 });
      }
    }
  }
  const rng = seededRandom("s3-v2");
  const byYear = [cohort];
  for (let y = 1; y < 15; y++) byYear.push(byYear[y - 1].map((p) => advancePlayerOneYear(p, { rng })));
  const meanOvr = (c) => c.reduce((s, p) => s + ovrOf(p), 0) / c.length;
  const peak = Math.max(...byYear.map(meanOvr));
  assert.ok(peak > 63 && peak < 65.5, `peak cohort mean ${peak.toFixed(1)} (slice B 64.9, real rotation 64.3)`);
  const stars8 = byYear[7].filter((p) => ovrOf(p) >= 75).length / cohort.length;
  assert.ok(stars8 < 0.09, `stars at y8 ${(100 * stars8).toFixed(0)}% (slice B 6%, real rotation 7%)`);
  // No ceiling is ever crossed, over the whole run.
  byYear.forEach((c) => c.forEach((p, i) => {
    for (const a of ATTRIBUTES) {
      const cap = Math.max(cohort[i][a], Number(cohort[i].ceilings?.[a]) || 0);
      assert.ok(p[a] <= cap, `${a} ${p[a]} past cap ${cap}`);
    }
  }));
});
