/**
 * Arena lighting presets: "warm" (hardwood-and-tungsten) and "broadcast" (cool white, strong key). One hemisphere + one key light
 * + a small ambient fill. Constructors are looked up defensively so a minimal THREE-like (tests) just gets what it has.
 * No shadow maps: they cost draw calls and the figures are blob-simple (see the Phase 2 avatar-lighting measurement).
 */

// B426: corrupt-input guards. The rig name must be a real own key ("constructor"/
// "__proto__" used to borrow Object.prototype and throw, ["broadcast"] coerced
// into the broadcast rig), and every constructor/scene lookup is defensive as
// the header promises: a minimal THREE-like gets the lights it has, key null
// when it has no key light, and nothing throws on a corrupt T/scene.
const read = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };

const RIGS = Object.freeze({
  warm: Object.freeze({ ambient: Object.freeze([0xfff1dc, 0.7]), hemi: Object.freeze([0xfff4e0, 0x3a2a1a, 0.55]), key: Object.freeze([0xffe8c8, 1.5, Object.freeze([8, 14, 6])]) }),
  broadcast: Object.freeze({ ambient: Object.freeze([0xe8f0ff, 0.55]), hemi: Object.freeze([0xf2f6ff, 0x1a2230, 0.7]), key: Object.freeze([0xffffff, 1.9, Object.freeze([6, 16, 4])]) }),
});

export function addArenaLights(T, scene, lighting = "warm") {
  const rig = (typeof lighting === "string" && Object.hasOwn(RIGS, lighting)) ? RIGS[lighting] : RIGS.warm;
  const add = read(scene, "add");
  if (typeof add !== "function") return { key: null };
  // B453: each light is isolated — a throwing constructor (or an arrow
  // function, which is not constructible), a throwing scene.add, or a
  // throwing position.set used to crash the whole rig; now that light is
  // skipped (key stays null unless it actually landed) and the rest land.
  let key = null;
  const DirectionalLight = read(T, "DirectionalLight");
  if (typeof DirectionalLight === "function") {
    try {
      const light = new DirectionalLight(rig.key[0], rig.key[1]);
      const position = read(light, "position");
      const set = read(position, "set");
      if (typeof set === "function") { try { set.call(position, ...rig.key[2]); } catch { /* unpositioned, still added */ } }
      add.call(scene, light);
      key = light;
    } catch { /* no key light; ambient/hemisphere still land */ }
  }
  const AmbientLight = read(T, "AmbientLight");
  if (typeof AmbientLight === "function") { try { add.call(scene, new AmbientLight(rig.ambient[0], rig.ambient[1])); } catch { /* skipped */ } }
  const HemisphereLight = read(T, "HemisphereLight");
  if (typeof HemisphereLight === "function") { try { add.call(scene, new HemisphereLight(rig.hemi[0], rig.hemi[1], rig.hemi[2])); } catch { /* skipped */ } }
  return { key };
}
