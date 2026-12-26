import assert from "node:assert/strict";
import test from "node:test";
import { MAX_EPIPHANY } from "../js/data/epiphany.js";
import { SKILL_PACKS } from "../js/data/skills.js";
import { addAvatarLights, LIGHTING_MODES } from "../js/ui/avatarLighting.js";
import { createGate, deferUntil } from "../js/ui/bootGate.js";
import { learnedBadgeHtml, learnedLineHtml, learnedSkillIds } from "../js/ui/learnedBadge.js";

const SKILLS = Object.keys(SKILL_PACKS);
const [S1, S2, S3] = SKILLS;
const boom = () => { throw new Error("boom"); };

test("anchor: valid gate, lighting modes and learned badge are unchanged", async () => {
  const gate = createGate();
  gate.open();
  assert.equal(await deferUntil(gate, async (a) => a + 1)(1), 2);
  assert.deepEqual([...LIGHTING_MODES], ["classic", "studio"]);
  assert.deepEqual(learnedSkillIds({ x: { learned: [S1, S2] } }, "x"), [S1, S2]);
  assert.match(learnedBadgeHtml([S1], "zh"), new RegExp(`已领悟 1/${MAX_EPIPHANY}`));
  assert.match(learnedLineHtml([S1], "zh"), /场上领悟/);
});

test("deferUntil: corrupt gate/fn never throws and fabricates no call", async () => {
  let calls = 0;
  const fn = async () => { calls += 1; return "ran"; };
  for (const gate of [null, undefined, 42, "gate", {}, { ready: 42 }, { ready: null }, { get ready() { boom(); } }]) {
    assert.equal(await deferUntil(gate, fn)(), undefined);
  }
  const gate = createGate();
  gate.open();
  for (const bad of [null, undefined, 42, "fn", {}]) {
    assert.equal(await deferUntil(gate, bad)(), undefined);
  }
  assert.equal(calls, 0, "corrupt gate must not run fn");
});

function fakeRig() {
  const added = [];
  class Light { constructor(...args) { this.args = args; this.position = { set() {} }; } }
  const T = { HemisphereLight: Light, DirectionalLight: Light, AmbientLight: Light };
  return { T, scene: { add: (...lights) => added.push(...lights) }, added };
}

test("addAvatarLights: only the real \"studio\" mode gets the studio rig", () => {
  const classic = fakeRig();
  addAvatarLights(classic.T, classic.scene, null, "classic");
  const studio = fakeRig();
  addAvatarLights(studio.T, studio.scene, null, "studio");
  assert.ok(studio.added.length > classic.added.length, "studio adds bounce + ambient");
  for (const mode of [undefined, null, "bogus", "STUDIO", 42, true, ["studio"], { toString: () => "studio" }, Symbol("studio")]) {
    const rig = fakeRig();
    addAvatarLights(rig.T, rig.scene, null, mode);
    assert.equal(rig.added.length, classic.added.length, `mode ${String(mode)} must fall back to classic`);
    assert.deepEqual(rig.added[0].args, classic.added[0].args);
  }
});

test("learnedSkillIds: prototype/coerced bref and throwing getters fabricate nothing", () => {
  assert.deepEqual(learnedSkillIds({}, "constructor"), []);
  assert.deepEqual(learnedSkillIds({}, "__proto__"), []);
  assert.deepEqual(learnedSkillIds({ x: { learned: [S1] } }, ["x"]), []);
  assert.deepEqual(learnedSkillIds({ x: { learned: [S1] } }, { toString: () => "x" }), []);
  assert.deepEqual(learnedSkillIds([{ learned: [S1] }], "0"), [], "array ledger is not a ledger");
  assert.deepEqual(learnedSkillIds({ x: [{ learned: [S1] }] }, "x"), []);
  assert.deepEqual(learnedSkillIds({ get x() { boom(); } }, "x"), []);
  assert.deepEqual(learnedSkillIds({ x: { get learned() { boom(); } } }, "x"), []);
  assert.deepEqual(learnedSkillIds(null, "x"), []);
});

test("learnedSkillIds: prototype/duplicate ids dropped, capped at MAX_EPIPHANY (unknown ids keep raw display)", () => {
  assert.deepEqual(learnedSkillIds({ x: { learned: ["constructor", "__proto__", "toString", S1] } }, "x"), [S1]);
  assert.deepEqual(learnedSkillIds({ x: { learned: [S1, S1, S2, S3] } }, "x"), [S1, S2]);
  const spiky = [S1];
  Object.defineProperty(spiky, "1", { get: boom });
  spiky.length = 3;
  spiky[2] = S2;
  assert.deepEqual(learnedSkillIds({ x: { learned: spiky } }, "x"), [S1, S2]);
});

test("learned badge/line: corrupt ids render nothing instead of throwing or fabricating", () => {
  for (const ids of [null, undefined, 42, S1, {}, ["constructor"], ["__proto__"], [42], [null], [Symbol("s")], [{ toString: () => S1 }]]) {
    assert.equal(learnedBadgeHtml(ids, "zh"), "");
    assert.equal(learnedLineHtml(ids, "zh"), "");
  }
});

test("learned badge/line: junk mixed with real ids counts only the real, unique, capped ones", () => {
  const badge = learnedBadgeHtml([S1, "constructor", S1, 42, S2, S3], "zh");
  assert.match(badge, new RegExp(`已领悟 ${MAX_EPIPHANY}/${MAX_EPIPHANY}`));
  assert.ok(!badge.includes("Object") && !badge.includes("constructor"));
  const spiky = [S1];
  Object.defineProperty(spiky, "1", { get: boom });
  spiky.length = 2;
  assert.match(learnedBadgeHtml(spiky, "zh"), /已领悟 1\//);
  assert.match(learnedLineHtml(spiky, "zh"), /场上领悟/);
});
