/**
 * B387: corrupt-input guards for js/reborn/skillTree.js (the B386 recorded
 * residual: prototype-key lookups for callers other than aim.js, plus the
 * same-family audit of the whole file). Valid inputs stay byte-identical;
 * corrupt inputs fall back to the existing default/empty/unknown/refusal
 * shape and never fabricate a skill, level, points or progress result.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  aimAttributes,
  atCeilings,
  canUnlock,
  deriveBuild,
  gateMet,
  nodeCost,
  ownedTreeSkillIds,
  prepare,
  prepareBlocker,
  reachablePoints,
  recordEvidenceUnlock,
  shelfOf,
  skillAccess,
  treeStateOf,
  unlock,
} from "../js/reborn/skillTree.js";

const ATHLETE = {
  skills: [], age: 22, heightCm: 211, speed: 80, stamina: 85, steal: 65, block: 80, strength: 88,
  paint: 72, mid: 68, three: 70, pass: 70, defense: 70, rebound: 72, handle: 70, offDribble: 70,
  intangibles: { motor: 75 },
};
const card = (over = {}) => ({ ...ATHLETE, skills: [], ...over });
const reborn = (balance = 0, extra = {}) => ({
  player: { seasonYear: 1997, fragments: { balance, history: [] }, loadout: { equipped: [] }, ...extra },
});
const PROTO_KEYS = ["__proto__", "constructor", "toString", "hasOwnProperty"];

test("anchor: valid skill-tree reads, costs and unlocks are unchanged", () => {
  assert.equal(canUnlock(reborn(99), card(), "bully_step"), null);
  assert.equal(canUnlock(reborn(0), card(), "bully_step"), "short");
  assert.equal(canUnlock(reborn(0), card(), "bully_step", { via: "mentor" }), null);
  assert.equal(canUnlock(reborn(99), card({ skills: ["bully_step"] }), "bully_step"), "owned");
  assert.equal(nodeCost({ tier: 3 }), 8);
  assert.equal(nodeCost({ tier: 3 }, "tree", 3), 5);
  assert.equal(nodeCost({ tier: 3 }, "evidence"), 0);
  assert.equal(gateMet(card(), { gate: [{ attr: "paint", min: 50 }] }), true);
  assert.deepEqual(skillAccess(reborn(99), card(), "bully_step"), { state: "now", reasons: [] });
  assert.deepEqual(aimAttributes(card({ paint: 30 }), "bully_step"), ["paint"]);
  assert.deepEqual(ownedTreeSkillIds(reborn(), card({ skills: ["bully_step"] })), ["bully_step"]);
  const taught = unlock(reborn(0), card(), "bully_step", { via: "mentor", game: 12 });
  assert.deepEqual(taught.player.skillTree.unlocked, [{ skillId: "bully_step", source: "mentor", season: 1997, game: 12 }]);
  const r = reborn();
  assert.deepEqual(recordEvidenceUnlock(r, "bully_step", { game: 3 }), { skillId: "bully_step", source: "evidence", season: 1997, game: 3 });
  assert.deepEqual(deriveBuild(reborn(), card({ skills: ["bully_step"] })), { branch: "paint", zh: "禁区巨兽", en: "Paint Beast" });
  assert.equal(atCeilings(card(), { gain: 5, only: ["speed"] }).speed, 85);
  assert.ok(reachablePoints(card(), "bully_step", ["paint"]) > 0);
  const frozen = reborn(99);
  Object.freeze(frozen);
  Object.freeze(frozen.player);
  assert.equal(canUnlock(frozen, card(), "bully_step"), null);
});

test("prototype keys never fabricate a node, owned skill, exclusive state or evidence record", () => {
  for (const id of PROTO_KEYS) {
    assert.equal(skillAccess(reborn(), card(), id), null, id);
    assert.equal(aimAttributes(card(), id), null, id);
    assert.equal(canUnlock(reborn(99), card(), id), "unknown", id);
    assert.equal(prepareBlocker(reborn(99), card(), id), "unknown", id);
    assert.throws(() => prepare(reborn(99), card(), id), /skill preparation unavailable: unknown/, id);
    const r = reborn();
    assert.equal(recordEvidenceUnlock(r, id), null, id);
    assert.equal(r.player.skillTree, undefined, id);
  }
  assert.deepEqual(ownedTreeSkillIds(reborn(), card({ skills: ["toString", "__proto__"] })), []);
  assert.deepEqual(ownedTreeSkillIds(reborn(0, { skillShelf: { ids: ["constructor"] } }), card()), []);
  assert.deepEqual(ownedTreeSkillIds(reborn(0, { skillTree: { unlocked: [{ skillId: "toString" }] } }), card()), []);
  assert.equal(canUnlock(reborn(99), card({ skills: ["toString"] }), "toString"), "unknown");
  assert.equal(skillAccess(reborn(), card({ skills: ["toString"] }), "toString"), null);
  assert.equal(deriveBuild(reborn(), card({ skills: ["toString"] })), null);
  assert.equal(reachablePoints(card(), "toString", ["speed"]), 0);
});

test("a corrupt via never unlocks for free and corrupt cost inputs never fabricate a price", () => {
  assert.equal(canUnlock(reborn(0), card(), "bully_step", { via: "bogus" }), "unknown");
  assert.throws(() => unlock(reborn(0), card(), "bully_step", { via: "bogus" }), /skill tree unlock unavailable: unknown/);
  assert.equal(nodeCost({ tier: "__proto__" }), 0);
  assert.equal(nodeCost({ tier: "constructor" }), 0);
  assert.equal(nodeCost({ tier: 3 }, "tree", Infinity), 8);
  assert.equal(nodeCost({ tier: 3 }, "tree", "7"), 8);
  assert.equal(nodeCost({ tier: 3 }, "tree", NaN), 8);
  assert.equal(nodeCost({ tier: 1 }, "tree", -5), 2);
  assert.equal(nodeCost({ tier: 3 }, "bogus"), 8);
  assert.equal(nodeCost(null), 0);
});

test("gateMet only counts real finite ratings and well-formed checks", () => {
  assert.equal(gateMet(card({ speed: "99" }), { gate: [{ attr: "speed", min: 90 }] }), false);
  assert.equal(gateMet(card({ speed: Infinity }), { gate: [{ attr: "speed", min: 90 }] }), false);
  assert.equal(gateMet(card({ speed: true }), { gate: [{ attr: "speed", min: 1 }] }), false);
  assert.equal(gateMet(card(), { gate: [null] }), false);
  assert.equal(gateMet(card(), { gate: "x" }), false);
  assert.equal(gateMet(card(), { gate: [{ any: "speed", min: 1 }] }), false);
  assert.equal(gateMet(card(), { gate: [{ attr: "speed", min: "90" }] }), false);
  const throwing = Object.defineProperty({}, "speed", { get() { throw new Error("boom"); } });
  assert.equal(gateMet(throwing, { gate: [{ attr: "speed", min: 1 }] }), false);
  assert.equal(gateMet(null, { gate: [{ attr: "speed", min: 1 }] }), false);
});

test("atCeilings and reachablePoints never fabricate raised ratings or points", () => {
  assert.equal(atCeilings(card(), { gain: "10" }).speed, 80);
  assert.equal(atCeilings(card(), { gain: NaN }).speed, 80);
  assert.equal(atCeilings(card(), { gain: true }).speed, 80);
  assert.equal(atCeilings(card({ ceilings: { speed: NaN } })).speed, 80);
  assert.equal(atCeilings(card({ speed: "50" })).speed, "50");
  assert.equal(atCeilings(card(), { only: "speedx" }).speed, 80);
  const throwing = Object.defineProperty(card(), "speed", { get() { throw new Error("boom"); } });
  assert.equal(atCeilings(throwing).paint, 99);
  assert.equal(atCeilings(throwing).speed, undefined);
  assert.equal(reachablePoints(card(), "bully_step", null), 0);
  assert.equal(reachablePoints(card({ age: "20" }), "bully_step", ["paint"]), reachablePoints(card({ age: 26 }), "bully_step", ["paint"]));
  assert.equal(reachablePoints(card({ age: true }), "bully_step", ["paint"]), reachablePoints(card({ age: 26 }), "bully_step", ["paint"]));
});

test("ledger and shelf reads only accept record shapes with typed fields", () => {
  const arrayReborn = [];
  arrayReborn.player = { skillTree: { unlocked: [{ skillId: "bully_step" }] }, skillShelf: { ids: ["bully_step"] } };
  assert.deepEqual(treeStateOf(arrayReborn).unlocked, []);
  assert.deepEqual(shelfOf(arrayReborn), []);
  const corrupt = reborn(0, {
    skillTree: {
      unlocked: [
        { skillId: "bully_step", source: { x: 1 }, season: "1997", game: {} },
        Object.assign([], { skillId: "glove" }),
        { skillId: 5 },
        null,
        Object.defineProperty({}, "skillId", { get() { throw new Error("boom"); } }),
      ],
    },
  });
  assert.deepEqual(treeStateOf(corrupt).unlocked, [{ skillId: "bully_step", source: "tree", season: null, game: null }]);
  assert.deepEqual(ownedTreeSkillIds(reborn(), card({ skills: "bully_step" })), []);
  const arrayCard = [];
  arrayCard.skills = ["bully_step"];
  assert.deepEqual(ownedTreeSkillIds(reborn(), arrayCard), []);
});

test("non-record cards and corrupt unlock records fall back to refusal shapes", () => {
  assert.equal(skillAccess(reborn(), null, "bully_step"), null);
  assert.equal(skillAccess(reborn(), [], "bully_step"), null);
  assert.equal(aimAttributes(null, "bully_step"), null);
  assert.equal(aimAttributes([], "bully_step"), null);
  assert.throws(() => unlock(reborn(99, { fn: () => 1 }), card(), "bully_step"), /skill tree unlock unavailable: unknown/);
  const odd = unlock(reborn(99, { seasonYear: "1997" }), card(), "bully_step", { game: { x: 1 } });
  assert.deepEqual(odd.player.skillTree.unlocked, [{ skillId: "bully_step", source: "tree", season: null, game: null }]);
  const frozen = reborn();
  Object.freeze(frozen.player);
  assert.equal(recordEvidenceUnlock(frozen, "bully_step"), null);
  assert.equal(recordEvidenceUnlock({ player: [] }, "bully_step"), null);
});

test("corrupt nodes override never fabricates a node", () => {
  assert.equal(canUnlock(reborn(99), card(), "x", { nodes: [null, { id: "x", tier: 1, gate: [] }] }), "unknown");
  assert.equal(canUnlock(reborn(99), card(), "__proto__", { nodes: [{ id: "__proto__", tier: 1, gate: [] }] }), "unknown");
  assert.equal(canUnlock(reborn(99), card(), "bully_step", { nodes: "x" }), "unknown");
});
