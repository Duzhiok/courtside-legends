/**
 * How a man ages, attribute by attribute: the decline Reborn applies to a hero who has no real later cards to follow (a fictional or custom
 * hero, or a historical one whose real career has ended). A hero WITH real cards follows his real, already-declining ratings.
 *
 * Measured, not invented: scripts/measure/aging-curves.mjs (8127 pairs of consecutive seasons of rotation players, 1986-2025), smoothed into
 * eight classes because single seasons are noisy. The classes are the attributes that really differ (the script prints the data and, under it, this
 * model, so a fit that drifts is visible):
 *   wind      stamina                         the engine goes first and furthest: -4.4 a year at 29-30, about -3.8 after 33
 *   engine    rebounding, steals              -2.7 at 29-30, -3.7 at 33-34
 *   legs      speed                           the biggest single drop is at 29-30 (-3.0), then a milder slide (about -1.4): explosion goes early, the
 *                                             legs a man keeps are the legs he has
 *   skill     scoring, mid-range, paint, clutch, block, defence    slides steadily, about -2 a year by 33-34
 *   body      strength                        holds until 31, then goes
 *   craft     passing                         holds until about 30, then gives up slowly
 *   mind      IQ                              the last to go: it holds until 30 and loses under a point a year after
 *   shooting  three-point shooting            holds to 32 (+0.3 a year in the data at 31-32), then about -0.6
 * Survivor bias is in the numbers (men who stayed in the rotation decline less than men who left), which is the right reference class for a
 * hero who keeps playing. Ages are the project's estimates (roster rows carry none), so the bands are blurred by a year or so. Nothing here ever
 * RAISES a rating: a veteran's IQ or shooting only grows if he trains and plays for it (reborn/development.js), never by getting older.
 *
 * Below 27 nothing declines here: those seasons belong to growth (training, minutes). Training in the later years is not undone by this: its
 * gains are carried deltas on top of the aged card, so a veteran who trains keeps more than one who does not.
 */
import { pruneAgedSkills } from "../data/skills.js";

export const AGING_CLASS = Object.freeze({
  stamina: "wind", rebound: "engine", steal: "engine", speed: "legs",
  scoring: "skill", mid: "skill", paint: "skill", clutch: "skill", block: "skill", defense: "skill",
  pass: "craft", iq: "mind", three: "shooting",
  strength: "body",
});

/** Age at the START of a season, one band per column of AGING_PER_YEAR. */
export const AGING_BANDS = Object.freeze([[27, 28], [29, 30], [31, 32], [33, 34], [35, 99]]);

/** Change over one season by class and band (ratings per year). */
export const AGING_PER_YEAR = Object.freeze({
  wind: [-1.4, -3.6, -3.0, -3.8, -3.6],
  engine: [-1.3, -2.5, -2.5, -3.0, -3.0],
  legs: [-0.4, -2.2, -1.4, -1.5, -1.0],
  skill: [-0.9, -1.0, -1.5, -2.2, -2.0],
  body: [0, 0, -0.3, -1.2, -1.0],
  craft: [0, 0, -0.5, -1.0, -1.2],
  mind: [0, 0, -0.3, -0.8, -0.8],
  shooting: [0, 0, 0, -0.5, -0.8],
});

const RATING_FLOOR = 10;

/** What one attribute changes over the season that starts at `age`. */
export function agingStep(attribute, age) {
  // Own key only: a prototype key ("__proto__"/"constructor") is an unknown
  // attribute, not an inherited class to index AGING_PER_YEAR with. A corrupt
  // age (string/NaN/Infinity) declines nothing rather than being coerced.
  const klass = Object.hasOwn(AGING_CLASS, attribute) ? AGING_CLASS[attribute] : null;
  if (!klass || !Number.isFinite(age)) return 0;
  const band = AGING_BANDS.findIndex(([lo, hi]) => age >= lo && age <= hi);
  return band < 0 ? 0 : AGING_PER_YEAR[klass][band];
}

/** What one attribute changes between two ages (summed, so the answer never depends on how many rollovers it took). */
export function agingTotal(attribute, fromAge, toAge) {
  if (!Number.isFinite(fromAge) || !Number.isFinite(toAge)) return 0;
  let sum = 0;
  // Bands span 27..99 and every step outside them is 0, so the loop is
  // clamped to that window: same sum, and a corrupt huge span cannot hang.
  for (let age = Math.max(27, Math.floor(fromAge)); age < Math.min(toAge, 100); age += 1) sum += agingStep(attribute, age);
  return sum;
}

/**
 * Age a card from one age to another, in place: the ratings, the age itself and the skills a body can no longer carry (the same rule Career uses,
 * data/skills.js pruneAgedSkills, so a speed skill goes when the legs do and a craft skill stays).
 * @returns {object} the same card
 */
export function ageCard(card, fromAge, toAge) {
  if (!card || typeof card !== "object" || !Number.isFinite(fromAge) || !Number.isFinite(toAge) || !(toAge > fromAge)) return card;
  for (const attribute of Object.keys(AGING_CLASS)) {
    // Only a real rating ages: Number(null/"") is 0, which the floor below
    // would write back as a fabricated 10; a string rating stays as found.
    const value = card[attribute];
    if (!Number.isFinite(value)) continue;
    card[attribute] = Math.max(RATING_FLOOR, Math.min(99, Math.round(value + agingTotal(attribute, fromAge, toAge))));
  }
  card.age = toAge;
  pruneAgedSkills(card);
  return card;
}
