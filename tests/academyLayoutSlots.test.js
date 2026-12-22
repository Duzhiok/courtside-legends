/**
 * Academy D3 prerequisite: equipment raises the Training Camp to 4 slots, so all four residents can be in ONE camp (or all four
 * waiting at `ready`). The overflow grid used to put the 4th inside trainee at x 8.4 and the 4th `ready` one at z 4.8, both off the
 * floor, and stood the 3rd/4th playmaker on the 2nd one's running line. Pinned with the real layout and the real station positions.
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../js/vendor/three.module.js";
import { facilityAt } from "../js/engine/academy3d/academyCamera.js";
import { layoutResidents, CAMPS, SPOTS } from "../js/engine/academy3d/academyActivities.js";
import { buildEquipmentProps } from "../js/engine/academy3d/equipmentProps.js";
import { INITIAL_SLOTS, MAX_EXTRA_SLOTS } from "../js/data/trainingRules.js";

const MAX_SLOTS = INITIAL_SLOTS + MAX_EXTRA_SLOTS;
const FLOOR = { x0: -8, x1: 8, z0: -4.5, z1: 4.5 }; // ROOM in academyScene.js
const WALL_MARGIN = 0.3;
const BODY = 0.55; // two residents closer than this clip each other
const K = 1.5;
const box = (t, w, h, d, color, x, y, z) => {
  const m = new t.Mesh(new t.BoxGeometry(w, h, d), new t.MeshStandardMaterial({ color }));
  m.position.set(x, y, z);
  return m;
};
const stations = ["bay1", "bay2", "pace1", "pace2"].map((id) => new T.Box3().setFromObject(buildEquipmentProps(T, [id], { box, K })));
const mk = (n, activity, camp) => Array.from({ length: n }, (_, i) => ({ cardId: `c${i}`, activity, camp }));

/** Points a resident occupies: its spot, plus samples along a running line. */
function occupied(spot) {
  if (!spot.path) return [[spot.x, spot.z]];
  const pts = [];
  const p = spot.path;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    for (let t = 0; t <= 1; t += 0.1) pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return pts;
}

const scenarios = [...CAMPS.map((c) => [`${c} training`, mk(MAX_SLOTS, "train", c)]), ["ready (done, unclaimed)", mk(MAX_SLOTS, "ready")], ["partner drill (two pairs)", mk(MAX_SLOTS, "drill")]];

for (const [label, residents] of scenarios) {
  test(`${label}: ${MAX_SLOTS} residents in one place all stand on listed spots, on the floor, clear of equipment and each other`, () => {
    const laid = layoutResidents(residents);
    const key = laid[0].key;
    for (const l of laid) assert.ok(SPOTS[key].includes(l.spot), `${label}: no overflow spot is needed for ${MAX_SLOTS} residents`);
    const pts = laid.map((l) => occupied(l.spot));
    for (const group of pts) {
      for (const [x, z] of group) {
        assert.equal(facilityAt(x, z), key, `${label}: tapping (${x.toFixed(1)}, ${z.toFixed(1)}) must open this facility, not ${facilityAt(x, z)}`);
        assert.ok(x > FLOOR.x0 + WALL_MARGIN && x < FLOOR.x1 - WALL_MARGIN && z > FLOOR.z0 + WALL_MARGIN && z < FLOOR.z1 - WALL_MARGIN, `${label}: (${x.toFixed(1)}, ${z.toFixed(1)}) is on the floor`);
        for (const b of stations) {
          const hit = x > b.min.x - 0.35 && x < b.max.x + 0.35 && z > b.min.z - 0.35 && z < b.max.z + 0.35;
          assert.ok(!hit, `${label}: (${x.toFixed(1)}, ${z.toFixed(1)}) is inside an equipment station`);
        }
      }
    }
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const close = Math.min(...pts[i].flatMap((a) => pts[j].map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))));
        assert.ok(close >= BODY, `${label}: residents ${i} and ${j} come within ${close.toFixed(2)} m of each other`);
      }
    }
  });
}
