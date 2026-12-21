/**
 * Academy D1 step 6: the 3D base draws what the account owns (js/engine/academy3d/equipmentProps.js), and only that.
 * Runs on the real three.js in Node (meshes and boxes need no WebGL); the drawn picture itself is checked in a browser by
 * scripts/qa/training-equipment.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../js/vendor/three.module.js";
import { buildEquipmentProps } from "../js/engine/academy3d/equipmentProps.js";
import { createAcademy } from "../js/ui/academyView.js";
import { SPOTS } from "../js/engine/academy3d/academyActivities.js";

const K = 1.5;
const box = (t, w, h, d, color, x, y, z) => {
  const m = new t.Mesh(new t.BoxGeometry(w, h, d), new t.MeshStandardMaterial({ color }));
  m.position.set(x, y, z);
  return m;
};
const build = (owned) => buildEquipmentProps(T, owned, { box, K });
const bounds = (group) => new T.Box3().setFromObject(group);

test("1. nothing owned draws nothing; each owned item draws exactly one station", () => {
  assert.equal(build([]).children.length, 0);
  assert.equal(build(undefined).children.length, 0);
  for (const id of ["bay1", "bay2", "pace1", "pace2"]) {
    const g = build([id]);
    assert.deepEqual(g.userData.items, [id]);
    assert.equal(g.children.length, 1, `${id}: one station`);
  }
  assert.equal(build(["bay1", "bay2", "pace1", "pace2"]).children.length, 4);
});

test("2. unknown ids and repeats draw nothing extra (the same rule equipmentEffect applies)", () => {
  const g = build(["bay1", "bay1", "bogus", "bay1"]);
  assert.deepEqual(g.userData.items, ["bay1"]);
  assert.equal(g.children.length, 1);
});

test("3. every station sits inside the room and no two stations overlap", () => {
  const ids = ["bay1", "bay2", "pace1", "pace2"];
  const boxes = ids.map((id) => bounds(build([id])));
  boxes.forEach((b, i) => {
    assert.ok(b.min.x >= -8 && b.max.x <= 8 && b.min.z >= -4.5 && b.max.z <= 4.5, `${ids[i]} inside the floor: x ${b.min.x}..${b.max.x}, z ${b.min.z}..${b.max.z}`);
  });
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) assert.equal(boxes[i].intersectsBox(boxes[j]), false, `${ids[i]} vs ${ids[j]}`);
  }
});

test("4. no station is on a spot where a resident stands or walks (a figure must never clip into equipment)", () => {
  const MARGIN = 0.35; // half a shoulder width plus a little air
  const points = [];
  for (const spots of Object.values(SPOTS)) {
    for (const s of spots) {
      points.push([s.x, s.z]);
      const path = s.path || [];
      path.forEach((p, i) => {
        points.push(p);
        const next = path[(i + 1) % path.length];
        for (const t of [0.25, 0.5, 0.75]) points.push([p[0] + (next[0] - p[0]) * t, p[1] + (next[1] - p[1]) * t]);
      });
    }
  }
  for (const id of ["bay1", "bay2", "pace1", "pace2"]) {
    const b = bounds(build([id]));
    const hit = points.find(([x, z]) => x > b.min.x - MARGIN && x < b.max.x + MARGIN && z > b.min.z - MARGIN && z < b.max.z + MARGIN);
    assert.equal(hit, undefined, `${id} (x ${b.min.x.toFixed(2)}..${b.max.x.toFixed(2)}, z ${b.min.z.toFixed(2)}..${b.max.z.toFixed(2)}) is on a resident spot ${hit}`);
  }
});

test("5. the base page feeds the scene the account's equipment: at mount, and again when the account changes", async () => {
  const els = {};
  const get = (s) => (els[s] ||= { style: {}, hidden: false, textContent: "", innerHTML: "", dataset: {}, addEventListener() {}, classList: { add() {}, remove() {}, contains: () => false }, querySelector: get, scrollIntoView() {} });
  const root = { querySelector: get };
  els["[data-academy]"] = Object.assign(get("x"), { hidden: true, querySelector: get });
  const account = { playerIds: [], gold: 0, training: { sessions: [], log: [], seq: 0 }, academy: { equipment: ["bay1"] } };
  const seen = [];
  const room = { update() {}, setEquipment: (ids) => seen.push(ids), dispose() {} };
  let mountOpts = null;
  const academy = createAcademy({ root, getAccount: () => account, getTraining: () => ({}), now: () => 1000, mount: async (_el, o) => { mountOpts = o; return room; } });
  await academy.open();
  assert.deepEqual(mountOpts.equipment, ["bay1"], "the scene is created already showing what is owned");
  account.academy.equipment = ["bay1", "pace1", "bogus"];
  academy.refresh();
  assert.deepEqual(seen.at(-1), ["bay1", "pace1"], "unknown ids are filtered, shop order kept");
});
