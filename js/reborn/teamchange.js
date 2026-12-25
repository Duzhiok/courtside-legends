// B160 C5c: a trade request, in the offseason only (the owner's ruling, 2026-11-30). The hero says what he wants from a team (more minutes, a
// better fit, a contender), is shown three teams read from the next season's real rosters, asks one of them, and the team answers on the facts.
// Nothing here is a promise: a "yes" is a chance rolled on how much the team wants him, a new team is a new coach (he keeps half of his
// standing above camp and earns the role again) and nobody is guaranteed a start. The move happens when the next season starts
// (rolloverSeason reads `player.transfer`), so the season just played, its table and its playoffs are left exactly as they were.
// No salary matching, no picks, no three-way deals, no market: the request, three teams, one answer.
import { overall, seasonToCard } from "../data/players.js";
import { clamp, seededStream, hashSeed } from "../core/seededRandom.js";
import { coversPosition } from "./availability.js";
import { MIN_RIVAL_MPG, rivalsFor } from "./competition.js";
import { leagueLayout } from "./franchises.js";
import { rosterRows } from "./rosters.js";
import { TRUST_START } from "./trust.js";
import { tryoutType } from "./tryoutRules.js";

export const TRADE_MOTIVES = Object.freeze(["minutes", "fit", "contender"]);
/** How much of his standing above camp (25) he brings to a new coach. 50: a rotation hero (50) arrives at 38, a starter (80) at 53. A choice, not a measurement. */
export const TRADE_TRUST_KEEP = 0.5;
export const CANDIDATES = 3;
const MIN_ROWS = 8; // a team with fewer men on file than this is not a team in the data
const FREE_AGENT_BONUS = 0.25; // a hero who was cut costs a team nothing to sign
const P_MIN = 0.15;
const P_MAX = 0.9;
const round1 = (v) => Math.round(v * 10) / 10;

/** The trust he arrives with: part of what he had above camp; a hero below camp starts at camp, as a cut one does. */
// B364: only a real finite trust carries; "80"/Infinity/[80] arrive at camp, never at a fabricated standing.
// B365: trust lives on a 0-100 scale (trust.js), so a huge finite corrupt value carries no more than a
// perfect 100 would (63) instead of fabricating a standing past the ceiling. Valid trust is unchanged.
export const carriedTrust = (trust) => (Number.isFinite(trust) && trust > TRUST_START ? TRUST_START + Math.round((Math.min(trust, 100) - TRUST_START) * TRADE_TRUST_KEEP) : TRUST_START);

/** The one rating that is "his kind" (the type the tryout uses): what a team that lacks it would want from him. */
export function skillOf(type, card) {
  const n = (k) => (Number.isFinite(card?.[k]) ? card[k] : 0);
  if (type === "big") return (n("paint") + n("interiorDef")) / 2;
  if (type === "playmaker") return (n("pass") + n("handle")) / 2;
  if (type === "defender") return (n("defense") + Math.max(n("perimDef"), n("interiorDef")) + Math.max(n("steal"), n("block"))) / 3;
  return Math.max(n("scoring"), (n("three") + n("mid") + n("paint")) / 3);
}

/** What a team looks like to him, from its real rows of the season he would join. Null when the data holds too few men for it. */
export function teamFacts(rows, card, type) {
  const clean = (Array.isArray(rows) ? rows : []).filter((r) => r && typeof r === "object" && !Array.isArray(r));
  if (!card || typeof card !== "object" || clean.length < MIN_ROWS) return null;
  const cards = clean.map((r) => ({ row: r, card: seasonToCard(r) }));
  const rotation = cards.filter(({ row }) => Number.isFinite(row.mpg) && row.mpg >= MIN_RIVAL_MPG);
  if (!rotation.length) return null;
  const line = rotation.filter(({ row }) => coversPosition(card.pos, row.pos));
  const ovrs = cards.map(({ card: c }) => overall(c)).filter(Number.isFinite).sort((a, b) => b - a);
  if (!ovrs.length || !rotation.some(({ card: c }) => Number.isFinite(overall(c)))) return null;
  const [rival = null] = rivalsFor(clean, { id: card.id, pos: card.pos }, { limit: 1 }); // the man most in his way there: same position first, then the most minutes
  return {
    rival: rival && { name: rival.name, pos: rival.pos, ovr: rival.ovr, mpg: rival.mpg },
    crowd: round1(line.reduce((s, { row }) => s + (Number.isFinite(row.mpg) ? row.mpg : 0), 0)), // minutes a game the men at his position line already take
    line: line.length,
    supply: Math.round(Math.max(0, ...line.map(({ card: c }) => skillOf(type, c)))), // the best of his kind they have at his position line
    weakest: Math.round(Math.min(...rotation.map(({ card: c }) => overall(c)).filter(Number.isFinite))), // the weakest man they play at all
    strength: round1(ovrs.slice(0, 8).reduce((s, v) => s + v, 0) / Math.min(8, ovrs.length)), // average overall of their best eight
  };
}

/** How much a team wants him: his overall against its weakest rotation man, more for a hero who was cut. Always a chance, never a certainty. */
export function interestOf(heroOvr, facts, opts = {}) {
  const { freeAgent = false } = opts || {};
  const diff = Number.isFinite(heroOvr) && Number.isFinite(facts?.weakest) ? (heroOvr - facts.weakest) / 40 : 0;
  const p = 0.5 + diff + (freeAgent === true ? FREE_AGENT_BONUS : 0);
  return Math.round(clamp(p, P_MIN, P_MAX) * 100) / 100;
}
export const interestLabel = (p) => (Number.isFinite(p) && p >= 0.65 ? "good" : Number.isFinite(p) && p >= 0.4 ? "fair" : "slim");

const SCORE = {
  // The weakest man in front of him (the most-used at his position line), then the fewest minutes already taken there. (Ranking by minutes
  // alone offered a star playing 35 minutes at his position as "the most open" team: a crowd is not the same as a wall.)
  minutes: (f) => -((f.rival ? f.rival.ovr : 0) + f.crowd / 100),
  fit: (f, hero) => hero - f.supply, // he is better at his kind than their best, by the most
  contender: (f) => f.strength, // the strongest eight
};

/** Three teams for what he asks. `year` is the season just played; the teams are read for the next one. */
export function tradeCandidates(reborn, opts) {
  // B365: corrupt opts/year refuse with the same TypeError shape as an invalid motive (the one
  // production caller, tradeView, passes a numeric year); a corrupt limit falls back to the default
  // count, and a hero with no readable team / non-array rows offer nobody instead of throwing bare.
  if (!opts || typeof opts !== "object" || Array.isArray(opts)) throw new TypeError("trade options are invalid");
  const { players, year, card, motive, limit = CANDIDATES } = opts;
  if (!TRADE_MOTIVES.includes(motive)) throw new TypeError(`trade motive is invalid: ${motive}`);
  if (!Number.isInteger(year)) throw new TypeError(`trade year is invalid: ${year}`);
  const ownTeamId = reborn?.player?.teamId;
  if (typeof ownTeamId !== "string" || !ownTeamId) return [];
  const next = year + 1;
  const type = tryoutType(card);
  const heroSkill = skillOf(type, card);
  const heroOvr = overall(card);
  const freeAgent = reborn?.player?.freeAgency?.status === "tryout";
  const rows = Array.isArray(players) ? players : [];
  const count = Number.isInteger(limit) && limit >= 0 ? limit : CANDIDATES;
  return leagueLayout(next).teamIds
    .filter((id) => id !== ownTeamId)
    .map((teamId) => ({ teamId, facts: teamFacts(rosterRows(rows, teamId, next), card, type) }))
    .filter((t) => t.facts)
    .map((t) => ({ ...t, score: SCORE[motive](t.facts, heroSkill), p: interestOf(heroOvr, t.facts, { freeAgent }) }))
    .sort((a, b) => b.score - a.score || a.teamId.localeCompare(b.teamId))
    .slice(0, count)
    .map(({ teamId, facts, p }) => ({ teamId, facts, p, interest: interestLabel(p), type, heroSkill: Math.round(heroSkill), heroOvr: Math.round(heroOvr) }));
}

/** Why he cannot ask now: one request per offseason, so a "no" cannot simply be asked again until it is a "yes". */
export const tradeBlocker = (reborn, opts = {}) => {
  const { year } = opts || {};
  return Number.isFinite(year) && reborn?.player?.tradeRequest?.year === year ? "used" : null;
};

/**
 * Ask one of the teams. The answer is a seeded roll against what the team wants him for (replayable, nothing else in the game moves), the
 * request is recorded either way and a yes records `player.transfer`, which the next season's start carries out.
 * @returns { reborn, result: { accepted, p, to, motive } } Throws when he may not ask or the team is not one of the three.
 */
export function requestTrade(reborn, opts) {
  // B365: same refusal shape as tradeCandidates -- corrupt opts/year are a TypeError, never coerced
  // into a recorded request for a season that was not asked about.
  if (!opts || typeof opts !== "object" || Array.isArray(opts)) throw new TypeError("trade options are invalid");
  const { players, year, card, motive, to } = opts;
  if (!Number.isInteger(year)) throw new TypeError(`trade year is invalid: ${year}`);
  const blocker = tradeBlocker(reborn, { year });
  if (blocker) throw new Error(`trade request unavailable: ${blocker}`);
  // One move per offseason (#10 Q5): an accepted offer already holds the slot, so a hero cannot hold a transfer in both directions.
  if (reborn?.player?.teamOffer?.year === Number(year)) throw new Error("trade request unavailable: used");
  // #9: a struck negotiation already signed this offseason's one contract (Q5) — a re-sign has no transfer
  // to read, so the record itself is the lock.
  if (reborn?.player?.negotiation?.outcome === "struck" && reborn.player.negotiation.year === Number(year)) throw new Error("trade request unavailable: used");
  const team = tradeCandidates(reborn, { players, year, card, motive }).find((t) => t.teamId === to);
  if (!team) throw new Error(`${to} is not one of the teams offered for ${motive}`);
  const accepted = seededStream(hashSeed(`${reborn.seed}|${year}|trade|${to}`))() < team.p;
  const next = structuredClone(reborn);
  const from = reborn.player.teamId;
  next.player.tradeRequest = { year: Number(year), motive, to, accepted, p: team.p };
  if (accepted) next.player.transfer = { year: Number(year), from, to, motive };
  // `trade` is the shape a "trade me" promise reads (promiseEvidence); a refusal is its own event so it never settles one.
  // B365: a corrupt timeline/events shape is rebuilt fresh -- spreading a string used to deform it
  // into per-character events and a non-iterable threw after the roll.
  const timeline = next.timeline && typeof next.timeline === "object" && !Array.isArray(next.timeline) ? next.timeline : {};
  const events = Array.isArray(timeline.events) ? timeline.events : [];
  next.timeline = { ...timeline, events: [...events, { year: Number(year), event: accepted ? "trade" : "trade_request", from, to, motive }] };
  return { reborn: next, result: { accepted, p: team.p, to, motive } };
}

/**
 * The start of the next season, for a hero whose request was accepted: the new team, a new coach (part of his standing carries, nothing of
 * the old coach's chances or reviews does) and a fresh contract. Mutates the clone `next` the rollover is building. Returns whether it moved him.
 */
export function applyTransfer(next, seasonYear) {
  const move = next?.player && typeof next.player === "object" ? next.player.transfer : null;
  // B365: the destination must be a team in the league he would join (seasonYear + 1, the layout
  // tradeCandidates/offerCandidates read) -- any other non-empty string used to move him to a club
  // that does not exist. A corrupt record is left in place, not silently deleted.
  if (!move || typeof move !== "object" || !Number.isInteger(seasonYear) || move.year !== seasonYear || typeof move.to !== "string" || !leagueLayout(seasonYear + 1).teamIds.includes(move.to)) return false;
  next.player.teamId = move.to;
  next.player.coachTrust = carriedTrust(next.player.coachTrust);
  next.player.contractStatus = "camp";
  for (const key of ["freeAgency", "ask", "tryout", "review", "transfer"]) delete next.player[key];
  return true;
}
