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

const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * { points, steps } the boost adds (both 0 = nothing to buy), or null when there is no summer for him.
 * Corrupt input reads as no summer, never a throw or a fabricated gain (B386): a non-record reborn/player,
 * corrupt options (only a finite year and an array of players pass through, as seasonDevelopment reads
 * nothing else), an uncloneable state, a damaged identity the card builder refuses, or a non-finite
 * points read on either side.
 */
export function summerBoostGain(reborn, options) {
  try {
    if (!isRecord(reborn) || !isRecord(reborn.player)) return null;
    const clean = {};
    if (isRecord(options)) {
      if (Number.isFinite(options.year)) clean.year = options.year;
      if (Array.isArray(options.players)) clean.players = options.players;
    }
    const base = seasonDevelopment(reborn, clean);
    if (!isRecord(base) || !Number.isFinite(base.points)) return null;
    const boosted = structuredClone(reborn);
    boosted.player.fragments = { ...fragmentLedger(boosted), summerBoost: true };
    const more = seasonDevelopment(boosted, clean);
    if (!isRecord(more) || !Number.isFinite(more.points)) return null;
    return { points: more.points - base.points, steps: stepsOf(more) - stepsOf(base) };
  } catch {
    return null;
  }
}
