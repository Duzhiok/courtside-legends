/**
 * Active skills 2.0, first slice (AS2 + AS3): the ordinary skill a defender can ask for. Not a signature move (those keep their shared 2 a game) and not Star Surge
 * (that has its own meter): an ordinary active skill is paid for with STAMINA and a COOLDOWN, nothing else.
 *
 *   press  (thief, lockdown, sticky_wrap)        - harass the ball handler: the steal chance of the possession goes up by the skill's boost.
 *   rim    (rim_protector, block_artist)         - meet the shot at the rim: the block chance goes up by the boost, ONLY on a paint shot he is guarding.
 *
 *   box    (glass_cleaner)                       - box out for the rebound: his SIDE is likelier to secure it (not necessarily him). The seam is `sim.requestedBoard`, which acts on the
 *                                                  team toss in resolveRebound, before anyone is picked (scripts/measure/active-rebound.mjs: 79.5% -> 84.0% at -0.05, and only 103 of the
 *                                                  579 boards his side secured were his own: the credit for the rest is the point of grading it on the team's board).
 *
 * The engine seam is `sim.requestedDefense` (js/engine/sim.js). It reports `defenseUsed` only when the move was really his to make (he was the defender; for the rim, the
 * shot was in the paint), and only then do the fatigue and the cooldown below get charged - a request that never reached him costs nothing, like a refused signature.
 * The lever is exact (the engine ADDS the boost to the probability); what a run tells is how often a request is his to use and how likely a steal / a block is without
 * one: scripts/measure/active-defense.mjs. Starting numbers, not calibrated: tests pin directions and the price rules, never magnitudes.
 */
export const DEFENSE_MOVES = Object.freeze({
  press: Object.freeze({ id: "press", field: "stealBoost", engine: "requestedDefense", fatigue: 5, cooldown: 8 }),
  rim: Object.freeze({ id: "rim", field: "blockBoost", engine: "requestedDefense", fatigue: 5, cooldown: 8 }),
  box: Object.freeze({ id: "box", field: "teamDelta", engine: "requestedBoard", fatigue: 5, cooldown: 8 }),
});
/**
 * AS4 (the offence's half) and AS5, first batch: what he can ask for on HIS possession. Same economy as the defence (stamina and a cooldown, nothing else), same rule (a basic move
 * for everybody, a skill is the better version), and the same truth: the engine says whether it reached him, and only then is anything charged.
 *
 *   crash      (rebound_maniac, crash_board, board_man) - go for the offensive glass: the SAME team lever as the box-out, on the other side (`requestedBoard`, kind "crash": his side's
 *                                                         offensive-rebound chance goes up, and he is likelier to be the one who gets it). Measured 22.2% -> 28.4% at +0.05.
 *   organize   - dime_dropper (pnr_master is the pick and roll's handler, not this) - he has the ball and the kick-out happens: the engine's own pass-first path
 *                (`requestedOrganize`, the one small seam). A style choice: the team scores the same, he gives up his shot.
 *   cut        - no skill yet - he runs to the rim off the ball while a teammate runs a pick and roll: the plan's own `offBall: cut`, plus (only when HE asks) a likelier kick-out to him
 *                (`cutKick`, the one small seam in engine/pnrPlan.js). Measured: his shots +0.017 over the same pick and roll, the team level with the flow: a role, not a lever.
 *   setscreen  - screen_master                                                    - he is the screener and a teammate (the best ball handler on the floor) runs the pick and roll with him: the engine's own
 *                                                         `team.gameplan.pnr`, the handler and the roll / pop the engine's own planner would use. No new engine lever.
 */
export const OFFENSE_MOVES = Object.freeze({
  crash: Object.freeze({ id: "crash", field: "teamDelta", engine: "requestedBoard", fatigue: 5, cooldown: 8 }),
  setscreen: Object.freeze({ id: "setscreen", field: null, engine: "gameplan", fatigue: 5, cooldown: 8 }),
  organize: Object.freeze({ id: "organize", field: null, engine: "requestedOrganize", fatigue: 5, cooldown: 8 }),
  cut: Object.freeze({ id: "cut", field: null, engine: "gameplan", fatigue: 5, cooldown: 8 }),
  space: Object.freeze({ id: "space", field: null, engine: "gameplan", fatigue: 5, cooldown: 8 }),
});
export const OFFENSE_ORDER = Object.freeze(["setscreen", "organize", "crash", "cut", "space"]);
/** The offence's own skill versions (the glass skills the engine already reads on a rebound): bigger than the basic 0.03, the same order of size as the proven +0.05. */
export const ACTIVE_OFFENSE = Object.freeze({
  dime_dropper: Object.freeze({ move: "organize", boost: 0.4 }), // not a make-probability boost: where his setup starts on the quality scale (organizePlan.dimeShift)
  screen_master: Object.freeze({ move: "setscreen", boost: 0.5 }), // not a make-probability boost: how far up the screen-quality scale he starts (pnrPlan.screenMasterShift)
  rebound_maniac: Object.freeze({ move: "crash", boost: 0.08 }),
  crash_board: Object.freeze({ move: "crash", boost: 0.06 }),
  board_man: Object.freeze({ move: "crash", boost: 0.05 }),
});
/** Every move's own price and engine seam, offence or defence. */
const MOVES = Object.freeze({ ...DEFENSE_MOVES, ...OFFENSE_MOVES });

/** The order they are offered in (and the order of the report). */
export const MOVE_ORDER = Object.freeze(["press", "rim", "box"]);

/** Which skill gives which move, and how big its boost is (the same order of size as the signature procs it sits beside: glove 0.04, chase_down_block 0.22 on a paint shot). */
export const ACTIVE_DEFENSE = Object.freeze({
  thief: Object.freeze({ move: "press", boost: 0.1 }),
  lockdown: Object.freeze({ move: "press", boost: 0.08 }),
  sticky_wrap: Object.freeze({ move: "press", boost: 0.08 }),
  rim_protector: Object.freeze({ move: "rim", boost: 0.12 }),
  glass_cleaner: Object.freeze({ move: "box", boost: 0.05 }), // the measured team lever: the other side's offensive-rebound chance - 0.05
  block_artist: Object.freeze({ move: "rim", boost: 0.16 }), // a bigger number buys nothing: the engine caps a paint block at 0.20 (calcBlockChance), measured 0.12 / 0.20 / 0.26 -> +0.08 / +0.08 / +0.09 a use
});

/** A steal or a block is worth about a possession turned over; this is the points a successful one swings (the engine's league average is 1.05 a possession). */
const POSSESSION_VALUE = 1.05;
/**
 * What a USED move buys, measured (scripts/measure/active-defense.mjs, 8 seeds x 6 games, same game twice). Press: +0.17 steals at +0.10 (1.7 per unit of boost: the man
 * named to the ball is a better thief than the average pick); on the possession itself the opponent scored 0.76 (a normal one is 1.05). Rim help: +0.08 blocks whatever the
 * boost (the engine caps a paint block at 0.20), so it is a flat number, and a small one.
 */
export const GAIN = Object.freeze({ press: (boost) => 1.7 * boost, rim: () => 0.08, box: (boost) => 0.9 * boost, crash: (boost) => 1.24 * boost }); // crash: +6.2 points of second chances at +0.05 // box: of every board taken, 0.9 of the delta moves to his side (79.5 -> 84.0 at 0.05)

/**
 * Basic basketball: nobody needs a skill to press the ball or to meet a shot at the rim. A skill makes him better at it (a bigger boost here, and more to come: more options,
 * a say in the question, a place in his growth); it is not the licence. The base boost is a measurement start (half a skill's), not a rule: what a man is worth in the move
 * comes from his own steal / block rating (the engine names HIM, so his ratings are what the possession is played with) and the situation, see `moveValue`.
 */
export const BASE_BOOST = Object.freeze({ press: 0.05, rim: 0.06, box: 0.03, crash: 0.03 });

// Corrupt-input guards (B396): prototype keys, coerced string/boolean/Infinity numbers, non-record
// facts/options and throwing getters read as "unknown" (the existing defaults / stay-home 0 / no
// request), never a fabricated move/boost/fatigue/value and never a throw. Valid inputs are untouched.
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const own = (table, key) => (typeof key === "string" && Object.hasOwn(table, key) ? table[key] : undefined);
const finiteOr = (v, fallback) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const safeRead = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };

/** How much of the box-out's team delta he delivers, from his own rebounding: a 30 is 0.6 of it, a 90 is 1.4 (he is the one in the way). */
export const boxFactor = (rebound) => 0.6 + 0.8 * Math.min(1, Math.max(0, ((finiteOr(rebound, 0) || 50) - 30) / 60));

/** Every move he can ask for, press then rim: his own skill's version where he has one, the basic version otherwise. [{ move, skill (null = basic), boost, base }] */
export function defenseMovesFor(skills = []) {
  const owned = Object.fromEntries(defenseMovesOf(skills).map((m) => [m.move, m]));
  return MOVE_ORDER.map((move) => owned[move] || { move, skill: null, boost: BASE_BOOST[move], base: true });
}

/**
 * His offence moves, in the order they are offered: the screen he can set (a basic move; no skill makes it better yet) and the offensive glass (his own glass skill's version where he has one).
 * [{ move, skill (null = basic), boost, base }]
 */
export function offenseMovesFor(skills = []) {
  const best = {};
  for (const id of Array.isArray(skills) ? skills : []) {
    const a = own(ACTIVE_OFFENSE, id);
    if (a && (!best[a.move] || a.boost > best[a.move].boost)) best[a.move] = { move: a.move, skill: id, boost: a.boost };
  }
  return OFFENSE_ORDER.map((move) => best[move] || (move === "crash" ? { move, skill: null, boost: BASE_BOOST.crash, base: true } : { move, skill: null, boost: 0, base: true }));
}

/** The moves a player owns, one per kind: the strongest skill for it. [{ move, skill, boost }], press before rim. Unknown skills and duplicates are ignored. */
export function defenseMovesOf(skills = []) {
  const best = {};
  for (const id of Array.isArray(skills) ? skills : []) {
    const a = own(ACTIVE_DEFENSE, id);
    if (a && (!best[a.move] || a.boost > best[a.move].boost)) best[a.move] = { move: a.move, skill: id, boost: a.boost };
  }
  return MOVE_ORDER.filter((m) => best[m]).map((m) => best[m]);
}

/** Cooldowns in his opponent's possessions, per move. Lives with the game being driven (a Reborn game is played in one go; a new game starts ready). */
export function createCooldowns() {
  const left = {};
  return {
    ready: (move) => !(own(left, move) > 0),
    left: (move) => own(left, move) || 0,
    /** One of his opponent's possessions has gone by. */
    tick: () => { for (const k of Object.keys(left)) if (left[k] > 0) left[k] -= 1; },
    start: (move) => { const m = own(MOVES, move); if (m) left[move] = m.cooldown; },
  };
}

/** The `sim.requestedDefense` object for one move. */
export function requestFor(playerId, req, me = null) {
  if (!isRecord(req)) return null;
  const move = safeRead(req, "move");
  const skill = typeof safeRead(req, "skill") === "string" ? req.skill : null;
  const boost = finiteOr(safeRead(req, "boost"), 0);
  const rating = (primary) => safeRead(me, primary) ?? safeRead(me, "rebound");
  // The box-out's delta is on the other side's chance (so negative) and scales with what he can do on the glass; the other two are the engine's own boosts.
  if (move === "box") return { playerId, id: move, kind: "box", skill, teamDelta: -boost * boxFactor(rating("defReb")) || 0 };
  // The offensive glass: his side's chance goes UP (positive), and he is the likelier one to get it (the weight the measurement used).
  if (move === "crash") return { playerId, id: move, kind: "crash", skill, teamDelta: boost * boxFactor(rating("offReb")) || 0, weight: 1.5 };
  const def = own(DEFENSE_MOVES, move);
  if (!def) return null; // an unknown move (or a gameplan-only one) arms no engine request
  return { playerId, id: move, skill, [def.field]: boost };
}

/** Which engine seam a move asks (offence or defence). */
export const moveEngine = (move) => own(MOVES, move)?.engine;

/** Fatigue a used move costs him, and the clamp the engine already uses (100). */
export const fatigueAfter = (fatigue, move) => Math.min(100, Math.max(0, finiteOr(fatigue, 0)) + (own(MOVES, move)?.fatigue ?? 0));

/**
 * Points per possession the move is worth right now, in the same currency as defense.js's `gamble` (stay home = 0).
 * `applies` is how likely the request is to be his to use at all (a press needs him to be the man on the ball; a rim needs a paint shot he guards): a starting
 * number from the measurement. A tired man pays for the fatigue, a tired man in foul trouble pays more (the rim move invites contact).
 */
export function moveValue(move, facts, options) {
  const gain = own(GAIN, move);
  if (!gain || !isRecord(options)) return 0; // an unknown move is worth the stay-home 0
  let boost = safeRead(options, "boost");
  const applies = safeRead(options, "applies");
  if (!Number.isFinite(boost) || !Number.isFinite(applies)) return 0;
  // The request names HIM as the man on the ball, so what he is worth there is his own steal rating too (defense.js prices the gamble the same way, 0.002 a point); the rim help is a block, so it is his block rating.
  // a box-out is worth what the engine's delta is worth with HIS rebounding behind it (boxFactor); the other two are worth their own rating on top of the boost
  const glass = move === "box" || move === "crash";
  const skill = glass ? 0 : (((finiteOr(safeRead(facts, move === "press" ? "stealRating" : "blockRating"), 0) || 50) - 50) * 0.002);
  if (glass) boost *= boxFactor(safeRead(facts, "reboundRating"));
  const tired = finiteOr(safeRead(facts, "fatigue"), 0) >= 70 ? 0.04 : 0;
  const trouble = 0.03 * Math.max(0, Math.min(6, finiteOr(safeRead(facts, "fouls"), 0)) - 3); // he guards more possessions than usual, so he fouls more (+0.08 a press, measured); past a foul-out there is no more of him to price
  const state = safeRead(facts, "state") === "chasing" ? 0.03 : safeRead(facts, "state") === "protecting" ? -0.02 : 0;
  return Math.round((gain(boost) * POSSESSION_VALUE * applies + skill - tired - trouble + state) * 1000) / 1000;
}

/** How likely a request is really his to use once the engine honours it (the request names the man): 79% of presses, 33% of rim helps (only a paint shot counts). */
export const APPLIES = Object.freeze({ press: 0.8, rim: 0.33, box: 0.43, crash: 0.43 }); // box: a board is taken on 43% of the possessions
