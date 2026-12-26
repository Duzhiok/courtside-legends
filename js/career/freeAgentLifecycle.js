/**
 * B401: a free agent's life across seasons (pure rules; nothing here reads or writes a save).
 *
 * The free-agent pool is rebuilt every offseason from unused cards, and that is fine for the filler: the filler has no story. A man who WALKED (B278)
 * or went unsigned has one, and without this he would vanish at the next rebuild. A man is "carried" when his card says since which season he has
 * been free (`freeSince`); the rebuilt filler and the carried men together make the shelf.
 *
 * A year of unsigned life reuses the engine's own clock and nothing else: `advanceFreeAgentOneYear` (the real next card or the age curve, with no
 * growth credited because no game or training backed it), `retiresAfterYear` (the same retirement rule rosters use), and the club's renewal price
 * rule with no production line. No second growth engine. The only thing added is that a man who stays unsigned asks a little less each year.
 */
import { overall } from "../data/players.js";
import { advanceFreeAgentOneYear, computeRenewalSalary, priorSalary, retiresAfterYear } from "../engine/develop.js";

/** UNCALIBRATED: the ask falls this much for every full year he has been unsigned, never below the floor (share of the renewal price). */
export const FREE_TUNING = Object.freeze({ askDecayPerYear: 0.92, askFloor: 0.6 });

const asList = (value) => (Array.isArray(value) ? value : []);
const isCard = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Carried = a free agent with a story: the card says which season he became free. */
export const isCarried = (card) => isCard(card) && card.freeSince != null && card.freeSince !== "" && Number.isFinite(Number(card.freeSince));

/** A man whose deal is gone: free from his card's own season (a leaver's card is already the new season's). Already carried stays as he is. */
export function markFree(card, season = card?.season) {
  const free = { ...card };
  delete free.contract;
  if (!isCarried(free) && Number.isFinite(Number(season))) free.freeSince = Number(season);
  return free;
}

/** A man who signed is a player again. */
export function markSigned(card) {
  const signed = { ...card };
  delete signed.freeSince;
  delete signed.yearsFree;
  return signed;
}

/** What he asks after `yearsFree` unsigned years, given the price the club's own rule puts on his new card. */
export const askAfter = (price, yearsFree) => Math.max(0, Math.round(price * Math.max(FREE_TUNING.askFloor, FREE_TUNING.askDecayPerYear ** Math.max(0, yearsFree))));

/**
 * One offseason for the pool. Carried men get a year older (one year of no-play ageing), retire by the rosters' rule, or are re-priced;
 * filler is handed back untouched for the caller to throw away and rebuild. Never mutates the input; a card that cannot be advanced stays as he was
 * (nobody is lost to a bad card). Returns { carried, retired, filler }.
 */
export function rolloverFreeAgents(pool, { rng = Math.random } = {}) {
  const carried = [];
  const retired = [];
  const filler = [];
  for (const entry of asList(pool)) {
    if (!isCard(entry)) continue;
    if (!isCarried(entry)) { filler.push(entry); continue; }
    const beforeOvr = overall(entry);
    const aged = advanceFreeAgentOneYear(entry, { rng });
    if (!isCard(aged) || aged === entry) { carried.push(entry); continue; }
    if (retiresAfterYear(aged, entry)) { retired.push(aged); continue; }
    const yearsFree = Math.max(0, Number(aged.season) - Number(entry.freeSince));
    const price = computeRenewalSalary(aged, { beforeOvr, beforeSalary: priorSalary(entry), stats: null }).salary;
    delete aged.contract;
    aged.freeSince = Number(entry.freeSince);
    aged.yearsFree = yearsFree;
    aged.salary = askAfter(price, yearsFree);
    carried.push(aged);
  }
  return { carried, retired, filler };
}

/** The shelf: the carried men first, then the rebuilt filler without any namesake of a carried man (his own card wins over the pool's card of the same man). */
export function shelf(carried, rebuilt) {
  const kept = asList(carried).filter(isCard);
  const names = new Set(kept.map((card) => card.bref));
  return [...kept, ...asList(rebuilt).filter((card) => isCard(card) && !names.has(card.bref))];
}
