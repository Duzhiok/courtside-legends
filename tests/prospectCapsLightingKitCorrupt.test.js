// B457 corrupt-input review: prospectModel + capabilities + avatarLighting + myTeamViewKit.
// Pure corrupt-input guards only: valid inputs byte-identical, corrupt inputs fall back to the
// existing default/empty/refusal shapes, never fabricating a model/capability/lighting/name.
import test from "node:test";
import assert from "node:assert/strict";
import { PROSPECT_MODEL } from "../js/data/prospectModel.js";
import { webglAvailable } from "../js/core/capabilities.js";
import { addAvatarLights, LIGHTING_MODES } from "../js/ui/avatarLighting.js";
import { displayName } from "../js/ui/myTeamViewKit.js";

test("anchor: valid model/capability/rig/name unchanged", () => {
  assert.deepEqual([...LIGHTING_MODES], ["classic", "studio"]);
  assert.equal(PROSPECT_MODEL.vars.length, 16);
  assert.equal(PROSPECT_MODEL.pos.PG.mean.length, 16);
  assert.equal(webglAvailable({ createElement: () => ({ getContext: (k) => (k === "webgl2" ? {} : null) }) }), true);
  assert.equal(webglAvailable({ createElement: () => ({ getContext: () => null }) }), false);
  assert.equal(displayName({ name: "Jokić" }, "zh"), "Jokić");
  assert.equal(displayName({ name: "Real", nameEn: "Real EN" }, "en"), "Real EN");
});

test("prospectModel: nested model data is frozen, not just the root", () => {
  for (const part of [PROSPECT_MODEL, PROSPECT_MODEL.vars, PROSPECT_MODEL.eraKnees, PROSPECT_MODEL.pos,
    PROSPECT_MODEL.pos.PG, PROSPECT_MODEL.pos.PG.mean, PROSPECT_MODEL.pos.PG.era, PROSPECT_MODEL.pos.PG.era[0],
    PROSPECT_MODEL.pos.PG.spread[0], PROSPECT_MODEL.pos.PG.L[0], PROSPECT_MODEL.pos.PG.noise,
    PROSPECT_MODEL.soft, PROSPECT_MODEL.top]) {
    assert.equal(Object.isFrozen(part), true);
  }
  const mean0 = PROSPECT_MODEL.pos.PG.mean[0];
  assert.throws(() => { PROSPECT_MODEL.pos.PG.mean[0] = 999; }, TypeError);
  assert.throws(() => { PROSPECT_MODEL.vars.push("hacked"); }, TypeError);
  assert.equal(PROSPECT_MODEL.pos.PG.mean[0], mean0);
  assert.equal(PROSPECT_MODEL.vars.length, 16);
});

test("webglAvailable: a truthy primitive context fabricates no capability", () => {
  const doc = (ctx) => ({ createElement: () => ({ getContext: (k) => ctx[k] ?? null }) });
  for (const junk of ["yes", true, 1, Symbol("ctx")]) {
    assert.equal(webglAvailable(doc({ webgl2: junk })), false, `ctx ${typeof junk}`);
    assert.equal(webglAvailable(doc({ webgl: junk })), false, `ctx ${typeof junk}`);
  }
  // A corrupt webgl2 answer does not block a real webgl context.
  assert.equal(webglAvailable(doc({ webgl2: "yes", webgl: {} })), true);
});

test("webglAvailable: webgl2 throwing does not block the webgl fallback", () => {
  const doc = { createElement: () => ({ getContext: (k) => { if (k === "webgl2") throw new Error("x"); return {}; } }) };
  assert.equal(webglAvailable(doc), true);
  const bothThrow = { createElement: () => ({ getContext: () => { throw new Error("x"); } }) };
  assert.equal(webglAvailable(bothThrow), false);
});

function fakeRig() {
  const added = [];
  class Light { constructor(...args) { this.args = args; this.position = { set: (...p) => { this.pos = p; } }; } }
  const T = { HemisphereLight: Light, DirectionalLight: Light, AmbientLight: Light };
  return { T, Light, added, scene: { add: (...lights) => added.push(...lights) } };
}

test("addAvatarLights: valid classic/studio rigs unchanged", () => {
  const classic = fakeRig();
  addAvatarLights(classic.T, classic.scene, null, "classic");
  assert.equal(classic.added.length, 4);
  assert.deepEqual(classic.added[0].args, [0xdfe9ff, 0x8a7766, 0.9]);
  assert.deepEqual(classic.added[1].pos, [-2.2, 3.6, 4.2]);
  const studio = fakeRig();
  addAvatarLights(studio.T, studio.scene, null, "studio");
  assert.equal(studio.added.length, 6);
  assert.deepEqual(studio.added[0].args, [0xdfe9ff, 0xd9b79b, 0.85]);
});

test("addAvatarLights: corrupt T/scene/light never throws, no partial rig", () => {
  const rig = fakeRig();
  for (const [t, scene] of [[null, rig.scene], [undefined, rig.scene], [42, rig.scene], [rig.T, null], [rig.T, undefined], [rig.T, {}], [null, null]]) {
    addAvatarLights(t, scene, null, "studio"); // must not throw
  }
  // Missing AmbientLight in studio: the other five lights still land.
  const noAmbient = fakeRig();
  delete noAmbient.T.AmbientLight;
  addAvatarLights(noAmbient.T, noAmbient.scene, null, "studio");
  assert.equal(noAmbient.added.length, 5);
  // A light whose position.set throws is skipped whole; the rest still land.
  const badPos = fakeRig();
  badPos.T.DirectionalLight = class { constructor() { this.position = { set() { throw new Error("pos"); } }; } };
  addAvatarLights(badPos.T, badPos.scene, null, "classic");
  assert.equal(badPos.added.length, 1, "only the hemisphere light lands");
  // scene.add throwing for one light does not kill the rest.
  const flaky = fakeRig();
  let calls = 0;
  flaky.scene = { add: (...lights) => { calls += 1; if (calls === 2) throw new Error("add"); flaky.added.push(...lights); } };
  addAvatarLights(flaky.T, flaky.scene, null, "classic");
  assert.equal(flaky.added.length, 3);
});

test("displayName: an unbounded corrupt name renders empty / falls back", () => {
  assert.equal(displayName({ name: "x".repeat(100000) }, "zh"), "");
  assert.equal(displayName({ name: "Real", nameEn: "y".repeat(100000) }, "en"), "Real");
  assert.equal(displayName({ name: "x".repeat(256) }, "zh").length, 256, "boundary name kept");
  assert.equal(displayName({ name: "x".repeat(257) }, "zh"), "");
});
