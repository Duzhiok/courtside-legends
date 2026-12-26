/**
 * B234 B: spend fragments on a bigger summer.
 *
 * The summer (development.js) is where most growth is bought, and it already has a place for outside boosts (BOOST_SOURCE_CAP, combineGrowthBoosts): a fragment
 * source is one more entry there. Bought once a season, it adds SUMMER_BOOST to the summer's budget; it scales the points, never a ceiling (combineGrowthBoosts
 * and developOffseason guarantee that), and it buys nothing a hero with a real next-season card would use, so it is refused for him instead of being wasted.
 *
 * The price follows what the boost is worth, which is the age budget (scripts/measure/summer-boost.mjs): +10% is about +2.9 rating steps at 19-21, +0.9 at 25-27,
 * +0.5 at 28-30, so about 5 fragments a step. Pure: the state is returned, never edited.
 */
import { BOOST_SOURCE_CAP } from "./development.js";
import { fragmentLedger } from "./fragments.js";

/** The budget bonus one purchase adds (the whole of the fragment source's cap). */
export const SUMMER_BOOST = BOOST_SOURCE_CAP.fragments;

/** Price by the age he is at when he buys: [{ maxAge, price }], the first row he fits. */
export const SUMMER_BOOST_PRICES = Object.freeze([
  Object.freeze({ maxAge: 23, price: 16 }),
  Object.freeze({ maxAge: 27, price: 8 }),
  Object.freeze({ maxAge: Infinity, price: 3 }),
]);

/** An unknown age prices like a prime-age hero, as developOffseason treats it. */
const DEFAULT_AGE = 26;

export function summerBoostPrice(age) {
  const a = Number.isFinite(age) && age >= 0 ? age : DEFAULT_AGE;
  return SUMMER_BOOST_PRICES.find((row) => a <= row.maxAge).price;
}

/** What the ledger adds to this summer's boosts (0 when none was bought): the input `combineGrowthBoosts({ fragments })` takes. */
export const summerBoostBonus = (reborn) => (fragmentLedger(reborn).summerBoost ? SUMMER_BOOST : 0);

/**
 * Why the boost can't be bought now (null when it can): `applies` is whether this summer's development applies to him at all (`seasonDevelopment(...) !== null`:
 * false for a hero whose next real card brings its own growth), `age` his card's age, `gain` (optional) what the boost would add: { points, steps }, `no-gain` when it adds nothing.
 */
// B448: corrupt-input guards. Only a real `true` applies, only a gain with
// real finite points/steps counts as a preview; anything else reads as the
// existing no-summer-growth / no-gain-given shapes, never a purchasable boost.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const field = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const cleanGain = (gain) => {
  const points = field(gain, "points");
  const steps = field(gain, "steps");
  return Number.isFinite(points) && Number.isFinite(steps) ? { points, steps } : null;
};
const cleanOpts = (opts) => ({ applies: field(opts, "applies") === true, age: field(opts, "age"), gain: cleanGain(field(opts, "gain")) });

export function summerBoostBlocker(reborn, opts) {
  const { applies, age, gain } = cleanOpts(opts);
  if (!applies) return "no-summer-growth";
  const ledger = fragmentLedger(reborn);
  if (ledger.summerBoost) return "already";
  if (gain && gain.points <= 0 && gain.steps <= 0) return "no-gain";   // `gain` (reborn/summerGain.js) is given where the season is played: a boost that buys nothing is not sold
  return ledger.balance < summerBoostPrice(age) ? "short" : null;
}

/** What a panel needs to draw the offer: { price, bought, blocker, gain }. */
export function summerBoostOffer(reborn, opts) {
  const { applies, age, gain } = cleanOpts(opts);
  return { price: summerBoostPrice(age), bought: fragmentLedger(reborn).summerBoost, blocker: summerBoostBlocker(reborn, { applies, age, gain }), gain };
}

/** Spend the price: this season's summer budget grows by SUMMER_BOOST. Returns a new reborn state; throws when blocked. */
export function buySummerBoost(reborn, opts) {
  const { applies, age, gain } = cleanOpts(opts);
  const blocker = summerBoostBlocker(reborn, { applies, age, gain });
  if (blocker) throw new Error(`summer boost unavailable: ${blocker}`);
  const ledger = fragmentLedger(reborn);
  let next;
  try { next = structuredClone(reborn); } catch { next = null; }
  if (!isRecord(next) || !isRecord(next.player)) throw new Error("summer boost unavailable: unknown");
  next.player.fragments = { ...ledger, balance: ledger.balance - summerBoostPrice(age), summerBoost: true };
  return next;
}
