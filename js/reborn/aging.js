/**
 * How a man ages, attribute by attribute: the decline Reborn applies to a hero who has no real later cards to follow (a fictional or custom
 * hero, or a historical one whose real career has ended). A hero WITH real cards follows his real, already-declining ratings.
 *
 * Measured, not invented: scripts/measure/aging-curves.mjs (8127 pairs of consecutive seasons of rotation players, 1986-2025). The data's
 * story, which the table below smooths into four classes (single attributes are too noisy: speed reads -3.0 at 29-30 and -0.3 at 31-32):
 *   engine  stamina, rebounding, speed, steals     the engine goes first and furthest (stamina -4.4 a year at 29-30)
 *   skill   scoring, mid-range, paint, clutch, block, defence     slides steadily, about -2 a year by 33-34
 *   craft   three-point shooting, passing, IQ      holds until about 30, then gives up slowly
 *   body    strength                                holds until 31, then goes
 * Survivor bias is in the numbers (men who stayed in the rotation decline less than men who left), which is the right reference class for a
 * hero who keeps playing. Ages are the project's estimates (roster rows carry none), so the bands are blurred by a year or so.
 *
 * Below 27 nothing declines here: those seasons belong to growth (training, minutes). Training in the later years is not undone by this: its
 * gains are carried deltas on top of the aged card, so a veteran who trains keeps more than one who does not.
 */
import { pruneAgedSkills } from "../data/skills.js";

export const AGING_CLASS = Object.freeze({
  stamina: "engine", rebound: "engine", speed: "engine", steal: "engine",
  scoring: "skill", mid: "skill", paint: "skill", clutch: "skill", block: "skill", defense: "skill",
  three: "craft", pass: "craft", iq: "craft",
  strength: "body",
});

/** Age at the START of a season, one band per column of AGING_PER_YEAR. */
export const AGING_BANDS = Object.freeze([[27, 28], [29, 30], [31, 32], [33, 34], [35, 99]]);

/** Change over one season by class and band (ratings per year). */
export const AGING_PER_YEAR = Object.freeze({
  engine: [-1.3, -2.5, -2.5, -3.0, -3.0],
  skill: [-0.9, -1.0, -1.5, -2.2, -2.0],
  craft: [0, 0, -0.5, -1.0, -1.2],
  body: [0, 0, -0.3, -1.2, -1.0],
});

const RATING_FLOOR = 10;

/** What one attribute changes over the season that starts at `age`. */
export function agingStep(attribute, age) {
  const klass = AGING_CLASS[attribute];
  if (!klass) return 0;
  const band = AGING_BANDS.findIndex(([lo, hi]) => age >= lo && age <= hi);
  return band < 0 ? 0 : AGING_PER_YEAR[klass][band];
}

/** What one attribute changes between two ages (summed, so the answer never depends on how many rollovers it took). */
export function agingTotal(attribute, fromAge, toAge) {
  let sum = 0;
  for (let age = Math.floor(fromAge); age < toAge; age += 1) sum += agingStep(attribute, age);
  return sum;
}

/**
 * Age a card from one age to another, in place: the ratings, the age itself and the skills a body can no longer carry (the same rule Career uses,
 * data/skills.js pruneAgedSkills, so a speed skill goes when the legs do and a craft skill stays).
 * @returns {object} the same card
 */
export function ageCard(card, fromAge, toAge) {
  if (!card || !(toAge > fromAge)) return card;
  for (const attribute of Object.keys(AGING_CLASS)) {
    const value = Number(card[attribute]);
    if (!Number.isFinite(value)) continue;
    card[attribute] = Math.max(RATING_FLOOR, Math.min(99, Math.round(value + agingTotal(attribute, fromAge, toAge))));
  }
  card.age = toAge;
  pruneAgedSkills(card);
  return card;
}
