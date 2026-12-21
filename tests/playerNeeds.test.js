import test from "node:test";
import assert from "node:assert/strict";
import { NEED_IDS, NEED_LABELS, playerNeeds } from "../js/engine/playerNeeds.js";

const card = (over = {}) => ({
  bref: "a01", name: "Alpha", age: 26, overall: 75,
  personality: { ego: 50, team: 50, fiery: 50, calm: 50 },
  intangibles: { leadership: 50, composure: 50, shotCreation: 50, winningImpact: 50 },
  raw: { ppg: 12, apg: 3 },
  ...over,
});

test("ten bounded integer dimensions, a two-item focus, labelled in both languages, always marked as inference", () => {
  const n = playerNeeds(card());
  assert.deepEqual(Object.keys(n.dims), [...NEED_IDS]);
  for (const id of NEED_IDS) {
    assert.ok(Number.isInteger(n.dims[id]) && n.dims[id] >= 10 && n.dims[id] <= 95, id);
    assert.equal(NEED_LABELS[id].length, 2);
  }
  assert.equal(n.focus.length, 2);
  assert.ok(n.dims[n.focus[0]] >= n.dims[n.focus[1]]);
  assert.equal(n.basis, "game-inference");
});

test("deterministic, and the name is never read", () => {
  assert.deepEqual(playerNeeds(card()), playerNeeds(card()));
  assert.deepEqual(playerNeeds(card({ name: "Someone Else Entirely" })), playerNeeds(card()));
});

test("the id seeds the jitter: same card under another id differs, a missing card does not throw", () => {
  const a = playerNeeds(card({ bref: "a01" })).dims;
  const b = playerNeeds(card({ bref: "b02" })).dims;
  assert.ok(NEED_IDS.some((id) => a[id] !== b[id]));
  assert.doesNotThrow(() => playerNeeds(null));
  assert.doesNotThrow(() => playerNeeds({}));
});

test("the dimensions follow the card: youth wants to grow, veterans mentor and settle, stars want the ball", () => {
  const youth = playerNeeds(card({ age: 20 })).dims;
  const vet = playerNeeds(card({ age: 35, intangibles: { leadership: 85 } })).dims;
  assert.ok(youth.development > vet.development + 40);
  assert.ok(vet.mentorship > youth.mentorship + 30);
  assert.ok(vet.stability > youth.stability);
  const star = playerNeeds(card({ personality: { ego: 90, team: 30, fiery: 50, calm: 50 }, raw: { ppg: 30, apg: 2 } })).dims;
  const role = playerNeeds(card({ personality: { ego: 30, team: 80, fiery: 50, calm: 50 }, raw: { ppg: 6, apg: 5 } })).dims;
  assert.ok(star.roleAmbition > role.roleAmbition + 25);
  assert.ok(role.teamOrientation > star.teamOrientation + 25);
});

test("the same player a season later only drifts: the id-seeded part does not change", () => {
  const a = playerNeeds(card({ age: 26 })).dims;
  const b = playerNeeds(card({ age: 27 })).dims;
  for (const id of NEED_IDS) assert.ok(Math.abs(a[id] - b[id]) <= 8, `${id} moved ${a[id]} -> ${b[id]}`);
});

test("a spread across a real league: no dimension is constant and no player is all-maximum", () => {
  const league = Array.from({ length: 200 }, (_, i) => playerNeeds(card({ bref: `p${i}`, age: 19 + (i % 18), personality: { ego: 20 + (i * 7) % 70, team: 25 + (i * 11) % 65, fiery: 40, calm: 30 + (i * 13) % 60 } })).dims);
  for (const id of NEED_IDS) assert.ok(new Set(league.map((d) => d[id])).size > 10, id);
  assert.ok(league.every((d) => NEED_IDS.some((id) => d[id] < 80)));
});
