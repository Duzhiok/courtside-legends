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

// One conversion, not two: this reads ~20 fields per man per possession (B241).
const num = (p, key, fallback = 50) => {
  const v = Number(p?.[key]);
  return Number.isFinite(v) ? v : fallback;
};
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
export function analyzeLineupMatchups(offFive, defFive, { assignments = null, protectedIds = new Set(), usageScale = 1 } = {}) {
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
    const base = row.protected
      ? 1
      : clamp(row.rawMultiplier / geoMean, ADAPTIVE_USAGE.minMultiplier, Math.min(ADAPTIVE_USAGE.maxMultiplier, gatedCap));
    // AC6: a coach's personality scales the shift inside the same caps — the
    // ability gate and the [0.82, 1.28] clamp still bind after scaling, and a
    // protected man stays at exactly 1. Scale 1 is the pre-AC6 value bit-for-bit.
    const scale = Number.isFinite(usageScale) ? clamp(usageScale, 0.8, 1.2) : 1;
    row.usageMultiplier = row.protected || scale === 1
      ? base
      : clamp(1 + (base - 1) * scale, ADAPTIVE_USAGE.minMultiplier, Math.min(ADAPTIVE_USAGE.maxMultiplier, gatedCap));
    multipliers[row.attackerId] = row.usageMultiplier;
  }
  return { rows, multipliers, assignments: { ...table } };
}

/** The multiplier for one man in a prepared plan; 1 when adaptive coaching is off or he is not in it. */
export function adaptiveUsageMultiplier(plan, playerId) {
  const value = plan?.multipliers?.[playerId];
  return Number.isFinite(value) ? clamp(value, ADAPTIVE_USAGE.minMultiplier, ADAPTIVE_USAGE.maxMultiplier) : 1;
}

/**
 * AC3 cross-match bounds. A cross-match is a deliberate, bounded exception to
 * the same-position table: at most two per side, only onto a real threat who
 * is winning his nominal matchup, only when the new primary defender cuts his
 * edge by a clear margin, and only when the threat-weighted gain still wins
 * after the displaced man (the one the cross-matched defender leaves, now
 * covered by the threat's nominal defender) is reassessed. A swap that loses
 * more on the displaced matchup than it gains on the threat never happens.
 */
export const CROSS_MATCH = Object.freeze({
  maxCrossMatches: 2,
  minThreatGate: 0.3, // usageAbilityGate floor: he must be a real scoring threat
  minNominalEdge: 0.08, // he is actually winning the nominal matchup
  minImprovement: 0.14, // edge cut on the threat himself
  minNetGain: 0.05, // threat-weighted net after the displaced matchup
  maxDisplacedEdgeAfter: 0.38, // never leave the displaced man in a rout, however negative he was before
});

/**
 * AC6 cross-match thresholds for one coach, sanitised into safe bounds around
 * the AC3 baseline. Personality may ask for a clearer or a smaller edge, but
 * the hard safety caps never move: at most CROSS_MATCH.maxCrossMatches, the
 * threat gate stays, and the displaced man's new edge never exceeds the AC3
 * rout cap (0.38) however eager the coach is. No prefs = the AC3 baseline.
 */
export function crossThresholds(prefs = null) {
  const p = prefs || {};
  const bounded = (value, fallback, lo, hi) => (Number.isFinite(value) ? clamp(value, lo, hi) : fallback);
  return {
    maxCrossMatches: CROSS_MATCH.maxCrossMatches,
    minThreatGate: CROSS_MATCH.minThreatGate,
    minNominalEdge: bounded(p.minNominalEdge, CROSS_MATCH.minNominalEdge, 0.04, 0.12),
    minImprovement: bounded(p.minImprovement, CROSS_MATCH.minImprovement, 0.1, 0.18),
    minNetGain: bounded(p.minNetGain, CROSS_MATCH.minNetGain, 0.03, 0.07),
    maxDisplacedEdgeAfter: bounded(p.maxDisplacedEdgeAfter, CROSS_MATCH.maxDisplacedEdgeAfter, 0.3, CROSS_MATCH.maxDisplacedEdgeAfter),
  };
}

/** How much of the offence this attacker plausibly carries; weights both sides of a swap. */
export function threatWeight(attacker) {
  return 0.3 + usageAbilityGate(attacker) + clamp((num(attacker, "scoring") - 60) / 120, 0, 0.3);
}

/**
 * Plan one side's man-to-man table against the five on the floor, with bounded
 * cross-matches. `lockedAssignments` (attackerId -> defenderId) are explicit
 * human choices — a saved/manual table or a named focus defender — and are
 * never rewritten or stolen from; `lockedDefenderIds` are defenders carrying
 * an explicit manual defFocus order, who are not moved onto or off a man.
 * Pure and deterministic, same AC1 channels, no RNG, no name rules.
 *
 * Returns the full assignment table plus each accepted cross-match with the
 * channel that justifies it and the displaced matchup's before/after edges,
 * so the surface and the measurement report real computed values only.
 */
export function planCrossMatch(offFive, defFive, { lockedAssignments = {}, lockedDefenderIds = new Set(), crossPrefs = null } = {}) {
  const bounds = crossThresholds(crossPrefs);
  const offence = (offFive || []).filter(Boolean).slice(0, 5);
  const defence = (defFive || []).filter(Boolean).slice(0, 5);
  if (!offence.length || !defence.length) return { assignments: {}, crossMatches: [] };
  const offById = new Map(offence.map((p) => [p.id, p]));
  const defById = new Map(defence.map((p) => [p.id, p]));
  const locked = {};
  for (const [aId, dId] of Object.entries(lockedAssignments || {})) {
    if (offById.has(aId) && defById.has(dId) && !Object.values(locked).includes(dId)) locked[aId] = dId;
  }
  const assignments = buildSamePosMatchups(defence, offence, locked);
  const baselineAssignments = { ...assignments };

  // Edge matrix, computed lazily: only threat rows and displaced rows are read.
  const rows = new Map();
  const rowFor = (attacker) => {
    if (!rows.has(attacker.id)) {
      rows.set(attacker.id, new Map(defence.map((d) => [d.id, analyzeMatchup(attacker, d)])));
    }
    return rows.get(attacker.id);
  };
  const edge = (attacker, defenderId) => rowFor(attacker).get(defenderId)?.edge ?? 0;
  const totalEdge = () => offence.reduce((s, a) => s + threatWeight(a) * edge(a, assignments[a.id]), 0);
  const totalEdgeBefore = totalEdge();

  const crossMatches = [];
  const crossedAttackers = new Set();
  for (let round = 0; round < bounds.maxCrossMatches; round += 1) {
    let best = null;
    for (const threat of offence) {
      if (locked[threat.id] || crossedAttackers.has(threat.id)) continue;
      if (usageAbilityGate(threat) < bounds.minThreatGate) continue;
      const nominalId = assignments[threat.id];
      const nominal = defById.get(nominalId);
      if (!nominal || lockedDefenderIds.has(nominalId)) continue;
      const edgeBefore = edge(threat, nominalId);
      if (edgeBefore < bounds.minNominalEdge) continue;
      for (const displaced of offence) {
        if (displaced.id === threat.id || locked[displaced.id]) continue;
        const candidateId = assignments[displaced.id];
        const candidate = defById.get(candidateId);
        if (!candidate || lockedDefenderIds.has(candidateId)) continue;
        if (posOf(candidate) === posOf(threat)) continue; // same-position is the table's job, not a cross-match
        const edgeAfter = edge(threat, candidateId);
        const improvement = edgeBefore - edgeAfter;
        if (improvement < bounds.minImprovement) continue;
        const displacedBefore = edge(displaced, candidateId);
        const displacedAfter = edge(displaced, nominalId);
        const displacedRise = displacedAfter - displacedBefore;
        if (displacedAfter > bounds.maxDisplacedEdgeAfter) continue;
        const gain = threatWeight(threat) * improvement;
        const cost = threatWeight(displaced) * displacedRise;
        const net = gain - cost;
        if (net < bounds.minNetGain) continue;
        if (!best || net > best.net) {
          // The channel that does the work: largest weighted channel cut on the threat.
          const beforeRow = rowFor(threat).get(nominalId);
          const afterRow = rowFor(threat).get(candidateId);
          let channel = "perimeter";
          let channelCut = -Infinity;
          for (const key of CHANNEL_KEYS) {
            const cut = (beforeRow.channels[key] - afterRow.channels[key]) * beforeRow.weights[key];
            if (cut > channelCut) { channelCut = cut; channel = key; }
          }
          best = {
            attackerId: threat.id, defenderId: candidateId, nominalDefenderId: nominalId,
            displacedAttackerId: displaced.id, displacedDefenderId: nominalId,
            channel, gain, cost, net, edgeBefore, edgeAfter,
            displacedEdgeBefore: displacedBefore, displacedEdgeAfter: displacedAfter,
          };
        }
      }
    }
    if (!best) break;
    assignments[best.attackerId] = best.defenderId;
    assignments[best.displacedAttackerId] = best.displacedDefenderId;
    crossedAttackers.add(best.attackerId);
    crossMatches.push(best);
  }
  return { assignments, baselineAssignments, crossMatches, totalEdgeBefore, totalEdgeAfter: totalEdge() };
}

/**
 * AC5 adaptation discipline: thresholds, cooldowns and bounded gradual
 * movement for the three adaptive channels (AC2 usage, AC3 cross-match,
 * AC4 tactic choice). Before AC5 every channel recomputed at full strength
 * every possession/dead ball: usage multipliers jumped with substitutions
 * and foul trouble, the cross-match set flipped ~5 times per side per game
 * as fatigue moved edges across the planner's thresholds, and a light
 * tactic check could switch the standing system a possession after the
 * last switch. AC5 does not change what the plans want — the targets above
 * are untouched — it paces how the applied plan may move toward them:
 *
 * - Evidence thresholds. The pregame (scouting) plan stands as computed.
 *   In-game movement beyond it only engages after enough possessions have
 *   been played for the game itself to be evidence, not tip-off noise; a
 *   widening deficit is itself evidence and unlocks movement earlier. A
 *   brand-new cross-match adopted mid-game additionally needs the threat
 *   to have actually produced (points), unless the sample is already long
 *   or the score demands an answer.
 * - Cooldowns. A minimum gap, in possessions, between successive changes
 *   of the cross-match set and between plan-driven standing-system
 *   switches on light checks. Dead-ball full plans (quarter breaks,
 *   timeouts) are the coach's right and are never blocked; they reset the
 *   tactic cooldown instead of competing with it — AC5 integrates with
 *   AC4's cadence rather than adding a second one.
 * - Bounded gradual movement. Applied usage multipliers ramp toward their
 *   target by at most `usageRampStep` per own offensive possession, so a
 *   substitution or a second foul bends the plan over the next few trips
 *   instead of teleporting it. A man entering after the evidence threshold
 *   starts halfway to his target (the coach scouted him too) and ramps
 *   the rest of the way.
 *
 * Pure and deterministic, no RNG (AC2/AC3 precedent): pacing consumes no
 * dice, so with discipline off the pre-AC5 trajectory reproduces exactly.
 * Personnel impossibilities are not thrash and are never held: a held
 * cross-match whose man leaves the floor, or whom a human lock now covers,
 * drops immediately; a player who becomes protected snaps to multiplier 1.
 */
export const ADAPTATION_DISCIPLINE = Object.freeze({
  usageEvidencePoss: 10, // own offensive possessions before usage may move past the pregame plan
  usageRampStep: 0.03, // max multiplier movement per own offensive possession once unlocked
  entrantShare: 0.5, // a post-threshold entrant starts this share of the way to his target
  crossEvidenceDefPoss: 8, // defensive possessions before the cross-match set may change at all
  crossCooldownDefPoss: 12, // min defensive possessions between cross-match set changes
  crossThreatPoints: 8, // production evidence for adopting a NEW cross-match mid-game
  crossProductionFreeDefPoss: 24, // by here the sample itself is the evidence
  tacticEvidencePoss: 10, // own possessions before a light check may switch the system
  tacticCooldownPoss: 14, // min own possessions between plan-driven system switches (light checks)
  crossDeficit: 10, // deficit that is itself evidence for a cross-match change
  tacticDeficit: 12, // deficit that is itself evidence for a light system switch
});

/**
 * Evidence clock for usage movement: possessions played, plus score state.
 * Trailing by more than 8 is the game telling the coach something, so each
 * further point of deficit counts as a possession of evidence. Leading
 * never unlocks early — a working plan is left alone.
 */
export function usageEvidence(poss, deficit) {
  return Math.max(0, poss || 0) + Math.max(0, (deficit || 0) - 8);
}

/** One bounded step of an applied multiplier toward its target. */
export function rampMultiplier(applied, target, step = ADAPTATION_DISCIPLINE.usageRampStep) {
  if (!Number.isFinite(applied)) return target;
  const delta = target - applied;
  if (Math.abs(delta) <= step) return target;
  return applied + Math.sign(delta) * step;
}

/**
 * May the held cross-match set change to the planner's new set now?
 * `newThreatPoints` lists the current points of attackers who would gain a
 * cross-match they do not already hold; each needs production evidence
 * unless the sample is long or the deficit demands an answer. Dropping a
 * held cross-match or swapping the defender on an already-held threat
 * needs no production gate — that threat already evidenced himself.
 */
export function crossChangeAllowed({ defPoss = 0, cooldownUntil = 0, deficit = 0, newThreatPoints = [], discipline = null } = {}) {
  const d = discipline || ADAPTATION_DISCIPLINE; // AC6: a coach's own pacing constants, same gate shape
  if (defPoss < d.crossEvidenceDefPoss) return false;
  if (defPoss < cooldownUntil) return false;
  if (defPoss >= d.crossProductionFreeDefPoss || deficit >= (d.crossDeficit ?? 10)) return true;
  return newThreatPoints.every((pts) => (pts || 0) >= d.crossThreatPoints);
}

/**
 * May a light tactic check switch the standing system now? Full dead-ball
 * plans never call this. A light switch needs the evidence threshold
 * (unless the deficit is already a rout, which is its own evidence) and
 * the cooldown since the last plan-driven switch.
 */
export function tacticSwitchAllowed({ poss = 0, cooldownUntil = 0, deficit = 0, discipline = null } = {}) {
  const d = discipline || ADAPTATION_DISCIPLINE; // AC6: a coach's own pacing constants, same gate shape
  if (poss < cooldownUntil) return false;
  if (poss >= d.tacticEvidencePoss) return true;
  return deficit >= (d.tacticDeficit ?? 12);
}

/**
 * AC6 adaptive personality preferences: how THIS coach adapts, derived only
 * from his Personality 2.0 profile (js/data/coachStyle.js — coreLoad, depth,
 * fatigueTolerance, foulCaution, rookieTrust, garbageMargin plus the inferred
 * tempoLean/defenseAggression). No new dials: four axes are read off the
 * existing fields, and each axis scales one existing AC2–AC5 lever inside
 * hard bounds. A neutral or missing profile returns the AC2–AC5 baseline
 * exactly (usage scale 1, AC3 thresholds, STAY_BONUS stickiness, AC5 pacing),
 * so a coach without a profile plays the pre-AC6 game.
 *
 * - speed — how fast he moves once the game gives evidence. A fast-leaning,
 *   defence-aggressive coach who trusts the young and is not foul-cautious
 *   unlocks earlier, ramps quicker and cools down shorter; a slow, cautious
 *   coach waits for a bigger sample. Scales the AC5 evidence thresholds,
 *   cooldowns, ramp step and entrant share.
 * - magnitude — how big the AC2 usage shift is. Leaning on his core
 *   (coreLoad), a short rotation (low depth), pace and low caution make the
 *   redistribution bolder; spreading minutes makes it gentler. Scales the
 *   shift inside the unchanged [0.82, 1.28] clamp and ability gate.
 * - crossWillingness — how readily he cross-matches (AC3). Defence
 *   aggression is the main read, low foul caution and trusting another man
 *   with the assignment (depth) help; a cautious, passive coach needs a
 *   clearer edge and a bigger net before he swaps. Thresholds move inside
 *   crossThresholds' bounds; the displaced rout cap never rises.
 * - stickiness — how hard he holds his standing system (AC4 chooseTactic
 *   stay bonus, and the tactic pacing constants). Foul caution, a slow lean
 *   and riding tired men hold the system; trusting rookies and clearing the
 *   starters early (garbageMargin) make him restless with it.
 *
 * The rookie archetypes are distinct, not just weaker: high rookieTrust and
 * depth with a low coreLoad give a coach who adjusts FAST (speed axis) and
 * is restless with systems (stickiness), but with SMALLER usage shifts
 * (magnitude) and only selective cross-matching — he experiments early and
 * often, in small doses, rather than committing big. An aggressive veteran
 * is fast AND big AND eager to cross-match; a conservative coach is slow,
 * small, reluctant and sticky. Pure and deterministic, no RNG: personality
 * consumes no dice, so preferences-off reproduces the pre-AC6 game.
 */
export const ADAPTIVE_PERSONALITY_BOUNDS = Object.freeze({
  usageScale: [0.8, 1.2],
  tacticStayBonus: [0.06, 0.18],
  usageEvidencePoss: [7, 13],
  usageRampStep: [0.02, 0.04],
  entrantShare: [0.35, 0.65],
  crossEvidenceDefPoss: [6, 10],
  crossCooldownDefPoss: [8, 16],
  crossThreatPoints: [5, 11],
  crossProductionFreeDefPoss: [18, 30],
  tacticEvidencePoss: [7, 13],
  tacticCooldownPoss: [10, 18],
  crossDeficit: [7, 13],
  tacticDeficit: [9, 15],
});

const profileDial = (profile, dimension) => {
  const value = Number(profile?.[dimension]);
  return Number.isFinite(value) ? clamp((value - 50) / 50, -1, 1) : 0;
};
const boundedInt = (value, [lo, hi]) => Math.round(clamp(value, lo, hi));
const boundedNum = (value, [lo, hi]) => clamp(value, lo, hi);

export function adaptivePreferences(profile) {
  const core = profileDial(profile, "coreLoad");
  const depth = profileDial(profile, "depth");
  const fatigue = profileDial(profile, "fatigueTolerance");
  const foul = profileDial(profile, "foulCaution");
  const rookie = profileDial(profile, "rookieTrust");
  const garbage = profileDial(profile, "garbageMargin");
  const tempo = profileDial(profile, "tempoLean");
  const defence = profileDial(profile, "defenseAggression");

  const speed = clamp(0.35 * tempo + 0.25 * rookie - 0.2 * foul + 0.2 * defence, -1, 1);
  const magnitude = clamp(0.55 * core - 0.2 * depth + 0.15 * tempo - 0.1 * foul, -1, 1);
  const crossWillingness = clamp(0.55 * defence - 0.2 * foul + 0.15 * depth + 0.1 * tempo, -1, 1);
  const stickiness = clamp(0.35 * foul - 0.25 * tempo + 0.2 * fatigue - 0.3 * rookie - 0.1 * garbage, -1, 1);

  const b = ADAPTIVE_PERSONALITY_BOUNDS;
  const d = ADAPTATION_DISCIPLINE;
  const usageScale = boundedNum(1 + 0.2 * magnitude, b.usageScale);
  return {
    axes: { speed, magnitude, crossWillingness, stickiness },
    usageScale,
    cross: crossThresholds({
      minNominalEdge: CROSS_MATCH.minNominalEdge - 0.03 * crossWillingness,
      minImprovement: CROSS_MATCH.minImprovement - 0.035 * crossWillingness,
      minNetGain: CROSS_MATCH.minNetGain - 0.018 * crossWillingness,
      // Eager coaches accept up to the AC3 cap; reluctant ones keep the
      // displaced man safer. The cap itself is never raised.
      maxDisplacedEdgeAfter: CROSS_MATCH.maxDisplacedEdgeAfter + 0.05 * Math.min(0, crossWillingness),
    }),
    // Mirrors tacticChoice STAY_BONUS (0.12) at a neutral profile.
    tacticStayBonus: boundedNum(0.12 + 0.06 * stickiness, b.tacticStayBonus),
    discipline: {
      usageEvidencePoss: boundedInt(d.usageEvidencePoss - 3 * speed, b.usageEvidencePoss),
      usageRampStep: boundedNum(d.usageRampStep * (1 + 0.33 * speed), b.usageRampStep),
      entrantShare: boundedNum(d.entrantShare + 0.15 * speed, b.entrantShare),
      crossEvidenceDefPoss: boundedInt(d.crossEvidenceDefPoss - 2 * speed - crossWillingness, b.crossEvidenceDefPoss),
      crossCooldownDefPoss: boundedInt(d.crossCooldownDefPoss - 4 * speed - 2 * crossWillingness, b.crossCooldownDefPoss),
      crossThreatPoints: boundedInt(d.crossThreatPoints - 3 * speed - 2 * crossWillingness, b.crossThreatPoints),
      crossProductionFreeDefPoss: boundedInt(d.crossProductionFreeDefPoss - 6 * speed - 4 * crossWillingness, b.crossProductionFreeDefPoss),
      tacticEvidencePoss: boundedInt(d.tacticEvidencePoss - 3 * speed + 2 * stickiness, b.tacticEvidencePoss),
      tacticCooldownPoss: boundedInt(d.tacticCooldownPoss - 4 * speed + 3 * stickiness, b.tacticCooldownPoss),
      crossDeficit: boundedInt(d.crossDeficit - 2 * speed - 2 * crossWillingness, b.crossDeficit),
      tacticDeficit: boundedInt(d.tacticDeficit - 2 * speed, b.tacticDeficit),
    },
    // Scout-surface labels, from the same axes the engine reads.
    style: {
      speed: speed >= 0.15 ? "fast" : speed <= -0.15 ? "patient" : "measured",
      magnitude: usageScale >= 1.04 ? "big" : usageScale <= 0.97 ? "small" : "standard",
      cross: crossWillingness >= 0.15 ? "eager" : crossWillingness <= -0.15 ? "reluctant" : "selective",
      stickiness: stickiness >= 0.15 ? "sticky" : stickiness <= -0.15 ? "restless" : "balanced",
    },
  };
}

/**
 * AC7 PnR coverage choice: which coverage a coach-run defence plays against
 * this opponent's pick-and-roll threat — switch / drop / hedge / blitz, or
 * none (regular man defence, no set coverage). Pure and deterministic, no
 * RNG, no name rules, no invented fields: the read is the opponent's likely
 * handler (handle / off-dribble / pull-up shooting / speed / scoring, a named
 * pnr action counts), his likely screener (roll: paint/speed/strength; pop:
 * catch-and-shoot/mid), the kick-out shooter a blitz or hedge would leave,
 * the handler's passing (a great passer punishes a blitz), and the two
 * defenders who would have to execute it (the screener's man switching onto
 * a guard, showing and recovering, or sinking to the rim; the handler's man
 * ending on the roll man). Each coverage is scored benefit-minus-cost in the
 * same rough units; the best must clear a margin over doing nothing, so a
 * weak PnR threat gets no set coverage and no coverage is free:
 *
 * - switch cancels the screen, paid in mismatches (slow big on the handler,
 *   small handler-defender on the roll man);
 * - drop protects the rim, paid in the pull-up and kick-out it concedes;
 * - hedge delays the handler, paid in the screener's roll/pop window;
 * - blitz forces the ball out, paid at the exact double-team price sim.js
 *   charges (leak to the other shooters) — the choice model prices that
 *   leak through the kick-out/screener/passer reads, it does not waive it.
 *
 * A defender carrying a manual defFocus order (`lockedDefenderIds`) is never
 * moved by a coverage: if either PnR defender is locked, the answer is none
 * and the human's order stands. AC6 personality enters only as a bounded
 * willingness shift for the aggressive coverages (hedge/blitz) from the
 * coach's crossWillingness axis; a neutral profile shifts nothing.
 */
export const PNR_COVERAGE = Object.freeze({
  minUtility: 0.035, // a set coverage must beat regular defence by this margin
  personalityShift: 0.03, // max utility shift from AC6 crossWillingness, hedge/blitz only
});

export function planPnrCoverage(offFive, defFive, { assignments = null, lockedDefenderIds = new Set(), prefs = null } = {}) {
  const offence = (offFive || []).filter(Boolean).slice(0, 5);
  const defence = (defFive || []).filter(Boolean).slice(0, 5);
  const none = { coverage: null, handlerId: null, screenerId: null, utilities: { switch: 0, drop: 0, hedge: 0, blitz: 0 }, reason: "no-threat" };
  if (offence.length < 2 || !defence.length) return none;
  const table = assignments || buildSamePosMatchups(defence, offence, {});
  const defById = new Map(defence.map((p) => [p.id, p]));

  const handlerScore = (p) => 0.3 * num(p, "handle") + 0.25 * num(p, "offDribble", num(p, "handle"))
    + 0.2 * Math.max(num(p, "three"), num(p, "mid")) + 0.15 * num(p, "speed") + 0.1 * num(p, "scoring")
    + (p.orders?.action === "pnr" ? 6 : 0) - (isBig(p) ? 10 : 0);
  const rollScore = (p) => 0.55 * num(p, "paint") + 0.25 * num(p, "speed") + 0.2 * num(p, "strength");
  const popScore = (p) => 0.7 * num(p, "catchShoot", num(p, "three")) + 0.3 * num(p, "mid");
  const screenerScore = (p) => Math.max(rollScore(p), popScore(p)) + (isBig(p) ? 6 : -4);

  const handler = [...offence].sort((a, b) => handlerScore(b) - handlerScore(a))[0];
  const screener = offence.filter((p) => p.id !== handler.id)
    .sort((a, b) => screenerScore(b) - screenerScore(a))[0];
  if (!handler || !screener) return none;
  const handlerDef = defById.get(table[handler.id]) || defence[0];
  const screenerDef = defById.get(table[screener.id]) || defence[0];

  // Threat reads, centred so 0 is a rotation-level threat and 1 is elite.
  const pullUp = (Math.max(num(handler, "three"), num(handler, "mid")) - 70) / 30;
  const drive = ((0.4 * num(handler, "speed") + 0.3 * num(handler, "handle") + 0.3 * num(handler, "paint")) - 70) / 30;
  const handlerScoring = (num(handler, "scoring") - 70) / 30;
  const handlerPass = (num(handler, "pass") - 70) / 30;
  const roll = (rollScore(screener) - 70) / 30;
  const pop = (popScore(screener) - 70) / 30;
  const screenerThreat = Math.max(roll, pop);
  const kickShooter = offence.filter((p) => p.id !== handler.id && p.id !== screener.id)
    .reduce((best, p) => Math.max(best, num(p, "catchShoot", num(p, "three"))), 0);
  const kick = (kickShooter - 72) / 30;
  const pos = (v) => Math.max(0, v);

  // Execution reads for the two defenders who would play the coverage.
  const switchFit = ((perimDefOf(screenerDef) + num(screenerDef, "speed")) / 2 - 68) / 30;
  const rimFit = ((interiorDefOf(screenerDef) + num(screenerDef, "block", 40)) / 2 - 66) / 30;
  const hedgeFit = ((num(screenerDef, "speed") + perimDefOf(screenerDef)) / 2 - 68) / 30;
  const blitzFit = (((num(handlerDef, "steal", 50) + perimDefOf(handlerDef)) / 2
    + (num(screenerDef, "steal", 50) + perimDefOf(screenerDef)) / 2) / 2 - 66) / 30;
  const bigOnGuardCost = pos((78 - num(screenerDef, "speed")) / 30); // even a mobile big gives up a step to a real handler
  const guardOnRollCost = pos((70 - num(handlerDef, "strength")) / 30);

  const willing = clamp(Number(prefs?.axes?.crossWillingness) || 0, -1, 1) * PNR_COVERAGE.personalityShift;
  const utilities = {
    switch: 0.11 * pos(Math.max(pullUp, drive)) + 0.05 * switchFit
      - 0.1 * pos(pullUp) * bigOnGuardCost - 0.08 * pos(roll) * guardOnRollCost - 0.05 * pos(pop) * guardOnRollCost,
    drop: 0.1 * pos(roll) + 0.06 * pos(drive) + 0.05 * rimFit
      - 0.12 * pos(pullUp) - 0.05 * pos(kick) - 0.05 * pos(pop),
    hedge: 0.11 * pos(pullUp) + 0.08 * pos(drive) + 0.05 * hedgeFit + willing
      - 0.09 * pos(screenerThreat) - 0.04 * pos(kick),
    blitz: 0.15 * pos(handlerScoring) + 0.07 * pos(pullUp) + 0.04 * blitzFit + willing
      - 0.11 * pos(kick) - 0.09 * pos(screenerThreat) - 0.08 * pos(handlerPass),
  };
  const base = {
    handlerId: handler.id, screenerId: screener.id, utilities,
    reads: { pullUp, drive, handlerScoring, handlerPass, roll, pop, kick },
  };
  if (lockedDefenderIds.has(handlerDef.id) || lockedDefenderIds.has(screenerDef.id)) {
    return { ...base, coverage: null, reason: "locked-defender" };
  }
  const best = Object.entries(utilities).sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] <= PNR_COVERAGE.minUtility) return { ...base, coverage: null, reason: "no-threat" };
  return { ...base, coverage: best[0], reason: "threat" };
}

/**
 * AC8 targeted rotation: a coach-run rotation answers a real matchup need
 * with one bounded substitution instead of only following fatigue/minutes.
 * Pure and deterministic, no RNG, no name rules, no invented fields — the
 * effect flows only through who is on the floor (the existing usage,
 * defender-pick, openness and make paths price the new five; there is no
 * hit-rate or openness bonus for having made the swap).
 *
 * Two needs, both read off the AC1 channels against the opposing five:
 *
 * - Defence: an opposing threat (real scoring gate) is winning his nominal
 *   matchup clearly, and a bench defender cuts that edge by a clear margin.
 *   The man who sits is the nominal defender being beaten; the whole five is
 *   then re-priced both ways — the threat-weighted defensive gain over all
 *   five opposing matchups, minus what the swap costs our own offence
 *   (a stopper who cannot score is paid for, not free). A swap whose net
 *   does not clear the bound never happens, however good the stopper looks
 *   on the one matchup.
 * - Shooting: only against a real drop signal (`oppCoverage === "drop"` —
 *   the opponent's standing zone/drop system or his chosen AC7 coverage;
 *   no signal, no shooter swap). A bench shooter whose spacing skill is
 *   clearly above the weakest spacer on the floor checks in for him; the
 *   offensive gain is re-priced over all five matchups and the defensive
 *   cost of the new five is charged against it the same way.
 *
 * The existing rotation brain keeps ownership of everything else: this
 * planner only proposes, and it refuses men the rotation rules protect —
 * a protected outgoing man (Reborn hero, tactical-status core, manual
 * orders/locks, the named focus — the caller passes those ids), a core
 * minute load (targetMinutes >= 34, which is where Personality 2.0
 * coreLoad/depth shaping already speaks), an incoming man who is hurt,
 * fouled out, sat for foul trouble, already past his minute budget, deep
 * bench outside the rotation (target under 6), carrying 5 fouls, or too
 * tired to be the answer, and any swap that would distort the lineup
 * shape (incoming position more than one step from the slot he takes).
 * Pacing (evidence, cooldown, per-game cap) is the sim's, AC5-style.
 */
export const TARGETED_ROTATION = Object.freeze({
  minThreatGate: 0.3, // same real-threat gate as the AC3 cross-match
  minNominalEdge: 0.12, // the threat is clearly winning the nominal matchup
  minThreatImprovement: 0.18, // the bench defender must cut his edge by this much
  minDefensiveGain: 0.1, // threat-weighted gain over all five opposing matchups
  minNetGain: 0.08, // after charging the offensive cost of the swap
  minSpacingGain: 14, // shooter swap: spacing-skill points over the man he replaces
  minOffensiveGain: 0.06, // threat-weighted gain over our five matchups
  offenceCostWeight: 0.7, // a point of edge lost at one end vs gained at the other
  maxIncomingFatigue: 60, // the answer cannot himself be gassed
  maxIncomingFouls: 4, // a 5-foul specialist is one whistle from gone
  coreTargetMinutes: 34, // at/above this minute load a man is never yanked for a matchup
  maxIncomingTargetMinutes: 31, // nor is a core man the targeted answer: his return is the minute brain's job, not a specialist swap
  minRotationTarget: 6, // below this target he is outside the rotation, not a specialist
  budgetSlackMinutes: 4, // incoming man may run this far past his minute target
  personalityShift: 0.02, // max net-gain threshold shift from AC6 crossWillingness
  maxSwapsPerGame: 3, // per side; the rotation brain still owns the rest
  checkEveryPoss: 4, // deterministic evaluation cadence (total possessions)
  cooldownPoss: 36, // total possessions between targeted swaps (discipline on)
  holdPoss: 36, // total possessions the swapped-out man is not auto-restored
});

const POS_INDEX = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
const spacingSkillOf = (p) => 0.55 * num(p, "catchShoot", num(p, "three"))
  + 0.25 * num(p, "three") + 0.2 * clamp(num(p, "threeTend", 30) * 1.15, 0, 99);

/** Threat-weighted total edge of an attacking five against a defending five (nominal table). */
function totalMatchupEdge(offFive, defFive, cache = null) {
  const table = buildSamePosMatchups(defFive, offFive, {});
  const byId = new Map(defFive.map((p) => [p.id, p]));
  let total = 0;
  for (const attacker of offFive) {
    const defender = byId.get(table[attacker.id]) || defFive[0];
    // One planner call re-prices several candidate fives that share four of
    // five men; the pair cache keeps that to the pairs that actually change.
    const key = cache ? `${attacker.id}:${posOf(attacker)}>${defender.id}:${posOf(defender)}` : null;
    if (cache && !cache.has(key)) cache.set(key, analyzeMatchup(attacker, defender).edge);
    total += threatWeight(attacker) * (cache ? cache.get(key) : analyzeMatchup(attacker, defender).edge);
  }
  return { total, table };
}

export function planTargetedRotation(onCourt, bench, oppFive, { protectedIds = new Set(), oppCoverage = null, prefs = null } = {}) {
  const five = (onCourt || []).filter(Boolean).slice(0, 5);
  const opp = (oppFive || []).filter(Boolean).slice(0, 5);
  const pool = (bench || []).filter(Boolean);
  if (five.length < 3 || opp.length < 3 || !pool.length) return null;
  const bounds = TARGETED_ROTATION;
  // AC6: a coach eager to cross-match is a little readier to spend a
  // substitution on a matchup; a reluctant one needs a clearer net. Bounded,
  // and a neutral profile shifts nothing.
  const willing = clamp(Number(prefs?.axes?.crossWillingness) || 0, -1, 1) * bounds.personalityShift;
  const minNet = bounds.minNetGain - willing;

  const canSit = (p) => !protectedIds.has(p.id)
    && !p.rebornClone && !p.statusTilt && !p.ordersManual
    && !(Number.isFinite(p.targetMinutes) && p.targetMinutes >= bounds.coreTargetMinutes);
  const canEnter = (p, slotPos) => !p.rebornClone && !p.statusTilt
    && !(p.injuredGames > 0) && !p._foulSat
    && (p.stats?.pf || 0) <= bounds.maxIncomingFouls
    && (p.fatigue || 0) <= bounds.maxIncomingFatigue
    && !(Number.isFinite(p.targetMinutes) && p.targetMinutes < bounds.minRotationTarget)
    && !(Number.isFinite(p.targetMinutes) && p.targetMinutes > bounds.maxIncomingTargetMinutes)
    && (p.stats?.min || 0) < (Number.isFinite(p.targetMinutes) ? p.targetMinutes : 22) + bounds.budgetSlackMinutes
    && Math.abs((POS_INDEX[posOf(p)] ?? 2) - (POS_INDEX[slotPos] ?? 2)) <= 1;
  // The incoming man inherits the outgoing man's slot (substitute() sets
  // playPos), so price the five he would actually join, without mutating him.
  const swappedFive = (out, incoming) => five.map((p) => (p.id === out.id ? { ...incoming, playPos: out.playPos || out.pos } : p));

  const cache = new Map();
  const defBefore = totalMatchupEdge(opp, five, cache);
  // Our offence is priced as ability-weighted value, not raw edge: a scorer
  // in a bad matchup still produces, so losing him costs more than the
  // edge difference alone says (edge x gate would call it a gain).
  const offValue = (candidateFive) => {
    const { table } = totalMatchupEdge(candidateFive, opp, cache);
    const byId = new Map(opp.map((p) => [p.id, p]));
    let total = 0;
    for (const attacker of candidateFive) {
      const defender = byId.get(table[attacker.id]) || opp[0];
      const key = `${attacker.id}:${posOf(attacker)}>${defender.id}:${posOf(defender)}`;
      if (!cache.has(key)) cache.set(key, analyzeMatchup(attacker, defender).edge);
      total += threatWeight(attacker) * (0.3 + cache.get(key));
    }
    return total;
  };
  let offBefore = null;
  const offTotalBefore = () => (offBefore ??= offValue(five));
  let best = null;
  const consider = (candidate) => { if (!best || candidate.net > best.net) best = candidate; };

  // Defence: answer the threat who is beating his nominal defender.
  const defById = new Map(five.map((p) => [p.id, p]));
  for (const threat of opp) {
    if (usageAbilityGate(threat) < bounds.minThreatGate) continue;
    const nominal = defById.get(defBefore.table[threat.id]);
    if (!nominal || !canSit(nominal)) continue;
    const beforeRow = analyzeMatchup(threat, nominal);
    if (beforeRow.edge < bounds.minNominalEdge) continue;
    for (const incoming of pool) {
      if (!canEnter(incoming, nominal.playPos || nominal.pos)) continue;
      const afterFive = swappedFive(nominal, incoming);
      const defAfter = totalMatchupEdge(opp, afterFive, cache);
      const assignedId = defAfter.table[threat.id];
      const assigned = afterFive.find((p) => p.id === assignedId) || afterFive[0];
      const afterRow = analyzeMatchup(threat, assigned);
      const improvement = beforeRow.edge - afterRow.edge;
      if (improvement < bounds.minThreatImprovement) continue;
      const defensiveGain = defBefore.total - defAfter.total;
      if (defensiveGain < bounds.minDefensiveGain) continue;
      const offensiveCost = offTotalBefore() - offValue(afterFive);
      const net = defensiveGain - bounds.offenceCostWeight * Math.max(0, offensiveCost);
      if (net < minNet) continue;
      let channel = "perimeter";
      let channelCut = -Infinity;
      for (const key of CHANNEL_KEYS) {
        const cut = (beforeRow.channels[key] - afterRow.channels[key]) * beforeRow.weights[key];
        if (cut > channelCut) { channelCut = cut; channel = key; }
      }
      consider({
        kind: "defense", inId: incoming.id, outId: nominal.id, threatId: threat.id,
        channel, edgeBefore: beforeRow.edge, edgeAfter: afterRow.edge,
        improvement, defensiveGain, offensiveCost, net, minNet,
      });
    }
  }

  // Shooting: only against a real drop signal. The weakest spacer who may
  // sit makes way for a clearly better one; the defensive cost is charged.
  if (oppCoverage === "drop") {
    // Weakest spacers first, but a shooter who cannot take that slot
    // positionally may still replace the next-weakest spacer.
    for (const outgoing of five.filter(canSit).sort((a, b) => spacingSkillOf(a) - spacingSkillOf(b))) {
      for (const incoming of pool) {
        if (!canEnter(incoming, outgoing.playPos || outgoing.pos)) continue;
        const spacingGain = spacingSkillOf(incoming) - spacingSkillOf(outgoing);
        if (spacingGain < bounds.minSpacingGain) continue;
        if (num(incoming, "three") < 70 && num(incoming, "catchShoot", num(incoming, "three")) < 74) continue;
        const afterFive = swappedFive(outgoing, incoming);
        const offensiveGain = offValue(afterFive) - offTotalBefore();
        if (offensiveGain < bounds.minOffensiveGain) continue;
        const defensiveCost = totalMatchupEdge(opp, afterFive, cache).total - defBefore.total;
        const net = offensiveGain - bounds.offenceCostWeight * Math.max(0, defensiveCost);
        if (net < minNet) continue;
        consider({
          kind: "shooting", inId: incoming.id, outId: outgoing.id, threatId: null,
          channel: "spacing", spacingGain, offensiveGain, defensiveCost, net, minNet,
        });
      }
    }
  }
  return best;
}
