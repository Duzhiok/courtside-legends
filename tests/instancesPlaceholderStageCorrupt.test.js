// B425: corrupt-input guards for arenaInstances + avatar2dPlaceholder + avatarStage.
// Valid input is unchanged; corrupt input falls back to the existing
// no-instance / empty-mesh / null-placeholder / no-stage shape and never
// fabricates instance geometry, colours, a placeholder layer, or a stage scale.
import test from "node:test";
import assert from "node:assert/strict";
import { canInstance, instancedBoxes, disposeTree } from "../js/engine/arena/arenaInstances.js";
import { placeholderImage } from "../js/ui/avatar2d/avatar2dPlaceholder.js";
import { createStage } from "../js/ui/avatarStage.js";

const boom = () => { throw new Error("boom"); };
const vec = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } });
class Dummy { constructor() { this.position = vec(); this.rotation = vec(); this.scale = vec(); this.matrix = {}; } updateMatrix() { const xyz=(v)=>({x:v.x,y:v.y,z:v.z}); this.matrix = { p: xyz(this.position), s: xyz(this.scale), ry: this.rotation.y }; } }
class IMesh {
  constructor(geo, mat, count) { this.geometry = geo; this.material = mat; this.count = count; this.matrices = []; this.colors = []; this.instanceMatrix = {}; this.instanceColor = null; }
  setMatrixAt(i, m) { this.matrices[i] = m; }
  setColorAt(i, c) { this.colors[i] = c.value; this.instanceColor = {}; }
}
const FakeT = {
  InstancedMesh: IMesh, Object3D: Dummy,
  BoxGeometry: class { constructor(w, h, d) { this.args = [w, h, d]; } },
  Color: class { set(c) { this.value = c; return this; } },
};
const BOX = { x: 1, y: 2, z: 3, sx: 4, sy: 5, sz: 6 };

function fakeCtx(ops = []) {
  const rec = (n) => (...a) => ops.push([n, ...a]);
  return { ops, beginPath: rec("beginPath"), ellipse: rec("ellipse"), fill: rec("fill"), stroke: rec("stroke"),
    fillRect: rec("fillRect"), strokeRect: rec("strokeRect"), closePath: rec("closePath"),
    save: rec("save"), restore: rec("restore"), fillText: rec("fillText") };
}
const makeCanvas = (ctx) => (w, h) => ({ width: w, height: h, getContext: () => ctx });

class Group {
  constructor() { this.children = []; this.scale = { v: 1, setScalar(s) { this.v = s; } }; this.position = { y: 0 }; this.name = ""; }
  add(...c) { this.children.push(...c); }
  traverse(fn) { fn(this); for (const c of this.children) fn(c); }
}
class SMesh { constructor(g, m) { this.geometry = g; this.material = m; this.rotation = { x: 0 }; this.position = { y: 0 }; } }
const geo = class { constructor(...a) { this.args = a; } dispose() { this.disposed = true; } };
const mat = class { constructor(o) { Object.assign(this, o); } dispose() { this.disposed = true; } };
const StageT = { Group, Mesh: SMesh, CylinderGeometry: geo, CircleGeometry: geo, TorusGeometry: geo,
  PlaneGeometry: geo, MeshStandardMaterial: mat, MeshBasicMaterial: mat,
  CanvasTexture: class { constructor(c) { this.image = c; } }, SRGBColorSpace: "srgb" };
function stubDocument(ctx) {
  const prev = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  return () => { if (prev === undefined) delete globalThis.document; else globalThis.document = prev; };
}
const shadowCtx = () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} });

test("anchor: valid instances, placeholder and stage are unchanged", () => {
  assert.equal(canInstance(FakeT), true);
  const mesh = instancedBoxes(FakeT, [{ ...BOX, ry: 0.5, color: 0x112233 }, { ...BOX, x: 7 }], "mat");
  assert.equal(mesh.count, 2);
  assert.deepEqual(mesh.matrices[0].p, { x: 1, y: 2, z: 3 });
  assert.deepEqual(mesh.matrices[0].s, { x: 4, y: 5, z: 6 });
  assert.equal(mesh.matrices[0].ry, 0.5);
  assert.equal(mesh.matrices[1].ry, 0);
  assert.deepEqual(mesh.colors, [0x112233]);
  assert.equal(mesh.instanceMatrix.needsUpdate, true);
  assert.equal(mesh.instanceColor.needsUpdate, true);
  assert.equal(mesh.frustumCulled, false);

  const ctx = fakeCtx();
  const canvas = placeholderImage({ role: "body" }, makeCanvas(ctx));
  assert.equal(canvas.width, 1024);
  assert.ok(ctx.ops.some((o) => o[0] === "fillText" && o[1] === "PLACEHOLDER"));
  assert.equal(placeholderImage({ role: "nope" }, makeCanvas(fakeCtx())), null);

  const restore = stubDocument(shadowCtx());
  try {
    const stage = createStage(StageT);
    assert.equal(stage.group.name, "ShowcaseStage");
    assert.equal(stage.group.children.length, 4);
    stage.place(2);
    assert.equal(stage.group.scale.v, 0.6);
    assert.ok(Math.abs(stage.group.position.y - (-1 - 0.03 * 0.6)) < 1e-12);
    stage.dispose();
    assert.ok(stage.group.children.every((c) => c.geometry.disposed && c.material.disposed));
  } finally { restore(); }
});

test("canInstance: only real constructors count, throwing getters are false", () => {
  for (const bad of [null, undefined, 42, "T", {}, { InstancedMesh: 1, Object3D: Dummy },
    { InstancedMesh: IMesh }, { InstancedMesh: IMesh, Object3D: {} },
    { get InstancedMesh() { boom(); }, Object3D: Dummy }]) {
    assert.equal(canInstance(bad), false);
  }
});

test("instancedBoxes: corrupt T/items never fabricate geometry or colours", () => {
  assert.equal(instancedBoxes(null, [BOX], "mat"), null);
  assert.equal(instancedBoxes({}, [BOX], "mat"), null);
  for (const items of [null, undefined, "boxes", 42, {}]) {
    assert.equal(instancedBoxes(FakeT, items, "mat").count, 0);
  }
  const mixed = instancedBoxes(FakeT, [
    null, "box", { ...BOX, x: "1" }, { ...BOX, y: true }, { ...BOX, z: [3] },
    { ...BOX, sx: NaN }, { ...BOX, sy: Infinity }, { ...BOX, sz: 6n },
    { ...BOX, x: Symbol("x") }, { ...BOX, get x() { boom(); } },
    { ...BOX, x: 9, ry: "0.5", color: { toString: () => "#112233" } },
    { ...BOX, x: 10, color: Symbol("c") },
    { ...BOX, x: 11, color: "#445566" },
  ], "mat");
  assert.equal(mixed.count, 3);
  assert.deepEqual(mixed.matrices.map((m) => m.p.x), [9, 10, 11]);
  assert.equal(mixed.matrices[0].ry, 0);
  assert.equal(mixed.colors.length, 3);
  assert.equal(mixed.colors[0], undefined);
  assert.equal(mixed.colors[2], "#445566");
  // A lying/huge length must not allocate or scan unboundedly.
  assert.equal(instancedBoxes(FakeT, new Array(10_000_000), "mat").count, 0);
  const lying = new Proxy([BOX], { get(t, k) { if (k === "length") boom(); return t[k]; } });
  assert.equal(instancedBoxes(FakeT, lying, "mat").count, 0);
});

test("disposeTree: corrupt roots/nodes/materials never throw, shared parts die once", () => {
  for (const bad of [null, undefined, "tree", 42, Symbol("r"), {}]) {
    assert.doesNotThrow(() => disposeTree(bad));
  }
  let geoKills = 0, removed = null;
  const shared = { dispose() { geoKills++; } };
  const nodes = [
    null, "node",
    { geometry: shared, material: [null, "mat", Symbol("m"), { map: { dispose: boom }, dispose() { this.dead = true; } }], dispose: boom },
    { geometry: shared, material: { dispose() { this.dead = true; } } },
    { get geometry() { boom(); }, material: null },
    { geometry: { dispose: boom }, get material() { boom(); } },
  ];
  const root = { traverse: (fn) => nodes.forEach(fn), parent: { remove: (r) => { removed = r; } } };
  assert.doesNotThrow(() => disposeTree(root));
  assert.equal(geoKills, 1);
  assert.equal(nodes[2].material[3].dead, true);
  assert.equal(nodes[3].material.dead, true);
  assert.equal(removed, root);
});

test("placeholderImage: prototype/coerced roles and corrupt canvas factories return null", () => {
  let calls = 0;
  const counting = (w, h) => { calls++; return makeCanvas(fakeCtx())(w, h); };
  for (const layer of [null, undefined, "body", 42, [], { role: ["body"] }, { role: { toString: () => "body" } },
    { role: "constructor" }, { role: "__proto__" }, { role: "toString" }, { role: "hasOwnProperty" },
    { get role() { boom(); } }]) {
    assert.equal(placeholderImage(layer, counting), null);
  }
  assert.equal(calls, 0);
  for (const factory of [null, undefined, "canvas", 42, boom, () => null, () => ({}),
    () => ({ getContext: boom }), () => ({ getContext: () => null }),
    () => ({ getContext: () => ({}) })]) {
    assert.equal(placeholderImage({ role: "body" }, factory), null);
  }
});

test("createStage: corrupt T returns null, corrupt shadow canvas still stages", () => {
  for (const bad of [null, undefined, {}, { ...StageT, Group: 1 }, { ...StageT, MeshBasicMaterial: undefined },
    { get Group() { boom(); } }]) {
    assert.equal(createStage(bad), null);
  }
  const restore = stubDocument(null); // no 2d context: shadow texture is skipped, stage still built
  try {
    const stage = createStage(StageT);
    assert.equal(stage.group.children.length, 4);
    assert.equal(stage.group.children[3].material.map, null);
  } finally { restore(); }
});

test("stage place/dispose: corrupt heights keep placement, corrupt materials never throw", () => {
  const restore = stubDocument(shadowCtx());
  try {
    const stage = createStage(StageT);
    stage.place(2);
    const scale = stage.group.scale.v, y = stage.group.position.y;
    for (const bad of ["2", true, [2], NaN, Infinity, -1, 0, null, undefined, Symbol("h"), 2n, { valueOf: () => 3 }]) {
      stage.place(bad);
      assert.equal(stage.group.scale.v, scale);
      assert.equal(stage.group.position.y, y);
    }
    stage.group.children[0].material = [null, "mat", { map: null, dispose: boom }, { dispose() { this.dead = true; } }];
    stage.group.children[1].geometry = { dispose: boom };
    assert.doesNotThrow(() => stage.dispose());
    assert.equal(stage.group.children[0].material[3].dead, true);
  } finally { restore(); }
});
