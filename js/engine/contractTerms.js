/**
 * GM4-S1 (B278): what a contract IS in a season that plays by the rule -- how many seasons are left on a deal, when it is up, what a free agent signs.
 * Pure rules, no state of its own. Whether a man on the user's club STAYS when his deal runs out is career/contracts.js: that reads the locker room
 * and the record, which the engine does not know about. This file is the half the engine needs (the market signs men; the development step ages deals).
 *
 * Behind `?exp=contracts`, and only for a career that was CREATED with it on: such a season carries `contractRule`, and nothing here is read for a
 * save without it. Until now a deal that ran out was simply repriced by the club and the man stayed (his years hit 0 and stayed at 0).
 */
import { hashSeed, seededStream } from "../core/seededRandom.js";
import { resolvedAge } from "../data/playerAge.js";
import { standsOutFor } from "./playerNeeds.js";

/** The name a season carries when it plays by these rules. */
export const CONTRACT_RULE = "gm4-s1";

// Seasons a deal has left when the league is built (and the length of one a club renews into), by age: the young are signed long, veterans short.
const YEAR_BANDS = [
  [24, [2, 3, 4]],
  [29, [1, 2, 3, 4]],
  [33, [1, 2, 3]],
  [Infinity, [1, 2]],
];

/** Seasons left on a deal for this man, the same every time for the same (seed, man, tag): no random stream is consumed. */
export function contractYears(card, seed, tag = "start") {
  const band = YEAR_BANDS.find(([maxAge]) => resolvedAge(card) <= maxAge)[1];
  return band[Math.floor(seededStream(hashSeed(`${seed}|${card.bref}|${tag}`))() * band.length)];
}

/** A new deal. `signedYear` is the season it was signed in: the year's own offseason step skips a man signed this year, so he is not counted a year early. */
export const newContract = ({ year, years, salary }) => ({ kind: "standard", signedYear: Number(year), salary, years, yearsRemaining: years });

/**
 * Switch the rule on for a freshly built league, IN PLACE (the season and the career's season are one object). Every man without a deal gets one with
 * seasons left drawn from his age band; a drafted rookie keeps his rookie-scale deal. Idempotent.
 * @param {(card: object) => number} salaryOf the salary he is paid now (the market's own reading of the card)
 */
export function stampContracts(season, seed, salaryOf) {
  season.contractRule = CONTRACT_RULE;
  for (const team of Object.values(season.teams || {})) {
    for (const card of team.players || []) {
      if (card.contract && typeof card.contract === "object") continue;
      const years = contractYears(card, seed);
      card.contract = newContract({ year: Number(season.year) - 1, years, salary: salaryOf(card) });
    }
  }
  return season;
}

/** Does his deal end with the season being played? Mirrors the development step: a man signed this year skips this year's step, so he is not up. */
export function isExpiring(card, year) {
  const deal = card?.contract;
  return Number(deal?.yearsRemaining) === 1 && deal?.signedYear !== Number(year);
}

/** How long a deal he would sign runs: a young man wants a long one, a veteran a short one; a man who values stability asks one year more. */
export function termYears(card) {
  const age = resolvedAge(card);
  const base = age <= 25 ? 4 : age <= 29 ? 3 : age <= 33 ? 2 : 1;
  return base + (base > 1 && standsOutFor(card, "stability") ? 1 : 0);
}

/** The deal a man signs as a free agent in a season that plays by the rule: the length he asks for, at the salary he is paid. */
export const signingContract = (card, { year, salary }) => newContract({ year, years: termYears(card), salary });
