/**
 * What the bigger summer would add to the summer he is looking at: the same `seasonDevelopment` with and without the boost, nothing edited. A ten percent boost on a
 * budget of 2 points rounds to nothing, and a player must not pay for an offer that changes nothing he can see. Only meaningful once the season is played (the preview
 * is built from the season's log); returns null when the summer does not apply to him.
 */
import { seasonDevelopment } from "./contract.js";
import { fragmentLedger } from "./fragments.js";

const stepsOf = (summer) => {
  const spent = summer?.spent;
  if (!spent || typeof spent !== "object" || Array.isArray(spent)) return 0;
  return Object.values(spent).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0); // a corrupt string/NaN step never concatenates or poisons the diff
};

/** { points, steps } the boost adds (both 0 = nothing to buy), or null when there is no summer for him. */
export function summerBoostGain(reborn, options) {
  if (!reborn?.player || typeof reborn.player !== "object") return null;
  const base = seasonDevelopment(reborn, options);
  if (!base) return null;
  const boosted = structuredClone(reborn);
  boosted.player.fragments = { ...fragmentLedger(boosted), summerBoost: true };
  const more = seasonDevelopment(boosted, options);
  if (!more) return null;
  return { points: more.points - base.points, steps: stepsOf(more) - stepsOf(base) };
}
