/**
 * GM6-S1 (B272): what a private workout tells the front office. Pure functions, no save, no DOM.
 *
 * A workout is ONE real GameSim 3v3 (js/modes/halfCourt3v3.js): the prospect plays it, and the box line it produces is his real
 * line. Beside the line the front office gets a read of four ability AREAS taken from his real card; each read is a band that
 * contains the truth but is not centred on it (seeded, like the draft board's bands), so a workout narrows what you know about
 * WHAT he is good at and never changes him. It does not touch the current/potential bands: those are the scouts' job.
 */
import { clamp } from "../core/seededRandom.js";
import { seededFraction } from "./draftScouting.js";

export const WORKOUT_COST = 2;
export const AREA_BAND_WIDTH = 6;
/** Both sides of the 3v3 are the user's own players (partners + hosts), so the roster has to be this deep. */
export const WORKOUT_ROSTER_MIN = 6;

/** The card attributes that make up each area (all real fields of a player card). */
export const WORKOUT_AREAS = Object.freeze({
  shooting: ["three", "mid"],
  playmaking: ["pass", "iq"],
  defense: ["defense", "steal", "block"],
  athleticism: ["speed", "strength", "stamina"],
});

export function areaTruth(card, area) {
  const keys = WORKOUT_AREAS[area];
  if (!keys) throw new RangeError(`unknown workout area ${area}`);
  return keys.reduce((sum, key) => sum + (Number(card?.[key]) || 0), 0) / keys.length;
}

/** The four area reads for a prospect: {area: {min, max}}, each containing the truth, rounded outward. */
export function workoutRead(prospect, { seed }) {
  const read = {};
  for (const area of Object.keys(WORKOUT_AREAS)) {
    const truth = areaTruth(prospect.player, area);
    const f = seededFraction(seed, prospect.prospectId, `workout:${area}`, 0);
    read[area] = {
      min: clamp(Math.floor(truth - f * AREA_BAND_WIDTH), 1, 99),
      max: clamp(Math.ceil(truth + (1 - f) * AREA_BAND_WIDTH), 1, 99),
    };
  }
  return read;
}

const LINE_KEYS = ["pts", "fgm1", "fga1", "fgm2", "fga2", "reb", "ast", "stl", "blk", "tov", "pf"];

/** The stored part of a workout: the prospect's own box line, numbers only (what goes into the save). */
export function workoutLine(boxLine) {
  const line = {};
  for (const key of LINE_KEYS) line[key] = Math.max(0, Math.trunc(Number(boxLine?.[key]) || 0));
  return line;
}
