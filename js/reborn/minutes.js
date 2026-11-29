// B160 C3b: a hero's minutes are real minutes: what he is given beyond what the roster data would give him comes out of the men who play
// his position. Only that direction: a hero asked for LESS than the roster gives him does not hand minutes to his rivals (measured: that
// squeezed every low-tier hero further and cut the games with a coach's call from 36% to 11%). A pure budget over the TARGET minutes of one team's cards; the engine's own rotation (lineup seating, fatigue, garbage time) then
// plays them out, so this adds no second rotation system and no ability gate: trust still sets the role, the role sets his target.
//
// Why targets: measured on a real team, raising a guard's target from 4 to 30 moved his real minutes 4 -> 18 and took them from the
// BIGS (92.6 -> 82.5) while his position rivals' minutes did not move at all (124 -> 125). With this budget the same change leaves the
// bigs whole and takes the same minutes from the rivals (125 -> 112), with the team's total unchanged.
import { PLAYER_ROLES, inferPlayerRole, staminaMinuteCap, suggestTargetMinutes } from "../data/playerMinutes.js";
import { overall } from "../data/players.js";
import { coversPosition } from "./availability.js";

/** No rival is squeezed below this: a man who is in the rotation stays in it. */
export const MIN_RIVAL_TARGET = 6;
/** A rival at a neighbouring position (SG for a PG) gives and takes half as much as one at his own. */
export const NEIGHBOUR_WEIGHT = 0.5;

/** The minutes the roster data itself would give this card: what his own production earns, before Reborn's trust sets a role. */
export const defaultTargetOf = (card) => PLAYER_ROLES[inferPlayerRole({ ...card, roleExpectation: undefined })]?.wantMin ?? 12;

const targetOf = (c) => (Number.isFinite(c.targetMinutes) ? c.targetMinutes : suggestTargetMinutes(c));

/**
 * @param {object[]} cards      the team's cards (present players only: an absent man is simply not in the list)
 * @param {object}   hero       his card ({ id, pos })
 * @param {number}   heroTarget the minutes his role asks for tonight
 * @param {number}   baseline   the minutes the roster data would give him (defaultTargetOf)
 * @returns {{ cards: object[], delta: number, asked: number, moved: number, shortfall: number, moves: {id, name, from, to}[] }}
 *   `asked`: the target he really has once his stamina cap is applied;
 *   `cards`: the same list, rivals cloned with new targets (nobody is mutated); `delta`: minutes he gained over the baseline (never negative);
 *   `moved`: how many of them rivals really gave up; `shortfall`: the part nobody at his position could (it comes out of the rest of
 *   the team as it always did).
 */
export function reallocateMinutes(cards, hero, heroTarget, baseline) {
  // The engine caps a man's target at what his legs allow (gameplan.js), so that is what he really asks for: budgeting the role's 30 for a
  // man capped at 24 would take six minutes too many from his rivals.
  const asked = Math.min(heroTarget, staminaMinuteCap(hero));
  const delta = Math.max(0, Math.round(asked - baseline));
  const none = { cards, delta, asked, moved: 0, shortfall: delta, moves: [] };
  if (!delta) return none;
  const rivals = cards.filter((c) => c.id !== hero.id && coversPosition(hero.pos, c.pos));
  if (!rivals.length) return none;
  const weight = (c) => (c.pos === hero.pos ? 1 : NEIGHBOUR_WEIGHT) * targetOf(c);
  const room = (c) => targetOf(c) - MIN_RIVAL_TARGET;
  // Water-filling: share what is left by weight, cap each rival at what he can give or take, and share the remainder again.
  const share = Object.fromEntries(rivals.map((c) => [c.id, 0]));
  let left = delta;
  for (let pass = 0; pass < rivals.length && left > 1e-9; pass++) {
    const open = rivals.filter((c) => room(c) - share[c.id] > 1e-9);
    if (!open.length) break;
    const total = open.reduce((s, c) => s + weight(c), 0);
    let used = 0;
    for (const c of open) {
      const part = Math.min((left * weight(c)) / total, room(c) - share[c.id]);
      share[c.id] += part;
      used += part;
    }
    left -= used;
  }
  // Whole minutes, and the sum is kept: round each share down and hand the leftover minutes to the biggest remainders.
  const whole = Object.fromEntries(rivals.map((c) => [c.id, Math.floor(share[c.id] + 1e-9)]));
  let spare = Math.round(Object.values(share).reduce((s, v) => s + v, 0)) - Object.values(whole).reduce((s, v) => s + v, 0);
  for (const c of [...rivals].sort((a, b) => (share[b.id] % 1) - (share[a.id] % 1))) {
    if (spare <= 0) break;
    if (share[c.id] - whole[c.id] > 1e-9 && room(c) - whole[c.id] >= 1) { whole[c.id] += 1; spare -= 1; }
  }
  const moves = [];
  const next = cards.map((c) => {
    const m = whole[c.id];
    if (!m) return c;
    const from = targetOf(c);
    const to = from - m;
    moves.push({ id: c.id, name: c.name, from, to });
    return { ...c, targetMinutes: to };
  });
  const moved = moves.reduce((s, m) => s + (m.from - m.to), 0);
  return { cards: next, delta, asked, moved, shortfall: delta - moved, moves };
}

/**
 * Who starts: the five best, and a hero at the starter tier who is not among them takes the place of the man who actually plays his
 * position (his own position first, then a neighbour; the weakest of those), not simply the fifth best of the five. When nobody in the
 * five covers his position (a lineup of bigs for a guard) it is the weakest, as it always was.
 */
export function seatStarter(five, cards, hero) {
  if (five.includes(hero.id)) return five;
  const byId = new Map(cards.map((c) => [c.id, c]));
  const fits = five.map((id) => byId.get(id)).filter((c) => c && coversPosition(hero.pos, c.pos));
  const weakest = (list) => list.reduce((a, b) => (overall(b) < overall(a) ? b : a));
  const same = fits.filter((c) => c.pos === hero.pos);
  const out = same.length ? weakest(same) : fits.length ? weakest(fits) : null;
  const next = [...five];
  next[out ? next.indexOf(out.id) : next.length - 1] = hero.id;
  return next;
}
