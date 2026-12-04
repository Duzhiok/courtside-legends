/**
 * Coach Personality 2.0, first slice (B186; design docs/implementation/coach-personality-design.md): HOW a coach coaches, apart from how GOOD he is.
 * (Named "style", not "profile": js/career/coachProfile.js is the career profile of a player who coaches, a different thing.)
 *
 * A style is data keyed by coach id, 0-100 per dimension, 50 = neutral. The engine reads it only through the helpers below, and a coach with no style (every
 * generic staff member, the Reborn teams that have no coach, a null coach) is neutral, so the game he plays is bit-for-bit the game `main` plays today.
 *
 * Two dimensions ship in this slice, because only these two have BOTH a real engine lever and real data behind them:
 *   coreLoad          the minute target of the team's best player, +/- CORE_MINUTES_SPAN minutes at 100 / 0 (gameplan.js applyCoreLoad)
 *   fatigueTolerance  how tired a player gets before the CPU substitution rule sits him: the thresholds move +/- FATIGUE_THRESH_SPAN points at 100 / 0 (sim.js cpuAutoSub)
 * `foulCaution` (the third one of the brief) is NOT here: the engine has no foul-trouble rule to bend (a man sits only at the sixth foul), and there is no data to set
 * any coach's value, so a dial nobody turns would be YAGNI. It waits for a real lever.
 *
 * Where the numbers come from (scripts/measure/coach-real-rotation.mjs, roster.json): each historical coach's own team-season, the first core player's minutes against the
 * league average that season. That difference is the only real "style" signal in the data (the top-5 mean differs by about a minute and the deep rotation by about a man).
 * `coreLoad = 50 + 20 * delta` (so Thibodeau's +2.5 reads 100); `fatigueTolerance = 50 + 10 * delta`, the same evidence at half weight - a coach who rides his star plays
 * him tired - and labelled as such. Nothing is stylised past history: x1 of what the data says (owner decision Q1, proposal default).
 */

export const NEUTRAL = 50;
/** Minutes the best player's target moves at coreLoad 100 (0 mirrors it); about what the real data spans (+2.5 / -1.6). */
export const CORE_MINUTES_SPAN = 2.5;
/** Points the CPU substitution fatigue thresholds (52 / 62 / 78) move at fatigueTolerance 100. */
export const FATIGUE_THRESH_SPAN = 10;
/** The matching move of the "performance has dropped too far" floor (0.94 / 0.9 / 0.86). */
export const FATIGUE_FLOOR_SPAN = 0.04;

/** Measured: first core player's mpg minus his league's, per coach-season (coach-real-rotation.mjs). Eleven named coaches; Phil Jackson is two coaches in the table. */
const CORE_MINUTES_DELTA = Object.freeze({
  "phil-1996-chi": -0.4,
  "phil-2000-lal": 2.1,
  "kerr-2016-gsw": -0.1,
  "doc-2008-bos": -1.6,
  "thibs-2011-chi": 2.5,
  "pop-2003-sas": 0.3,
  "dantonio-2018-hou": 1.5,
  "spo-2020-mia": -0.2,
  "nurse-2019-tor": 0.2,
  "malone-2023-den": -1.2,
  "bud-2021-mil": -1.0,
});

const clamp100 = (x) => Math.max(0, Math.min(100, Math.round(x)));

export const NEUTRAL_STYLE = Object.freeze({ coreLoad: NEUTRAL, fatigueTolerance: NEUTRAL, source: "neutral" });

export const COACH_STYLES = Object.freeze(
  Object.fromEntries(
    Object.entries(CORE_MINUTES_DELTA).map(([id, delta]) => [
      id,
      Object.freeze({
        coreLoad: clamp100(NEUTRAL + 20 * delta),
        fatigueTolerance: clamp100(NEUTRAL + 10 * delta),
        source: "data", // coreLoad: measured; fatigueTolerance: the same measure at half weight
        coreMinutesDelta: delta,
      }),
    ]),
  ),
);

/** The style of a coach (a composed staff object keeps the head coach's id); neutral when he has none. */
export const styleOf = (coach) => COACH_STYLES[coach?.id] || NEUTRAL_STYLE;

/** Minutes to add to the best player's target (0 for a neutral coach, exactly). */
export const coreMinutesDelta = (coach) => ((styleOf(coach).coreLoad - NEUTRAL) / NEUTRAL) * CORE_MINUTES_SPAN;

/** What the CPU substitution rule adds to its fatigue threshold and to its performance floor (both exactly 0 for a neutral coach). */
export function fatigueShift(coach) {
  const t = (styleOf(coach).fatigueTolerance - NEUTRAL) / NEUTRAL;
  return { thresh: t * FATIGUE_THRESH_SPAN, floor: 0 - t * FATIGUE_FLOOR_SPAN }; // 0 - 0 is +0, never -0
}
