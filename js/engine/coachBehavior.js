/**
 * Coach Personality 2.0: what a profile (js/data/coachStyle.js) does to the engine's automatic coaching. Pure, no sim import.
 *
 * Neutral is exact: a null profile, or any dimension at 50, returns the engine's old constant, so a coach without a profile plays the game
 * `main` played before profiles existed. Every function reads ONE dial and returns ONE number, so a rule in sim.js stays a one-line
 * change. Manual choices are never touched here: these are only read where the engine already decides FOR a side (auto-rotation, the CPU's
 * substitutions, garbage time), never where a human has taken the wheel.
 */
import { NEUTRAL } from "../data/coachStyle.js";

/** A dial as -1..+1 (0 = neutral). */
export const dial = (profile, dimension) => ((profile?.[dimension] ?? NEUTRAL[dimension]) - 50) / 50;

/** Minutes at full dial (+-1): the first star, the second, and each of starters 3-5 (who give them back, or take them, as depth moves). */
export const MINUTE_SWING = Object.freeze({ core1: 4, core2: 2.5, starter: 2.5, rookie: 3 });
const ROOKIE_AGE = 22;

const num = (v) => Number.isFinite(v);

/**
 * How readily the managed defence goes after the other side's best man. All three numbers are exactly the engine's old ones at a neutral dial.
 * `bumpRate`: the chance an advised "deny the post" is actually played (it was a flat 0.4 for every coach); `double`: the opponent's points / heat at which the
 * managed side starts doubling him (22 points or heat 2 before).
 */
export function bumpRate(profile) {
  return Math.max(0.05, Math.min(0.75, 0.4 + 0.35 * dial(profile, "defenseAggression")));
}
export function doubleThresholds(profile) {
  const d = dial(profile, "defenseAggression");
  return { pts: 22 - Math.round(6 * d), hot: d >= 0.5 ? 1 : d <= -0.5 ? 3 : 2 };
}

/** Lead (points) at which the managed side slows the game down. 8 for a neutral or slow coach (the old rule); a fast coach waits for up to 14. */
export function leadSlowMargin(profile) {
  return Math.round(8 + 6 * Math.max(0, dial(profile, "tempoLean")));
}

/** Smallest deficit at which the managed side pushes the pace in the endgame chase: 1 (the old rule) for a neutral or fast coach, up to 4 for a slow one. */
export function chasePushDeficit(profile) {
  const d = dial(profile, "tempoLean");
  return d < 0 ? 1 + Math.round(-3 * d) : 1;
}

/**
 * Reshape the minute targets of a roster for one game (mutates the per-game copies in `roster`). The rest of the rotation machinery
 * (auto-rotation, the CPU's subs, the fatigue paths) already follows `targetMinutes`, so a profile moves the targets and the game follows:
 * more minutes for a star means more fatigue, by the engine's own rules, not by a coach-specific penalty.
 *
 * - coreLoad: the two best players (by `rank`) gain or lose minutes.
 * - depth: starters 3-5 give minutes to the rotation bench (deep) or take them back (short).
 * - what core and starters gain or lose, the bench rotation (target >= 8) absorbs, so a team's minutes stay one budget.
 * - rookieTrust: players aged 22 or under, outside the core, gain or lose minutes of their own.
 * Protected players (a Reborn hero: his minutes are his coach-trust contract, never a coach's mood) keep their target untouched.
 */
export function shapeMinutes(roster, profile, { starterIds = [], rank = () => 0, protectedPlayer = () => false } = {}) {
  if (!profile) return roster;
  const cd = dial(profile, "coreLoad");
  const dd = dial(profile, "depth");
  const rd = dial(profile, "rookieTrust");
  if (!cd && !dd && !rd) return roster;
  const clampTo = (p, lo, hi) => { p.targetMinutes = Math.max(lo, Math.min(hi, Math.round(p.targetMinutes * 10) / 10)); };
  const ranked = [...roster].filter((p) => num(p.targetMinutes)).sort((a, b) => rank(b) - rank(a));
  const core = ranked.slice(0, 2);
  const coreIds = new Set(core.map((p) => p.id));
  const starters = ranked.filter((p) => starterIds.includes(p.id) && !coreIds.has(p.id));
  const youth = (p) => !coreIds.has(p.id) && num(p.age) && p.age <= ROOKIE_AGE && !protectedPlayer(p);
  const bench = ranked.filter((p) => !coreIds.has(p.id) && !starterIds.includes(p.id) && p.targetMinutes >= 8 && !protectedPlayer(p) && !youth(p));
  let moved = 0;
  const shift = (p, delta, lo, hi) => {
    if (!p || protectedPlayer(p) || !delta) return;
    const before = p.targetMinutes;
    p.targetMinutes = before + delta;
    clampTo(p, lo, hi);
    moved += p.targetMinutes - before;
  };
  if (cd) {
    shift(core[0], MINUTE_SWING.core1 * cd, 14, 40);
    shift(core[1], MINUTE_SWING.core2 * cd, 12, 38);
  }
  if (dd) for (const p of starters) shift(p, -MINUTE_SWING.starter * dd, 14, 38);
  if (moved && bench.length) {
    const each = -moved / bench.length;
    for (const p of bench) { p.targetMinutes = Math.max(4, Math.min(26, Math.round((p.targetMinutes + each) * 10) / 10)); }
  }
  if (rd) for (const p of ranked.filter(youth)) shift(p, MINUTE_SWING.rookie * rd, 0, 24);
  return roster;
}

/** Fatigue points added to the auto-sub thresholds: a tolerant coach lets a man get more tired first (+-10 at full dial). */
export const fatigueShift = (profile) => Math.round(10 * dial(profile, "fatigueTolerance"));

/** Share of "performance floor" moved with it (a tired man is allowed to be slightly worse before he sits). */
export const perfFloorShift = (profile) => -0.03 * dial(profile, "fatigueTolerance");

/**
 * The foul count at which this coach sits a man in `quarter` (1-4, 5+ = overtime), or null: no early sit, only the sixth foul.
 * Only a cautious coach (dial above 0) acts; at 50 or below the engine is exactly as it was. Full caution is the classic rule of thumb
 * (two in the first, three by the half, four in the third, five in the fourth); a half-cautious coach allows one more.
 */
export function foulLimit(profile, quarter) {
  const d = dial(profile, "foulCaution");
  if (d <= 0) return null;
  const classic = [2, 3, 4, 5][Math.min(4, Math.max(1, quarter)) - 1] ?? 5;
  return quarter > 4 ? null : Math.min(5, classic + (d >= 0.75 ? 0 : 1));
}

/** The lead at which this coach clears his starters: 20 at neutral, 14 for a coach who rests his stars early, 26 for one who plays them on. */
export const garbageMargin = (profile, base = 20) => base - Math.round(6 * dial(profile, "garbageMargin"));
