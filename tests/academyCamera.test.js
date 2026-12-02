import test from "node:test";
import assert from "node:assert/strict";
import { AREAS, FACILITY_ZONES, TOUR_ORDER, areaOf, easeView, facilityAt, labelScale, tourStops, viewFor } from "../js/engine/academy3d/academyCamera.js";
import { SPOTS } from "../js/engine/academy3d/academyActivities.js";

test("areaOf: dorm life in the dorm, a session in its camp, a finished one at the claim spot", () => {
  assert.equal(areaOf({ activity: "sleep" }), "dorm");
  assert.equal(areaOf({ activity: "rest" }), "dorm");
  assert.equal(areaOf({ activity: "free" }), "dorm");
  assert.equal(areaOf({ activity: "idle" }), "dorm");
  assert.equal(areaOf({ activity: "train", camp: "defense" }), "defense");
  assert.equal(areaOf({ activity: "ready", camp: "inside" }), "ready");
  for (const k of TOUR_ORDER) assert.ok(AREAS[k], k);
});

test("viewFor: overview keeps the old framing; a close-up fits its extent on wide and narrow hosts", () => {
  assert.equal(viewFor("overview", 16 / 10).halfH, 5.875); // 9.4 / 1.6 > 5.6: the floor fits across
  assert.equal(viewFor("overview", 3).halfH, 5.6);
  const d = viewFor("dorm", 2);
  assert.equal(d.halfH, 3.6);
  assert.equal(viewFor("dorm", 0.5).halfH, 9.2); // a phone: width decides
  assert.deepEqual(viewFor("nope", 2), viewFor("overview", 2));
  assert.ok(viewFor("shooting", 2).halfH < viewFor("overview", 2).halfH);
});

test("every spot of an area sits inside that area's frame", () => {
  const inArea = (a, s) => Math.abs(s.x - a.x) <= a.hw + 0.01 && Math.abs(s.z - a.z) <= a.hh + 1.4;
  for (const k of ["shooting", "playmaking", "defense", "inside", "ready"]) for (const s of SPOTS[k]) assert.ok(inArea(AREAS[k], s), `${k} ${s.x},${s.z}`);
  for (const k of ["sleep", "rest", "free"]) for (const s of SPOTS[k]) assert.ok(inArea(AREAS.dorm, s), `${k} ${s.x},${s.z}`);
});

test("tourStops: overview, then only the occupied areas in order, then overview", () => {
  const rs = [{ activity: "train", camp: "inside" }, { activity: "rest" }, { activity: "ready" }, { activity: "sleep" }];
  assert.deepEqual(tourStops(rs), ["overview", "dorm", "inside", "ready", "overview"]);
  assert.deepEqual(tourStops([]), ["overview", "overview"]);
});

test("easeView: moves toward the goal and snaps when close", () => {
  const a = { x: 0, y: 0.6, z: 0, halfH: 6 };
  const g = { x: 4, y: 1.5, z: -2, halfH: 3 };
  const b = easeView(a, g, 1 / 60);
  assert.ok(b.x > 0 && b.x < 4 && b.halfH < 6 && b.halfH > 3);
  let v = a;
  for (let i = 0; i < 400; i++) v = easeView(v, g, 1 / 60);
  assert.deepEqual(v, g);
  assert.deepEqual(easeView(a, g, 0), a);
});

test("labelScale: labels read like the overview, clamped to 26-44 px on screen", () => {
  const px = (hostH, halfH, s) => 0.66 * s * (hostH / (2 * halfH));
  assert.ok(Math.abs(px(800, 5.875, labelScale(800, 5.875, 5.875, 0.66)) - 44) < 1e-9); // big desktop overview: capped
  assert.ok(Math.abs(px(210, 3.6, labelScale(210, 3.6, 5.6, 0.66)) - 26) < 1e-9); // a phone card close-up: floor
  assert.ok(Math.abs(labelScale(600, 5.6, 5.6, 0.66) - 1) < 1e-9); // 35 px overview: unchanged
});

test("facilityAt: each facility's own spots and props map to it; off the floor is nothing", () => {
  for (const k of ["shooting", "playmaking", "defense", "inside", "ready"]) for (const sp of SPOTS[k]) assert.equal(facilityAt(sp.x, sp.z), k, `${k} ${sp.x},${sp.z}`);
  for (const k of ["idle", "sleep", "rest", "free"]) for (const sp of SPOTS[k]) assert.equal(facilityAt(sp.x, sp.z), "dorm");
  assert.equal(facilityAt(2.0, 1.1), "defense"); // the mat
  assert.equal(facilityAt(7.4, 1.1), "inside"); // the post pad
  assert.equal(facilityAt(4.6, -3.0), "shooting"); // under the hoop
  assert.equal(facilityAt(3.6, 3.8), "playmaking"); // the cones
  assert.equal(facilityAt(9, 0), null);
  assert.equal(facilityAt(0, -5), null);
  // the whole floor is covered: every 0.25 m point lands somewhere
  for (let x = -8; x <= 8; x += 0.25) for (let z = -4.5; z <= 4.5; z += 0.25) assert.ok(facilityAt(x, z), `${x},${z}`);
  assert.ok(FACILITY_ZONES.every((f) => AREAS[f.area]));
});
