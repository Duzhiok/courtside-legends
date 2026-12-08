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
import { staminaMinuteCap } from "../data/playerMinutes.js";
import { completeProspectCard } from "../data/prospectCard.js";
import { CUSTOM_ATTRIBUTES, attributeCap, stepCost } from "./customPlayer.js";
import { AGING_CLASS, agingStep } from "./aging.js";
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
/** How hard what is ageing pulls a veteran's own points in the automatic split (shares are proportional, so this has to be strong to be felt). */
export const AGEING_PULL = 2;
/**
 * What maintenance does beyond spending points. A veteran's budget is 3-5 points a summer and the body loses about 10 a year, so points alone cannot slow
 * the decline (measured: scripts/measure/veteran-career.mjs). Maintenance therefore holds back this share of the NEXT season's decline of the body,
 * free of price, only what the curve is about to take, scaled by how much he played, never past a ceiling. It never makes an old man better than he was.
 */
export const MAINTENANCE_RELIEF = 0.3;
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
    if (age >= 28) weight *= 1 + AGEING_PULL * Math.abs(Math.min(0, agingStep(a, age + 1)));   // a veteran's points buy back what is going
    return [a, weight];
  }));
}

/**
 * The summer plan a player may choose (default `auto`: let the season's basketball decide). A direction LOCKS a share of the points to what it names, so
 * a specialist can stay one: the price curve is unchanged, but expensive attributes are no longer outbid by cheap weak ones.
 *   skill       the 1-3 attributes the player picks
 *   body        speed, strength, stamina
 *   maintain    the BODY that is ageing (stamina, speed, strength, rebounding, steals: the classes of aging.js that go first), weighted by how fast, from 27;
 *               the skills that slide (scoring, defence...) are not its job, and the craft is what `transition` is for
 *   transition  craft: the shooting, passing and judgement a body that is slowing can still keep, from 27 (an athlete becoming a technician)
 */
export const DIRECTIONS = Object.freeze({
  auto: { id: "auto" },
  skill: { id: "skill", commit: 0.6, pick: [1, 3] },
  body: { id: "body", commit: 0.6, attributes: ["speed", "strength", "stamina"] },
  maintain: { id: "maintain", commit: 0.8, ageing: ["wind", "engine", "legs", "body"], minAge: 27 },
  transition: { id: "transition", commit: 0.7, attributes: ["three", "mid", "pass", "iq", "clutch"], minAge: 27 },
});
export const DIRECTION_IDS = Object.freeze(Object.keys(DIRECTIONS));

/** Where a plan's locked share goes: { attribute: share } summing to 1, or null when the plan does not apply (wrong age, nothing chosen): then it is `auto`. */
export function directionTargets(plan, age) {
  const spec = DIRECTIONS[plan?.direction];
  if (!spec || spec.id === "auto" || (spec.minAge && age < spec.minAge)) return null;
  let names = spec.attributes;
  if (spec.pick) {
    names = [...new Set((plan.attributes || []).filter((a) => CUSTOM_ATTRIBUTES.includes(a)))].slice(0, spec.pick[1]);
    if (names.length < spec.pick[0]) return null;
  }
  if (spec.ageing) {
    const going = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, spec.ageing.includes(AGING_CLASS[a]) ? Math.abs(Math.min(0, agingStep(a, age + 1))) : 0]));
    return Object.values(going).some((v) => v > 0) ? normalise(going) : null;
  }
  return Object.fromEntries(names.map((a) => [a, 1 / names.length]));
}

/** Choose (or clear) the summer's direction. Returns a new state; an invalid plan clears it. `attributes` is only read by `skill`. */
export function chooseOffseason(reborn, direction, attributes = []) {
  const next = structuredClone(reborn);
  if (!DIRECTIONS[direction] || direction === "auto") {
    delete next.player.offseasonPlan;
    return next;
  }
  const picked = [...new Set((attributes || []).filter((a) => CUSTOM_ATTRIBUTES.includes(a)))].slice(0, 3);
  next.player.offseasonPlan = direction === "skill" ? { direction, attributes: picked } : { direction };
  return next;
}

/** Add or remove one attribute from a `skill` plan (at most three). A fourth is ignored; picking the first switches the plan to `skill`. */
export function toggleOffseasonAttribute(reborn, attribute) {
  const chosen = reborn.player.offseasonPlan?.direction === "skill" ? reborn.player.offseasonPlan.attributes || [] : [];
  if (!CUSTOM_ATTRIBUTES.includes(attribute)) return reborn;
  const next = chosen.includes(attribute) ? chosen.filter((a) => a !== attribute) : [...chosen, attribute];
  return next.length > DIRECTIONS.skill.pick[1] ? reborn : chooseOffseason(reborn, "skill", next);
}

/**
 * Growth boosts from outside the player's own season (Academy facilities, a mentor, the coach, rehab) combine here and nowhere else, so no source can
 * stack without bound and none can touch a ceiling. Each source adds a bonus to the budget (capped per source), the total multiplier is capped, and
 * a source this function does not know is ignored. Potential is never an input: a boost buys points faster, never past what he can become.
 */
export const BOOST_SOURCE_CAP = Object.freeze({ academy: 0.2, mentor: 0.15, coach: 0.2, rehab: 0.1, fragments: 0.1 });
export const MULTIPLIER_CAP = 1.4;
export function combineGrowthBoosts(boosts = {}) {
  let bonus = 0;
  for (const [source, cap] of Object.entries(BOOST_SOURCE_CAP)) bonus += clamp(Number(boosts[source]) || 0, 0, cap);
  return Math.min(MULTIPLIER_CAP, 1 + bonus);
}

/** Share `total` whole points by `shares` (largest remainder, ties to the larger share then the attribute order): exact, whole and deterministic. A veteran's 4 points go to the 4 attributes that matter most, not into 14 crumbs. */
function apportion(total, shares) {
  const out = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 0]));
  const sum = CUSTOM_ATTRIBUTES.reduce((x, a) => x + (shares[a] || 0), 0);
  if (!(total > 0) || !(sum > 0)) return out;
  const exact = CUSTOM_ATTRIBUTES.map((a) => ({ a, x: (total * (shares[a] || 0)) / sum, share: shares[a] || 0 }));
  let left = total;
  for (const { a, x } of exact) { out[a] = Math.floor(x); left -= out[a]; }
  const order = [...exact].sort((p, q) => (q.x - Math.floor(q.x)) - (p.x - Math.floor(p.x)) || q.share - p.share || CUSTOM_ATTRIBUTES.indexOf(p.a) - CUSTOM_ATTRIBUTES.indexOf(q.a));
  for (let i = 0; left > 0 && i < order.length; i += 1, left -= 1) out[order[i].a] += 1;
  return out;
}

/**
 * What one offseason buys.
 *
 * The points are SHARED out, not auctioned: the training focus, the plan's direction and the season's weights each get a share of the points, and an
 * attribute spends its own share at its own price (stepCost). A step it cannot yet afford is banked and carried to the next summer, so an elite
 * attribute is slower but never outbid by a cheap weak one (that auction is what flattened builds). A share that has nowhere to go (the attribute is
 * at its ceiling) moves to the open attributes by the weights.
 *
 * @param {object} args
 * @param {object} args.card      his card at the end of the season (ratings, age, ceilings)
 * @param {Array}  args.log       player.seasonLog
 * @param {number} args.year      the season just played
 * @param {string[]} [args.focus] the attributes of his training focus (trainedAttributes(plan))
 * @param {{direction?: string, attributes?: string[]}} [args.plan] the summer plan (player.offseasonPlan)
 * @param {Object<string, number>} [args.bank] points banked toward an unaffordable step, from earlier summers
 * @param {number} [args.multiplier] combineGrowthBoosts(...): scales the budget, never the ceilings
 * @param {number} [args.relief] the share of next season's body decline `maintain` holds back (MAINTENANCE_RELIEF unless bought up)
 * @returns {{ points: number, legs: { stamina: number, minutes: number } (next season's stamina and the minutes it lets him carry), spent: Object<string, number> (steps the points bought), held: Object<string, number> (decline held back by maintenance), deltas: Object<string, number> (both), bank: Object<string, number>, unspent: number, age: number, direction: string, factors: object }}
 */
export function developOffseason({ card, log, year, focus = [], plan = null, bank = {}, multiplier = 1, relief = MAINTENANCE_RELIEF }) {
  const age = Number.isFinite(card?.age) ? card.age : 26;
  const evidence = seasonEvidence(log, year);
  const trained = trainedShare(evidence);
  const earned = effort(evidence);
  const boost = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  const points = Math.round(developmentBudget(age) * earned * (1 + TRAINING_BONUS * trained) * boost);
  const weights = normalise(spendWeights(card, evidence, age));
  const value = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, Number(card[a])]));
  const ceiling = (a) => Math.min(99, Math.max(value[a], Number(card.ceilings?.[a] ?? 99)));
  const open = (a) => Number.isFinite(value[a]) && value[a] < ceiling(a);
  const targets = directionTargets(plan, age);

  // Shares of the points: training first, then the direction's lock on what is left, then the weights.
  const training = focus.filter((a) => CUSTOM_ATTRIBUTES.includes(a));
  const trainingShare = training.length ? Math.min(1, TRAINING_SHARE * trained) : 0;
  const lock = targets ? DIRECTIONS[plan.direction].commit * (1 - trainingShare) : 0;
  const mix = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, (training.includes(a) ? trainingShare / training.length : 0) + (targets?.[a] ? lock * targets[a] : 0) + (1 - trainingShare - lock) * weights[a]]));
  const given = apportion(points, mix);
  const pool = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, (Number(bank?.[a]) > 0 ? Math.floor(Number(bank[a])) : 0) + given[a]]));

  const bought = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 0]));
  let unspent = 0;
  for (let round = 0; round < 5; round += 1) {
    for (const a of CUSTOM_ATTRIBUTES) {
      while (open(a) && pool[a] >= stepCost(value[a] + 1)) {
        pool[a] -= stepCost(value[a] + 1);
        value[a] += 1;
        bought[a] += 1;
      }
    }
    // A share with nowhere to go (a ceiling) moves to the open attributes by the weights; with none open it is simply not spent.
    const stranded = CUSTOM_ATTRIBUTES.filter((a) => !open(a) && pool[a] > 0);
    const loose = stranded.reduce((sum, a) => sum + pool[a], 0);
    if (!loose) break;
    for (const a of stranded) pool[a] = 0;
    const openOnes = CUSTOM_ATTRIBUTES.filter(open);
    if (!openOnes.length) { unspent += loose; break; }
    const moved = apportion(loose, Object.fromEntries(openOnes.map((a) => [a, weights[a]])));
    for (const a of openOnes) pool[a] += moved[a];
  }
  const held = {};
  if (targets && plan.direction === "maintain") {
    for (const a of CUSTOM_ATTRIBUTES) {
      if (!targets[a] || !open(a)) continue;
      const give = Math.min(Math.round(relief * earned * Math.abs(Math.min(0, agingStep(a, age + 1)))), ceiling(a) - value[a]);
      if (give > 0) { held[a] = give; value[a] += give; bought[a] += give; }
    }
  }
  const deltas = Object.fromEntries(Object.entries(bought).filter(([, n]) => n > 0));
  const purchased = Object.fromEntries(Object.entries(deltas).map(([a, n]) => [a, n - (held[a] || 0)]).filter(([, n]) => n > 0));
  const banked = Object.fromEntries(CUSTOM_ATTRIBUTES.filter((a) => open(a) && pool[a] > 0).map((a) => [a, pool[a]]));
  // What his legs will carry next season (the engine caps a man's target minutes at this, data/playerMinutes.js): the summer's stamina after what was bought and held, then the slide of the year.
  const stamina = clamp(Math.round(value.stamina + agingStep("stamina", age + 1)), 1, 99);
  const legs = { stamina, minutes: staminaMinuteCap({ ...card, stamina }) };
  return {
    points, unspent, spent: purchased, held, deltas, bank: banked, age, legs, direction: targets ? plan.direction : "auto",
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
