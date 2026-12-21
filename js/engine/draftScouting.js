/**
 * GM5-S1 (B271): what a front office KNOWS about a draft prospect, as opposed to what he IS.
 *
 * The truth never changes here: a prospect's current ability is overall(player) (the same number the CPU draft and the roster
 * screen use) and his potential is the number that already drives his growth (a generated prospect's ceilings were stamped from
 * prospect.potential; a historical prospect grows along his real later cards, so his truth is the best of those cards).
 *
 * Every report is a band that CONTAINS the truth but is not centred on it: [truth - f*W, truth + (1-f)*W], with the split f seeded
 * per (draft seed, prospect, metric, level) and uniform on [0,1]. Each level draws its own f, and the GM sees the intersection of
 * every report he holds, so knowledge only ever narrows, never contradicts itself, and two levels cannot be solved for the truth
 * (a fixed f across levels would let lo0/lo1 give f and therefore the truth away).
 *
 * Level 0 is the public board everybody has; the CPU drafts on its midpoint, so the consensus can be wrong and deep scouting can
 * find a steal. Pure module: no save access, no Math.random.
 */
import { overall } from "../data/players.js";
import { clamp } from "../core/seededRandom.js";
import { hash32 } from "./draftRandom.js";
import { historicalLadder } from "./develop.js";

/** Stamped on a career draft that uses this rule; a draft without it (old saves, non-career drafts) keeps the legacy board. */
export const SCOUTING_RULE = "gm5-s1";
export const MAX_SCOUT_LEVEL = 3;
/** Band widths per level (index = level). Level 3 is a near-certain read, not an exact number. */
export const BAND_WIDTH = Object.freeze({
  potential: Object.freeze([20, 12, 6, 2]),
  current: Object.freeze([12, 8, 4, 2]),
});
/** Points to go from level n-1 to n (index = target level). */
export const LEVEL_COST = Object.freeze([0, 1, 2, 3]);
/**
 * Points every front office starts the season with, plus one every WEEKS_PER_POINT weeks of games its team plays: 12 over 82
 * games. Measured (scripts/measure/gm5-draft-scouting.mjs): 12 points spent around your slot close ~85% of the gap between the
 * public board and perfect knowledge; 24 closed ~97%, which left nothing for workouts (GM6) to find.
 */
export const BASE_SCOUT_POINTS = 2;
export const WEEKS_PER_POINT = 2;

const RATING_FLOOR = 25;
const RATING_CEILING = 99;
const METRICS = Object.freeze(["current", "potential"]);

/** A level as stored, whatever a damaged save holds (a string, -3, 99): an integer in 0..MAX_SCOUT_LEVEL. */
export const clampLevel = (level) => clamp(Math.trunc(Number(level) || 0), 0, MAX_SCOUT_LEVEL);

/** The real numbers. `ladder(bref)` returns a historical player's real cards (injectable for tests). */
export function prospectTruth(prospect, { ladder = historicalLadder } = {}) {
  const current = overall(prospect.player);
  let potential = Number(prospect.potential);
  if (prospect.source === "historical-debut") {
    const cards = ladder(prospect.bref) || [];
    if (cards.length) potential = Math.max(...cards.map((card) => overall(card)));
  }
  if (!Number.isFinite(potential)) potential = current;
  return { current, potential: clamp(Math.max(current, Math.round(potential)), RATING_FLOOR, RATING_CEILING) };
}

function split(seed, prospectId, metric, level) {
  // hash32 is FNV-1a: keys that differ only in their LAST character ("...|0" vs "...|1") land a hair apart, which would give
  // every level nearly the same split and let two reports be solved for the truth. A murmur3 finaliser spreads them out.
  let h = hash32(`${seed}|${prospectId}|scout|${metric}|${level}`);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** One seeded fraction in [0,1): where the truth sits inside a report (shared with the workout reads). */
export { split as seededFraction };

function reportBand(truth, width, f) {
  return { min: truth - f * width, max: truth + (1 - f) * width };
}

/**
 * The band a front office holds after scouting to `level`: the intersection of reports 0..level, rounded outward so the
 * displayed integers still contain the truth.
 */
export function scoutBand(truth, { seed, prospectId, metric, level = 0 }) {
  if (!METRICS.includes(metric)) throw new RangeError(`unknown scouting metric ${metric}`);
  const widths = BAND_WIDTH[metric];
  let min = -Infinity;
  let max = Infinity;
  for (let at = 0; at <= clampLevel(level); at++) {
    const band = reportBand(truth, widths[at], split(seed, prospectId, metric, at));
    min = Math.max(min, band.min);
    max = Math.min(max, band.max);
  }
  return {
    min: clamp(Math.floor(min), RATING_FLOOR, RATING_CEILING),
    max: clamp(Math.ceil(max), RATING_FLOOR, RATING_CEILING),
  };
}

/** What the front office sees for one prospect at a scouting level. */
export function scoutReport(prospect, { seed, level = 0, ladder } = {}) {
  const truth = prospectTruth(prospect, { ladder });
  const at = clampLevel(level);
  const band = (metric) => scoutBand(truth[metric], { seed, prospectId: prospect.prospectId, metric, level: at });
  return { level: at, current: band("current"), potential: band("potential") };
}

/** The public board's read: the midpoint of the level-0 band everybody sees. What the CPU drafts on; not the truth (f is rarely 0.5). */
export function consensusView(prospect, { seed, ladder } = {}) {
  const board = scoutReport(prospect, { seed, level: 0, ladder });
  const mid = (metric) => (board[metric].min + board[metric].max) / 2;
  return { current: mid("current"), potential: mid("potential") };
}

/** Total points spent to hold these levels ({prospectId: level}). Derived, so it cannot drift from the levels. */
export function pointsSpent(levels = {}) {
  let spent = 0;
  for (const level of Object.values(levels || {})) {
    for (let at = 1; at <= clampLevel(level); at++) spent += LEVEL_COST[at];
  }
  return spent;
}

/** Points earned so far this season: the base plus one every WEEKS_PER_POINT weeks of games the team has played. */
export function pointsEarned(gamesPlayed, gamesPerWeek) {
  const games = Math.max(0, Math.trunc(Number(gamesPlayed) || 0));
  return BASE_SCOUT_POINTS + Math.floor(games / (Math.max(1, gamesPerWeek) * WEEKS_PER_POINT));
}

/** Cost of the next level for a prospect at `level`, or null when he is fully scouted. */
export function nextLevelCost(level) {
  const at = clampLevel(level);
  return at >= MAX_SCOUT_LEVEL ? null : LEVEL_COST[at + 1];
}
