/**
 * Coach Personality 2.0, A5 (a): how the autopilot picks the standing offensive system, with the coach's own systems and common sense both in the room.
 *
 * `managedOffensePlan` (sim.js) still decides what the SITUATION asks for: each branch (chasing, protecting a lead, a jumbo opponent...) lists the systems that suit it,
 * best first. This module chooses among them with four things, so a coach's taste shapes the choice without overriding basketball sense:
 *   the situation     the position in that list (earlier = what the moment asks for first)
 *   the coach         his own special tactics are worth more (js/data/coaches.js specialTactics), his first one a little more
 *   the lineup        can the five on the floor RUN it (a hard gate for the five systems that need a specific kind of player), and how well they fit it
 *                     (the engine's own `lineupFit`, passed in as `fitOf`, so there is one fit yardstick)
 *   the opponent      a small push when the system hits a visible weakness (a soft rim, a slow team) and a small pull when it does not
 * plus a little stickiness for the system already standing, so the choice does not flip every pulse.
 * A system outside the coach's pool is never chosen (the pool is his own tactics plus balanced, as it has always been).
 * Pure: no sim, no randomness, so it is tested alone.
 */
import { clamp } from "../core/seededRandom.js";
import { isQualityCenter, isQualityPasser } from "../data/coaches.js";

export const RANK_STEP = 0.06;      // what each place down the situation's list costs
export const OWN_BONUS = 0.3;       // a tactic the coach owns
export const FIRST_OWN_BONUS = 0.06; // his first one (his signature)
export const STAY_BONUS = 0.12;     // the system already standing
export const FIT_SPAN = 60;         // lineupFit points that count as 1.0 (then clamped to +/- FIT_CAP): one archetype hit (5) is a nudge, two or three a real signal
export const FIT_CAP = 0.3;
const OPP_CAP = 0.15;
const UNLISTED_AT = 6;              // an own tactic the situation did not list ranks as if it stood this far down the list

/**
 * Tactic groups a coach-run offence plan may replace (B34). Everything else
 * (defense, rebounding, stance, team_state, pace_defense) is the player's
 * call and is never swapped away — by the managed assistant or, since AC4,
 * by the CPU coach either.
 */
export const AUTOPILOT_SWAPPABLE_GROUPS = new Set(["offense", "spacing", "pace_transition"]);

const avg = (xs) => xs.reduce((a, b) => a + (Number(b) || 0), 0) / Math.max(1, xs.length);
const num = (p, k) => Number(p?.[k]) || 50;
const pos = (p) => p?.playPos || p?.pos;

/** Can these five run the system at all? Only the systems that need a particular kind of player have a gate; every other one is runnable. */
export const EXECUTABLE = Object.freeze({
  // two real shooters to space the corners and a passer to find them
  corner: (five) => five.filter((p) => num(p, "three") >= 72).length >= 2 && five.some(isQualityPasser),
  // fast and fit enough to run all game
  transition: (five) => avg(five.map((p) => num(p, "speed"))) >= 64 && avg(five.map((p) => num(p, "stamina"))) >= 58,
  // someone with the size and touch to be a post option
  post_up: (five) => five.some(isQualityCenter) || five.some((p) => ["C", "PF"].includes(pos(p)) && num(p, "paint") >= 80),
  // a finisher in the lane, or two players who live there
  paint_attack: (five) => five.some((p) => ["C", "PF"].includes(pos(p)) && num(p, "paint") >= 75) || five.filter((p) => num(p, "paint") >= 80).length >= 2,
  // the spacing systems need the shooters to space with: three threats for five-out, two for pace-and-space, and small-ball is at most one true center
  five_out: (five) => five.filter((p) => num(p, "three") >= 68).length >= 3,
  pace_space: (five) => five.filter((p) => num(p, "three") >= 70).length >= 2,
  smallball: (five) => five.filter((p) => pos(p) === "C").length <= 1 && five.filter((p) => num(p, "three") >= 70).length >= 2,
  // two bigs who can really play together
  twin_towers: (five) => five.filter(isQualityCenter).length >= 2,
});

/** Whether the lineup on the floor can run `id` (true for a system with no gate). */
export const canRun = (id, five) => (EXECUTABLE[id] ? EXECUTABLE[id](five || []) : true);

/** -OPP_CAP..+OPP_CAP: does this system hit a weakness of the five it faces? 0 when the system has no matchup read or the opponent is unknown. */
export function matchupPush(id, oppFive) {
  if (!oppFive?.length) return 0;
  const rim = Math.max(...oppFive.map((p) => num(p, "block")));
  const perim = avg(oppFive.map((p) => num(p, "perimDef")));
  const speed = avg(oppFive.map((p) => num(p, "speed")));
  const bigs = oppFive.filter((p) => ["C", "PF"].includes(pos(p))).length;
  const read = {
    paint_attack: (rim - 65) * -0.01,        // a soft rim invites it, a shot-blocker punishes it
    post_up: (rim - 65) * -0.006,
    corner: (perim - 62) * -0.01,            // a loose perimeter gives corner threes
    transition: (speed - 64) * -0.01,        // a slow team cannot get back
    twin_towers: bigs <= 1 ? 0.1 : -0.05,    // against a team with no size, two towers rule the glass
  }[id];
  return clamp(read || 0, -OPP_CAP, OPP_CAP);
}

/**
 * Pick the standing system among `cands` (the situation's list, best first).
 * @param {string[]} cands tactic ids
 * @param {{ pool: Set<string>, coach: object, five: object[], oppFive?: object[], current?: string|null, fitOf: (id:string)=>number, stayBonus?: number }} ctx
 *        stayBonus (AC6) scales the standing-system stickiness inside [0.06, 0.18]; omitted = STAY_BONUS, the pre-AC6 choice.
 * @returns {string} always a candidate in the pool, or "balanced"
 */
export function chooseTactic(cands, { pool, coach, five, oppFive = null, current = null, fitOf, stayBonus = STAY_BONUS }) {
  const own = coach?.specialTactics || [];
  const base = fitOf("balanced");
  let best = "balanced";
  let bestScore = -Infinity;
  // The coach's own systems are always in the running, even where the situation did not list them: ranked below the listed ones, then lifted by being his.
  const unlisted = own.filter((id) => !cands.includes(id));
  const rankOf = (id) => { const at = cands.indexOf(id); return 1 - RANK_STEP * (at >= 0 ? at : Math.min(cands.length, UNLISTED_AT)); };
  [...cands, ...unlisted].forEach((id) => {
    if (id !== "balanced" && !pool.has(id)) return;
    if (!canRun(id, five)) return;
    let score = rankOf(id);
    if (own.includes(id)) score += OWN_BONUS + (own[0] === id ? FIRST_OWN_BONUS : 0);
    score += clamp((fitOf(id) - base) / FIT_SPAN, -FIT_CAP, FIT_CAP);
    score += matchupPush(id, oppFive);
    if (id === current) score += Number.isFinite(stayBonus) ? clamp(stayBonus, 0.06, 0.18) : STAY_BONUS;
    if (score > bestScore) { best = id; bestScore = score; }
  });
  return best;
}

/**
 * The neutral-score branch of the offence plan (no chase, no lead to protect,
 * no jumbo opponent): the situation list follows the five on the floor —
 * shooters space, bigs go inside, everyone else runs the general list — and
 * chooseTactic then reads the opponent's weak spots inside that list. Shared
 * by GameSim.offensePlanFor and the season scout panel, so the system the
 * panel says the opposing coach will open with is the one the engine picks.
 */
export function neutralTacticChoice({ pool, coach, five, oppFive = null, current = null, fitOf, stayBonus }) {
  const shooters = (five || []).filter((p) => (p.three || 50) >= 72).length;
  const bigs = (five || []).filter((p) => ["C", "PF"].includes(p.playPos || p.pos)).length;
  const cands = shooters >= 3
    ? ["smallball", "pace_space", "five_out", "corner", "motion", "balanced"]
    : bigs >= 2
      ? ["triangle", "grind", "horns", "princeton", "twin_towers", "post_up", "paint_attack", "balanced"]
      : ["motion", "pnr_spam", "balanced", "horns", "corner", "transition", "paint_attack", "post_up", "flex"];
  return chooseTactic(cands, { pool, coach, five, oppFive, current, fitOf, stayBonus });
}
