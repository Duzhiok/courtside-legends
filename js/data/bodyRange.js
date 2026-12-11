// The body a player may have, in cm and kg: shared by the custom-player builder (js/reborn/customPlayer.js) and the generated-prospect
// sampler (js/engine/prospectGenerator.js), so a generated rookie never has a body the builder would refuse. heightCm/weightKg are the
// GameSim's authoritative body; the avatar draws within its own visual range.
export const HEIGHT_RANGE = Object.freeze({ min: 175, max: 229 });
export const WEIGHT_RANGE = Object.freeze({ min: 65, max: 160 });
