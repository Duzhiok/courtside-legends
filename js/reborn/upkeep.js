/**
 * B234 P1: veteran upkeep, a fragment sink for the heroes the summer boost barely helps.
 *
 * A veteran's summer budget is 3-5 points while his body slides about 10 a year, so the free `maintain` plan (development.js) holds back MAINTENANCE_RELIEF (30%) of
 * the next season's slide. Fragments buy it up to UPKEEP_RELIEF (50%) for that one summer, once a season. Never to 100%: that would delete ageing instead of slowing it
 * (measured, scripts/measure/upkeep-relief.mjs: today's 0.3 holds ~3 body points a summer, 0.5 holds 4-8, 1.0 holds 9-12 = the whole slide).
 * It only works under the `maintain` plan, so it is bought where that plan is chosen (the contract panel), never in advance; a plan switched away keeps the purchase
 * waiting (it is paid for the summer, not for the plan). Pure: the state is returned, never edited.
 */
import { DIRECTIONS, MAINTENANCE_RELIEF, directionTargets } from "./development.js";
import { fragmentLedger } from "./fragments.js";

/** The relief share a bought upkeep gives (above MAINTENANCE_RELIEF, below the whole slide). */
export const UPKEEP_RELIEF = 0.5;

/** Price by the age he was this season, by what the extra relief is worth (about 5 fragments per body point held): [{ maxAge, price }]. */
export const UPKEEP_PRICES = Object.freeze([
  Object.freeze({ maxAge: 29, price: 8 }),
  Object.freeze({ maxAge: 32, price: 15 }),
  Object.freeze({ maxAge: Infinity, price: 25 }),
]);

const DEFAULT_AGE = 30;

export function upkeepPrice(age) {
  const a = Number.isFinite(age) ? age : DEFAULT_AGE;
  return UPKEEP_PRICES.find((row) => a <= row.maxAge).price;
}

/** The relief share this summer's development uses: the bought one, or the free one. The input `developOffseason({ relief })` takes. */
export const upkeepRelief = (reborn) => (fragmentLedger(reborn).upkeep ? UPKEEP_RELIEF : MAINTENANCE_RELIEF);

/** Why the upkeep can't be bought now (null when it can): `not-maintain` (the plan that uses it is not chosen, or he is too young for it), `already`, `short`. */
export function upkeepBlocker(reborn, { plan, age }) {
  if (plan?.direction !== DIRECTIONS.maintain.id || !directionTargets(plan, age)) return "not-maintain";
  const ledger = fragmentLedger(reborn);
  if (ledger.upkeep) return "already";
  return ledger.balance < upkeepPrice(age) ? "short" : null;
}

/** Spend the price: this summer's maintenance holds UPKEEP_RELIEF of the slide. Returns a new reborn state; throws when blocked. */
export function buyUpkeep(reborn, { plan, age }) {
  const blocker = upkeepBlocker(reborn, { plan, age });
  if (blocker) throw new Error(`upkeep unavailable: ${blocker}`);
  const ledger = fragmentLedger(reborn);
  const next = structuredClone(reborn);
  next.player.fragments = { ...ledger, balance: ledger.balance - upkeepPrice(age), upkeep: true };
  return next;
}

/** What the plan panel needs to draw the offer: { price, bought, blocker }. */
export function upkeepOffer(reborn, { plan, age }) {
  return { price: upkeepPrice(age), bought: fragmentLedger(reborn).upkeep, blocker: upkeepBlocker(reborn, { plan, age }) };
}
