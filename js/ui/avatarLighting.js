/**
 * Avatar light rigs. "classic" is the production three-point rig; "studio" adds a warm bounce from the floor side and
 * a little ambient so the underside of the head/chin stops going muddy brown; All modes keep Neutral tone mapping.
 * A key-light shadow variant was tried and dropped: no visible gain, and it doubled the draw calls (21 -> 38). Pure scene setup, no
 * state, so the before/after comparison uses the same model, pose and camera.
 */
export const LIGHTING_MODES = Object.freeze(["classic", "studio"]);

export function addAvatarLights(T, scene, _renderer, mode = "classic") {
  const studio = mode === "studio"; // only the real studio mode; anything corrupt falls back to the classic default rig
  // Each light is isolated (B457, arenaLights B453 pattern): a corrupt T/scene/light skips that
  // light whole instead of throwing mid-rig and leaving a partial rig behind. Valid rigs add the
  // same lights with the same args/positions in the same order.
  const add = (make, pos) => {
    try {
      const light = make();
      if (pos) light.position.set(...pos);
      scene.add(light);
    } catch { /* skip this light */ }
  };
  // Studio: a warmer, brighter ground colour is what the downward-facing surfaces of the head pick up.
  add(() => new T.HemisphereLight(0xdfe9ff, studio ? 0xd9b79b : 0x8a7766, studio ? 0.85 : 0.9));
  add(() => new T.DirectionalLight(0xfff1de, 2.6), [-2.2, 3.6, 4.2]);   // key
  add(() => new T.DirectionalLight(0xdbe8ff, 1.0), [3.2, 1.4, 3.0]);    // fill
  add(() => new T.DirectionalLight(0xffffff, 1.6), [1.5, 3.0, -3.5]);   // rim
  if (studio) {
    add(() => new T.DirectionalLight(0xffd9bd, 0.55), [0.5, -1.6, 3.4]);   // floor bounce, from low and in front
    add(() => new T.AmbientLight(0xffffff, 0.12));
  }
}
