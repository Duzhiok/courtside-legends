/**
 * Coach Personality 3.0, AC1/AC2: matchup analysis and bounded dynamic usage.
 *
 * Pure and deterministic: no DOM, no randomness, no player-name rules. The same
 * fields are read for historical cards, generated prospects and custom players.
 * A missing rating falls back to the neutral values the rest of GameSim uses;
 * fields the game does not have are not invented here.
 *
 * The analysis deliberately keeps attack channels separate. `edge` is only the
 * usage summary of those channels, weighted by how this attacker actually plays
 * (tendencies, position and orders), and `usageMultiplier` is a bounded weight
 * for the existing ball-handler / kick-out draws. It is never a make-probability
 * bonus: a better matchup earns more chances, then the normal shot model decides.
 */
import { clamp } from "../core/seededRandom.js";
import { buildSamePosMatchups } from "./matchups.js";

export const ADAPTIVE_USAGE = Object.freeze({
  minMultiplier: 0.82,
  maxMultiplier: 1.28,
  maxPositiveShift: 0.25,
  maxNegativeShift: 0.18,
  edgeScale: 0.38,
});

const num = (p, key, fallback = 50) => (Number.isFinite(Number(p?.[key])) ? Number(p[key]) : fallback);
const posOf = (p) => p?.playPos || p?.pos || "SF";
const isBig = (p) => ["C", "PF"].includes(posOf(p));
const heightOf = (p) => num(p, "heightCm", { PG: 188, SG: 196, SF: 203, PF: 208, C: 213 }[posOf(p)] || 198);
const perimDefOf = (p) => num(p, "perimDef", num(p, "defense"));
const interiorDefOf = (p) => num(p, "interiorDef", num(p, "defense"));

/**
 * How much a positive matchup may move this man's usage. This is the low-scorer
 * guard: matchup quality cannot turn a defence/hustle piece or a low-volume
 * finisher into the primary scorer. Real shot tendency and scoring ability gate
 * the upside; the downside remains available so a coach can move away from a
 * bad matchup without inventing touches for somebody else.
 */
export function usageAbilityGate(attacker) {
  const usage = attacker?.orders?.usage || "auto";
  if (usage === "defend" || usage === "hustle") return 0;
  const scoring = num(attacker, "scoring");
  const shotTend = num(attacker, "shotTend", 55);
  const byScoring = clamp((scoring - 58) / 34, 0, 1);
  const byTendency = clamp((shotTend - 28) / 52, 0, 1);
  let gate = Math.min(byScoring, 0.25 + 0.75 * byTendency);
  if (usage === "organize") gate *= 0.55; // he may initiate more, not become the finisher
  if (usage === "score") gate = Math.min(1, gate * 1.12);
  return clamp(gate, 0, 1);
}

function channelWeights(attacker) {
  const usage = attacker?.orders?.usage || "auto";
  const action = attacker?.orders?.action || "auto";
  const threeTend = num(attacker, "threeTend", 30);
  const paintTend = num(attacker, "paintTend", 50);
  const weights = {
    perimeter: isBig(attacker) ? 0.45 : 1.15,
    interior: isBig(attacker) ? 1.2 : 0.45,
    speed: 0.55,
    height: isBig(attacker) ? 0.65 : 0.35,
    strength: isBig(attacker) ? 0.75 : 0.4,
    spacing: clamp(threeTend / 55, 0.15, 1.25),
    rim: clamp(paintTend / 60, 0.2, 1.25),
    defenderQuality: 0.8,
    fatigue: 0.45,
    foulRisk: 0.4,
  };
  if (action === "post") { weights.interior *= 1.45; weights.strength *= 1.3; weights.perimeter *= 0.55; }
  if (action === "iso" || action === "drive_kick" || action === "pnr") { weights.perimeter *= 1.35; weights.speed *= 1.25; }
  if (action === "spot") { weights.spacing *= 1.5; weights.perimeter *= 0.55; weights.interior *= 0.4; }
  if (usage === "organize") { weights.perimeter *= 1.15; weights.spacing *= 0.75; }
  return weights;
}

const CHANNEL_KEYS = ["perimeter", "interior", "speed", "height", "strength", "spacing", "rim", "defenderQuality", "fatigue", "foulRisk"];

/**
 * One attacker against his assigned defender. Every channel is -1..1, positive = attacker advantage.
 * This runs for five men on every coach-controlled possession, so each field is read once and the
 * edge/best/worst reduction is a plain loop in CHANNEL_KEYS order — same arithmetic, same tie
 * behaviour (first channel wins) as the Object.entries/sort version, without the allocations.
 */
export function analyzeMatchup(attacker, defender) {
  if (!attacker || !defender) return null;
  const perimDef = perimDefOf(defender);
  const interiorDef = interiorDefOf(defender);
  const aHandle = num(attacker, "handle");
  const aSpeed = num(attacker, "speed");
  const aThree = num(attacker, "three");
  const aPaint = num(attacker, "paint");
  const aStrength = num(attacker, "strength");
  const aHeight = heightOf(attacker);
  const dSpeed = num(defender, "speed");
  const dStrength = num(defender, "strength");
  const dHeight = heightOf(defender);
  const perimeterSkill = 0.34 * aHandle + 0.24 * aSpeed
    + 0.22 * Math.max(aThree, num(attacker, "mid")) + 0.2 * num(attacker, "offDribble", aHandle);
  const interiorSkill = 0.48 * aPaint + 0.24 * aStrength
    + 0.16 * num(attacker, "scoring") + 0.12 * clamp((aHeight - 170) * 1.4, 0, 99);
  const spacingSkill = 0.55 * num(attacker, "catchShoot", aThree)
    + 0.25 * aThree + 0.2 * clamp(num(attacker, "threeTend", 30) * 1.15, 0, 99);
  const rimSkill = 0.5 * aPaint + 0.22 * aSpeed + 0.28 * aStrength;
  const rimProtection = 0.46 * interiorDef + 0.34 * num(defender, "block", 40)
    + 0.2 * clamp((dHeight - 170) * 1.4, 0, 99);
  const relevantDefence = isBig(attacker)
    ? 0.62 * interiorDef + 0.38 * num(defender, "defense")
    : 0.62 * perimDef + 0.38 * num(defender, "defense");
  const attackerFatigue = num(attacker, "fatigue", 0);
  const defenderFatigue = num(defender, "fatigue", 0);
  const defenderFouls = num(defender.stats, "pf", 0);
  const attackerFouls = num(attacker.stats, "pf", 0);

  const channels = {
    perimeter: clamp((perimeterSkill - (0.72 * perimDef + 0.28 * num(defender, "steal", 50))) / 42, -1, 1),
    interior: clamp((interiorSkill - (0.68 * interiorDef + 0.32 * dStrength)) / 42, -1, 1),
    speed: clamp((aSpeed - dSpeed) / 38, -1, 1),
    height: clamp((aHeight - dHeight) / 24, -1, 1),
    strength: clamp((aStrength - dStrength) / 42, -1, 1),
    spacing: clamp((spacingSkill - (0.68 * perimDef + 0.32 * dSpeed)) / 42, -1, 1),
    rim: clamp((rimSkill - rimProtection) / 42, -1, 1),
    defenderQuality: clamp((62 - relevantDefence) / 42, -1, 1),
    fatigue: clamp((defenderFatigue - attackerFatigue) / 75, -1, 1),
    foulRisk: clamp((defenderFouls - 2) / 3.2 - Math.max(0, attackerFouls - 3) * 0.16, -1, 1),
  };
  const weights = channelWeights(attacker);
  let weightSum = 0;
  let weighted = 0;
  let bestChannel = "perimeter";
  let worstChannel = "perimeter";
  let bestScore = -Infinity;
  let worstScore = Infinity;
  for (const key of CHANNEL_KEYS) {
    const w = weights[key];
    const score = channels[key] * w;
    weightSum += w;
    weighted += score;
    if (score > bestScore) { bestScore = score; bestChannel = key; }
    if (score < worstScore) { worstScore = score; worstChannel = key; }
  }
  const edge = clamp(weighted / weightSum, -1, 1);
  return {
    attackerId: attacker.id,
    defenderId: defender.id,
    channels,
    weights,
    edge,
    bestChannel,
    worstChannel,
    abilityGate: usageAbilityGate(attacker),
  };
}

/**
 * Analyse a five against a five. `assignments` is attackerId -> defenderId; by
 * default the existing same-position-first table supplies the nominal defender.
 * Multipliers are normalised around their geometric mean before clamping, so
 * the coach redistributes a fixed pool of touches instead of inflating the team.
 */
export function analyzeLineupMatchups(offFive, defFive, { assignments = null, protectedIds = new Set() } = {}) {
  const offence = (offFive || []).filter(Boolean).slice(0, 5);
  const defence = (defFive || []).filter(Boolean).slice(0, 5);
  if (!offence.length || !defence.length) return { rows: [], multipliers: {} };
  const table = assignments || buildSamePosMatchups(defence, offence, {});
  const byId = new Map(defence.map((p) => [p.id, p]));
  const rows = offence.map((attacker) => {
    const defender = byId.get(table[attacker.id]) || defence[0];
    const row = analyzeMatchup(attacker, defender);
    const rawShift = clamp(row.edge * ADAPTIVE_USAGE.edgeScale, -ADAPTIVE_USAGE.maxNegativeShift, ADAPTIVE_USAGE.maxPositiveShift);
    const gatedShift = rawShift > 0 ? rawShift * row.abilityGate : rawShift;
    return { ...row, rawMultiplier: protectedIds.has(attacker.id) ? 1 : 1 + gatedShift, protected: protectedIds.has(attacker.id) };
  });
  const active = rows.filter((row) => !row.protected);
  const geoMean = active.length
    ? Math.exp(active.reduce((s, row) => s + Math.log(Math.max(0.01, row.rawMultiplier)), 0) / active.length)
    : 1;
  const multipliers = {};
  for (const row of rows) {
    // Normalisation must not smuggle a boost past the ability gate: a gated-out
    // hustle man can lose weight to a bad matchup, but never gain scorer weight.
    const gatedCap = 1 + ADAPTIVE_USAGE.maxPositiveShift * row.abilityGate;
    row.usageMultiplier = row.protected
      ? 1
      : clamp(row.rawMultiplier / geoMean, ADAPTIVE_USAGE.minMultiplier, Math.min(ADAPTIVE_USAGE.maxMultiplier, gatedCap));
    multipliers[row.attackerId] = row.usageMultiplier;
  }
  return { rows, multipliers, assignments: { ...table } };
}

/** The multiplier for one man in a prepared plan; 1 when adaptive coaching is off or he is not in it. */
export function adaptiveUsageMultiplier(plan, playerId) {
  const value = plan?.multipliers?.[playerId];
  return Number.isFinite(value) ? clamp(value, ADAPTIVE_USAGE.minMultiplier, ADAPTIVE_USAGE.maxMultiplier) : 1;
}
