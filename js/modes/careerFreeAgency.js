/**
 * B400-FA1: the free-agent window of a career that plays by contracts (`?exp=contracts`): the men who walked out of their clubs this summer, the offers
 * the CPU clubs make for them, the user's own offers, and the settling of all of it before the first game.
 *
 * Saved state is `management.freeAgency = {year, status, candidates, records, offers, results}`:
 *  - candidates: [{id, from}] the men who walked and the club they walked from (the CPU clubs do not bid for the man who just turned them down);
 *  - records:    each club's win share the season that just ended (the standings have reset, and the men choose on them);
 *  - offers:     the user's offers so far, {[id]: {salary, years}};
 *  - results:    what happened to each man once the window closed.
 * What the CPU clubs offer is never stored: it is read off the real rosters and payrolls (career/freeAgency.js), the panel and the settling
 * asking the same code, so what you were told is what happens.
 */
import { requireCapability } from "../career/careerGuards.js";
import { FA_TUNING, askOf, capRefusal, cpuOffers, decide, makeOffer, offerRange, scoreOffer, trustOf } from "../career/freeAgency.js";
import { overall } from "../data/players.js";
import { resolvedAge } from "../data/playerAge.js";
import { newContract } from "../engine/contractTerms.js";
import { playerNeeds } from "../engine/playerNeeds.js";
import { teamPayroll } from "../engine/seasonMarket.js";
import { salaryLimits } from "../engine/salaryRules.js";
import { contractsOn } from "./careerContracts.js";
import { lockerRoomState } from "./careerLockerRoom.js";
import { owedBroken, recordWith } from "../career/lockerRoom.js";
import { recruitInfo } from "./careerRecruiting.js";

const asList = (value) => (Array.isArray(value) ? value : []);
const isCard = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** The window as saved, or null when this career has none (no rule, or nobody walked). */
export function freeAgencyState(career) {
  const raw = career?.management?.freeAgency;
  if (!contractsOn(career) || !isCard(raw)) return null;
  return {
    year: Number(raw.year),
    status: raw.status === "open" ? "open" : "resolved",
    candidates: asList(raw.candidates).filter((entry) => isCard(entry) && entry.id != null),
    records: isCard(raw.records) ? raw.records : {},
    offers: isCard(raw.offers) ? raw.offers : {},
    results: asList(raw.results).filter(isCard),
  };
}

/** Is there a window the user still has to settle (it settles by itself before the first game)? */
export const freeAgencyOpen = (career) => freeAgencyState(career)?.status === "open";

const poolCard = (season, id) => asList(season?.freeAgents).find((card) => isCard(card) && card.id === id) ?? null;
const seedOf = (career, state) => `${career.careerId ?? "career"}|fa|${state.year}`;
/**
 * What your word is worth to this man (the `trust` fact of freeAgency.js, whose formula and weights are untouched; only what feeds it changes). A man you
 * made promises to answers on HIS history with you, counting only the broken ones real minutes have not made up for; a stranger on the club's. Without a man
 * (the panel's summary) it is the club's. A man who left keeps his history: his settled promises stay in the saved ledger.
 */
export function trustValue(career, card = null) {
  const room = lockerRoomState(career);
  const own = card?.bref ? recordWith(room, card.bref) : null;
  if (own && own.kept + own.broken > 0) return trustOf(own.kept, owedBroken(own));
  const forgiven = Object.values(room.forgiven).reduce((sum, n) => sum + n, 0);
  return trustOf(room.kept, Math.max(0, room.broken - forgiven));
}

/**
 * At the end of the offseason, IN PLACE on the clone the caller owns (after finishRollover has put the men who walked into the pool): open the window
 * for them. With nobody walking there is nothing to settle and no window.
 */
export function openFreeAgency(working, rollover) {
  if (!isCard(working?.season) || !contractsOn(working)) return working;
  const candidates = asList(rollover?.leavers)
    .filter((card) => isCard(card) && poolCard(working.season, card.id))
    .map((card) => ({ id: card.id, from: rollover.from?.[card.bref] ?? null }));
  const management = isCard(working.management) ? working.management : {};
  working.management = {
    ...management,
    freeAgency: candidates.length
      ? { year: working.season.year, status: "open", candidates, records: rollover.records ?? {}, offers: {}, results: [] }
      : null,
  };
  return working;
}

const teamName = (season, id) => season?.teams?.[id]?.name || id;

/**
 * Where he leans, from `decide`'s verdict: "none" (no offer is good enough), "you", "rival", or "close". "Neck and neck" is only a fact about the user when
 * the user is one of the two at the top: two CPU clubs a hair apart is no news to him.
 */
export function leanOf(verdict, userTeamId, hasOffer) {
  if (!verdict.winner) return "none";
  const youAtTop = hasOffer && (verdict.winner.teamId === userTeamId || verdict.second?.teamId === userTeamId);
  if (youAtTop && verdict.margin <= FA_TUNING.close) return "close";
  return verdict.winner.teamId === userTeamId ? "you" : "rival";
}

/** One man as the panel shows him, with the verdict his current offer would get. Reads only. */
function manView(career, state, entry, card) {
  const season = career.season;
  const user = season.teams?.[season.userTeamId];
  const range = offerRange(card);
  const stored = state.offers[card.id] ?? null;
  const shown = stored ?? range.ask;
  const seed = seedOf(career, state);
  const taken = new Set(entry.from ? [entry.from] : []);
  const rivals = cpuOffers(season, card, { records: state.records, taken, seed });
  const refusal = capRefusal(user, shown.salary, salaryLimits(season));
  const mine = refusal ? null : makeOffer({
    card, teamId: season.userTeamId, team: user, winPct: state.records[season.userTeamId] ?? 0.5, salary: shown.salary, years: shown.years, trust: trustValue(career, card),
  });
  if (mine) mine.score = scoreOffer(card, mine, seed);
  const verdict = decide(card, mine ? [...rivals, mine] : rivals);
  const lean = leanOf(verdict, season.userTeamId, Boolean(mine));
  return {
    id: card.id, name: card.name || card.bref, pos: card.playPos || card.pos, age: resolvedAge(card), overall: overall(card),
    from: entry.from, fromName: entry.from ? teamName(season, entry.from) : null,
    focus: playerNeeds(card, { overall: overall(card) }).focus,
    recruit: recruitInfo(career, card),
    ask: range.ask, range, offer: stored, shown, refusal, lean, reason: verdict.reason,
    leader: verdict.winner ? { teamId: verdict.winner.teamId, name: teamName(season, verdict.winner.teamId) } : null,
    runnerUp: verdict.winner && verdict.second ? { teamId: verdict.second.teamId, name: teamName(season, verdict.second.teamId) } : null,
    payroll: teamPayroll(user), roomToLimit: salaryLimits(season).apron - teamPayroll(user) - shown.salary,
    yours: mine ? { winPct: mine.winPct, rank: mine.rank, trust: mine.factors.trust } : null,
    rivals: rivals.map((offer) => ({ teamId: offer.teamId, name: teamName(season, offer.teamId), winPct: offer.winPct, rank: offer.rank, salary: offer.salary, years: offer.years })),
  };
}

/** Everything the panel shows, or null when this career has no window. Reads only. */
export function freeAgencyBoard(career) {
  const state = freeAgencyState(career);
  if (!state) return null;
  const season = career.season;
  const men = state.status === "open"
    ? state.candidates
      .map((entry) => ({ entry, card: poolCard(season, entry.id) }))
      .filter(({ card }) => card)
      .map(({ entry, card }) => manView(career, state, entry, card))
      .sort((a, b) => b.overall - a.overall || String(a.id).localeCompare(String(b.id)))
    : [];
  const lockerRoom = career.management?.lockerRoom;
  return {
    open: state.status === "open", year: state.year, men,
    results: state.results.map((result) => ({
      ...result, teamName: result.teamId ? teamName(season, result.teamId) : null, fromName: result.from ? teamName(season, result.from) : null,
      rivalName: result.rival ? teamName(season, result.rival.teamId) : null,
    })),
    trust: { kept: Number(lockerRoom?.kept) || 0, broken: Number(lockerRoom?.broken) || 0, value: trustValue(career) },
  };
}

function withState(career, state) {
  const raw = career.management.freeAgency;
  return { ...career, management: { ...career.management, freeAgency: { ...raw, ...state } } };
}

function requireOpenMan(career, id) {
  requireCapability(career, "signFreeAgent");
  const state = freeAgencyState(career);
  if (!state || state.status !== "open") throw new Error("offer refused: there is no open free-agent window");
  const card = state.candidates.some((entry) => entry.id === id) ? poolCard(career.season, id) : null;
  if (!card) throw new Error("offer refused: he is not on the market");
  return { state, card };
}

/** Offer a man a deal (a salary and length from his range). Returns a new career; throws on any refusal. */
export function setOffer(career, id, { salary, years } = {}) {
  const { state, card } = requireOpenMan(career, id);
  const range = offerRange(card);
  if (!range.salaries.includes(salary) || !range.years.includes(years)) throw new Error("offer refused: that is not a deal he can be offered");
  return withState(career, { offers: { ...state.offers, [id]: { salary, years } } });
}

/** Take the offer back (he is judged without it). */
export function withdrawOffer(career, id) {
  const { state } = requireOpenMan(career, id);
  const { [id]: _gone, ...rest } = state.offers;
  return withState(career, { offers: rest });
}

/** He signs: out of the pool, onto the club, with the deal that was agreed (the market's `salary` is the one the payroll reads). */
function signWith(season, card, offer) {
  season.freeAgents = asList(season.freeAgents).filter((entry) => entry !== card);
  card.salary = offer.salary;
  card.contract = newContract({ year: season.year, years: offer.years, salary: offer.salary });
  season.teams[offer.teamId].players.push(card);
}

/**
 * Close the window: the best men first (so a club that signs one has no room for the next), each chooses between the CPU clubs' offers and the user's
 * (if it still fits under the cap), and everything is signed in place. Returns a new career, with what happened to each man written down.
 */
export function resolveFreeAgency(career) {
  const state = freeAgencyState(career);
  if (!state || state.status !== "open") return career;
  const next = structuredClone(career);
  const season = next.season;
  const seed = seedOf(next, state);
  const taken = new Set();
  const results = [];
  const order = state.candidates
    .map((entry) => ({ entry, card: poolCard(season, entry.id) }))
    .filter(({ card }) => card)
    .sort((a, b) => overall(b.card) - overall(a.card) || String(a.entry.id).localeCompare(String(b.entry.id)));
  for (const { entry, card } of order) {
    const rivals = cpuOffers(season, card, { records: state.records, taken: new Set([...taken, ...(entry.from ? [entry.from] : [])]), seed });
    const offered = state.offers[card.id] ?? null;
    const withdrawn = offered ? capRefusal(season.teams[season.userTeamId], offered.salary, salaryLimits(season)) : null;
    const mine = offered && !withdrawn
      ? makeOffer({ card, teamId: season.userTeamId, team: season.teams[season.userTeamId], winPct: state.records[season.userTeamId] ?? 0.5, salary: offered.salary, years: offered.years, trust: trustValue(next, card) })
      : null;
    if (mine) mine.score = scoreOffer(card, mine, seed);
    const verdict = decide(card, mine ? [...rivals, mine] : rivals);
    const base = { id: card.id, bref: card.bref, name: card.name || card.bref, overall: overall(card), from: entry.from, offered: Boolean(offered), withdrawn };
    if (!verdict.winner) {
      results.push({ ...base, outcome: "unsigned", teamId: null, salary: askOf(card).salary, years: 0, reason: null, rival: null });
      continue;
    }
    const won = verdict.winner;
    const you = won.teamId === season.userTeamId;
    signWith(season, card, won);
    if (you) (season.tradeLog ||= []).push({ type: "sign", year: season.year, day: season.dayIndex, playerId: card.id, name: card.name, salary: won.salary });
    else taken.add(won.teamId);
    results.push({
      ...base, outcome: you ? "you" : "club", teamId: won.teamId, salary: won.salary, years: won.years, reason: verdict.reason,
      rival: verdict.second ? { teamId: verdict.second.teamId, salary: verdict.second.salary, years: verdict.second.years } : null,
    });
  }
  return withState(next, { status: "resolved", offers: {}, results });
}
