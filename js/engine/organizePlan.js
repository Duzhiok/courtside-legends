/**
 * AS5d: the QUALITY of a setup. When a player runs the offence on purpose (sim.requestedOrganize, counted by `sim.organizeCounted`) the man who gets the kick-out gets a shot whose quality
 * depends on who passed it: his passing, his reading of the floor (IQ), the security of his handle; on what the receiver can do with it; and on the man who has to close out on him.
 * A good passer makes a real look, a poor one a worse look than the engine's average - never a free open man. Pure, no randomness; 0 unless the play asks, so every game that does not
 * (the default, every coach's plan) draws the same numbers and plays the same.
 */
export const ORGANIZE_TUNING = Object.freeze({
  qualityGain: 2.2, // raw quality of a real passer is 0.1 - 0.3: stretched, as the screen's is (pnrPlan.PNR_TUNING.qualityGain)
  setupMax: 0.05, // make-probability a perfect setup adds (the pick and roll's own kick-out bonus is 0.045)
  dimeShift: 0.4, // where a dime_dropper starts on the quality scale (tanh of it is ~0.38 for an average man)
});

const edge = (v, mid = 50) => Math.max(-1, Math.min(1, ((Number(v) || mid) - mid) / 50));

/** How good the setup is, in [-1, 1] (0 = an average passer to an average finisher against an average closer-out). */
export function organizeQuality(organizer, receiver = null, defender = null) {
  if (!organizer) return 0;
  const vision = 0.5 * edge(organizer.pass) + 0.35 * edge(organizer.iq) + 0.15 * edge(organizer.handle);
  const use = receiver ? edge(Math.max(Number(receiver.catchShoot) || 0, Number(receiver.paint) || 0)) : 0;
  const pressure = defender ? edge(defender.perimDef) : 0;
  const dime = (organizer.skills || []).includes("dime_dropper") ? ORGANIZE_TUNING.dimeShift : 0;
  return Math.tanh(ORGANIZE_TUNING.qualityGain * (0.65 * vision + 0.2 * use - 0.15 * pressure) + dime);
}

/** The make probability the setup adds (or takes away) for the man who shoots off it. */
export const organizeSetupMake = (organizer, receiver, defender) => ORGANIZE_TUNING.setupMax * organizeQuality(organizer, receiver, defender);
