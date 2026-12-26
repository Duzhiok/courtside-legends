/**
 * B400-FA1: how a free agent chooses between clubs. Pure rules, no state of its own.
 *
 * A man picks the offer that reads best to HIS character: the ten needs of playerNeeds (GM1, B273) are his weights, and each club's offer is read on
 * five real facts about it -- how well it won last season, where he would stand in its rotation, what it pays against what he asks, how long the
 * deal is against the length he wants, and (for the user's club only) whether it keeps its promises. Nothing is invented: the record, the roster,
 * the salary and the promise ledger all exist already.
 *
 *   needs dimension(s)               club fact
 *   championship                     title    last season's win share
 *   financial                        money    salary offered / salary asked
 *   roleAmbition + development       role     his rank in that rotation if he joined
 *   stability                        stability  years offered / years he wants
 *   professionalism                  trust    promises kept / (kept + broken); a CPU club is a neutral 0.5
 *
 * The user and the CPU clubs go through the SAME functions and the SAME cap rule as signFreeAgent, so what the panel says is what the offseason does.
 */
import { clamp, hashSeed, seededStream } from "../core/seededRandom.js";
import { overall } from "../data/players.js";
import { termYears } from "../engine/contractTerms.js";
import { playerNeeds } from "../engine/playerNeeds.js";
import { SEASON_APRON, SEASON_MAX_ROSTER, SEASON_SALARY_CAP, playerSalary, teamPayroll } from "../engine/seasonMarket.js";

export const FA_TUNING = Object.freeze({
  /** The most rival offers a man weighs. */
  clubsPerMan: 3,
  /** A CPU club only bids for a man who would be one of its this-many best. */
  rotationRank: 8,
  /**
   * Below this the best offer is still not good enough for him: he stays in the pool, unsigned. Measured (scripts/measure/fa1-competition.mjs, real
   * leagues): a CPU club's best offer reads 0.54 at the 10th percentile, a bottom-third club's offer at his asking price 0.46 at the median -- so a
   * losing club has to pay up or be turned down, while the CPU clubs' own bids are all but untouched.
   */
  floor: 0.5,
  /** A deterministic tie-breaker per (man, club). The winner-vs-runner-up gap is 0.02-0.04 at the median, so it has to stay well under that. */
  jitter: 0.01,
  /** A gap in score no bigger than this reads "neck and neck" on the panel (about one decision in ten). */
  close: 0.01,
  /** The user may pay between these multiples of the asking price, in steps. */
  minRaise: 0.9,
  maxRaise: 1.3,
  raiseStep: 0.05,
  /** signFreeAgent's own rule: over the soft cap only a deal this small or smaller. */
  smallDeal: 90,
});

export const FACTOR_IDS = Object.freeze(["title", "money", "role", "stability", "trust"]);

const roleFactor = (rank) => (rank <= 1 ? 1 : rank <= 3 ? 0.85 : rank <= 5 ? 0.65 : rank <= FA_TUNING.rotationRank ? 0.4 : 0.15);

/** Each club's win share last season, 0.5 for one with no games. */
export function winPcts(standings) {
  const out = {};
  for (const [id, record] of Object.entries(standings && typeof standings === "object" ? standings : {})) {
    const games = (Number(record?.w) || 0) + (Number(record?.l) || 0);
    out[id] = games > 0 ? Number(record.w) / games : 0.5;
  }
  return out;
}

/** Promises kept over promises made; a club that has made none is neutral. */
export const trustOf = (kept, broken) => {
  const k = Math.max(0, Number(kept) || 0);
  const b = Math.max(0, Number(broken) || 0);
  return k + b > 0 ? k / (k + b) : 0.5;
};

/** 1 = he would be the club's best man. */
export const rankOn = (players, card) => 1 + (players || []).filter((other) => overall(other) > overall(card)).length;

/** Why a club cannot take this contract on, or null. The same three checks signFreeAgent makes. */
export function capRefusal(team, salary) {
  const pay = teamPayroll(team);
  if ((team?.players?.length || 0) >= SEASON_MAX_ROSTER) return "roster";
  if (pay + salary > SEASON_APRON) return "apron";
  if (pay >= SEASON_SALARY_CAP && salary > FA_TUNING.smallDeal) return "cap";
  return null;
}

/** What he asks, and the length he wants. */
export const askOf = (card) => ({ salary: playerSalary(card), years: termYears(card) });

/** The user's choices for a man: every multiple of his price from minRaise to maxRaise, and one to a year more than he wants. */
export function offerRange(card) {
  const ask = askOf(card);
  const steps = Math.round((FA_TUNING.maxRaise - FA_TUNING.minRaise) / FA_TUNING.raiseStep);
  const salaries = Array.from({ length: steps + 1 }, (_, i) => Math.round(ask.salary * (FA_TUNING.minRaise + i * FA_TUNING.raiseStep)));
  return { ask, salaries, years: Array.from({ length: ask.years + 1 }, (_, i) => i + 1) };
}

/** One club's offer, read on the five facts. `team` is read as it stands (the man is not on it yet). */
export function makeOffer({ card, teamId, team, winPct, salary, years, trust = 0.5 }) {
  const ask = askOf(card);
  const rank = rankOn(team?.players, card);
  return {
    teamId, salary, years, rank, winPct,
    factors: {
      title: clamp((winPct - 0.25) / 0.5, 0, 1),
      money: clamp((salary / ask.salary - 0.8) / 0.5, 0, 1),
      role: roleFactor(rank),
      stability: clamp(years / ask.years, 0, 1),
      trust,
    },
  };
}

/** How much each fact matters to him, from his character. */
export function factorWeights(card) {
  const dims = playerNeeds(card, { overall: overall(card) }).dims;
  return {
    title: dims.championship, money: dims.financial, role: (dims.roleAmbition + dims.development) / 2,
    stability: dims.stability, trust: dims.professionalism,
  };
}

/** His score for an offer, 0..1 (the weighted mean of the five facts) plus the tie-break. */
export function scoreOffer(card, offer, seed) {
  const weights = factorWeights(card);
  const total = FACTOR_IDS.reduce((sum, id) => sum + weights[id], 0);
  const base = FACTOR_IDS.reduce((sum, id) => sum + weights[id] * offer.factors[id], 0) / (total || 1);
  const noise = seededStream(hashSeed(`${seed}|${card.id}|${offer.teamId}`))() * 2 - 1;
  return base + noise * FA_TUNING.jitter;
}

/** The CPU clubs that would bid for him (room under the cap, he would be a rotation man), the best-reading few, each at his price and his years. */
export function cpuOffers(season, card, { records, taken = new Set(), seed }) {
  const ask = askOf(card);
  const offers = [];
  for (const [teamId, team] of Object.entries(season.teams || {})) {
    if (teamId === season.userTeamId || taken.has(teamId) || capRefusal(team, ask.salary)) continue;
    if (rankOn(team.players, card) > FA_TUNING.rotationRank) continue;
    const offer = makeOffer({ card, teamId, team, winPct: records?.[teamId] ?? 0.5, salary: ask.salary, years: ask.years });
    offers.push({ ...offer, score: scoreOffer(card, offer, seed) });
  }
  return offers.sort((a, b) => b.score - a.score || a.teamId.localeCompare(b.teamId)).slice(0, FA_TUNING.clubsPerMan);
}

/** The fact that moved him most toward the winner over the runner-up (or, with no runner-up, that he liked best about it). */
function leadingReason(card, winner, second) {
  const weights = factorWeights(card);
  const gain = (id) => weights[id] * (winner.factors[id] - (second ? second.factors[id] : 0));
  return [...FACTOR_IDS].sort((a, b) => gain(b) - gain(a) || FACTOR_IDS.indexOf(a) - FACTOR_IDS.indexOf(b))[0];
}

/**
 * He chooses. `offers` already carry their score. Returns the winner (null when even the best is under the floor), the runner-up, the margin between
 * them, and the reason he gave.
 */
export function decide(card, offers) {
  const ranked = [...offers].sort((a, b) => b.score - a.score || a.teamId.localeCompare(b.teamId));
  const [best, second] = ranked;
  if (!best || best.score < FA_TUNING.floor) return { winner: null, second: best ?? null, margin: 0, reason: null, ranked };
  return { winner: best, second: second ?? null, margin: second ? best.score - second.score : best.score, reason: leadingReason(card, best, second), ranked };
}
