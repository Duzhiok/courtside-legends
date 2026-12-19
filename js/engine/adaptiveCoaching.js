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
export function planCrossMatch(offFive, defFive, { lockedAssignments = {}, lockedDefenderIds = new Set() } = {}) {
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
  for (let round = 0; round < CROSS_MATCH.maxCrossMatches; round += 1) {
    let best = null;
    for (const threat of offence) {
      if (locked[threat.id] || crossedAttackers.has(threat.id)) continue;
      if (usageAbilityGate(threat) < CROSS_MATCH.minThreatGate) continue;
      const nominalId = assignments[threat.id];
      const nominal = defById.get(nominalId);
      if (!nominal || lockedDefenderIds.has(nominalId)) continue;
      const edgeBefore = edge(threat, nominalId);
      if (edgeBefore < CROSS_MATCH.minNominalEdge) continue;
      for (const displaced of offence) {
        if (displaced.id === threat.id || locked[displaced.id]) continue;
        const candidateId = assignments[displaced.id];
        const candidate = defById.get(candidateId);
        if (!candidate || lockedDefenderIds.has(candidateId)) continue;
        if (posOf(candidate) === posOf(threat)) continue; // same-position is the table's job, not a cross-match
        const edgeAfter = edge(threat, candidateId);
        const improvement = edgeBefore - edgeAfter;
        if (improvement < CROSS_MATCH.minImprovement) continue;
        const displacedBefore = edge(displaced, candidateId);
        const displacedAfter = edge(displaced, nominalId);
        const displacedRise = displacedAfter - displacedBefore;
        if (displacedAfter > CROSS_MATCH.maxDisplacedEdgeAfter) continue;
        const gain = threatWeight(threat) * improvement;
        const cost = threatWeight(displaced) * displacedRise;
        const net = gain - cost;
        if (net < CROSS_MATCH.minNetGain) continue;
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
export function crossChangeAllowed({ defPoss = 0, cooldownUntil = 0, deficit = 0, newThreatPoints = [] } = {}) {
  const d = ADAPTATION_DISCIPLINE;
  if (defPoss < d.crossEvidenceDefPoss) return false;
  if (defPoss < cooldownUntil) return false;
  if (defPoss >= d.crossProductionFreeDefPoss || deficit >= 10) return true;
  return newThreatPoints.every((pts) => (pts || 0) >= d.crossThreatPoints);
}

/**
 * May a light tactic check switch the standing system now? Full dead-ball
 * plans never call this. A light switch needs the evidence threshold
 * (unless the deficit is already a rout, which is its own evidence) and
 * the cooldown since the last plan-driven switch.
 */
export function tacticSwitchAllowed({ poss = 0, cooldownUntil = 0, deficit = 0 } = {}) {
  const d = ADAPTATION_DISCIPLINE;
  if (poss < cooldownUntil) return false;
  if (poss >= d.tacticEvidencePoss) return true;
  return deficit >= 12;
}
