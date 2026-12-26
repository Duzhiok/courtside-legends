/**
 * InstancedMesh helpers: many boxes / many figures in ONE draw call (the mobile budget is ~120 calls for the whole scene).
 * Everything here needs T.InstancedMesh and T.Object3D; `canInstance` lets callers fall back (the test fake has neither).
 */

// B425: corrupt-input guards. Only real constructors count (a truthy
// non-function used to pass canInstance and crash the caller later), and
// only finite real numbers become instance geometry ("1"/true/[3]/NaN used
// to be stored into matrices, Symbol/BigInt/throwing getters threw).
const read = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// A colour THREE can take as-is: a 24-bit integer, #rgb/#rrggbb, or a CSS colour name.
const colourOk = (v) => (Number.isInteger(v) && v >= 0 && v <= 0xffffff)
  || (typeof v === "string" && (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(v) || /^[a-zA-Z]+$/.test(v)));
const MAX_ITEMS = 100000; // scan cap: a lying/huge length must not allocate or loop unboundedly

export const canInstance = (T) => typeof read(T, "InstancedMesh") === "function"
  && typeof read(T, "Object3D") === "function";

/**
 * One draw call for a list of axis-aligned (optionally y-rotated) boxes.
 * @param items [{ x, y, z, sx, sy, sz, ry?, color? }] sizes are full extents (the unit cube is scaled)
 * @returns the mesh (count 0 when no item is usable), or null when T cannot instance at all
 */
export function instancedBoxes(T, items, material) {
  if (!canInstance(T) || typeof read(T, "BoxGeometry") !== "function" || typeof read(T, "Color") !== "function") return null;
  // Snapshot usable items first so the mesh is allocated at the real count:
  // corrupt entries are dropped, never coerced into fabricated boxes.
  const usable = [];
  if (Array.isArray(items)) {
    let length = 0;
    try { length = items.length; } catch { length = 0; }
    const scan = Math.min(finite(length) && length > 0 ? Math.floor(length) : 0, MAX_ITEMS);
    for (let i = 0; i < scan; i++) {
      let it;
      try { it = items[i]; } catch { continue; }
      if (!isRecord(it)) continue;
      const box = { x: read(it, "x"), y: read(it, "y"), z: read(it, "z"),
        sx: read(it, "sx"), sy: read(it, "sy"), sz: read(it, "sz") };
      if (!Object.values(box).every(finite)) continue;
      const ry = read(it, "ry");
      box.ry = finite(ry) ? ry : 0;
      const color = read(it, "color");
      if (color !== undefined && colourOk(color)) box.color = color;
      usable.push(box);
    }
  }
  const mesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), material, usable.length);
  const dummy = new T.Object3D();
  const tint = new T.Color();
  usable.forEach((it, i) => {
    dummy.position.set(it.x, it.y, it.z);
    dummy.rotation.set(0, it.ry || 0, 0);
    dummy.scale.set(it.sx, it.sy, it.sz);
    dummy.updateMatrix();
    if (typeof mesh.setMatrixAt === "function") mesh.setMatrixAt(i, dummy.matrix);
    if (it.color !== undefined && typeof mesh.setColorAt === "function") mesh.setColorAt(i, tint.set(it.color));
  });
  if (isRecord(mesh.instanceMatrix)) mesh.instanceMatrix.needsUpdate = true;
  if (isRecord(mesh.instanceColor)) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false; // instances span the whole arena; one big cull test buys nothing
  return mesh;
}

/** Free everything a built arena group owns (geometry, materials, textures), then detach it. */
export function disposeTree(root) {
  if (!isRecord(root) && typeof root !== "function") return;
  const seen = new Set();
  const kill = (o) => {
    if (!o || (typeof o !== "object" && typeof o !== "function") || seen.has(o)) return;
    seen.add(o);
    try { if (typeof o.dispose === "function") o.dispose(); } catch { /* one bad dispose must not stop the rest */ }
  };
  const traverse = read(root, "traverse");
  if (typeof traverse === "function") {
    try {
      traverse.call(root, (obj) => {
        if (!isRecord(obj) && typeof obj !== "function") return;
        kill(read(obj, "geometry"));
        const material = read(obj, "material");
        for (const m of Array.isArray(material) ? material : [material]) {
          if (!isRecord(m) && typeof m !== "function") continue;
          kill(read(m, "map"));
          kill(m);
        }
        kill(obj); // InstancedMesh
      });
    } catch { /* a corrupt traverse must not block detaching below */ }
  }
  const parent = read(root, "parent");
  const remove = read(parent, "remove");
  if (typeof remove === "function") {
    try { remove.call(parent, root); } catch { /* detach is best-effort on corrupt trees */ }
  }
}
