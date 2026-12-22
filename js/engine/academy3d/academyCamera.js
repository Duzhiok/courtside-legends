/**
 * Academy 3D camera views (pure: no THREE, no DOM). One WebGL view per page: a page shows a room close-up ("设施实景")
 * by refocusing this camera, not by mounting a second scene. "一键巡视" is a tour over the views that have someone in them.
 *
 * Area: { x, z } = ground point to look at (room metres), y = look height (close-ups look at chest height so heads and
 * labels stay in frame; the hoop view looks higher, at the rim),
 * hw / hh = half extent that must fit across / up (metres).
 */
import { lookKey } from "./academyActivities.js";

export const AREAS = Object.freeze({
  overview: { x: 0.3, z: 0, hw: 9.4, hh: 5.6 },
  dorm: { x: -4.6, z: -0.6, y: 1.0, hw: 4.6, hh: 3.6 },
  shooting: { x: 4.6, z: -1.9, y: 2.4, hw: 2.9, hh: 2.9 }, // looks up: shooters, rim and backboard in one frame
  playmaking: { x: 3.9, z: 3.0, y: 1.4, hw: 2.7, hh: 2.2 },
  defense: { x: 2.0, z: 1.1, y: 1.3, hw: 2.3, hh: 2.1 },
  inside: { x: 6.9, z: 1.2, y: 1.3, hw: 2.1, hh: 2.3 },
  ready: { x: 6.6, z: 3.6, y: 1.3, hw: 2.0, hh: 2.0 },
  // The two equipment rooms (equipmentProps.js stations pace1 / pace2). Not in TOUR_ORDER: nobody lives there, the tour only visits people.
  drill: { x: 3.2, z: -3.2, y: 1.2, hw: 1.8, hh: 1.7 }, // the partner drill's floor patch, west of the hoop
  film: { x: 7.0, z: -3.0, y: 0.9, hw: 2.3, hh: 1.9 },
  recovery: { x: -5.6, z: 3.8, y: 0.7, hw: 2.5, hh: 2.0 },
});

/** Tour order: the dorm first (where they live), then the camps, then the finished sessions waiting to be claimed. */
export const TOUR_ORDER = Object.freeze(["dorm", "shooting", "playmaking", "defense", "inside", "drill", "ready"]);

/** Pure: which area a resident is drawn in. */
export function areaOf(r) {
  const k = lookKey(r);
  return k === "idle" || k === "sleep" || k === "rest" || k === "free" ? "dorm" : k;
}

/** Pure: the camera half-height that fits the area on a host of this aspect (w / h). Unknown area -> overview. */
export function viewFor(area, aspect) {
  const a = AREAS[area] || AREAS.overview;
  const asp = aspect > 0 ? aspect : 16 / 9;
  return { x: a.x, y: a.y ?? 0.6, z: a.z, halfH: Math.max(a.hh, a.hw / asp) };
}

/** Pure: the tour = overview, then every area that has at least one resident (in TOUR_ORDER), then back to overview. */
export function tourStops(residents) {
  const used = new Set((residents || []).map(areaOf));
  return ["overview", ...TOUR_ORDER.filter((k) => used.has(k)), "overview"];
}

/**
 * Pure: label scale (x the base sprite size) so a label reads the same as in the overview, but never smaller than `minPx`
 * or larger than `maxPx` on screen. hostH in px; halfH = the current view; overviewHalfH = the overview on this host.
 */
export function labelScale(hostH, halfH, overviewHalfH, labelH, { minPx = 26, maxPx = 44 } = {}) {
  const pxPerM = hostH / (2 * halfH);
  const overviewPx = (labelH * hostH) / (2 * overviewHalfH);
  const want = Math.min(maxPx, Math.max(minPx, overviewPx));
  return want / (labelH * pxPerM);
}

/** Pure: one smoothing step from `cur` toward `goal` ({ x, y, z, halfH }); rate per second; snaps when close. */
export function easeView(cur, goal, dt, rate = 5) {
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  const next = {};
  let close = true;
  for (const key of ["x", "y", "z", "halfH"]) {
    const c = cur[key] ?? 0;
    const g = goal[key] ?? 0;
    next[key] = c + (g - c) * k;
    if (Math.abs(next[key] - g) >= 1e-3) close = false;
  }
  return close ? { ...goal } : next;
}

/**
 * Tap targets on the floor (room metres, x0..x1 / z0..z1): tapping a facility tells the page which management panel to open.
 * Only what exists: the dorm, the four Training Camp camps, the claim spot, and the two equipment rooms. First match wins (small zones first).
 */
export const FACILITY_ZONES = Object.freeze([
  { area: "drill", x0: 2.4, x1: 3.9, z0: -4.5, z1: -2.2 }, // the partner drill's two pairs (academyActivities SPOTS.drill); west of the hoop (x 4.6, tapping under it stays "shooting"), clear of the bay (x 1.4)
  { area: "film", x0: 5.9, x1: 8.0, z0: -4.5, z1: -2.2 }, // the film room's desk + screen (equipmentProps pace1); no resident spot is up here
  { area: "recovery", x0: -6.9, x1: -4.3, z0: 3.0, z1: 4.5 }, // the recovery suite's table (pace2), in the dorm's corner
  { area: "defense", x0: 0.6, x1: 3.3, z0: -0.8, z1: 2.2 }, // z0 reaches past the mat: the 3rd slide row (z -0.4) is a defense slot too
  { area: "inside", x0: 5.9, x1: 8.0, z0: -0.2, z1: 2.4 },
  { area: "ready", x0: 5.5, x1: 8.0, z0: 2.6, z1: 4.5 },
  { area: "playmaking", x0: 3.3, x1: 5.9, z0: 0.8, z1: 2.6 }, // the 3rd/4th dribble lines (z 1.1 / 1.8), before the wide post zone below
  { area: "playmaking", x0: 0.0, x1: 5.5, z0: 2.2, z1: 4.5 },
  { area: "shooting", x0: 0.0, x1: 8.0, z0: -4.5, z1: 0.0 },
  { area: "inside", x0: 3.3, x1: 8.0, z0: 0.0, z1: 2.6 },
  { area: "defense", x0: 0.0, x1: 0.6, z0: 0.0, z1: 2.2 },
  { area: "dorm", x0: -8.0, x1: 0.0, z0: -4.5, z1: 4.5 },
]);

/** Pure: the facility under a floor point, or null off the floor. */
export function facilityAt(x, z) {
  for (const f of FACILITY_ZONES) if (x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1) return f.area;
  return null;
}
