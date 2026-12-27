// B453: corrupt-input guards for flowGuard + draftRandom + arenaLights.
// Valid input is unchanged; corrupt input falls back to the existing
// no-save / range-floor / warm-rig shape and never fabricates a save
// action, a roll, or a light.
import test from "node:test";
import assert from "node:assert/strict";
import { createFlowGuard } from "../js/data/flowGuard.js";
import { hash32, randomInt, seededRandom } from "../js/engine/draftRandom.js";
import { addArenaLights } from "../js/engine/arena/arenaLights.js";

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

test("anchor: valid flow, rolls and lights are unchanged", () => {
  const g = createFlowGuard();
  g.retire("f1");
  assert.equal(g.isRetired("f1"), true);
  assert.equal(g.unloadAction({ flowId: "f1", career: { kind: "career" }, simPaused: false }), null);
  assert.equal(g.unloadAction({ flowId: "f2", career: { kind: "career" }, simPaused: false }), "career");
  assert.equal(g.unloadAction({ flowId: "f2", career: null, simPaused: true }), "progress");
  assert.equal(g.unloadAction({ flowId: "f1", leagueCareer: { id: 1 }, career: null, simPaused: true }), "progress");
  g.revive();
  assert.equal(g.unloadAction({ flowId: "f1", career: null, simPaused: true }), "progress");
  assert.equal(hash32("seed|2026"), hash32("seed|2026"));
  assert.equal(seededRandom("b453")(), seededRandom("b453")());
  assert.equal(randomInt(() => 0, 48, 78), 48);
  assert.equal(randomInt(() => 0.999999, 48, 78), 78);
  const scene = new Obj();
  const { key } = addArenaLights(FakeT, scene, "broadcast");
  assert.equal(scene.children.length, 3);
  assert.deepEqual(key.args, [0xffffff, 1.9]);
  assert.deepEqual([key.position.x, key.position.y, key.position.z], [6, 16, 4]);
});

test("flowGuard: corrupt unload state never throws and never fabricates a save", () => {
  const g = createFlowGuard();
  g.retire("f1");
  for (const s of [null, undefined, 42, "career", true, Symbol("s"), []]) {
    assert.equal(g.unloadAction(s), null, String(typeof s));
  }
  assert.equal(g.unloadAction({ get flowId() { return boom(); } }), null);
  assert.equal(g.unloadAction(new Proxy({}, { get: boom, getOwnPropertyDescriptor: boom })), null);
  // Inherited fields are not this flow's state.
  assert.equal(g.unloadAction(Object.create({ flowId: "f2", career: { kind: "career" }, simPaused: true })), null);
  assert.equal(g.unloadAction({ flowId: "f2", career: Object.create({ kind: "career" }), simPaused: false }), null);
  assert.equal(g.unloadAction({ flowId: "f2", career: { get kind() { return boom(); } }, simPaused: false }), null);
  // Coerced truthiness fabricates neither a pause nor a league career:
  // a retired flow stays retired, a live flow saves nothing extra.
  for (const simPaused of ["false", "true", 1, [], {}, { valueOf: () => true }]) {
    assert.equal(g.unloadAction({ flowId: "f2", career: null, simPaused }), null);
  }
  for (const leagueCareer of ["false", "yes", 1, true, [], ["x"]]) {
    assert.equal(g.unloadAction({ flowId: "f1", leagueCareer, career: { kind: "career" }, simPaused: true }), null);
  }
});

test("flowGuard: only a real non-empty string id can retire a flow", () => {
  for (const id of [0, "", false, NaN, [], ["f1"], {}, { toString: () => "f1" }, Symbol("f1"), 10n]) {
    const g = createFlowGuard();
    g.retire(id);
    assert.equal(g.isRetired(id), false, String(typeof id));
    assert.equal(g.unloadAction({ flowId: id, career: { kind: "career" }, simPaused: false }), "career");
  }
  // A corrupt retire does not un-retire via matching, and revive still works.
  const g = createFlowGuard();
  g.retire("f1");
  assert.equal(g.isRetired(["f1"]), false);
  assert.equal(g.isRetired({ toString: () => "f1" }), false);
  g.revive();
  assert.equal(g.isRetired("f1"), false);
});

test("draftRandom: fractional or unsafe bounds never fabricate a non-integer roll", () => {
  assert.equal(randomInt(() => 0.99, 48.5, 78.5), 0);
  assert.equal(randomInt(() => 0.5, 0.5, 0.5), 0);
  assert.equal(randomInt(() => 0.5, 48, 78.5), 48);
  assert.equal(randomInt(() => 0.5, 0, 1e308), 0);
  assert.equal(randomInt(() => 0.5, 2 ** 53, 2 ** 53 + 10), 0);
  assert.equal(randomInt(() => 0.5, -10, -1), -5);
  assert.ok(Number.isSafeInteger(randomInt(() => 0.999, -100, 100)));
});

test("arenaLights: throwing constructors/add/set are isolated per light", () => {
  class BoomLight { constructor() { throw new Error("ctor"); } }
  // Throwing key constructor: ambient + hemisphere still land, key null.
  const s1 = new Obj();
  const r1 = addArenaLights({ DirectionalLight: BoomLight, AmbientLight: FakeT.AmbientLight, HemisphereLight: FakeT.HemisphereLight }, s1, "warm");
  assert.equal(r1.key, null);
  assert.equal(s1.children.length, 2);
  // Arrow function is not a constructor.
  const s2 = new Obj();
  const r2 = addArenaLights({ DirectionalLight: () => ({}), AmbientLight: FakeT.AmbientLight }, s2, "warm");
  assert.equal(r2.key, null);
  assert.equal(s2.children.length, 1);
  // Throwing ambient does not block the hemisphere.
  const s3 = new Obj();
  const r3 = addArenaLights({ DirectionalLight: FakeT.DirectionalLight, AmbientLight: BoomLight, HemisphereLight: FakeT.HemisphereLight }, s3, "warm");
  assert.ok(r3.key);
  assert.equal(s3.children.length, 2);
  // scene.add throwing: nothing lands, key null, no throw.
  const r4 = addArenaLights(FakeT, { add: boom }, "warm");
  assert.deepEqual(r4, { key: null });
  // add that fails only for the ambient still lands key + hemisphere.
  const s5 = new Obj();
  let calls = 0;
  s5.add = (...c) => { calls++; if (calls === 2) throw new Error("add"); s5.children.push(...c); };
  const r5 = addArenaLights(FakeT, s5, "warm");
  assert.ok(r5.key);
  assert.equal(s5.children.length, 2);
  // position.set throwing: key still added, just unpositioned.
  class BadSet extends Obj { constructor(...a) { super(...a); this.position = { set: boom }; } }
  const s6 = new Obj();
  const r6 = addArenaLights({ DirectionalLight: BadSet, AmbientLight: FakeT.AmbientLight }, s6, "warm");
  assert.ok(r6.key);
  assert.equal(s6.children.length, 2);
});
