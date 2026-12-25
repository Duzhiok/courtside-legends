// B160 C5b: the start review. A hero in the rotation can ask to compete for a start: the coach watches his next REVIEW_GAMES games and
// judges them on four goals; REVIEW_GOALS_NEEDED must be met. Passing earns START_TRIAL_GAMES games as a starter (the C4a/C5a lift, judged at
// his real tier); it hands out no trust and no rating. Failing keeps him where he is. The evidence is the season log from the ask on, read per
// 28 minutes (the tryout's own yardstick, so a rotation player's 18 minutes are not held against him), and the goals are the ones the tryout
// already has for his type (a defender is not asked to score). Pure rules plus the settlement; this module imports no ask/season code.
import { MIN_JUDGED_MINUTES, expectedGameScore } from "./trust.js";
import { TRYOUT_GOALS, TRYOUT_MINUTES, evaluateTryout } from "./tryoutRules.js";

export const REVIEW_GAMES = 5;
export const REVIEW_GOALS_NEEDED = 3; // of four: stricter than the tryout's two of three
export const START_TRIAL_GAMES = 3;
export const REVIEW_COOLDOWN_GAMES = 10; // after it closes, whatever the result
export const REVIEW_JUDGED_NEEDED = 3; // fewer judged games than this: inconclusive (no reward, no penalty)
export const SECURITY_CAP = { playmaker: 3, default: 2.5 }; // turnovers per 28 minutes
const STAT = ["pts", "reb", "ast", "stl", "blk", "tov", "pf", "fgm", "fga", "gs"];

const round1 = (v) => Math.round(v * 10) / 10;

// B339 corrupt-input guards: a non-array season log reads as empty, and a
// corrupt startLog reads as "just asked" (no games played yet) -- never NaN
// arithmetic, which used to make settleReview close the review as
// inconclusive and silently consume it.
const logOf = (reborn) => (Array.isArray(reborn?.player?.seasonLog) ? reborn.player.seasonLog : []);
const startOf = (rv, log) => (Number.isFinite(rv?.startLog) ? rv.startLog : log.length);
const finiteOrNull = (v) => (Number.isFinite(v) ? v : null);

/** Games of the review still to play (0 when none is running). */
export function reviewLeft(reborn) {
  const rv = reborn?.player?.review;
  if (!rv || rv.status !== "active") return 0;
  const log = logOf(reborn);
  return Math.max(0, REVIEW_GAMES - (log.length - startOf(rv, log)));
}

/** Games until another review may be asked for (0 when allowed); counted in games, so a new season does not reset it. */
export function reviewCooldown(reborn) {
  const rv = reborn?.player?.review;
  if (!rv || !Number.isFinite(rv.endedAtLog)) return 0;
  return Math.max(0, REVIEW_COOLDOWN_GAMES - (logOf(reborn).length - rv.endedAtLog));
}

/** The judged games as one line per 28 minutes (totals over minutes, so a short night counts for what it was). */
export function reviewLine(games) {
  const judged = (Array.isArray(games) ? games : []).filter((g) => Number.isFinite(g?.min) && g.min >= MIN_JUDGED_MINUTES);
  const minutes = judged.reduce((s, g) => s + g.min, 0);
  const line = { judged: judged.length, minutes: round1(minutes) };
  for (const k of STAT) line[k] = minutes ? round1((judged.reduce((s, g) => s + (Number.isFinite(g[k]) ? g[k] : 0), 0) / minutes) * TRYOUT_MINUTES) : 0;
  return line;
}

/** The four goals and whether each is met by these games so far / in the end. `trust0` is his trust when it began, `trust` now. */
export function evaluateReview(input) {
  const { type, trust0, trust, games } = input && typeof input === "object" ? input : {};
  const line = reviewLine(games);
  // A prototype key ("__proto__"/"constructor") is not a type: it reads the
  // scorer standard and the default cap, like any unknown type.
  const safeType = Object.hasOwn(TRYOUT_GOALS, type) ? type : "scorer";
  const standard = evaluateTryout(safeType, line);
  const cap = Object.hasOwn(SECURITY_CAP, type) ? SECURITY_CAP[type] : SECURITY_CAP.default;
  const need = expectedGameScore("starter");
  const goals = [
    { id: "perf", value: line.gs, need, met: line.judged > 0 && line.gs >= need },
    { id: "type", sub: standard.goals, met: line.judged > 0 && standard.passed },
    { id: "security", value: line.tov, need: cap, met: line.judged > 0 && line.tov <= cap },
    { id: "trust", value: finiteOrNull(trust), need: finiteOrNull(trust0), met: Number.isFinite(trust) && Number.isFinite(trust0) && trust >= trust0 },
  ];
  return { type, line, goals, judged: line.judged, passed: goals.filter((x) => x.met).length >= REVIEW_GOALS_NEEDED };
}

/** Where the running review stands (null when none): games played, and the goals on what he has shown so far. */
export function reviewProgress(reborn) {
  const rv = reborn?.player?.review;
  if (!rv || rv.status !== "active") return null;
  const log = logOf(reborn);
  const start = startOf(rv, log);
  const games = log.slice(start, start + REVIEW_GAMES);
  return { played: games.length, left: reviewLeft(reborn), ...evaluateReview({ type: rv.type, trust0: rv.trust0, trust: reborn.player.coachTrust, games }) };
}

/** What the coach asks of this type, for the card (the tryout's own wording). */
export const typeStandard = (type) => (Object.hasOwn(TRYOUT_GOALS, type) ? TRYOUT_GOALS[type] : TRYOUT_GOALS.scorer);

/**
 * Close the review once its games are played (call after a game was logged; `next` is the run being built and is changed in place).
 * Returns the outcome { status, result } when it closed now, else null. A pass grants the starter trial through the same one-tier lift an
 * ask uses (`ask.boostLeft`); too few judged games is inconclusive, never a failure.
 */
export function settleReview(next) {
  const rv = next?.player?.review;
  const log = logOf(next);
  const start = startOf(rv, log);
  if (!rv || rv.status !== "active" || log.length - start < REVIEW_GAMES) return null;
  const result = evaluateReview({ type: rv.type, trust0: rv.trust0, trust: next.player.coachTrust, games: log.slice(start, start + REVIEW_GAMES) });
  const status = result.judged < REVIEW_JUDGED_NEEDED ? "inconclusive" : result.passed ? "passed" : "failed";
  next.player.review = { ...rv, status, endedAtLog: log.length, result };
  if (status === "passed") next.player.ask = { ...(next.player.ask || {}), boostLeft: START_TRIAL_GAMES, trial: true };
  return { status, result };
}
