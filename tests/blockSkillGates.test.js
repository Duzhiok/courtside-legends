/** The three block skills have no minimum speed (docs/implementation/skill-gate-audit.md): a centre's card speed is derived 37-49, so a speed floor shut out the best shot-blockers. */
import test from "node:test";
import assert from "node:assert/strict";
import { canRetainSkill, unmetAthleticGates } from "../js/data/skills.js";

const centre = (over = {}) => ({ age: 27, heightCm: 218, block: 98, steal: 60, speed: 43, stamina: 70, strength: 60, intangibles: { motor: 70 }, ...over });
const BLOCK_SKILLS = ["rim_protector", "not_in_my_house", "block_artist"];

test("a slow elite shot-blocker (speed 37-49, the way centres' cards are derived) keeps all three block skills", () => {
  for (const speed of [37, 43, 45, 49]) for (const id of BLOCK_SKILLS) assert.equal(canRetainSkill(centre({ speed }), id), true, `${id} at speed ${speed}`);
});

test("the stat and the age cap still apply: a low block rating or an old body does not keep them", () => {
  assert.equal(canRetainSkill(centre({ block: 60 }), "rim_protector"), false, "block below the floor");
  assert.equal(canRetainSkill(centre({ block: 75 }), "block_artist"), false, "block_artist wants 80");
  assert.equal(canRetainSkill(centre({ block: 75 }), "not_in_my_house"), false, "not_in_my_house wants 78");
  assert.equal(canRetainSkill(centre({ age: 38 }), "rim_protector"), false, "older than 37");
  assert.equal(canRetainSkill(centre({ age: 36 }), "block_artist"), false, "older than 35");
  assert.deepEqual(unmetAthleticGates(centre({ age: 36 }), "block_artist").map((g) => g.key), ["age"], "the reason is the age, never the speed");
});

test("athleticism is still a gate (the score is mostly speed, so a very slow tired body still can't)", () => {
  const frail = centre({ speed: 20, stamina: 20, steal: 20, block: 80, intangibles: { motor: 20 } });
  assert.equal(canRetainSkill(frail, "block_artist"), false);
  assert.ok(unmetAthleticGates(frail, "block_artist").some((g) => g.key === "athleticism"));
});

test("the steal skills keep their speed gate (not part of this change)", () => {
  assert.equal(canRetainSkill(centre({ steal: 90, speed: 45 }), "thief"), false);
  assert.ok(unmetAthleticGates(centre({ steal: 90, speed: 45 }), "thief").some((g) => g.key === "speed"));
});
