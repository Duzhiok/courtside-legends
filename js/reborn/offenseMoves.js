/**
 * AS4 (the offence's half) and AS5, first batch: the two things a man can do for his team's possession that are neither a shot nor a pass.
 * The prices, the skill versions and the engine seams are in activeSkills.js; this is WHEN each is a sensible question, how it is played and how it is judged.
 *
 *  - crash     (offensive glass): asked only of a real rebounder, and never when there is no time. It is the team lever the measurement proved (his side's chance of a second chance goes up),
 *              so it is judged on the TEAM's board: a teammate's offensive rebound is his doing, a miss that nobody got is nothing (no blame: it is the common case).
 *  - setscreen (screen for a teammate): asked only of a big, with time on the clock; the man he screens for is the best SCORER on the floor and the roll / pop is what suits the screener.
 *              It is a STYLE choice, not an efficiency lever (scripts/measure/set-screen.mjs, same game, alternating possessions): with the best BALL HANDLER forced to have the ball the possession
 *              was worth 0.15 points less (0.84 against 0.99, +/-0.034: it took the big's own good shot away), with the best scorer -0.035 +/-0.034 (level; the scoring moves from the big to the scorer,
 *              +0.20 / -0.14), with nobody forced -0.036 (almost nothing changes). So the scorer is the one, and the value says plainly that it adds nothing: it hands the finish to him.
 *              Judged like the screen he would otherwise take (the possession's points, a turnover), and it moves the chemistry with the man he screened for, once per game.
 * Neither is offered while the coach is calling a play, a teammate is asking for the ball or he has his own play to call: the question must not become a wall of buttons.
 */
import { fatigueAfter, requestFor } from "./activeSkills.js";
import { MIN_CLOCK_FOR_SCREEN, playScreenPossession, settleScreen } from "./teamplay.js";

/** A man is a rebounder (so the glass is a real question for him) from here on - or, if he is a big, when he is one of the two best on the floor's glass whatever his number. */
export const CRASH_MIN_REBOUND = 60;
const GLASS_RANK = 2;
/** The question never grows past this many options: the keys are 1 - 8. (A big already has five - drive, pull-up, a teammate's screen two ways, the catch - before these two join it.) */
export const MAX_OPTIONS = 8;

const sideOf = (sim) => (sim.youSide === "home" ? { you: sim.home, opp: sim.away } : { you: sim.away, opp: sim.home });
const scorerScore = (p) => Math.max(Number(p.three) || 0, Number(p.paint) || 0);
/** What a screen he sets is worth against the possession as the engine plays it (points per possession): level within the noise of the measurement, so it is priced as a hair below it, never as a boost. */
export const SET_SCREEN_DELTA = -0.035;
const isBig = (p) => ["C", "PF"].includes(p?.playPos || p?.pos);

const glassOf = (p) => Number(p?.offReb ?? p?.rebound) || 0;

/**
 * The offensive glass as a question for `playerId`, or null (not his possession, he is off the floor, no time, or he is no rebounder). A rookie center of 40 among guards IS the glass:
 * the road of a rebounding specialist has to start there, not at 60 (a Reborn hero starts at 40 - 54 overall), so a big who is one of the two best on the floor is asked too.
 */
export function crashOffer(sim, playerId) {
  if (!sim || sim.possession !== sim.youSide || !(sim.clock >= MIN_CLOCK_FOR_SCREEN)) return null;
  const { you } = sideOf(sim);
  const me = you.onCourt?.find((p) => p.id === playerId);
  if (!me) return null;
  const rating = glassOf(me);
  const better = you.onCourt.filter((p) => p.id !== me.id && glassOf(p) > rating).length;
  return rating >= CRASH_MIN_REBOUND || (isBig(me) && better < GLASS_RANK) ? { kind: "crash", rating } : null;
}

/** The screen he could set for the best scorer on the floor, or null (not a big, no time, nobody to screen for). `afterScreen` suits what he is: a shooter pops, the rest roll. */
export function setScreenOffer(sim, playerId) {
  if (!sim || !(sim.clock >= MIN_CLOCK_FOR_SCREEN) || sim.possession !== sim.youSide) return null;
  const { you } = sideOf(sim);
  const me = you.onCourt?.find((p) => p.id === playerId);
  if (!me || !isBig(me)) return null;
  const mate = [...you.onCourt].filter((p) => p.id !== playerId).sort((a, b) => scorerScore(b) - scorerScore(a))[0];
  if (!mate) return null;
  const pop = (Number(me.three) || 0) >= 60 && (Number(me.three) || 0) >= (Number(me.paint) || 0);
  return { kind: "setscreen", teammateId: mate.id, personId: mate.bref || mate.id, name: mate.name, nameEn: mate.nameEn || mate.name, pos: mate.pos, iq: Number(mate.iq) || 50, afterScreen: pop ? "pop" : "roll", alt: pop ? "roll" : "pop", finish: null };
}

/** The facts a move's value is priced from (all real fields). */
export function offenseFacts(sim, playerId) {
  const me = sideOf(sim).you.onCourt?.find((p) => p.id === playerId);
  return me ? { fatigue: Math.round(me.fatigue || 0), fouls: me.stats?.pf || 0, reboundRating: Number(me.offReb ?? me.rebound) || 50, state: "even" } : null;
}

/**
 * Play ONE of his possessions with the offensive glass asked for (`sim.requestedBoard`, consumed by the possession). The engine says whether it reached him (`boardUsed`: a shot was
 * missed and a board was taken); only then are the fatigue and the cooldown charged. `move` is one of activeSkills.offenseMovesFor().
 */
export function playCrashPossession(sim, { playerId, move, cooldowns }) {
  const { you } = sideOf(sim);
  const me = you.roster.find((p) => p.id === playerId);
  const reb = () => me?.stats?.reb || 0;
  const before = reb();
  sim.requestedBoard = requestFor(playerId, move, me);
  sim.boardUsed = null;
  sim.step();
  const used = !!sim.boardUsed;
  const boardMine = !!sim.boardUsed?.mine;
  sim.requestedBoard = null;
  sim.boardUsed = null;
  if (used && me) {
    me.fatigue = fatigueAfter(me.fatigue, move.move);
    cooldowns?.start(move.move);
  }
  return { move: move.move, skill: move.skill, used, boardMine, rebounded: reb() > before };
}

/** Judged on the team's board: a second chance is his doing whoever took it; a miss nobody got is nothing (the common case). */
export const crashExecution = (run) => (run.used && run.boardMine ? 1 : 0);

/**
 * Play ONE possession as a pick and roll with HIM as the screener (the engine's own plan; the teammate has the ball and the finish). The possession started, so the price is paid: it is his action,
 * not a request someone may turn down. The evidence is the possession's points and a turnover, as for the screen he would take himself.
 */
export function playSetScreenPossession(sim, { playerId, offer, cooldowns }) {
  const { you } = sideOf(sim);
  const me = you.roster.find((p) => p.id === playerId);
  const run = playScreenPossession(sim, { playerId: offer.teammateId, screenerId: playerId, afterScreen: offer.afterScreen, finish: offer.finish });
  if (me) me.fatigue = fatigueAfter(me.fatigue, "setscreen");
  cooldowns?.start("setscreen");
  return { move: "setscreen", used: true, points: run.points, turnover: run.turnover };
}

/** What the screen he set was worth to the chemistry with the man he set it for: the same numbers as a screen taken (+0.5 on a score, +1.0 in a clutch possession, -0.5 on a turnover), once per game and teammate. */
export const settleSetScreen = (args) => {
  const item = settleScreen(args);
  return { ...item, id: item.id.replace("|screen|", "|setscreen|"), kind: "setscreen" };
};
