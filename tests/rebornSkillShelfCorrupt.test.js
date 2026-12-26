/**
 * B392: corrupt-input review of js/reborn/skillShelf.js. Valid saves are byte-identical;
 * corrupt shapes fall back to the existing empty/unchanged/refusal shapes and never
 * fabricate a learned/shelved/waiting skill. Skill-id vocabulary stays the callers'
 * business (arbitrary string ids like "x1" still shelve, as skillShelf.test.js pins).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { AWAKENING_RULES } from "../js/career/player/signatureAwakening.js";
import { SKILL_PACKS, canRetainSkill, isLearnableSkill, skillSlotsFull } from "../js/data/skills.js";
import { effectiveExtras, learnedIds, shelfOf, shelvable, shelve, unshelve, unshelveBlocker, waitingForSlot } from "../js/reborn/skillShelf.js";

const ATHLETE = {
  skills: [], age: 22, heightCm: 211, speed: 80, stamina: 85, steal: 65, block: 80, strength: 88,
  paint: 72, mid: 68, three: 70, pass: 70, defense: 70, rebound: 72, handle: 70, offDribble: 70,
  intangibles: { motor: 75 },
};
const TARGET = AWAKENING_RULES.find((r) => r.abilityMet(ATHLETE) && isLearnableSkill(r.skillId) && canRetainSkill(ATHLETE, r.skillId)).skillId;
const SEVEN = Object.keys(SKILL_PACKS).filter((id) => id !== TARGET && isLearnableSkill(id) && canRetainSkill(ATHLETE, id)).slice(0, 7);
const fullCard = (skills = SEVEN) => ({ ...ATHLETE, skills });
const awakened = (ids) => ({ version: 1, ready: [], awakened: ids.map((skillId) => ({ skillId })) });
const hero = (over = {}) => ({ player: { awakening: awakened([]), ...over } });
const boom = (obj, key) => Object.defineProperty(obj, key, { enumerable: true, get() { throw new Error("boom"); } });

test("0. anchor: valid learned/effective/shelvable/shelve/unshelve/waiting are unchanged", () => {
  const r = hero({ awakening: awakened(["x1", "x2"]), skillTree: { unlocked: [{ skillId: "t1" }] } });
  assert.deepEqual(learnedIds(r), ["x1", "x2", "t1"]);
  assert.deepEqual(effectiveExtras(r), ["x1", "x2"]);
  assert.deepEqual(effectiveExtras(r, { tree: true }), ["x1", "x2", "t1"]);
  assert.deepEqual(shelvable(r, fullCard(["x1", "innate"])), ["x1"]);
  const shelved = shelve(r, "x2");
  assert.deepEqual(shelfOf(shelved), ["x2"]);
  assert.deepEqual(effectiveExtras(shelved, { tree: true }), ["x1", "t1"]);
  assert.equal(unshelveBlocker(shelved, fullCard(["x1"]), "x2"), "body", "unknown vocabulary still cannot come back");
  const waiting = hero({ awakening: { awakened: [], ready: [{ skillId: TARGET }] } });
  assert.deepEqual(waitingForSlot(waiting, fullCard()), [TARGET]);
  assert.ok(skillSlotsFull(fullCard()));
});

test("1. corrupt awakened/tree entries never fabricate learned skills; prototype/empty/non-string ids cannot be shelved", () => {
  const evil = boom({}, "skillId");
  const r = hero({
    awakening: { ready: [], awakened: [null, "x", 7, true, { skillId: 7 }, { skillId: true }, { skillId: "constructor" }, { skillId: "__proto__" }, { skillId: "" }, { skillId: "real1" }, evil, { skillId: "real1" }] },
    skillTree: { unlocked: [{ skillId: "toString" }, { skillId: "" }, { skillId: "tree1" }] },
  });
  assert.deepEqual(learnedIds(r), ["real1", "tree1"]);
  assert.deepEqual(effectiveExtras(r, { tree: true }), ["real1", "real1", "tree1"], "duplicate ledger entries keep their historical pass-through");
  for (const id of ["constructor", "__proto__", "", 7, true, null, { toString: () => "real1" }]) {
    assert.equal(shelve(r, id), r, `shelve(${String(id)}) is refused unchanged`);
  }
  assert.equal(shelve(r, "real1"), r, "a throwing-getter entry makes the save uncloneable: refusal, not a throw");
  assert.deepEqual(shelfOf(shelve(hero({ awakening: awakened(["real1"]) }), "real1")), ["real1"]);
});

test("2. non-record saves and throwing getters read as empty; corrupt options never switch the tree on", () => {
  for (const bad of [null, undefined, 7, "x", [], hero({ awakening: [] }), { player: [] }, { player: { awakening: "x" } }]) {
    assert.deepEqual(learnedIds(bad), []);
    assert.deepEqual(effectiveExtras(bad, { tree: true }), []);
  }
  const r = hero({ awakening: awakened(["x1"]), skillTree: { unlocked: [{ skillId: "t1" }] } });
  assert.deepEqual(learnedIds(boom({}, "player")), []);
  assert.deepEqual(learnedIds({ player: boom({}, "awakening") }), []);
  assert.deepEqual(effectiveExtras(r, null), ["x1"]);
  assert.deepEqual(effectiveExtras(r, "tree"), ["x1"]);
  assert.deepEqual(effectiveExtras(r, { tree: "false" }), ["x1"]);
  assert.deepEqual(effectiveExtras(r, { tree: 1 }), ["x1"]);
  assert.deepEqual(effectiveExtras(r, boom({}, "tree")), ["x1"]);
});

test("3. shelvable: corrupt card shapes offer nothing, and an already-shelved skill is not offered again", () => {
  const r = hero({ awakening: awakened(["x1", "x2"]) });
  for (const card of [null, [], { skills: "x1" }, { skills: {} }, { skills: 7 }, boom({}, "skills")]) {
    assert.deepEqual(shelvable(r, card), []);
  }
  assert.deepEqual(shelvable(r, { skills: ["x1", 7, "constructor", null, "x1"] }), ["x1"]);
  const shelved = shelve(r, "x1");
  assert.deepEqual(shelvable(shelved, { skills: ["x1", "x2"] }), ["x2"], "shelved-but-on-card (corrupt) is not re-offered");
});

test("4. waitingForSlot: corrupt/duplicate ready entries are isolated; prototype/duplicate card skills do not fill the card", () => {
  const r = hero({ awakening: { awakened: [], ready: [null, 7, { skillId: TARGET }, boom({}, "skillId"), { skillId: "constructor" }, { skillId: TARGET }] } });
  assert.deepEqual(waitingForSlot(r, fullCard()), [TARGET]);
  assert.deepEqual(waitingForSlot(r, { ...ATHLETE, skills: "1234567" }), []);
  assert.deepEqual(waitingForSlot(r, boom({ ...ATHLETE }, "skills")), []);
  assert.deepEqual(waitingForSlot(r, fullCard(["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf", "prototype", "x"])), [], "prototype keys are not card skills");
  assert.deepEqual(waitingForSlot(r, fullCard(Array(7).fill(SEVEN[0]))), [], "one skill seven times is one slot");
  assert.deepEqual(waitingForSlot(boom({}, "player"), fullCard()), []);
});

test("5. unshelveBlocker: a corrupt shelved prototype key cannot come back; corrupt cards refuse as body, never throw", () => {
  const corrupt = hero({ skillShelf: { version: 1, ids: ["constructor", "__proto__", ""] } });
  for (const id of ["constructor", "__proto__", "", 7, null]) {
    assert.equal(unshelveBlocker(corrupt, fullCard([]), id), "not-shelved");
    assert.equal(unshelve(corrupt, fullCard([]), id), corrupt);
  }
  const r = shelve(hero({ awakening: awakened([SEVEN[0]]) }), SEVEN[0]);
  assert.equal(unshelveBlocker(r, fullCard([]), SEVEN[0]), null);
  assert.equal(unshelveBlocker(r, { ...ATHLETE, skills: "1234567" }, SEVEN[0]), "body");
  assert.equal(unshelveBlocker(r, boom({ ...ATHLETE }, "skills"), SEVEN[0]), "body");
  assert.equal(unshelveBlocker(r, null, SEVEN[0]), "body");
  assert.equal(unshelveBlocker(r, fullCard(), SEVEN[0]), "slots-full");
});

test("6. uncloneable saves refuse unchanged; frozen saves still shelve and unshelve", () => {
  const r = hero({ awakening: awakened([SEVEN[0]]) });
  r.player.fn = () => 1;
  assert.equal(shelve(r, SEVEN[0]), r, "DataCloneError is a refusal, not a throw");
  const shelved = shelve(hero({ awakening: awakened([SEVEN[0]]) }), SEVEN[0]);
  shelved.player.fn = () => 1;
  assert.equal(unshelve(shelved, fullCard([]), SEVEN[0]), shelved);
  const frozen = Object.freeze(hero({ awakening: awakened([SEVEN[0]]) }));
  const next = shelve(frozen, SEVEN[0]);
  assert.deepEqual(shelfOf(next), [SEVEN[0]]);
  assert.deepEqual(shelfOf(unshelve(next, fullCard([]), SEVEN[0])), []);
});
