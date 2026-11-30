/**
 * Active skills 2.0, first slice (AS2 + AS3): the ordinary skill a defender can ask for. Not a signature move (those keep their shared 2 a game) and not Star Surge
 * (that has its own meter): an ordinary active skill is paid for with STAMINA and a COOLDOWN, nothing else.
 *
 *   press  (thief, lockdown, sticky_wrap)        - harass the ball handler: the steal chance of the possession goes up by the skill's boost.
 *   rim    (rim_protector, block_artist)         - meet the shot at the rim: the block chance goes up by the boost, ONLY on a paint shot he is guarding.
 *
 * The engine seam is `sim.requestedDefense` (js/engine/sim.js). It reports `defenseUsed` only when the move was really his to make (he was the defender; for the rim, the
 * shot was in the paint), and only then do the fatigue and the cooldown below get charged - a request that never reached him costs nothing, like a refused signature.
 * The lever is exact (the engine ADDS the boost to the probability); what a run tells is how often a request is his to use and how likely a steal / a block is without
 * one: scripts/measure/active-defense.mjs. Starting numbers, not calibrated: tests pin directions and the price rules, never magnitudes.
 */
export const DEFENSE_MOVES = Object.freeze({
  press: Object.freeze({ id: "press", field: "stealBoost", fatigue: 5, cooldown: 8 }),
  rim: Object.freeze({ id: "rim", field: "blockBoost", fatigue: 5, cooldown: 8 }),
});

/** Which skill gives which move, and how big its boost is (the same order of size as the signature procs it sits beside: glove 0.04, chase_down_block 0.22 on a paint shot). */
export const ACTIVE_DEFENSE = Object.freeze({
  thief: Object.freeze({ move: "press", boost: 0.1 }),
  lockdown: Object.freeze({ move: "press", boost: 0.08 }),
  sticky_wrap: Object.freeze({ move: "press", boost: 0.08 }),
  rim_protector: Object.freeze({ move: "rim", boost: 0.12 }),
  block_artist: Object.freeze({ move: "rim", boost: 0.16 }), // a bigger number buys nothing: the engine caps a paint block at 0.20 (calcBlockChance), measured 0.12 / 0.20 / 0.26 -> +0.08 / +0.08 / +0.09 a use
});

/** A steal or a block is worth about a possession turned over; this is the points a successful one swings (the engine's league average is 1.05 a possession). */
const POSSESSION_VALUE = 1.05;
/**
 * What a USED move buys, measured (scripts/measure/active-defense.mjs, 8 seeds x 6 games, same game twice). Press: +0.17 steals at +0.10 (1.7 per unit of boost: the man
 * named to the ball is a better thief than the average pick); on the possession itself the opponent scored 0.76 (a normal one is 1.05). Rim help: +0.08 blocks whatever the
 * boost (the engine caps a paint block at 0.20), so it is a flat number, and a small one.
 */
export const GAIN = Object.freeze({ press: (boost) => 1.7 * boost, rim: () => 0.08 });

/** The moves a player owns, one per kind: the strongest skill for it. [{ move, skill, boost }], press before rim. Unknown skills and duplicates are ignored. */
export function defenseMovesOf(skills = []) {
  const best = {};
  for (const id of skills || []) {
    const a = ACTIVE_DEFENSE[id];
    if (a && (!best[a.move] || a.boost > best[a.move].boost)) best[a.move] = { move: a.move, skill: id, boost: a.boost };
  }
  return ["press", "rim"].filter((m) => best[m]).map((m) => best[m]);
}

/** Cooldowns in his opponent's possessions, per move. Lives with the game being driven (a Reborn game is played in one go; a new game starts ready). */
export function createCooldowns() {
  const left = {};
  return {
    ready: (move) => !(left[move] > 0),
    left: (move) => left[move] || 0,
    /** One of his opponent's possessions has gone by. */
    tick: () => { for (const k of Object.keys(left)) if (left[k] > 0) left[k] -= 1; },
    start: (move) => { left[move] = DEFENSE_MOVES[move].cooldown; },
  };
}

/** The `sim.requestedDefense` object for one move. */
export const requestFor = (playerId, { move, skill, boost }) => ({ playerId, id: move, skill, [DEFENSE_MOVES[move].field]: boost });

/** Fatigue a used move costs him, and the clamp the engine already uses (100). */
export const fatigueAfter = (fatigue, move) => Math.min(100, (Number(fatigue) || 0) + DEFENSE_MOVES[move].fatigue);

/**
 * Points per possession the move is worth right now, in the same currency as defense.js's `gamble` (stay home = 0).
 * `applies` is how likely the request is to be his to use at all (a press needs him to be the man on the ball; a rim needs a paint shot he guards): a starting
 * number from the measurement. A tired man pays for the fatigue, a tired man in foul trouble pays more (the rim move invites contact).
 */
export function moveValue(move, facts, { boost, applies }) {
  // The request names HIM as the man on the ball, so what he is worth there is his own steal rating too (defense.js prices the gamble the same way, 0.002 a point).
  const skill = move === "press" ? ((Number(facts.stealRating) || 50) - 50) * 0.002 : 0;
  const tired = facts.fatigue >= 70 ? 0.04 : 0;
  const trouble = 0.03 * Math.max(0, facts.fouls - 3); // he guards more possessions than usual, so he fouls more (+0.08 a press, measured)
  const state = facts.state === "chasing" ? 0.03 : facts.state === "protecting" ? -0.02 : 0;
  return Math.round((GAIN[move](boost) * POSSESSION_VALUE * applies + skill - tired - trouble + state) * 1000) / 1000;
}

/** How likely a request is really his to use once the engine honours it (the request names the man): 79% of presses, 33% of rim helps (only a paint shot counts). */
export const APPLIES = Object.freeze({ press: 0.8, rim: 0.33 });
