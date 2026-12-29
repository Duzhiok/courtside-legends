// Generated draft prospects (B236). Two generators, chosen by version so a saved draft never changes under a player:
//   v1 (LEGACY_GENERATOR): the original - each rating an independent uniform 48-78 plus a small position bias (flat, type-less classes);
//      kept bit-for-bit for drafts created before v2 (an in-progress draft draws its second round with the generator it was created with).
//   v2 (PROSPECT_GENERATOR): the latent-factor model of real rookies (js/data/prospectModel.js via js/engine/prospectSampler.js):
//      era-faithful, position- and body-coupled, with specialists and a long right tail. Measured in docs/implementation/generated-prospect-diversity.md.
// Both draw the same identity first (position, name, age from the same seeded stream), so generated-1996-7 is the same young man in both:
// only his ratings and body differ.
import { overall } from "../data/players.js";
import { completeProspectCard, ceilingsFromPotential } from "../data/prospectCard.js";
import { PROSPECT_MODEL } from "../data/prospectModel.js";
import { HEIGHT_RANGE, WEIGHT_RANGE } from "../data/bodyRange.js";
import { clamp } from "../core/seededRandom.js";
import { hash32, seededRandom, randomInt } from "./draftRandom.js";
import { needsBiasFor } from "./playerNeeds.js";
import { sampleVector } from "./prospectSampler.js";

export const LEGACY_GENERATOR = 1;
export const PROSPECT_GENERATOR = 2;
export const GENERATORS = Object.freeze([LEGACY_GENERATOR, PROSPECT_GENERATOR]);

const POSITIONS = ["PG", "SG", "SF", "PF", "C"];
export const ATTRIBUTES = [
  "scoring",
  "three",
  "mid",
  "paint",
  "defense",
  "rebound",
  "pass",
  "speed",
  "strength",
  "stamina",
  "iq",
  "clutch",
  "steal",
  "block",
];
const FIRST_NAMES = [
  "Adrian", "Cameron", "Darius", "Elijah", "Isaiah", "Jalen", "Jordan", "Malik",
  "Micah", "Noah", "Terrence", "Xavier",
];
const LAST_NAMES = [
  "Banks", "Brooks", "Carter", "Daniels", "Ellis", "Foster", "Hayes", "Lewis",
  "Mitchell", "Reed", "Turner", "Walker",
];
/** v2 ratings live in 20-99 (real rookies reach both ends); v1 keeps its own 35-95. */
const RATING_RANGE = Object.freeze({ min: 20, max: 99 });

function cardRating(player) {
  const values = ATTRIBUTES.map((key) => Number(player?.[key])).filter(Number.isFinite);
  if (!values.length) return 60;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/**
 * The calibrated potential room (B236-B): how far above his current OVR a prospect's ceiling sits, drawn from the measured
 * peak-minus-debut distribution of real rookies (scripts/measure/prospect-potential-b.mjs: 1503 debuts 1986-2024, mean 6.7,
 * sd 6.6, a quarter never better than their debut, p50 5, p75 11, p90 16, p97 22), scaled by the measured headroom
 * (OLS room = 13.03 - 0.116 * debut OVR: a man who arrives good has less room left). `u` is a uniform in [0, 1).
 * The old rule (current + 8..23, mean room 15.5) promised every prospect a star's growth; real rookies gain +5.6 in four years.
 */
const ROOM_QUANTILES = [
  [0, 0], [0.25, 0], [0.3, 1], [0.4, 3], [0.5, 5], [0.6, 7], [0.7, 9],
  [0.75, 11], [0.8, 12], [0.9, 16], [0.95, 19], [0.97, 22], [0.99, 27], [1, 34],
];
export function calibratedPotentialRoom(u, current) {
  let base = ROOM_QUANTILES.at(-1)[1];
  for (let i = 1; i < ROOM_QUANTILES.length; i += 1) {
    if (u <= ROOM_QUANTILES[i][0]) {
      const [u0, r0] = ROOM_QUANTILES[i - 1];
      const [u1, r1] = ROOM_QUANTILES[i];
      base = r0 + ((r1 - r0) * (u - u0)) / (u1 - u0);
      break;
    }
  }
  const headroom = clamp((13.03 - 0.116 * current) / 6.74, 0.55, 1.2);
  return Math.round(base * headroom);
}

/**
 * The scout's view of a prospect: a potential and a range around it.
 * Legacy rule (v1 drafts, bit-for-bit): current + 8..23, a hash of `key`; `current` defaults to the plain mean of the 14 ratings.
 * Calibrated rule (B236-B, v2): current is the formula OVR (a specialist's OVR and rating mean can be far apart, and every
 * consumer reads potential as an OVR) and the room is calibratedPotentialRoom above.
 */
export function scoutingFor(player, key, current = cardRating(player), rule = "legacy") {
  const potential = rule === "calibrated"
    ? clamp(current + calibratedPotentialRoom(hash32(`${key}|potential`) / 4294967296, current), current, 99)
    : clamp(current + 8 + (hash32(`${key}|potential`) % 16), 50, 99);
  const uncertainty = 4 + (hash32(`${key}|uncertainty`) % 5);
  return {
    potential,
    scoutingRange: {
      min: clamp(potential - uncertainty, 40, 98),
      max: clamp(potential + uncertainty, 51, 99),
    },
  };
}

/** v1: independent uniform ratings plus a position bias, and a uniform body per position. Verbatim from the original leagueDraft.js. */
function legacyRatings(rng, player, pos) {
  const positionBias = {
    PG: { pass: 10, speed: 7, block: -12, strength: -5 },
    SG: { scoring: 7, three: 7, rebound: -4 },
    SF: { scoring: 4, defense: 4, strength: 2 },
    PF: { paint: 8, rebound: 8, strength: 7, speed: -4, pass: -4 },
    C: { paint: 10, defense: 7, rebound: 11, block: 13, strength: 9, three: -10, speed: -7 },
  }[pos];
  for (const attribute of ATTRIBUTES) {
    const base = randomInt(rng, 48, 78);
    player[attribute] = clamp(base + (positionBias[attribute] || 0), 35, 95);
  }

  player.heightCm = {
    PG: randomInt(rng, 180, 195),
    SG: randomInt(rng, 190, 203),
    SF: randomInt(rng, 198, 210),
    PF: randomInt(rng, 203, 216),
    C: randomInt(rng, 208, 226),
  }[pos];
  player.weightKg = {
    PG: randomInt(rng, 78, 94),
    SG: randomInt(rng, 84, 101),
    SF: randomInt(rng, 91, 108),
    PF: randomInt(rng, 100, 120),
    C: randomInt(rng, 108, 137),
  }[pos];
}

/** v2: one draw from the latent-factor model for this position and first season; ratings and body together. */
function modelRatings(rng, player, pos, season) {
  const x = sampleVector(PROSPECT_MODEL, pos, season, rng);
  PROSPECT_MODEL.vars.forEach((key, j) => {
    if (key === "heightCm") player.heightCm = clamp(Math.round(x[j]), HEIGHT_RANGE.min, HEIGHT_RANGE.max);
    else if (key === "weightKg") player.weightKg = clamp(Math.round(x[j]), WEIGHT_RANGE.min, WEIGHT_RANGE.max);
    else player[key] = clamp(Math.round(x[j]), RATING_RANGE.min, RATING_RANGE.max);
  });
}

/** One generated prospect of the class entering the season after draft `year`. Deterministic in (year, index, seed, generator). */
export function generatedProspect(year, index, seed, generator = PROSPECT_GENERATOR) {
  if (!GENERATORS.includes(generator)) throw new RangeError(`unknown prospect generator ${generator}`);
  const prospectId = `generated-${year}-${index}`;
  const rng = seededRandom(`${seed}|${prospectId}`);
  const pos = POSITIONS[randomInt(rng, 0, POSITIONS.length - 1)];
  const name = `${FIRST_NAMES[randomInt(rng, 0, FIRST_NAMES.length - 1)]} ${
    LAST_NAMES[randomInt(rng, 0, LAST_NAMES.length - 1)]
  }`;
  const player = {
    id: prospectId,
    bref: prospectId,
    name,
    nameEn: name,
    season: year + 1,
    team: null,
    pos,
    age: randomInt(rng, 19, 22),
  };

  const key = `${seed}|${prospectId}`;
  let scouting;
  if (generator === LEGACY_GENERATOR) {
    legacyRatings(rng, player, pos);
    scouting = scoutingFor(player, key);
  } else {
    modelRatings(rng, player, pos, year + 1);
    const card = completeProspectCard({ ...player });
    scouting = scoutingFor(player, key, overall(card), "calibrated");
    // B236-B: the potential reaches the card as per-attribute ceilings, stamped at generation so the draft's clone carries them
    // (attributeCeiling and the CPU league's yearly development honour them) and an already-drawn class in an old save, whose
    // stored prospects have no ceilings, loads and drafts exactly as before. Historical cards never get ceilings.
    player.ceilings = ceilingsFromPotential(card, scouting.potential);
    // The GM-layer character (playerNeeds only; no game reads it). A separate hash, so the rating draws above are untouched.
    player.needsBias = needsBiasFor(prospectId);
  }
  return {
    prospectId,
    bref: prospectId,
    name,
    pos,
    source: "generated",
    player,
    ...scouting,
  };
}
