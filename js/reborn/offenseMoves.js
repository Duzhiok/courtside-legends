/**
 * AS4 (the offence's half) and AS5, first batch: the two things a man can do for his team's possession that are neither a shot nor a pass.
 * The prices, the skill versions and the engine seams are in activeSkills.js; this is WHEN each is a sensible question, how it is played and how it is judged.
 *
 *  - crash     (offensive glass): asked only of a real rebounder, and never when there is no time. It is the team lever the measurement proved (his side's chance of a second chance goes up),
 *              so it is judged on the TEAM's board: a teammate's offensive rebound is his doing, a miss that nobody got is nothing (no blame: it is the common case).
 *  - setscreen (screen for a teammate): asked only of a big, with time on the clock; the man he screens for is the best SCORER on the floor and the roll / pop is what suits the screener.
 *              Measured (scripts/measure/set-screen.mjs, same game, alternating possessions, 14,400 a group, six real teams): the possession is worth +0.060 +/-0.014 points over the one the
 *              engine would have played - the pick and roll's own bonuses go to a scorer - and the scoring moves from the big (-0.11) to the scorer (+0.22). How good the screen is
 *              (engine/pnrPlan.js screenQuality: his strength and IQ, the handler's speed and handle, the man fighting over it) goes straight onto the shooter's make probability, up to 6
 *              points; counted against not counted it is +0.010 +/-0.014 (+0.031 +/-0.024 for the best third): the right sign, under what that sample can show.
 *              Judged like the screen he would otherwise take (the possession's points, a turnover), and it moves the chemistry with the man he screened for, once per game.
 *  - organize  (run the offence): asked of a real passer (or the best passer on the floor: a rookie point guard of 40 among bad passers IS the organizer); the ball is his and the kick-out happens
 *              (`sim.requestedOrganize`, the engine's own pass-first path). Measured (scripts/measure/organize.mjs, same game, alternating possessions, both groups with the ball in his hands, two
 *              independent samples of ~11000 possessions): the kick-out reaches a teammate 85% of the time; the team's points are the same (+0.011 / +0.006, +/-0.016), he takes no shot (0.23 -> 0)
 *              and his assists rise (+0.025): organizing with nothing counted is a STYLE choice. Since AS5d the setup is COUNTED (engine/organizePlan.js: his passing, IQ and handle, what the receiver can do
 *              with it, the man closing out; dime_dropper starts him higher): the man who shoots off it gets up to +0.05 on his make probability, or LESS than the engine's average when the passer is poor.
 *              Counted against not counted +0.039 +/-0.014 (poor passers +0.001, average +0.028, good +0.085 +/-0.024): a good passer's organizing pays, a poor one's costs, and the price follows (organizeValue).
 *              Judged on whether the pass went out clean (no turnover), not on whether the teammate made it: a good look that is missed is still a good decision.
 * Neither is offered while the coach is calling a play, a teammate is asking for the ball or he has his own play to call: the question must not become a wall of buttons.
 */
import { fatigueAfter, requestFor } from "./activeSkills.js";
import { organizeQuality } from "../engine/organizePlan.js";
import { offBallQuality, recommendedOffBall, screenQuality } from "../engine/pnrPlan.js";
import { MIN_CLOCK_FOR_SCREEN, playScreenPossession, settleScreen } from "./teamplay.js";

/** A man is a rebounder (so the glass is a real question for him) from here on - or, if he is a big, when he is one of the two best on the floor's glass whatever his number. */
export const CRASH_MIN_REBOUND = 60;
const GLASS_RANK = 2;
/** The question never grows past this many options: the keys are 1 - 8. (A big already has five - drive, pull-up, a teammate's screen two ways, the catch - before these two join it.) */
export const MAX_OPTIONS = 8;

const sideOf = (sim) => (sim.youSide === "home" ? { you: sim.home, opp: sim.away } : { you: sim.away, opp: sim.home });
/** The real men on a floor/roster: corrupt entries (null / non-object) are dropped, never read (B359). */
const courtOf = (team) => (Array.isArray(team?.onCourt) ? team.onCourt : []).filter((p) => p && typeof p === "object");
const rosterOf = (team) => (Array.isArray(team?.roster) ? team.roster : []).filter((p) => p && typeof p === "object");
const finiteOr = (v, dflt) => (typeof v === "number" && Number.isFinite(v) ? v : dflt);
const scorerScore = (p) => Math.max(Number(p.three) || 0, Number(p.paint) || 0);
/** What a screen he sets is worth against the possession as the engine plays it (points per possession): measured +0.060 +/-0.014, priced a little under it. */
export const SET_SCREEN_DELTA = 0.05;
/** What a cut he asks for is worth against the possession as the engine plays it: level (measured -0.004 +/-0.013), so it is priced at the flow itself - a role, not a lever. */
export const CUT_DELTA = 0;
/** A man is a finisher (so a cut is a real question for him) from here on - or when he is one of the two best finishers on the floor, whatever his number. */
export const CUT_MIN_PAINT = 60;
const FINISH_RANK = 2;
const paintOf = (p) => Number(p?.paint) || 0;
const handleOf = (p) => Number(p?.handle) || 0;
/** The words for how good his screen is, from engine/pnrPlan.js screenQuality: solid from here up, weak from here down. */
export const SOLID_SCREEN = 0.3;
export const WEAK_SCREEN = -0.15;
/**
 * What organizing is worth against the possession as the engine plays it, from the quality of HIS setup (engine/organizePlan.js; scripts/measure/organize-quality.mjs, 14,600 possessions a group, every man
 * of six real teams in turn): a poor passer loses -0.036, an average one -0.009, a good one gains +0.048 (counted against not counted: +0.001 / +0.028 / +0.085 +/-0.024). A line through them.
 */
export const organizeValue = (quality) => -0.015 + 0.12 * (Number(quality) || 0);
/** A man is a passer (so running the offence is a real question for him) from here on - or when he is one of the two best passers on the floor, whatever his number. */
export const ORGANIZE_MIN_PASS = 60;
const PASSER_RANK = 2;
const passOf = (p) => Number(p?.pass) || 0;
const isBig = (p) => ["C", "PF"].includes(p?.playPos || p?.pos);

const glassOf = (p) => Number(p?.offReb ?? p?.rebound) || 0;

/**
 * The offensive glass as a question for `playerId`, or null (not his possession, he is off the floor, no time, or he is no rebounder). A rookie center of 40 among guards IS the glass:
 * the road of a rebounding specialist has to start there, not at 60 (a Reborn hero starts at 40 - 54 overall), so a big who is one of the two best on the floor is asked too.
 */
export function crashOffer(sim, playerId) {
  if (!sim || sim.possession !== sim.youSide || !(sim.clock >= MIN_CLOCK_FOR_SCREEN)) return null;
  const court = courtOf(sideOf(sim).you);
  const me = court.find((p) => p.id === playerId);
  if (!me) return null;
  const rating = glassOf(me);
  const better = court.filter((p) => p.id !== me.id && glassOf(p) > rating).length;
  return rating >= CRASH_MIN_REBOUND || (isBig(me) && better < GLASS_RANK) ? { kind: "crash", rating } : null;
}

/** The screen he could set for the best scorer on the floor, or null (not a big, no time, nobody to screen for). `afterScreen` suits what he is: a shooter pops, the rest roll. */
export function setScreenOffer(sim, playerId) {
  if (!sim || !(sim.clock >= MIN_CLOCK_FOR_SCREEN) || sim.possession !== sim.youSide) return null;
  const court = courtOf(sideOf(sim).you);
  const me = court.find((p) => p.id === playerId);
  if (!me || !isBig(me)) return null;
  const mate = [...court].filter((p) => p.id !== playerId).sort((a, b) => scorerScore(b) - scorerScore(a))[0];
  if (!mate) return null;
  const pop = (Number(me.three) || 0) >= 60 && (Number(me.three) || 0) >= (Number(me.paint) || 0);
  return { kind: "setscreen", teammateId: mate.id, personId: mate.bref || mate.id, name: mate.name, nameEn: mate.nameEn || mate.name, pos: mate.pos, iq: finiteOr(mate.iq, 50), afterScreen: pop ? "pop" : "roll", alt: pop ? "roll" : "pop", finish: null, quality: screenQuality(me, mate, null) };
}

/** The facts a move's value is priced from (all real fields). */
export function offenseFacts(sim, playerId) {
  const me = sim ? courtOf(sideOf(sim).you).find((p) => p.id === playerId) : null;
  return me ? { fatigue: Math.round(me.fatigue || 0), fouls: me.stats?.pf || 0, reboundRating: Number(me.offReb ?? me.rebound) || 50, state: "even" } : null;
}

/**
 * Play ONE of his possessions with the offensive glass asked for (`sim.requestedBoard`, consumed by the possession). The engine says whether it reached him (`boardUsed`: a shot was
 * missed and a board was taken); only then are the fatigue and the cooldown charged. `move` is one of activeSkills.offenseMovesFor().
 */
export function playCrashPossession(sim, { playerId, move, cooldowns }) {
  const { you } = sideOf(sim);
  const me = rosterOf(you).find((p) => p.id === playerId);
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
export function playSetScreenPossession(sim, { playerId, offer, cooldowns, quality = true }) {
  const { you } = sideOf(sim);
  const me = rosterOf(you).find((p) => p.id === playerId);
  const run = playScreenPossession(sim, { playerId: offer.teammateId, screenerId: playerId, afterScreen: offer.afterScreen, finish: offer.finish, quality });
  if (me) me.fatigue = fatigueAfter(me.fatigue, "setscreen");
  cooldowns?.start("setscreen");
  return { move: "setscreen", used: true, points: run.points, turnover: run.turnover };
}

/** What the screen he set was worth to the chemistry with the man he set it for: the same numbers as a screen taken (+0.5 on a score, +1.0 in a clutch possession, -0.5 on a turnover), once per game and teammate. */
export const settleSetScreen = (args) => {
  const item = settleScreen(args);
  return { ...item, id: item.id.replace("|screen|", "|setscreen|"), kind: "setscreen" };
};

/**
 * A cut to the rim as a question for `playerId`, or null (not his possession, no time, he is the one who has the ball, fewer than four on the floor, or he is no finisher). A teammate (the best
 * ball handler on the floor) runs the pick and roll with the best rebounder as the screener, and HE runs to the rim: the engine's `offBall: cut` plus the likelier kick-out to him.
 */
export function cutOffer(sim, playerId) {
  if (!sim || sim.possession !== sim.youSide || !(sim.clock >= MIN_CLOCK_FOR_SCREEN)) return null;
  const court = courtOf(sideOf(sim).you);
  const me = court.find((p) => p.id === playerId);
  if (!me || court.length < 4) return null;
  const rest = court.filter((p) => p.id !== playerId);
  const handler = [...rest].sort((a, b) => handleOf(b) - handleOf(a))[0];
  if (!handler || handleOf(me) > handleOf(handler)) return null; // the ball handler does not cut for himself
  const screener = [...rest].filter((p) => p.id !== handler.id).sort((a, b) => (Number(b.rebound) || 0) - (Number(a.rebound) || 0))[0];
  if (!screener) return null;
  const better = rest.filter((p) => paintOf(p) > paintOf(me)).length;
  if (!(paintOf(me) >= CUT_MIN_PAINT || better < FINISH_RANK)) return null;
  return { kind: "cut", teammateId: handler.id, personId: handler.bref || handler.id, name: handler.name, nameEn: handler.nameEn || handler.name, pos: handler.pos, screenerId: screener.id, rating: paintOf(me) };
}

/**
 * Play ONE possession with HIM cutting: the handler has the ball and runs a pick and roll with the screener, and the plan sends him to the rim (`offBall: cut`, counted: the opt-in flag that makes
 * him the likelier kick-out target). Charged always (he ran it; stamina, cooldown). The evidence is what the possession did: whether the ball reached him (a shot or an assist of his), his points,
 * and whether the handler's pass was the assist.
 */
export function playCutPossession(sim, { playerId, offer, cooldowns }) {
  const { you } = sideOf(sim);
  const me = rosterOf(you).find((p) => p.id === playerId);
  const handler = rosterOf(you).find((p) => p.id === offer.teammateId);
  const before = { fga: me?.stats?.fga || 0, pts: me?.stats?.pts || 0, ast: me?.stats?.ast || 0, hast: handler?.stats?.ast || 0 };
  const run = playScreenPossession(sim, { playerId: offer.teammateId, screenerId: offer.screenerId, afterScreen: "roll", quality: true, offBall: { [playerId]: "cut" } });
  if (me) me.fatigue = fatigueAfter(me.fatigue, "cut");
  cooldowns?.start("cut");
  const shots = (me?.stats?.fga || 0) - before.fga;
  return {
    move: "cut", skill: null, used: true, points: run.points, turnover: run.turnover,
    reached: shots > 0 || (me?.stats?.ast || 0) > before.ast,
    heroPoints: (me?.stats?.pts || 0) - before.pts,
    assisted: (handler?.stats?.ast || 0) > before.hast,
  };
}

/** Judged on whether the ball found him without the team losing it: a look at the rim that is missed is still a good cut, a cut nobody saw is nothing, a turnover on the play he called is not. */
export const cutExecution = (run) => (run.turnover ? -0.5 : run.reached ? 1 : 0);

/**
 * What relocating for the catch is worth (measured, scripts/measure/off-ball.mjs, `QUALITY=1 WHO=good|poor`, two samples of ~3,200 possessions: the best spacer on the floor against the same
 * plan without the move): a good one is worth +0.068 +/-0.021 to the team (he shoots +0.05 a possession more), a poor one nothing. So it is priced above the flow only by how good he is at it,
 * and a little under what was measured.
 */
export const SPACE_DELTA = 0.05;
/** The words for how good his relocation is (engine/pnrPlan.js offBallQuality): good from here up, poor from here down. */
export const GOOD_SPACE = 0.3;
export const POOR_SPACE = -0.15;

/**
 * Spacing the floor as a question for `playerId`, or null: not his possession, no time, fewer than three men, he has the ball's job (the best handler), or he is no floor shooter - the
 * engine's own `recommendedOffBall` says a floor shooter relocates and anybody else cuts, and the cut is its own move. `quality` is how good he is at it (0 = an average spacer).
 */
export function spaceOffer(sim, playerId) {
  if (!sim || sim.possession !== sim.youSide || !(sim.clock >= MIN_CLOCK_FOR_SCREEN)) return null;
  const court = courtOf(sideOf(sim).you);
  const me = court.find((p) => p.id === playerId);
  if (!me || court.length < 3 || recommendedOffBall(me) !== "spot") return null;
  const handler = [...court].sort((a, b) => handleOf(b) - handleOf(a))[0];
  if (handler?.id === playerId) return null; // the ball handler does not space for himself
  return { kind: "space", act: "spot", quality: offBallQuality(me, "spot") };
}

/**
 * Play ONE possession with HIM spacing: the best handler runs the pick and roll with the best rebounder, and his relocation is in the plan with its quality counted (engine/pnrPlan.js). His own
 * action - charged always (stamina, cooldown). The evidence is whether the ball found him (a shot, an assist) and whether the possession was turned over; never whether the shot fell.
 */
export function playSpacePossession(sim, { playerId, offer, cooldowns }) {
  const { you } = sideOf(sim);
  const me = rosterOf(you).find((p) => p.id === playerId);
  const mates = courtOf(you).filter((p) => p.id !== playerId);
  const handler = [...mates].sort((a, b) => handleOf(b) - handleOf(a))[0];
  const screener = [...mates].filter((p) => p.id !== handler?.id).sort((a, b) => (Number(b.rebound) || 0) - (Number(a.rebound) || 0))[0];
  const before = { shots: me?.stats?.fga || 0, assists: me?.stats?.ast || 0 };
  const run = handler && screener
    ? playScreenPossession(sim, { playerId: handler.id, screenerId: screener.id, afterScreen: "roll", quality: true, offBall: { [playerId]: "spot" } })
    : { points: 0, turnover: false };
  if (me) me.fatigue = fatigueAfter(me.fatigue, "space");
  cooldowns?.start("space");
  return { move: "space", skill: null, used: true, quality: offer?.quality ?? 0, points: run.points, turnover: run.turnover, touched: (me?.stats?.fga || 0) > before.shots || (me?.stats?.ast || 0) > before.assists };
}

/** Judged on the ball finding him and the possession staying clean: a miss is nothing, a ball that never came is nothing (the common case, no blame), a turnover is not clean. */
export const spaceExecution = (run) => (run.used && run.touched && !run.turnover ? 1 : 0);

/** What the cut was worth to the chemistry with the handler: the same numbers as a screen (+0.5, +1.0 clutch, -0.5 turnover), only when HE scored off the handler's pass, once per game. */
export const settleCut = ({ decisionId, offer, run, critical = false }) => {
  const item = settleScreen({ decisionId, offer, points: run.assisted ? run.heroPoints : 0, turnover: !!run.turnover, critical });
  return { ...item, id: item.id.replace("|screen|", "|cut|"), kind: "cut", reached: !!run.reached };
};

/**
 * Running the offence as a question for `playerId`, or null (not his possession, he is off the floor, no time, nobody to pass to, or he is no passer). Like the glass, a rookie of 40 among
 * poor passers is the passer of that floor: the road of a playmaker has to start there, not at 60.
 */
export function organizeOffer(sim, playerId) {
  if (!sim || sim.possession !== sim.youSide || !(sim.clock >= MIN_CLOCK_FOR_SCREEN)) return null;
  const court = courtOf(sideOf(sim).you);
  const me = court.find((p) => p.id === playerId);
  if (!me || court.length < 2) return null;
  const better = court.filter((p) => p.id !== me.id && passOf(p) > passOf(me)).length;
  return passOf(me) >= ORGANIZE_MIN_PASS || better < PASSER_RANK ? { kind: "organize", rating: passOf(me), quality: organizeQuality(me, null, null) } : null;
}

/**
 * Play ONE of his possessions with HIM running it: he has the ball and the engine's kick-out happens (`sim.requestedOrganize`, consumed by the possession; `organizeUsed` says it reached him -
 * not when he used his own signature move instead). Only a used request is charged (stamina, cooldown). The evidence is the possession itself.
 */
export function playOrganizePossession(sim, { playerId, cooldowns, quality = true, weight = 1 }) {
  const { you } = sideOf(sim);
  const me = rosterOf(you).find((p) => p.id === playerId);
  const turnovers = () => rosterOf(you).reduce((t, p) => t + finiteOr(p.stats?.tov, 0), 0);
  const before = { pts: sim.score[sim.youSide], tov: turnovers(), ast: me?.stats?.ast || 0 };
  sim.requestedBallHandlerId = playerId;
  sim.requestedOrganize = playerId;
  sim.organizeCounted = quality ? weight : 0; // the setup counts for how good it is (engine/organizePlan.js)
  sim.organizeUsed = null;
  sim.step();
  const used = !!sim.organizeUsed;
  sim.requestedBallHandlerId = null;
  sim.requestedOrganize = null;
  sim.organizeCounted = 0;
  sim.organizeUsed = null;
  if (used && me) {
    me.fatigue = fatigueAfter(me.fatigue, "organize");
    cooldowns?.start("organize");
  }
  return { move: "organize", skill: null, used, points: sim.score[sim.youSide] - before.pts, turnover: turnovers() > before.tov, assisted: (me?.stats?.ast || 0) > before.ast };
}

/** Judged on the pass going out clean: a good look that is missed is still a good decision, and a request that never reached him (his own signature move took it) is nothing. */
export const organizeExecution = (run) => (run.used && !run.turnover ? 1 : 0);
