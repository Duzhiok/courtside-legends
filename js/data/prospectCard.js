/**
 * A generated prospect (js/engine/leagueDraft.js) is a rating-only card: ten attributes, a height and a weight.
 * GameSim reads shooting percentages and sub-attributes straight off the card, so a bare prospect has
 * `ft`/`paintFg`/`midFg`/`threeFg` = undefined -> every shot and free throw is NaN -> he can never score
 * (found by the Career 2.0 rookie probe: 0-for-9 FG, 0-for-6 FT over a whole stretch, trust spiralling to DNP).
 *
 * This fills ONLY what is missing, from the ratings, with the same mapping the real 1997 cards follow
 * (least-squares fit of the zone FG% / FT% that seasonToCard derives from real stats, n = 423 cards):
 *   threeFg = 0.231 + 0.00188 * three      midFg = 0.238 + 0.00269 * mid
 *   paintFg = 0.277 + 0.00337 * paint      ft    = 0.467 + 0.00435 * (three + mid) / 2
 * clamped to the ranges seasonToCard uses. It never changes a rating, so OVR is untouched; a card that
 * already has a field keeps it (idempotent: safe on old saves and on already-complete cards).
 * Pure: no randomness, no storage, the input is not mutated.
 */
import { deriveSubAttributes } from "./players.js";
import { clamp } from "../core/seededRandom.js";

const num = (value, fallback) => (Number.isFinite(value) ? value : fallback);

/**
 * The fit above, as data: each derived percentage = base + slope * mean(inputs), clamped. `inputs` are [rating, fallback when absent].
 * Shared by completeProspectCard (fill what is missing) and followRatings (move what exists), so the two can never disagree.
 */
export const ZONE_FIT = Object.freeze({
  threeFg: { base: 0.231, slope: 0.00188, min: 0.05, max: 0.5, inputs: [["three", 45]] },
  midFg: { base: 0.238, slope: 0.00269, min: 0.28, max: 0.55, inputs: [["mid", 55]] },
  paintFg: { base: 0.277, slope: 0.00337, min: 0.35, max: 0.72, inputs: [["paint", 55]] },
  ft: { base: 0.467, slope: 0.00435, min: 0.4, max: 0.95, inputs: [["three", 45], ["mid", 55]] },
});
const inputMean = (fit, card) => fit.inputs.reduce((sum, [key, fallback]) => sum + num(card[key], fallback), 0) / fit.inputs.length;

/** Sub-attributes the engine reads that deriveSubAttributes supplies. */
const SUB_KEYS = ["handle", "perimDef", "interiorDef", "catchShoot", "offDribble", "offReb", "defReb"];

export function completeProspectCard(card) {
  if (!card || typeof card !== "object") return card;
  const fills = Object.fromEntries(
    Object.entries(ZONE_FIT).map(([key, fit]) => [key, clamp(fit.base + fit.slope * inputMean(fit, card), fit.min, fit.max)]),
  );
  const subs = SUB_KEYS.every((key) => Number.isFinite(card[key])) ? {} : deriveSubAttributes(card);
  const out = { ...card };
  for (const [key, value] of Object.entries({ ...subs, ...fills })) {
    if (!Number.isFinite(out[key])) out[key] = value;
  }
  return out;
}

/**
 * Make the fields the ENGINE reads follow ratings that have since changed (training, growth, aging), in place.
 * GameSim shoots from threeFg/midFg/paintFg/ft and defends, rebounds and handles from the sub-attributes; the 14 ratings it barely reads. A card
 * whose ratings moved but whose derived fields did not was a card where training rebounding changed nothing in the game and training shooting
 * changed a fifth of what it should (scripts/measure/stale-derived.mjs).
 *
 * `before` is the card as it was when its derived fields were made (a shallow copy taken before the ratings moved). The CHANGE is applied, not a
 * fresh derivation, so a real player's own quirks (a 40% shooter with a 60 rating) are kept and only the movement is added.
 * Idempotent when no rating moved. Returns the same card.
 */
export function followRatings(card, before) {
  if (!card || !before) return card;
  for (const [key, fit] of Object.entries(ZONE_FIT)) {
    if (!Number.isFinite(card[key])) continue;
    const move = fit.slope * (inputMean(fit, card) - inputMean(fit, before));
    if (move) card[key] = clamp(card[key] + move, fit.min, fit.max);
  }
  const was = deriveSubAttributes(before);
  const now = deriveSubAttributes(card);
  for (const key of SUB_KEYS) {
    if (!Number.isFinite(card[key]) || now[key] === was[key]) continue;
    card[key] = clamp(Math.round(card[key] + now[key] - was[key]), 10, 99);
  }
  return card;
}

/** Set ratings on a live card (a growth level, a training bonus) and make the engine's fields follow. `changes` is { attribute: newValue }. Returns the card. */
export function applyRatingChanges(card, changes) {
  const before = { ...card };
  Object.assign(card, changes);
  return followRatings(card, before);
}
