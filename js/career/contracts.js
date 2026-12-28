/**
 * GM4-S1 (B278): the one answer a man gives when his contract runs out: "do I stay?" Pure rules, no state of its own. (What a contract IS -- years
 * left, when it is up, what a free agent signs -- is engine/contractTerms.js: the market and the development step need that half.)
 *
 * Behind `?exp=contracts`, and only for a career that was CREATED with it on. A man on the user's club answers; the CPU clubs renew everyone, as they
 * always have, but now into a real contract with years on it, so a man they trade to you arrives with a deal that can expire.
 *
 * His answer is read off the same things the locker-room talks read, so a talk you turned down is exactly what walks him out the door:
 *  - a promise you broke to him this season (unless a later promise to him was kept: you made it good);
 *  - a title-minded man on a club that finishes under .450 (unless a reinforcement promise this season was kept: the club delivered its plan);
 *  - a man whose own character is about growing and who plays under 60% of what the men at his team rank get in this league this season (roleGap, B401;
 *    unless a minutes promise to him was kept). The talk still reads the fixed minutes lines: a man can walk over this without having asked first (open).
 * Everyone else stays at his market price: a money-minded man asks 15% more, a loyal one takes 10% less. Nothing here can raise an attribute or
 * touch the game: it moves who is on the roster and what he costs.
 */
import { contractYears, newContract, termYears } from "../engine/contractTerms.js";
import { standsOutFor } from "../engine/playerNeeds.js";
import { rankedRoster, roleGap, teamGames, winPct } from "./lockerRoom.js";

export const CONTRACT_TUNING = Object.freeze({
  minTeamGames: 20, // before this a record or a minutes line is noise: the panel says it is too early
  losingPct: 0.45, // a title-minded man does not stay on a club that finishes under this
  financialMarkup: 1.15, // a money-minded man asks this much more
  loyalDiscount: 0.9, // a loyal man takes this much of it
  reluctantMarkup: 1.15, // a man who would walk but the roster cannot spare stays, at a price
});

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : fallback);

/**
 * His answer when his contract runs out. `promises` are the club's locker-room promises as the board shows them (settled, or due and not yet
 * written down). Before the record means anything, `early` is true and he is not judged.
 * @returns {{ stays: boolean, early: boolean, markup: number, years: number, tags: string[], reasons: object[] }}
 *   tags: "financial" | "loyal" (what moves his price); reasons: why he will not stay ({code: "broken" | "losing" | "benched", ...}).
 */
export function contractStance({ season, player, roster, promises = [] } = {}) {
  // No player, no judgement: the existing early shape, never a throw (B324).
  if (!player || typeof player !== "object") return { stays: true, early: true, markup: 1, years: 0, tags: [], reasons: [] };
  const years = termYears(player);
  if (teamGames(season) < CONTRACT_TUNING.minTeamGames) return { stays: true, early: true, markup: 1, years, tags: [], reasons: [] };

  const record = season.standings?.[season.userTeamId];
  const thisSeason = (Array.isArray(promises) ? promises : []).filter((entry) => entry?.madeYear === season.year);
  const mine = thisSeason.filter((entry) => entry.bref === player.bref);
  const reasons = [];

  // Broken to him, and not made good: a kept promise to him made AFTER the broken one.
  const unrepaired = mine.find((lost) => lost.status === "broken" && !mine.some((kept) => kept.status === "fulfilled" && kept.madeGame > lost.madeGame));
  if (unrepaired) reasons.push({ code: "broken", kind: unrepaired.kind });

  // The plan is the club's, not one man's: a reinforcement kept to whoever asked answers every title-minded man.
  const planKept = thisSeason.some((entry) => entry.kind === "reinforce" && entry.status === "fulfilled");
  if (standsOutFor(player, "championship") && winPct(record) < CONTRACT_TUNING.losingPct && !planKept) {
    reasons.push({ code: "losing", w: num(record?.w), l: num(record?.l) });
  }

  if (standsOutFor(player, "development")) {
    const gap = roleGap(season, player, rankedRoster(roster).findIndex((entry) => entry.bref === player.bref));
    if (gap?.short && !mine.some((entry) => entry.kind === "minutes" && entry.status === "fulfilled")) {
      reasons.push({ code: "benched", actual: gap.actual, wanted: gap.wanted });
    }
  }

  const stays = reasons.length === 0;
  if (stays && standsOutFor(player, "financial")) return { stays, early: false, markup: CONTRACT_TUNING.financialMarkup, years, tags: ["financial"], reasons };
  if (stays && standsOutFor(player, "loyalty")) return { stays, early: false, markup: CONTRACT_TUNING.loyalDiscount, years, tags: ["loyal"], reasons };
  return { stays, early: false, markup: 1, years, tags: [], reasons };
}

/**
 * The deal a man signs when his contract runs out, or null when he walks. `card` is his new-season card carrying the price the club's own renewal rule
 * just gave him (`card.salary`). The CPU renews everyone; a man on the user's club answers by his `stance`.
 */
export function renewedContract(card, { year, seed, stance = null } = {}) {
  if (!card || typeof card !== "object") return null;
  if (stance && !stance.stays) return null;
  // A corrupt markup (NaN/Infinity/string/<=0) is no markup, never a NaN or
  // infinite salary; corrupt years fall back to the market term (B324).
  const markup = Number.isFinite(stance?.markup) && stance.markup > 0 ? stance.markup : 1;
  const salary = Math.max(1, Math.round(num(card.salary) * markup));
  const years = Number.isInteger(stance?.years) && stance.years >= 1 ? stance.years : contractYears(card, seed, `renew-${year}`);
  return newContract({ year, years, salary });
}
