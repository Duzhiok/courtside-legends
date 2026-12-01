/**
 * Custom Player (Reborn "create my player") — the pure rules.
 *
 * A custom player is NOT a new kind of player: he is a `fictional` identity (`custom: true`) whose `generated` card this module builds,
 * so the whole Reborn pipeline (camp, trust, games, training, awakening, rollover) already carries him. This file only decides what
 * the player may start with:
 *   - CURRENT ratings  -> what he is now; paid from the origin's `budget`, with a rising price near the top;
 *   - POTENTIAL ceilings -> what he may become; paid from the origin's `potentialBudget`. A ceiling is only a cap: growth still has
 *     to be earned (training, minutes, age), and growth is slow (js/career/balance.js), so no build reaches 99 everywhere.
 * Positions and archetypes are RECOMMENDATIONS (templates), never limits: a 211 cm point guard or a shooting centre is legal.
 * The body (height) only shifts how high an attribute can be taken, it forbids nothing.
 * Budgets are anchored on the measured rookie class (scripts/measure/custom-budget.mjs). No randomness, no storage.
 */
import { hashSeed } from "../core/seededRandom.js";
import { identityForGenerated } from "./identity.js";

export const CUSTOM_ATTRIBUTES = Object.freeze([
  "scoring", "three", "mid", "paint", "defense", "rebound", "pass",
  "speed", "strength", "stamina", "iq", "clutch", "steal", "block",
]);
export const POSITIONS = Object.freeze(["PG", "SG", "SF", "PF", "C"]);
export const FLOOR = 35;
export const HEIGHT_RANGE = Object.freeze({ min: 175, max: 229 });
export const WEIGHT_RANGE = Object.freeze({ min: 65, max: 160 });
export const AGE_RANGE = Object.freeze({ min: 19, max: 24 });
const SANDBOX_CAP = 99;

/**
 * Career starts. `budget` / `potentialBudget` are points (Infinity = free); `cap` is the highest CURRENT rating, `ceilingCap` the highest
 * potential (a rookie may dream higher than he can start); `trust` is the coach's opening trust (roleForTrust turns it into the opening
 * role). Adding a start is adding a row — nothing else reads the ids.
 */
export const ORIGINS = Object.freeze({
  undrafted: { id: "undrafted", zh: "落选新秀", en: "Undrafted", budget: 330, potentialBudget: 190, trust: 25, cap: 85, ceilingCap: 92 },
  rookie: { id: "rookie", zh: "普通新秀", en: "Rookie", budget: 400, potentialBudget: 215, trust: 35, cap: 90, ceilingCap: 95 },
  topProspect: { id: "topProspect", zh: "高潜力新秀", en: "Top prospect", budget: 440, potentialBudget: 260, trust: 40, cap: 92, ceilingCap: 97 },
  generational: { id: "generational", zh: "天才新秀", en: "Generational talent", budget: 520, potentialBudget: 340, trust: 50, cap: 95, ceilingCap: 99 },
  sandbox: { id: "sandbox", zh: "自由沙盒", en: "Sandbox", budget: Infinity, potentialBudget: Infinity, trust: 40, cap: SANDBOX_CAP, ceilingCap: SANDBOX_CAP, sandbox: true },
});
export const DEFAULT_ORIGIN = "rookie";

/** Price of one more point when the value goes up TO `value`: cheap to 70, then dearer near the top. */
export const stepCost = (value) => (value <= 70 ? 1 : value <= 85 ? 2 : value <= 95 ? 3 : 4);
/** Price of one more point of CEILING room up to `value`. */
const ceilingStepCost = (value) => (value <= 85 ? 1 : value <= 95 ? 2 : 3);

function costBetween(from, to, step) {
  let total = 0;
  for (let v = from + 1; v <= to; v += 1) total += step(v);
  return total;
}
export const costOfRating = (value) => costBetween(FLOOR, value, stepCost);

/** How the body shifts the highest value an attribute can be taken to (points off / on the origin's cap). Tall: height under the rim, not on the dribble. */
const BODY_SHIFT_PER_CM = Object.freeze({ speed: -0.45, pass: -0.1, steal: -0.2, block: 0.35, rebound: 0.3, paint: 0.15 });
export function attributeCap(attribute, heightCm, origin = ORIGINS[DEFAULT_ORIGIN], kind = "rating") {
  const shift = Math.round((BODY_SHIFT_PER_CM[attribute] || 0) * (Number(heightCm) - 200));
  const base = kind === "ceiling" ? origin.ceilingCap : origin.cap;
  return Math.max(60, Math.min(SANDBOX_CAP, base + shift));
}

/** Recommended shape per archetype: relative emphasis per attribute, and the position it usually plays. Templates only. */
export const ARCHETYPES = Object.freeze({
  scorer: { zh: "得分创造者", en: "Scorer", pos: "SG", weights: { scoring: 3, mid: 2.4, three: 2, speed: 1.6, clutch: 1.4, iq: 1, stamina: 1, pass: 0.7 } },
  sniper: { zh: "三分射手", en: "Sniper", pos: "SF", weights: { three: 3, mid: 2.2, scoring: 1.6, clutch: 1.4, iq: 1.2, stamina: 1.2, speed: 0.9 } },
  playmaker: { zh: "组织大师", en: "Playmaker", pos: "PG", weights: { pass: 3, iq: 2.4, speed: 1.6, steal: 1.2, three: 1.1, stamina: 1.1, scoring: 0.8, clutch: 1 } },
  defender: { zh: "防守专家", en: "Defender", pos: "SF", weights: { defense: 3, steal: 2, speed: 1.6, strength: 1.4, iq: 1.3, stamina: 1.3, block: 1, rebound: 1 } },
  rimProtector: { zh: "护框中锋", en: "Rim protector", pos: "C", weights: { block: 3, defense: 2.4, rebound: 2.2, strength: 1.8, paint: 1.6, iq: 0.9 } },
  rebounder: { zh: "篮板专家", en: "Rebounder", pos: "PF", weights: { rebound: 3, strength: 2.2, paint: 2, defense: 1.6, block: 1.2, stamina: 1.2 } },
  inside: { zh: "内线终结者", en: "Inside scorer", pos: "PF", weights: { paint: 3, scoring: 2.2, strength: 2, rebound: 1.5, mid: 0.9, clutch: 1 } },
  allround: { zh: "全能球员", en: "All-rounder", pos: "SF", weights: Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 1])) },
});
export const DEFAULT_ARCHETYPE = "allround";

/** Even an attribute the archetype does not care about gets some points: a recommendation never leaves a player at the floor (a 35 defender is a hole, not a style). */
const OFF_ARCHETYPE_WEIGHT = 0.9;

/** Greedy fill: raise whichever attribute gives the most template weight per point of price until nothing more is affordable. */
function fill({ start, weights, budget, step, capOf }) {
  const values = { ...start };
  let left = budget;
  for (;;) {
    let best = null;
    for (const attribute of CUSTOM_ATTRIBUTES) {
      const next = values[attribute] + 1;
      const price = step(next);
      if (next > capOf(attribute) || price > left) continue;
      const score = Math.max(weights[attribute] ?? 0, OFF_ARCHETYPE_WEIGHT) / price;
      // Equal score: the lower rating goes first, so ties never pile all the points onto whoever is listed first.
      const better = !best || score > best.score + 1e-9 || (Math.abs(score - best.score) <= 1e-9 && values[attribute] < values[best.attribute]);
      if (better) best = { attribute, price, score };
    }
    if (!best) return { values, left };
    values[best.attribute] += 1;
    left -= best.price;
  }
}

const baseFloor = () => Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, FLOOR]));

/** The recommended build for an archetype under an origin's budgets (the player's starting point to adjust). Sandbox gets the standard budgets as a start. */
export function templateBuild({ archetype = DEFAULT_ARCHETYPE, origin = DEFAULT_ORIGIN, heightCm = 198 } = {}) {
  const rule = ORIGINS[origin] || ORIGINS[DEFAULT_ORIGIN];
  const budgetOrigin = rule.sandbox ? ORIGINS[DEFAULT_ORIGIN] : rule;
  const weights = (ARCHETYPES[archetype] || ARCHETYPES[DEFAULT_ARCHETYPE]).weights;
  const attrs = fill({ start: baseFloor(), weights, budget: budgetOrigin.budget, step: stepCost, capOf: (a) => attributeCap(a, heightCm, budgetOrigin) }).values;
  const ceilings = fill({ start: attrs, weights, budget: budgetOrigin.potentialBudget, step: ceilingStepCost, capOf: (a) => attributeCap(a, heightCm, budgetOrigin, "ceiling") }).values;
  return { attrs, ceilings };
}

/** What a spec spends. Ceilings below the current rating are treated as "no room" (they are clamped up, never an error). */
export function spendOf(spec) {
  const attrs = spec?.attrs || {};
  const ceilings = spec?.ceilings || {};
  let rating = 0;
  let potential = 0;
  for (const attribute of CUSTOM_ATTRIBUTES) {
    const now = Number(attrs[attribute]);
    rating += costOfRating(now);
    potential += costBetween(now, Math.max(now, Number(ceilings[attribute] ?? now)), ceilingStepCost);
  }
  return { rating, potential };
}

const inRange = (value, range) => Number.isFinite(value) && value >= range.min && value <= range.max;

/** { ok, errors[] }: every rule in one place, so the screen and the factory cannot disagree. */
export function validateSpec(spec) {
  const errors = [];
  const origin = ORIGINS[spec?.origin];
  if (!origin) errors.push("origin");
  if (!String(spec?.name || "").trim()) errors.push("name");
  if (!POSITIONS.includes(spec?.pos)) errors.push("pos");
  if (spec?.pos2 != null && (!POSITIONS.includes(spec.pos2) || spec.pos2 === spec.pos)) errors.push("pos2");
  if (!inRange(spec?.heightCm, HEIGHT_RANGE)) errors.push("heightCm");
  if (!inRange(spec?.weightKg, WEIGHT_RANGE)) errors.push("weightKg");
  if (!inRange(spec?.age, AGE_RANGE)) errors.push("age");
  if (origin && errors.length === 0) {
    for (const attribute of CUSTOM_ATTRIBUTES) {
      const value = spec.attrs?.[attribute];
      if (!Number.isInteger(value) || value < FLOOR || value > attributeCap(attribute, spec.heightCm, origin)) errors.push(`attr:${attribute}`);
      const ceiling = spec.ceilings?.[attribute];
      if (ceiling != null && (!Number.isInteger(ceiling) || ceiling > attributeCap(attribute, spec.heightCm, origin, "ceiling"))) errors.push(`ceiling:${attribute}`);
    }
    const spent = spendOf(spec);
    if (spent.rating > origin.budget) errors.push("budget");
    if (spent.potential > origin.potentialBudget) errors.push("potentialBudget");
  }
  return { ok: errors.length === 0, errors };
}

/** The `generated`-shaped player the Reborn pipeline already understands, plus `custom`, `ceilings` and `pos2`. Throws on an invalid spec. */
export function buildCustomPlayer(spec, { seed, startYear = 1996 } = {}) {
  const check = validateSpec(spec);
  if (!check.ok) throw new RangeError(`custom player invalid: ${check.errors.join(", ")}`);
  const name = String(spec.name).trim().slice(0, 24);
  const bref = `generated-custom-${startYear}-${(hashSeed(`${seed}|${name}`) >>> 0).toString(36)}`;
  const ceilings = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, Math.max(spec.attrs[a], spec.ceilings?.[a] ?? spec.attrs[a])]));
  return {
    id: bref,
    bref,
    name,
    nameEn: name,
    season: startYear + 1,
    team: null,
    pos: spec.pos,
    ...(spec.pos2 ? { pos2: spec.pos2 } : {}),
    age: spec.age,
    heightCm: spec.heightCm,
    weightKg: spec.weightKg,
    ...spec.attrs,
    ceilings,
    custom: true,
    originId: spec.origin,
    archetypeId: spec.archetype || DEFAULT_ARCHETYPE,
  };
}

/** The Reborn identity for a built custom player: fictional + custom, so every existing system keeps working. */
export function identityForCustom(player, team, season) {
  return { ...identityForGenerated(player, team, season), custom: true, originId: player.originId };
}
