/**
 * Browser capability checks — pure functions, no game state, no DOM beyond
 * the injected doc. Lives in core/ so engine/ and ui/ can both import it
 * without either layer depending on the other (A-P2-2: webglAvailable used
 * to live in ui/avatar3d.js while engine/court3d.js imported it).
 */

/** True when the browser can create a WebGL context at all (checked on a throwaway canvas). */
export function webglAvailable(doc = globalThis.document) {
  let canvas;
  try {
    canvas = doc.createElement("canvas");
  } catch {
    return false;
  }
  // Each kind is isolated (B457): a canvas that throws on "webgl2" may still serve "webgl", and
  // only a real context object counts — a truthy primitive ("yes"/true/1) fabricates no capability.
  for (const kind of ["webgl2", "webgl"]) {
    try {
      const ctx = canvas.getContext(kind);
      if (ctx && (typeof ctx === "object" || typeof ctx === "function")) return true;
    } catch { /* try the next kind */ }
  }
  return false;
}
