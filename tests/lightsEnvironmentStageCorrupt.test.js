// B426: corrupt-input guards for arenaLights + arenaEnvironment + myWorldStage.
// Valid input is unchanged; corrupt input falls back to the existing warm rig /
// null-environment / no-op shape and never fabricates a rig, crowd, glow or cheer.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../js/vendor/three.module.js";
import { addArenaLights } from "../js/engine/arena/arenaLights.js";
import { buildArenaEnvironment } from "../js/engine/arena/arenaEnvironment.js";
import { ARENA_PRESETS, QUALITY_PROFILES } from "../js/engine/arena/arenaPresets.js";
import { lockerRoomSvg } from "../js/ui/myWorldStage.js";

const boom = () => { throw new Error("boom"); };
class Obj {
  constructor(...a) {
    this.args = a;
    this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
    this.children = [];
  }
  add(...c) { this.children.push(...c); }
}
const FakeT = { DirectionalLight: class extends Obj {}, AmbientLight: class extends Obj {}, HemisphereLight: class extends Obj {} };
const preset = ARENA_PRESETS.classic;
const drawables = (root) => { let n = 0; root.traverse((o) => { if (o.isMesh) n++; }); return n; };

test("anchor: valid lights, environment and stage art are unchanged", () => {
  const scene = new Obj();
  const { key } = addArenaLights(FakeT, scene, "broadcast");
  assert.equal(scene.children.length, 3);
  assert.deepEqual(key.args, [0xffffff, 1.9]);
  assert.deepEqual([key.position.x, key.position.y, key.position.z], [6, 16, 4]);
  const env = buildArenaEnvironment(THREE, new THREE.Scene(), preset, QUALITY_PROFILES.low, { doc: null, colors: { home: 0x112233, away: "#445566" } });
  assert.ok(env && env.spectators > 300);
  env.update(1000); env.cheer(1, "home", 1000); env.update(1100); env.setSnapshot(null); env.dispose();
  const svg = lockerRoomSvg();
  assert.equal(svg, lockerRoomSvg());
  assert.ok(svg.startsWith('<svg class="mw-stage-art" viewBox="0 0 1000 700"'));
  assert.ok(!svg.includes("undefined") && !svg.includes("NaN"));
});

test("lights: prototype/coerced lighting names fall back to the warm rig, never throw or borrow a rig", () => {
  for (const lighting of ["constructor", "__proto__", "toString", "hasOwnProperty", ["broadcast"], { toString: () => "broadcast" }, Symbol("warm"), 42, null, true]) {
    const scene = new Obj();
    const { key } = addArenaLights(FakeT, scene, lighting);
    assert.deepEqual(key.args, [0xffe8c8, 1.5], `lighting=${String(lighting)}`);
    assert.equal(scene.children.length, 3);
  }
});

test("lights: a minimal/corrupt THREE-like or scene gets what it has, never a throw", () => {
  assert.deepEqual(addArenaLights(null, new Obj(), "warm"), { key: null });
  assert.deepEqual(addArenaLights({}, new Obj(), "warm"), { key: null });
  assert.deepEqual(addArenaLights(FakeT, null, "warm"), { key: null });
  assert.deepEqual(addArenaLights(FakeT, {}, "warm"), { key: null });
  assert.deepEqual(addArenaLights(FakeT, { add: "nope" }, "warm"), { key: null });
  // No DirectionalLight: ambient + hemisphere still land, key is null.
  const noKey = new Obj();
  const { AmbientLight, HemisphereLight } = FakeT;
  assert.deepEqual(addArenaLights({ AmbientLight, HemisphereLight }, noKey, "warm"), { key: null });
  assert.equal(noKey.children.length, 2);
  // Truthy non-function hemisphere / throwing getters are skipped, not constructed.
  const scene = new Obj();
  const weird = { DirectionalLight: FakeT.DirectionalLight, AmbientLight: FakeT.AmbientLight, HemisphereLight: 5 };
  assert.equal(addArenaLights(weird, scene, "warm").key.args[1], 1.5);
  assert.equal(scene.children.length, 2);
  const throwing = { get DirectionalLight() { return boom(); }, AmbientLight: FakeT.AmbientLight };
  const scene2 = new Obj();
  assert.deepEqual(addArenaLights(throwing, scene2, "warm"), { key: null });
  assert.equal(scene2.children.length, 1);
  // A key light without position.set is still added, just unpositioned.
  class Bare { constructor(...a) { this.args = a; } }
  const scene3 = new Obj();
  const bare = addArenaLights({ DirectionalLight: Bare, AmbientLight: FakeT.AmbientLight }, scene3, "warm");
  assert.ok(bare.key instanceof Bare);
  assert.equal(scene3.children.length, 2);
});

test("environment: corrupt profile/preset/scene/opts refuse as null or default, never throw or fabricate", () => {
  const scene = () => new THREE.Scene();
  assert.equal(buildArenaEnvironment(THREE, scene(), preset, null), null);
  assert.equal(buildArenaEnvironment(THREE, scene(), preset, "high"), null);
  assert.equal(buildArenaEnvironment(THREE, scene(), preset, { crowd: "0.5", detail: true }), null);
  assert.equal(buildArenaEnvironment(THREE, scene(), preset, { crowd: NaN }), null);
  assert.equal(buildArenaEnvironment(THREE, scene(), preset, { crowd: Infinity }), null);
  assert.equal(buildArenaEnvironment(THREE, scene(), preset, { crowd: true }), null);
  assert.equal(buildArenaEnvironment(THREE, scene(), preset, { get crowd() { return boom(); } }), null);
  assert.equal(buildArenaEnvironment(THREE, scene(), null, QUALITY_PROFILES.low), null);
  assert.equal(buildArenaEnvironment(THREE, scene(), "classic", QUALITY_PROFILES.low), null);
  assert.equal(buildArenaEnvironment(THREE, null, preset, QUALITY_PROFILES.low), null);
  assert.equal(buildArenaEnvironment(THREE, {}, preset, QUALITY_PROFILES.low), null);
  // Corrupt opts fall back to defaults (doc null, default team colours) and still build.
  for (const opts of [null, "opts", 42, { colors: "red" }, { colors: { get home() { return boom(); }, away: Symbol("x") } }, { get colors() { return boom(); } }]) {
    const env = buildArenaEnvironment(THREE, scene(), preset, QUALITY_PROFILES.low, opts);
    assert.ok(env && env.spectators > 300, `opts=${String(opts)}`);
    env.dispose();
  }
});

test("environment: detail only glows on a real true", () => {
  const off = buildArenaEnvironment(THREE, new THREE.Scene(), preset, { crowd: 0.3, detail: false });
  const fake = buildArenaEnvironment(THREE, new THREE.Scene(), preset, { crowd: 0.3, detail: "false" });
  const on = buildArenaEnvironment(THREE, new THREE.Scene(), preset, { crowd: 0.3, detail: true });
  assert.equal(drawables(fake.group), drawables(off.group));
  assert.ok(drawables(on.group) > drawables(off.group));
  off.dispose(); fake.dispose(); on.dispose();
});

test("environment: corrupt update/cheer clocks and levels are no-ops, not poison", () => {
  const env = buildArenaEnvironment(THREE, new THREE.Scene(), preset, QUALITY_PROFILES.low);
  for (const now of ["1000", NaN, Infinity, null, Symbol("t"), { valueOf: boom }]) env.update(now);
  env.cheer(Symbol("lvl"), "home", 1000);
  env.cheer(1, "constructor", 1000);
  env.cheer("2", "home", "1000");
  env.cheer(1, "home", NaN);
  env.update(1100); // a poisoned cheer would throw or fabricate a hop here
  env.cheer(1, "away", 2000);
  env.update(2100);
  env.dispose();
});
