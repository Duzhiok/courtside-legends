/**
 * The showcase floor under the figure: a dark platform, a glowing disc, a thin gold rim and a soft contact shadow, so the
 * character stands on something instead of floating in the page. Opt-in (`stage: true`) because only My World's hero wants it.
 * One unit-sized group, scaled to the figure's height by `place()`; hidden while a profile picture is captured.
 */
const RIM_GOLD = 0xf2cf7a;
const DISC_GREEN = 0x2f9a68;
const TOP = 0.03; // local height of the platform's top face

function shadowTexture(T) {
  // B425: no document / no 2d context / no gradient means no shadow texture
  // (map: null), not a throw that takes the whole stage down with it.
  let c, ctx, g;
  try {
    if (typeof document === "undefined" || typeof document.createElement !== "function") return null;
    c = document.createElement("canvas");
    c.width = c.height = 128;
    ctx = typeof c.getContext === "function" ? c.getContext("2d") : null;
    if (!ctx || typeof ctx.createRadialGradient !== "function" || typeof ctx.fillRect !== "function") return null;
    g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    if (!g || typeof g.addColorStop !== "function") return null;
    // B443: the paint/texture steps were outside the guard — a throwing
    // addColorStop/fillRect/CanvasTexture took the whole stage down;
    // a corrupt shadow is just no shadow texture.
    g.addColorStop(0, "rgba(0,0,0,0.55)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    return tex;
  } catch { return null; }
}

const read = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const STAGE_CTORS = ["Group", "Mesh", "CylinderGeometry", "CircleGeometry", "TorusGeometry",
  "PlaneGeometry", "MeshStandardMaterial", "MeshBasicMaterial", "CanvasTexture"];

/** @returns the stage, or null when T cannot build one (callers already treat a missing floor as optional). */
export function createStage(T) {
  // B425: a corrupt T used to throw on the first constructor; null is the
  // no-stage shape instead of a half-built group.
  if (!STAGE_CTORS.every((name) => typeof read(T, name) === "function")) return null;
  // B443: function-shaped is not buildable — throwing constructors, a
  // group without add, or meshes without rotation/position used to throw
  // mid-build; any of those is the same no-stage null.
  try { return buildStage(T); } catch { return null; }
}

function buildStage(T) {
  const group = new T.Group();
  group.name = "ShowcaseStage";
  const flat = (geo, mat, y) => {
    const mesh = new T.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    return mesh;
  };
  const platform = new T.Mesh(new T.CylinderGeometry(1, 1.04, 0.06, 72), new T.MeshStandardMaterial({ color: 0x10241b, metalness: 0.55, roughness: 0.38 }));
  const disc = flat(new T.CircleGeometry(0.94, 64), new T.MeshBasicMaterial({ color: DISC_GREEN, transparent: true, opacity: 0.38, depthWrite: false }), TOP + 0.002);
  const rim = flat(new T.TorusGeometry(0.98, 0.018, 10, 96), new T.MeshBasicMaterial({ color: RIM_GOLD }), TOP);
  rim.rotation.x = Math.PI / 2;
  const shadow = flat(new T.PlaneGeometry(1.6, 1.6), new T.MeshBasicMaterial({ map: shadowTexture(T), transparent: true, depthWrite: false }), TOP + 0.004);
  group.add(platform, disc, rim, shadow);
  return {
    group,
    /** Put the platform's top face at the feet of a figure `height` tall that is centred on the origin. */
    place(height) {
      // B425: only a finite positive real height moves the platform
      // ("2"/true/[2] coerced into a scale, NaN/Infinity/negative flipped
      // or vanished it, Symbol/BigInt threw); corrupt heights keep the
      // previous placement.
      if (typeof height !== "number" || !Number.isFinite(height) || height <= 0) return;
      const r = height * 0.3;
      try { // B443: a group corrupted after build keeps its placement
        group.scale.setScalar(r);
        group.position.y = -height / 2 - TOP * r;
      } catch { /* keep previous placement */ }
    },
    dispose() {
      // B425: corrupt material entries / throwing dispose must not stop
      // the rest of the stage from being freed.
      const kill = (o) => { try { if (o && typeof o.dispose === "function") o.dispose(); } catch { /* keep freeing */ } };
      try {
        group.traverse((n) => {
          if (!n || typeof n !== "object") return;
          kill(read(n, "geometry"));
          const material = read(n, "material");
          for (const m of (Array.isArray(material) ? material.slice(0, 64) : [material])) { // B443: cap corrupt material scans
            if (!m || typeof m !== "object") continue;
            kill(read(m, "map"));
            kill(m);
          }
        });
      } catch { /* corrupt traverse: nothing more can be freed */ }
    },
  };
}
