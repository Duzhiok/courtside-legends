// #10 team offers, first playable slice (?exp=offers): in the offseason, teams come looking for him.
// The player career was outbound-only (C5c: he asks a team); this is the inbound half — a team that
// needs what he does and saw him prove it this season offers him a chair. No salary, no years, no
// negotiation (#9/#14 territory): an offer is a team and a fresh camp contract, the same move C5c
// makes (`player.transfer`, trust carried at 50% above camp, role re-earned, nobody promised a start).
//
// THE GATE (owner ruling 2026-12-02): `p >= 0.40` is REJECTED as the sole gate — S0 proved it fires
// for everyone (fringe heroes average 23.8/28 teams, cut heroes 28/28), because a team being willing
// to host a tryout is not the same as a team actively recruiting you. Qualification is the conjunction
// of three real signals, all read from code that already exists:
//   1. willing — `interestOf` clears 0.40, C5c's "fair" line (eligibility only, never the whole gate);
//   2. need — he is better at his kind than their best at his position line (`skillOf` vs
//      `facts.supply`): the team lacks what he does, so it is recruiting, not just hosting;
//   3. proven — this season's log shows he played real minutes and produced (points + rebounds +
//      assists a played game): a scorer proves it with points, a playmaker with assists, a big with
//      boards — a just-cut 2-point-a-game hero proves it with none of them, so he draws no team and
//      the tryout stays his way back. Zero offers is a real outcome.
// Rank (Q3) is by real team need + fit: how much better he is than what they have, at his kind
// (the hole he fills) and at his position (the man in his way). `interestOf` / `teamFacts` are read
// exactly as C5c reads them — the trade-request odds are untouched.
// One move per offseason (Q5): accepting an offer and asking for a trade share the slot — `offerBlocker`
// reads both records, and `requestTrade` refuses once an offer is accepted. Declining costs nothing,
// consumes nothing, and is kept as career history on the timeline (Q9).
import { overall } from "../data/players.js";
import { leagueLayout } from "./franchises.js";
import { rosterRows } from "./rosters.js";
import { CANDIDATES, interestLabel, interestOf, skillOf, teamFacts, tradeBlocker } from "./teamchange.js";
import { tryoutType } from "./tryoutRules.js";

/** The team's baseline willingness: the same "fair" line C5c already uses for `interestLabel`. Eligibility only — never the whole gate. */
export const OFFER_P_FLOOR = 0.4;
/** He must have played real minutes: ten games is a season's proof, not a hot week. */
export const OFFER_MIN_GAMES = 10;
/**
 * What counts as "he produced": points + rebounds + assists a played game. The three counting stats
 * together, so a playmaker (assists) and a big (boards) prove it as surely as a scorer (points).
 * Calibration (6 real seasons, /tmp scratch): productive heroes 12.8–18.2, just-cut fringe heroes 3.1–3.4.
 */
export const OFFER_MIN_PRODUCTION = 6;

/** Season performance from the log: the season just played, regular season only, games he actually played in (a dressed-but-DNP line is not a game played). */
export function seasonPerformance(reborn, year) {
  const log = (reborn?.player?.seasonLog || []).filter((g) => g.year === Number(year) && !g.po && (g.min || 0) > 0);
  const sum = (k) => log.reduce((s, g) => s + (Number(g[k]) || 0), 0);
  const played = log.length;
  return {
    played,
    avgPts: played ? sum("pts") / played : 0,
    avgReb: played ? sum("reb") / played : 0,
    avgAst: played ? sum("ast") / played : 0,
    production: played ? (sum("pts") + sum("reb") + sum("ast")) / played : 0,
    starts: log.filter((g) => g.started).length,
  };
}

/** Active recruitment, per team: willing, in need of what he does, and he proved it this season. Exported so the gate itself is unit-testable — it is the crux of this slice. */
export function offerQualifies(p, facts, heroSkill, perf) {
  return p >= OFFER_P_FLOOR
    && heroSkill > facts.supply
    && perf.played >= OFFER_MIN_GAMES
    && perf.production >= OFFER_MIN_PRODUCTION;
}

/** Rank: how much better he is than what they have — at his kind (the hole he fills) and at his position (the man in his way). */
function rankScore(facts, heroSkill, heroOvr) {
  const rivalOvr = facts.rival ? facts.rival.ovr : heroOvr; // nobody in his way: no opening to add
  return (heroSkill - facts.supply) + (heroOvr - rivalOvr);
}

/** The teams that want him, at most three, best first. `year` is the season just played; the teams are read for the next one. */
export function offerCandidates(reborn, { players, year, card }) {
  const next = Number(year) + 1;
  const type = tryoutType(card);
  const heroSkill = skillOf(type, card);
  const heroOvr = overall(card);
  const freeAgent = reborn?.player?.freeAgency?.status === "tryout";
  const perf = seasonPerformance(reborn, year);
  return leagueLayout(next).teamIds
    .filter((id) => id !== reborn.player.teamId)
    .map((teamId) => ({ teamId, facts: teamFacts(rosterRows(players, teamId, next), card, type) }))
    .filter((t) => t.facts)
    .map((t) => ({ ...t, p: interestOf(heroOvr, t.facts, { freeAgent }) }))
    .filter((t) => offerQualifies(t.p, t.facts, heroSkill, perf))
    .map((t) => ({ ...t, score: rankScore(t.facts, heroSkill, heroOvr) }))
    .sort((a, b) => b.score - a.score || b.p - a.p || a.teamId.localeCompare(b.teamId))
    .slice(0, CANDIDATES)
    .map(({ teamId, facts, p, score }) => ({ teamId, facts, p, interest: interestLabel(p), type, heroSkill: Math.round(heroSkill), heroOvr: Math.round(heroOvr), score: Math.round(score * 10) / 10 }));
}

/** Why he cannot take an offer now: one completed transfer per offseason, and accepting an offer and asking for a trade share that slot. */
export const offerBlocker = (reborn, { year }) => (tradeBlocker(reborn, { year }) || (reborn?.player?.teamOffer?.year === Number(year) ? "used" : null)
  // #9: a struck negotiation already signed this offseason's one contract (Q5) — a re-sign has no transfer
  // to read, so the record itself is the lock.
  || (reborn?.player?.negotiation?.outcome === "struck" && reborn.player.negotiation.year === Number(year) ? "used" : null));

/** The teams he already turned down this offseason — read from the timeline, so no new save field carries them. */
export function declinedOfferTeams(reborn, { year } = {}) {
  return (reborn?.timeline?.events || [])
    .filter((e) => e?.event === "offer_declined" && e?.year === Number(year))
    .map((e) => e.to);
}

/**
 * Accept one of the offers. A formal offer must be valid when accepted (Q4): no second roll — the
 * team's `p` already cleared the gate, so accepting moves him. The move reuses `applyTransfer`'s
 * shape exactly (`player.transfer`, motive "offer"); the timeline records an `offer_accepted` event
 * in the shape of C5c's `trade` event — but it is NOT a `trade` event, so it never settles a
 * "trade me" promise (promiseEvidence only reads `trade`).
 * @returns { reborn, result: { p, to } } Throws when the slot is used, the offer was declined, or the team is not one of the three.
 */
export function acceptOffer(reborn, { players, year, card, to }) {
  const blocker = offerBlocker(reborn, { year });
  if (blocker) throw new Error(`offer unavailable: ${blocker}`);
  if (declinedOfferTeams(reborn, { year }).includes(to)) throw new Error(`${to} was already declined this offseason`);
  const team = offerCandidates(reborn, { players, year, card }).find((t) => t.teamId === to);
  if (!team) throw new Error(`${to} is not one of the teams that offered`);
  const next = structuredClone(reborn);
  const from = reborn.player.teamId;
  next.player.teamOffer = { year: Number(year), to, p: team.p };
  next.player.transfer = { year: Number(year), from, to, motive: "offer" };
  next.timeline = { ...(next.timeline || {}), events: [...(next.timeline?.events || []), { year: Number(year), event: "offer_accepted", from, to, motive: "offer" }] };
  return { reborn: next, result: { p: team.p, to } };
}

/**
 * Turn an offer down. It costs nothing and consumes nothing: the slot stays open for the other
 * offers, and the refusal is kept as career history on the timeline (Q9) — the same event shape
 * as the acceptance, so the timeline can tell the story either way. Declining the same team twice
 * is a no-op, not a second event.
 * @returns { reborn, result: { to, declined } } Throws when the team is not one of the three.
 */
export function declineOffer(reborn, { players, year, card, to }) {
  const team = offerCandidates(reborn, { players, year, card }).find((t) => t.teamId === to);
  if (!team) throw new Error(`${to} is not one of the teams that offered`);
  if (declinedOfferTeams(reborn, { year }).includes(to)) return { reborn, result: { to, declined: false } };
  const next = structuredClone(reborn);
  next.timeline = { ...(next.timeline || {}), events: [...(next.timeline?.events || []), { year: Number(year), event: "offer_declined", from: reborn.player.teamId, to, motive: "offer" }] };
  return { reborn: next, result: { to, declined: true } };
}
