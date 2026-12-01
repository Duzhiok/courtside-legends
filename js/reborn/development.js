/**
 * Offseason development: how a hero who has no real later cards (a fictional or custom hero, or a historical one past his real career) grows between
 * seasons. Real careers grow the way the roster says; his must be earned, and must be able to go all the way.
 *
 * Why it exists (docs/implementation/reborn-growth.md): in-season XP buys at most 4/3/2/1/0 +1 levels a season by age (about 29 points in a career,
 * +2 OVR), while real rookies who stay in the league gain +9 to +11 OVR in five years. The ceiling of the old model was the level cap, not XP.
 *
 * The rules, in the order they bite:
 *   1. BUDGET  points a season by age (youth is cheap and fast), times how much he PLAYED (minutes, performance, availability) and how much he
 *              TRAINED (finished training weeks). A hero who never plays still develops, slowly (practice squad); one who plays and trains develops fully.
 *   2. SPEND   where the points go is decided by three things at once: the training focus (what he chose), the season's real basketball (a rebounder who
 *              rebounded buys rebounding, a passer buys passing: no menu, no questions, so AUTO mode grows too) and his own strengths (builds deepen).
 *              From 28 the pool is also pulled toward what is ageing (aging.js), so training a veteran buys back legs, not a new skill.
 *   3. PRICE   the same stepCost the builder charges: cheap to 70, dearer after. Elite ratings cost four points each.
 *   4. CEILING potential is a hard cap per attribute (custom: the builder's ceilings; generated: derived from the prospect's potential). Nothing buys
 *              past it, no training, no multiplier. Not guaranteed either: reaching it takes years of playing and training.
 * Pure and deterministic: no randomness, no storage. The same inputs give the same points, so the UI can preview exactly what the rollover will do.
 */
import { overall } from "../data/players.js";
import { completeProspectCard } from "../data/prospectCard.js";
import { CUSTOM_ATTRIBUTES, attributeCap, stepCost } from "./customPlayer.js";
import { agingStep } from "./aging.js";
import { clamp } from "../core/seededRandom.js";

/** Budget in points by the age he was this season. Calibrated by scripts/measure/growth-career.mjs against scripts/measure/growth-targets.mjs. */
export const DEV_BUDGET = Object.freeze([
  { maxAge: 21, points: 26 },
  { maxAge: 23, points: 22 },
  { maxAge: 25, points: 15 },
  { maxAge: 27, points: 9 },
  { maxAge: 29, points: 5 },
  { maxAge: 32, points: 4 },
  { maxAge: Infinity, points: 3 },
]);
export const developmentBudget = (age) => (DEV_BUDGET.find((row) => age <= row.maxAge) || DEV_BUDGET.at(-1)).points;

/** A fully trained season is worth this much more than an untrained one; of the points, this share (times how much he trained) goes to the focus. */
export const TRAINING_BONUS = 0.35;
export const TRAINING_SHARE = 0.45;
/** Minutes per game that count as a full role, the floor a hero who never plays still develops at, and how a good or bad season moves it. */
export const FULL_ROLE_MINUTES = 28;
export const PRACTICE_FLOOR = 0.3;
const EXPECTED_GAME_SCORE = 8;

/** What each kind of production says about what he practised. Rates are per 36 minutes against a typical rotation player. */
const TYPICAL_PER_36 = Object.freeze({ pts: 16, reb: 6, ast: 4, stl: 1.2, blk: 0.8 });
const BEHAVIOUR = Object.freeze({
  pts: { scoring: 0.4, three: 0.2, mid: 0.2, paint: 0.2 },
  reb: { rebound: 0.7, strength: 0.15, paint: 0.15 },
  ast: { pass: 0.6, iq: 0.4 },
  stl: { steal: 0.6, defense: 0.3, speed: 0.1 },
  blk: { block: 0.7, defense: 0.2, paint: 0.1 },
});
const MIX = Object.freeze({ behaviour: 0.5, strength: 0.3, breadth: 0.2 });

const normalise = (weights) => {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(weights).map(([key, value]) => [key, total > 0 ? value / total : 0]));
};

/** What the season's log says he did: games, minutes, performance, finished training weeks and per-36 production. A log from before has none: unknown, not zero. */
export function seasonEvidence(log, year) {
  const games = (log || []).filter((entry) => entry?.year === year);
  const minutes = games.reduce((sum, g) => sum + (Number(g.min) || 0), 0);
  const per36 = (key) => (minutes > 0 ? (games.reduce((sum, g) => sum + (Number(g[key]) || 0), 0) / minutes) * 36 : 0);
  const scored = games.filter((g) => Number.isFinite(g.gs));
  return {
    games: games.length,
    mpg: games.length ? minutes / games.length : 0,
    avgScore: scored.length ? scored.reduce((sum, g) => sum + g.gs, 0) / scored.length : EXPECTED_GAME_SCORE,
    trainedWeeks: games.filter((g) => g.trained).length,
    takeovers: games.reduce((sum, g) => sum + (Number(g.takeovers) || 0), 0),
    per36: Object.fromEntries(Object.keys(TYPICAL_PER_36).map((key) => [key, per36(key)])),
  };
}

/** How much of a full development he earned, 0.3 to about 1.15: minutes, how well he played, and whether he was there. */
export function effort(evidence) {
  const role = PRACTICE_FLOOR + (1 - PRACTICE_FLOOR) * clamp(evidence.mpg / FULL_ROLE_MINUTES, 0, 1);
  const performance = clamp(1 + (evidence.avgScore - EXPECTED_GAME_SCORE) * 0.015, 0.9, 1.15);
  const availability = clamp(evidence.games / 60, 0.3, 1);
  return role * performance * availability;
}

/** Finished training weeks over the weeks a season has (one finished week closes on one game; four games a week). */
export const trainedShare = (evidence, seasonGames = 82) => clamp(evidence.trainedWeeks / Math.max(1, Math.floor(seasonGames / 4)), 0, 1);

/** Where the points want to go (sums to 1): what he did, what he is good at, and a little of everything; from 28 also what is ageing. */
export function spendWeights(card, evidence, age) {
  const behaviour = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 0]));
  for (const [kind, map] of Object.entries(BEHAVIOUR)) {
    const intensity = clamp(evidence.per36[kind] / TYPICAL_PER_36[kind], 0, 2.5);
    for (const [attribute, share] of Object.entries(map)) {
      const strength = kind === "pts" ? (Number(card[attribute]) / 70) ** 2 : 1;   // a shooter's points are threes, a big man's are in the paint
      behaviour[attribute] += intensity * share * strength;
    }
  }
  behaviour.stamina += clamp(evidence.mpg / FULL_ROLE_MINUTES, 0, 1);
  behaviour.clutch += clamp(evidence.takeovers / 8, 0, 1) * 0.7;
  behaviour.iq += clamp(evidence.takeovers / 8, 0, 1) * 0.3;
  const strength = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, (Number(card[a]) / 75) ** 2]));
  const breadth = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 1]));
  const [b, s, w] = [normalise(behaviour), normalise(strength), normalise(breadth)];
  return Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => {
    let weight = MIX.behaviour * b[a] + MIX.strength * s[a] + MIX.breadth * w[a];
    if (age >= 28) weight *= 1 + Math.abs(Math.min(0, agingStep(a, age + 1)));   // a veteran's points buy back what is going
    return [a, weight];
  }));
}

/**
 * What one offseason buys.
 * @param {object} args
 * @param {object} args.card      his card at the end of the season (ratings, age, ceilings)
 * @param {Array}  args.log       player.seasonLog
 * @param {number} args.year      the season just played
 * @param {string[]} [args.focus] the attributes of his training focus (trainedAttributes(plan))
 * @param {number} [args.multiplier] Academy / mentor / coach: scales the budget, never the ceilings
 * @returns {{ points: number, spent: Object<string, number>, deltas: Object<string, number>, age: number, factors: object }}
 */
export function developOffseason({ card, log, year, focus = [], multiplier = 1 }) {
  const age = Number.isFinite(card?.age) ? card.age : 26;
  const evidence = seasonEvidence(log, year);
  const trained = trainedShare(evidence);
  const earned = effort(evidence);
  const boost = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  const points = Math.round(developmentBudget(age) * earned * (1 + TRAINING_BONUS * trained) * boost);
  const weights = spendWeights(card, evidence, age);
  const value = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, Number(card[a])]));
  const ceiling = (a) => Math.min(99, Math.max(value[a], Number(card.ceilings?.[a] ?? 99)));
  const bought = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 0]));
  let left = points;
  // The training focus first: the points he chose to work on, one at a time round the list (a focus never overspends a ceiling or a price).
  let focusPoints = Math.round(points * TRAINING_SHARE * trained);
  const open = (a) => Number.isFinite(value[a]) && value[a] < ceiling(a);
  for (let i = 0; focusPoints > 0 && left > 0 && focus.some(open); i += 1) {
    const a = focus[i % focus.length];
    if (!open(a)) continue;
    const price = stepCost(value[a] + 1);
    if (price > left) break;
    value[a] += 1; bought[a] += 1; left -= price; focusPoints -= price;
  }
  // The rest follows the weights, dearer the more he has already bought of one thing this summer (breadth, not one ninety).
  while (left > 0) {
    const pick = CUSTOM_ATTRIBUTES.filter(open)
      .map((a) => ({ a, score: weights[a] / (stepCost(value[a] + 1) * (1 + 0.25 * bought[a])) }))
      .sort((x, y) => y.score - x.score)[0];
    if (!pick) break;
    const price = stepCost(value[pick.a] + 1);
    if (price > left) {
      // Too dear for what is left: the cheapest open attribute may still be affordable; otherwise the summer is over.
      const cheap = CUSTOM_ATTRIBUTES.filter((a) => open(a) && stepCost(value[a] + 1) <= left).sort((x, y) => weights[y] - weights[x])[0];
      if (!cheap) break;
      value[cheap] += 1; bought[cheap] += 1; left -= stepCost(value[cheap]);
      continue;
    }
    value[pick.a] += 1; bought[pick.a] += 1; left -= price;
  }
  const deltas = Object.fromEntries(Object.entries(bought).filter(([, n]) => n > 0));
  return {
    points, unspent: left, spent: deltas, deltas, age,
    factors: { mpg: Math.round(evidence.mpg * 10) / 10, games: evidence.games, trained: Math.round(trained * 100) / 100, effort: Math.round(earned * 100) / 100 },
  };
}

/**
 * Per-attribute potential for a hero who only has a potential OVR (a generated prospect): the ratings his card would have at that OVR, growing the
 * strengths first (a specialist's ceiling is his speciality), never past the body's own caps. A prospect that already is at or past it gets his
 * current ratings. Deterministic.
 */
export function ceilingsFromPotential(card, potentialOvr) {
  const current = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, Number(card[a])]));
  const caps = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, Math.max(current[a], attributeCap(a, card.heightCm, { cap: 99, ceilingCap: 99 }, "ceiling"))]));
  const lean = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, (current[a] / 75) ** 2]));
  const at = (reach) => Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, Math.min(caps[a], Math.round(current[a] + reach * lean[a]))]));
  const ovrAt = (reach) => overall(completeProspectCard({ ...card, ...at(reach) }));
  let lo = 0, hi = 60;
  if (ovrAt(hi) < potentialOvr) return at(hi);
  for (let i = 0; i < 14; i += 1) {
    const mid = (lo + hi) / 2;
    if (ovrAt(mid) < potentialOvr) lo = mid; else hi = mid;
  }
  return at(hi);
}

/** The potential a prospect is assumed to have when his record has none (an older save): the draft's own rule of thumb, current + 12. */
export const DEFAULT_POTENTIAL_GAP = 12;
