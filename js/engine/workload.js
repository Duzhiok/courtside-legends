/**
 * Cross-game workload (phase C of Coach Personality 2.0, docs/implementation/coach-personality-design.md "Phase C audit").
 *
 * Until now every game started at fatigue 0 and an injury healed in a game or two, so a star's extra minutes cost nothing (measured: a star on +4 minutes wins
 * about 4 points of win rate more, and the extra injury risk is worth 0.002 of a point). This is the part that carries from one game DAY to the next:
 *
 *   load     recent minutes, each decaying by `decay` per game day. The decay runs on the schedule's own day index, never on a clock, so waiting costs nothing and a reload agrees.
 *   fatigue  the legs a man brings to the tip: nothing for a normal rhythm, more for a back-to-back after heavy minutes; softer legs and older bodies feel it more.
 *   hazard   a multiplier on the injury chance the engine already has (`inGameInjuryChance`); 1 for a normal load, up to `hazardMax` for a man run into the ground.
 *   absence  how many games a new injury costs: mostly a few, sometimes weeks, never longer than a share of the season.
 *
 * Pure: no sim import, no Math.random, no Date. `rng` is the caller's seeded stream. The state is one small `{ load, day }` on the card the schedule already keeps.
 */

import { clamp } from "../core/seededRandom.js";

export const WORKLOAD = Object.freeze({
  decay: 0.7,            // a minute played a day ago counts 0.7, two days ago 0.49
  baseline: 40,          // load a normal starter rhythm (~34 min every other day) sits under: 34 * 0.49 / (1 - 0.49) = 33
  fatiguePerLoad: 0.4,   // start fatigue per point of load above the baseline
  maxStartFatigue: 30,
  hazardPerLoad: 0.012,  // hazard grows 1.2% per point of load above the baseline
  hazardMax: 1.8,
  oldAge: 31,            // from this age the same load weighs more
});


/** The load at game day `day`: what was left of the minutes played before. Never negative, never grows with time. */
export function loadAt(workload, day) {
  if (!workload || !(workload.load > 0)) return 0;
  const gap = Math.max(0, day - (workload.day ?? day));
  return workload.load * WORKLOAD.decay ** gap;
}

/** The workload after a man plays `minutes` on game day `day`. Idempotence is the caller's job (settle one game once). */
export function settleLoad(workload, day, minutes) {
  return { load: Math.round((loadAt(workload, day) + Math.max(0, Number(minutes) || 0)) * 100) / 100, day };
}

/** How much one stamina rating (`fatigueResist`, 28-99, 60 = typical) scales what a load costs: soft legs 1.3, iron lungs 0.7. */
const lungFactor = (resist) => clamp(1 + (60 - (Number(resist) || 60)) / 100, 0.7, 1.3);

/** Fatigue a man starts the game with on day `day`. 0 for a normal rhythm (load under the baseline). */
export function startFatigue(workload, day, { resist = 60, age = 27 } = {}) {
  const over = loadAt(workload, day) - WORKLOAD.baseline;
  if (!(over > 0)) return 0;
  const old = age >= WORKLOAD.oldAge ? 1 + Math.min(0.4, (age - WORKLOAD.oldAge + 1) * 0.08) : 1;
  return Math.round(clamp(over * WORKLOAD.fatiguePerLoad * lungFactor(resist) * old, 0, WORKLOAD.maxStartFatigue) * 10) / 10;
}

/** Multiplier on the engine's own in-game injury chance. 1 at or below the baseline: rest never makes a body glass, only a load makes it break. */
export function injuryHazard(workload, day, { resist = 60 } = {}) {
  const over = loadAt(workload, day) - WORKLOAD.baseline;
  if (!(over > 0)) return 1;
  return Math.round(clamp(1 + over * WORKLOAD.hazardPerLoad * lungFactor(resist), 1, WORKLOAD.hazardMax) * 1000) / 1000;
}

/** Severity bands of a new injury: [share of injuries, fewest games, most games]. Most are short; a few are weeks. */
export const ABSENCE_BANDS = Object.freeze([
  [0.55, 1, 2],
  [0.28, 3, 7],
  [0.12, 8, 20],
  [0.05, 21, 45],
]);

/**
 * Games a new injury costs. `rng` is a seeded 0-1 stream (so the same injury is the same length after a reload). A fragile body (`risk` >= 70) is drawn one band up
 * half the time, an iron body (`ironBody`) halves the length; a length is capped at `capShare` of the season so a short season is not one long injury.
 */
export function absenceGames(rng, { risk = 40, ironBody = false, seasonGames = 82, capShare = 0.35 } = {}) {
  const u = rng();
  let band = 0;
  for (let acc = 0; band < ABSENCE_BANDS.length - 1; band += 1) {
    acc += ABSENCE_BANDS[band][0];
    if (u < acc) break;
  }
  if (risk >= 70 && rng() < 0.5) band = Math.min(ABSENCE_BANDS.length - 1, band + 1);
  const [, lo, hi] = ABSENCE_BANDS[band];
  let games = lo + Math.floor(rng() * (hi - lo + 1));
  if (ironBody) games = Math.max(1, Math.round(games / 2));
  return clamp(games, 1, Math.max(1, Math.round(seasonGames * capShare)));
}
