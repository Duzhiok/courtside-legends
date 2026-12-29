/**
 * GM1-S1 (B273): a player's career character -- what he wants from a team, as ten 0-100 dimensions.
 *
 * Pure and derived, nothing is stored: every dimension is read off fields the card already has (personality{ego,team,fiery,calm},
 * intangibles, age, per-game numbers) plus a small jitter seeded by the player's id, so two players with the same card still
 * differ, the same player always reads the same, and a season later he only drifts as his age and numbers do. No dimension
 * keys off a name: a name is never read. Because it is inferred from game data (never from anything about a real person), it is
 * ALWAYS presented as a game inference, never as a fact about who that player is.
 *
 * It decides nothing by itself yet: it is the shared vocabulary for GM2 (conversations and promises) and GM4 (recruitment).
 */
import { clamp } from "../core/seededRandom.js";
import { resolvedAge } from "../data/playerAge.js";
import { overall as cardOverall } from "../data/players.js";
import { hash32 } from "./draftRandom.js";

export const NEED_IDS = Object.freeze([
  "championship", "loyalty", "financial", "roleAmbition", "teamOrientation",
  "professionalism", "autonomy", "development", "mentorship", "stability",
]);

export const NEED_LABELS = Object.freeze({
  championship: ["追逐冠军", "Title chaser"],
  loyalty: ["忠诚", "Loyal"],
  financial: ["金钱导向", "Money-minded"],
  roleAmbition: ["渴望球权", "Wants the ball"],
  teamOrientation: ["团队型", "Team-first"],
  professionalism: ["职业型", "Professional"],
  autonomy: ["重视自主", "Values freedom"],
  development: ["渴望成长", "Wants to grow"],
  mentorship: ["导师型", "Mentor"],
  stability: ["重视稳定", "Wants stability"],
});

/**
 * League-wide [mean, sd] of each dimension over the real card pool (1990+, 15+ mpg; scripts/measure/gm1-player-needs.mjs).
 * A player's FOCUS is where he stands out from the league, not his largest raw number: ranked by raw value, "team-first" (whose
 * baseline is high for everybody) was 76% of all focuses and "wants stability" never appeared.
 */
const REFERENCE = Object.freeze({
  championship: [54, 11], loyalty: [40, 13], financial: [44, 12], roleAmbition: [42, 11.5], teamOrientation: [65, 9],
  professionalism: [56, 10.5], autonomy: [42, 10], development: [47, 19], mentorship: [27, 21], stability: [35, 12],
});

const MIN = 10;
const MAX = 95;

/** A stable value in [-1, 1) for (player, dimension): murmur-finalised FNV so neighbouring keys do not correlate. */
function jitter(playerKey, dimension) {
  let h = hash32(`${playerKey}|need|${dimension}`);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

const num = (value, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : fallback);

/**
 * B401 follow-up: a generated prospect has no `personality`/`intangibles` (GameSim, chemistry and skills read those, so giving him some would change games),
 * and with the defaults every one of them reads alike. `needsBias` is the character the GM layer reads and nothing else does: a seeded offset per dimension,
 * stamped once at generation. Only playerNeeds reads it, so no game, chemistry or skill moves. "development" is left alone: it is a fact about his age.
 * UNCALIBRATED spread; measured in scripts/measure/gm6-interview.mjs.
 */
export const NEEDS_BIAS_SPREAD = 14;
export function needsBiasFor(key) {
  const bias = {};
  for (const id of NEED_IDS) if (id !== "development") bias[id] = Math.round(jitter(key, `bias:${id}`) * NEEDS_BIAS_SPREAD) || 0; // `|| 0`: a rounded small negative is -0, which a save round-trip turns into 0
  return bias;
}

/** The ten dimensions for a card, plus the two that stand out most against the league ("focus"). */
export function playerNeeds(card, { overall = null, age: ageOverride = null } = {}) {
  const key = card?.bref || card?.id || "unknown";
  // The game's one age source (a roster row carries none; the card says 26 until it is resolved).
  const age = num(ageOverride ?? (card ? resolvedAge(card) : null), 26);
  const ovr = num(overall ?? card?.overall, 70);
  const p = card?.personality || {};
  const ego = num(p.ego, 50);
  const team = num(p.team, 50);
  const fiery = num(p.fiery, 50);
  const calm = num(p.calm, 50);
  const t = card?.intangibles || {};
  const leadership = num(t.leadership, 50);
  const composure = num(t.composure, 50);
  const shotCreation = num(t.shotCreation, 50);
  const winning = num(t.winningImpact, 50);
  const ppg = num(card?.raw?.ppg, 12);
  const apg = num(card?.raw?.apg, 3);

  const raw = {
    championship: 40 + (ovr - 70) * 0.6 + (age >= 29 ? 10 : 0) + (winning - 50) * 0.3,
    loyalty: 35 + (age - 26) * 1.5 + (calm - 50) * 0.3 + (team - 50) * 0.2,
    financial: 50 + (ego - 50) * 0.3 - (team - 50) * 0.2,
    roleAmbition: ego * 0.7 + (ppg - 12) * 0.8 + 10,
    teamOrientation: team * 0.8 + apg * 1.5 + 5,
    professionalism: 45 + (calm - 50) * 0.4 + (composure - 50) * 0.3 + (leadership - 50) * 0.2,
    autonomy: 40 + (ego - 50) * 0.3 + (fiery - 50) * 0.2 + (shotCreation - 50) * 0.3,
    development: 78 - (age - 19) * 5,
    mentorship: age >= 28 ? 30 + (age - 28) * 3 + (leadership - 50) * 0.5 + (team - 50) * 0.3 : 12 + (leadership - 50) * 0.2,
    stability: 30 + (age - 24) * 1.8 + (calm - 50) * 0.3,
  };
  const spread = { championship: 12, loyalty: 18, financial: 20, roleAmbition: 8, teamOrientation: 8, professionalism: 14, autonomy: 14, development: 8, mentorship: 10, stability: 16 };
  const bias = card?.needsBias && typeof card.needsBias === "object" ? card.needsBias : {};
  const dims = {};
  for (const id of NEED_IDS) dims[id] = clamp(Math.round(raw[id] + jitter(key, id) * spread[id] + clamp(num(bias[id], 0), -NEEDS_BIAS_SPREAD, NEEDS_BIAS_SPREAD)), MIN, MAX);
  // Ties break by the fixed NEED_IDS order, so the focus never flickers.
  const z = (id) => (dims[id] - REFERENCE[id][0]) / REFERENCE[id][1];
  const focus = [...NEED_IDS].sort((a, b) => z(b) - z(a) || NEED_IDS.indexOf(a) - NEED_IDS.indexOf(b)).slice(0, 2);
  return { dims, focus, basis: "game-inference" };
}

/** Does his own character stand out for this need (one of the two dimensions of playerNeeds that rank highest against the league)? */
export const standsOutFor = (card, need) => playerNeeds(card, { overall: cardOverall(card) }).focus.includes(need);
