// The body a player may have, in cm and kg: shared by the custom-player builder (js/reborn/customPlayer.js) and the generated-prospect
// sampler (js/engine/prospectGenerator.js), so a generated rookie never has a body the builder would refuse. heightCm/weightKg are the
// GameSim's authoritative body; the avatar draws within its own visual range.
export const HEIGHT_RANGE = Object.freeze({ min: 175, max: 229 });
export const WEIGHT_RANGE = Object.freeze({ min: 65, max: 160 });

/** How the body shifts the highest value an attribute can be taken to (points off / on a cap, per cm from 200). Tall: height under the rim, not on the dribble. */
export const BODY_SHIFT_PER_CM = Object.freeze({ speed: -0.45, pass: -0.1, steal: -0.2, block: 0.35, rebound: 0.3, paint: 0.15 });
