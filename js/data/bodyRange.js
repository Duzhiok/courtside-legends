// The body a player may have, in cm and kg: shared by the custom-player builder (js/reborn/customPlayer.js) and the generated-prospect
// sampler (js/engine/prospectGenerator.js), so a generated rookie never has a body the builder would refuse. heightCm/weightKg are the
// GameSim's authoritative body; the avatar draws within its own visual range.
// Null-prototype (B456): callers index these by untrusted keys, so a prototype hit
// ("constructor"/"toString"/"__proto__") must read as absent, not fabricate a value
// that turns a cap computation NaN. Own keys/values are unchanged.
const frozen = (o) => Object.freeze(Object.assign(Object.create(null), o));
export const HEIGHT_RANGE = frozen({ min: 175, max: 229 });
export const WEIGHT_RANGE = frozen({ min: 65, max: 160 });

/** How the body shifts the highest value an attribute can be taken to (points off / on a cap, per cm from 200). Tall: height under the rim, not on the dribble. */
export const BODY_SHIFT_PER_CM = frozen({ speed: -0.45, pass: -0.1, steal: -0.2, block: 0.35, rebound: 0.3, paint: 0.15 });
