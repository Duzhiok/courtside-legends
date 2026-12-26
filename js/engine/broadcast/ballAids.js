/**
 * Ball readability aids (S4), presentation only:
 *   - a pulsing ring on the floor under whoever the presentation says has the ball (or is shooting it),
 *   - a soft shadow under the ball while it is in the air, so its height reads from the broadcast angle,
 *   - the planned shot path as a bright line from the shooter's hands to the hoop, and a ring on the rim it is flying to.
 *
 * It draws what it is told. The path comes from court3d's own flight formula (one source), and the focus is the id the
 * presentation named from GameSim's actor ids: nothing here decides a game fact. Returns null when the THREE-like lacks the
 * needed classes (the unit-test fake), so callers just skip it.
 */

export const TRAIL_POINTS = 28;
const RING_COLOR = 0xffd34d;
const TRAIL_COLOR = 0xffe08a;

// B445: corrupt-input guards. Presentation only, but a corrupt focus/ball/
// shot/sample must hide the aid, never fabricate a position or throw into
// the render loop. Valid frames draw exactly as before.
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const finite = (v) => Number.isFinite(v);
const point = (v, keys) => {
  if (!isRecord(v)) return null;
  try {
    const out = {};
    for (const k of keys) { if (!finite(v[k])) return null; out[k] = v[k]; }
    return out;
  } catch { return null; }
};

export function createBallAids(T, scene) {
  try {
    return buildBallAids(T, scene);
  } catch {
    return null;
  }
}

function buildBallAids(T, scene) {
  if (!T?.RingGeometry || !T.CircleGeometry || !T.Line || !T.LineBasicMaterial || !T.BufferGeometry || !T.Float32BufferAttribute
    || !T.Mesh || !T.MeshBasicMaterial || typeof scene?.add !== "function") return null;
  const flat = (mesh, y) => {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    mesh.visible = false;
    mesh.renderOrder = 2;
    scene.add(mesh);
    return mesh;
  };
  const glow = (color, opacity) => new T.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: T.DoubleSide });
  const focusRing = flat(new T.Mesh(new T.RingGeometry(0.55, 0.8, 32), glow(RING_COLOR, 0.92)), 0.045);
  const shadow = flat(new T.Mesh(new T.CircleGeometry(0.22, 18), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })), 0.03);
  const rimRing = flat(new T.Mesh(new T.RingGeometry(0.34, 0.5, 28), glow(0xffffff, 0.9)), 3.07);

  const positions = new Float32Array(TRAIL_POINTS * 3);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  const trail = new T.Line(geometry, new T.LineBasicMaterial({ color: TRAIL_COLOR, transparent: true, opacity: 0.85, depthWrite: false }));
  trail.visible = false;
  trail.frustumCulled = false;
  trail.renderOrder = 3;
  scene.add(trail);

  return {
    parts: { focusRing, shadow, rimRing, trail },
    /** The shot path: `sample(u)` -> {x,y,z} for u in 0..1 (court3d's own flight function). `rim` = {x,y,z}. */
    setShot(sample, rim) {
      const rimPoint = point(rim, ["x", "y", "z"]);
      const pts = [];
      if (typeof sample === "function" && rimPoint) {
        for (let i = 0; i < TRAIL_POINTS; i++) {
          let p = null;
          try { p = point(sample(i / (TRAIL_POINTS - 1)), ["x", "y", "z"]); } catch { p = null; }
          if (!p) { pts.length = 0; break; }
          pts.push(p);
        }
      }
      if (pts.length !== TRAIL_POINTS) {
        trail.visible = false;
        rimRing.visible = false;
        return;
      }
      const attr = geometry.getAttribute("position");
      for (let i = 0; i < TRAIL_POINTS; i++) attr.setXYZ(i, pts[i].x, pts[i].y, pts[i].z);
      attr.needsUpdate = true;
      trail.visible = true;
      rimRing.position.set(rimPoint.x, rimPoint.y, rimPoint.z);
      rimRing.visible = true;
    },
    clearShot() {
      trail.visible = false;
      rimRing.visible = false;
    },
    /**
     * @param focus {x,z}|null   where the ball handler / shooter stands
     * @param ball  {x,y,z,visible}|null
     * @param shot  progress 0..1 of a flight in the air, or null
     */
    update(opts = {}) {
      const { now, focus, ball, shot } = isRecord(opts) ? (() => { try { return { ...opts }; } catch { return {}; } })() : {};
      const t = finite(now) ? now : 0;
      const focusPoint = point(focus, ["x", "z"]);
      if (focusPoint) {
        focusRing.visible = true;
        focusRing.position.x = focusPoint.x;
        focusRing.position.z = focusPoint.z;
        focusRing.scale.setScalar(1 + 0.07 * Math.sin(t * 0.008));
      } else {
        focusRing.visible = false;
      }
      const ballPoint = point(ball, ["x", "y", "z"]);
      let ballVisible = false;
      try { ballVisible = isRecord(ball) && ball.visible === true; } catch { ballVisible = false; }
      const airborne = ballVisible && !!ballPoint && ballPoint.y > 0.35;
      shadow.visible = airborne;
      if (airborne) {
        shadow.position.x = ballPoint.x;
        shadow.position.z = ballPoint.z;
        shadow.scale.setScalar(1 + ballPoint.y * 0.12);
        shadow.material.opacity = 0.38 / (1 + ballPoint.y * 0.35);
      }
      if (trail.visible && finite(shot)) {
        const progress = Math.min(1, Math.max(0, shot));
        trail.material.opacity = 0.9 * (1 - 0.55 * progress);
        rimRing.scale.setScalar(1 + 0.12 * Math.sin(t * 0.014));
      }
    },
    dispose() {
      for (const o of [focusRing, shadow, rimRing, trail]) {
        try { if (typeof scene.remove === "function") scene.remove(o); } catch { /* keep disposing the rest */ }
        try { o.geometry?.dispose?.(); } catch { /* keep disposing the rest */ }
        try { o.material?.dispose?.(); } catch { /* keep disposing the rest */ }
      }
    },
  };
}
