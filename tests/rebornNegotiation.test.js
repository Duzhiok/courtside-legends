/**
 * #9 contract negotiation, first playable slice (?exp=negotiate): the two-round step rule, the slot, the
 * record — and what a struck deal is worth at the next season's start.
 *
 * The rule is the point (owner ruling 2026-12-02): one tier up is one step, two tiers is two steps, at most
 * two rounds per offer, no new dice — the team's `p` plus his season evidence decides, re-checked every
 * round. A failed round keeps the base offer (Q4, NOT ADR-011's close-the-offer rule) and never spends the
 * one-move offseason slot by itself; only the signing does. A negotiated role is a starting trust, exactly
 * the ladder's tier floor (50 rotation / 75 starter) and nothing else; security is a cut line (cut only
 * below 20 next season, not 30). Role asks are cheap, security asks are dear (S0).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { overall } from "../js/data/players.js";
import { createRebornState } from "../js/reborn/identity.js";
import { contractDecision, nextSeasonCard, rolloverSeason, settleContract } from "../js/reborn/contract.js";
import { leagueLayout } from "../js/reborn/franchises.js";
import { carriedTrust, interestOf, requestTrade, skillOf, tradeBlocker, tradeCandidates } from "../js/reborn/teamchange.js";
import { acceptOffer, offerBlocker, offerCandidates } from "../js/reborn/teamOffers.js";
import {
  NEGOTIATION_CAP, NEGOTIATION_CUT_LINE, NEGOTIATION_P_ROLE, NEGOTIATION_P_SECURITY,
  applyNegotiation, assessNegotiation, negotiationBlocker, negotiationFacts,
} from "../js/reborn/negotiation.js";
import { roleForTrust } from "../js/reborn/trust.js";
import { tryoutType } from "../js/reborn/tryoutRules.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

/** A season log, game by game, for the year just played — with a Game Score, the role-ask evidence. */
const log = (year, games, per) => Array.from({ length: games }, (_, i) => ({
  year, game: i + 1, min: per.min, pts: per.pts, reb: per.reb ?? 0, ast: per.ast ?? 0, gs: per.gs ?? 8, stl: 0, blk: 0, started: !!per.started, won: false,
}));
const SCORER = { min: 25, pts: 12, reb: 4, ast: 3, gs: 8 }; // rotation evidence (8 clears 7 - 1), not starter evidence (8 < 10 - 1)
const STAR = { min: 32, pts: 18, reb: 6, ast: 5, gs: 11 }; // starter evidence (11 clears 10 - 1)

const hero = (seed, trust = 40, per = SCORER, games = 82) => {
  const reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = trust;
  const year = reborn.player.seasonYear;
  reborn.player.seasonLog = log(year, games, per);
  const card = nextSeasonCard(reborn, { year: year + 1, players: ROWS });
  return { reborn, year, card };
};
/** The settled hero: settleContract ran, so a re-sign is on the table (trust 40 settles as a minimum deal). */
const settledHero = (seed, trust = 40, per = SCORER) => {
  const h = hero(seed, trust, per);
  return { ...h, reborn: settleContract(h.reborn, { year: h.year }).reborn };
};
/** A hero with at least one offer (roster luck varies by seed, so search — the assertions are on the hero found). */
function withOffers(per = SCORER, trust = 40) {
  for (let i = 0; i < 40; i++) {
    const h = hero(`neg-offers-${per.gs}-${i}`, trust, per);
    const list = offerCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card });
    if (list.length >= 1) return { ...h, list };
  }
  throw new Error("no hero with offers in 40 tries");
}
const negotiate = (h, to, ask, action = "ask") => applyNegotiation(h.reborn, { players: ROWS, year: h.year, card: h.card, to, ask, action });
const factsFor = (h, to, ask) => negotiationFacts(h.reborn, { players: ROWS, year: h.year, card: h.card, to, ask });

test("1. facts: the team's p, his season evidence, the tier asked — and the baseline is where he would start without negotiating", () => {
  const h = settledHero("neg-facts-1");
  const settled = h.reborn.player.contractStatus;
  assert.equal(settled, "minimum", "trust 40 settles as a minimum deal, so a re-sign is on the table");
  // Staying: the baseline is his trust now (40, bench).
  const stay = factsFor(h, h.reborn.player.teamId, { kind: "role", tier: "rotation" });
  assert.equal(stay.staying, true);
  assert.equal(stay.baselineTrust, 40);
  assert.equal(stay.baselineRole, "bench");
  assert.equal(stay.steps, 1, "bench -> rotation is one step");
  assert.equal(stay.nextTier, "rotation");
  assert.equal(stay.summary.games, 82);
  assert.equal(stay.summary.avgPts, 12);
  assert.equal(stay.perf.played, 82);
  assert.equal(stay.perf.production, 19);
  assert.equal(stay.judged, 82);
  assert.equal(stay.meanGs, 8);
  assert.equal(stay.roundsUsed, 0);
  assert.equal(stay.slotUsed, false);
  // Moving: the baseline is the carried trust (40 -> 33, still bench), and the team's p is read from their rows.
  const team = leagueLayout(h.year + 1).teamIds.find((id) => id !== h.reborn.player.teamId);
  const move = factsFor(h, team, { kind: "role", tier: "starter" });
  assert.equal(move.staying, false);
  assert.equal(move.baselineTrust, carriedTrust(40));
  assert.equal(move.baselineRole, roleForTrust(carriedTrust(40)));
  assert.equal(move.steps, 2, "bench -> starter is two steps");
  assert.equal(move.nextTier, "rotation", "the first step is priced at rotation, not at the target");
  assert.ok(move.p != null && move.p >= 0.15 && move.p <= 0.9, `p ${move.p} is a real interestOf number`);
  assert.equal(move.p, interestOf(overall(h.card), move.facts, {}), "p is the team's interestOf for him, read exactly as C5c reads it");
});

test("2. assess, unit by unit: the verdict is eligibility, never a roll — same facts, same answer", () => {
  const base = {
    ask: { kind: "role", tier: "rotation" }, staying: false, baselineRole: "bench", fromRole: "bench",
    grantedTier: null, steps: 1, nextTier: "rotation", p: 0.5, perf: { played: 82, production: 19 },
    judged: 82, meanGs: 8, roundsUsed: 0, slotUsed: false, contractStatus: "minimum",
  };
  const grant = assessNegotiation(base);
  assert.deepEqual(grant, { verdict: "grant", reason: "eligible", tier: "rotation", done: true });
  assert.deepEqual(assessNegotiation(base), grant, "pure: the same facts give the same answer, no dice");
  assert.deepEqual(assessNegotiation({ ...base, p: 0.39 }), { verdict: "refuse", reason: "p" }, "below the 0.40 role line");
  assert.equal(NEGOTIATION_P_ROLE, 0.4);
  assert.deepEqual(assessNegotiation({ ...base, meanGs: 5 }), { verdict: "refuse", reason: "evidence" }, "5 clears nothing at rotation (needs 7 - 1)");
  assert.deepEqual(assessNegotiation({ ...base, meanGs: 6 }), { verdict: "grant", reason: "eligible", tier: "rotation", done: true }, "6 is within one of the rotation expectation");
  assert.deepEqual(assessNegotiation({ ...base, judged: 5 }), { verdict: "refuse", reason: "evidence" }, "five judged games are not a season");
  assert.deepEqual(assessNegotiation({ ...base, perf: { played: 5, production: 19 } }), { verdict: "refuse", reason: "evidence" }, "five games are not a season");
  assert.deepEqual(assessNegotiation({ ...base, roundsUsed: 2 }), { verdict: "cap", reason: "cap" }, "two rounds spent: no third");
  assert.deepEqual(assessNegotiation({ ...base, slotUsed: true }), { verdict: "slot", reason: "used" }, "the slot is spent: nothing to negotiate");
  assert.deepEqual(assessNegotiation({ ...base, steps: 0 }), { verdict: "top", reason: "top" }, "already at the tier asked");
  assert.deepEqual(assessNegotiation({ ...base, steps: 3 }), { verdict: "refuse", reason: "too-far" }, "three tiers up cannot be done in two rounds");
  assert.deepEqual(assessNegotiation({ ...base, p: null }), { verdict: "refuse", reason: "no-team" }, "no team to read");
  assert.deepEqual(assessNegotiation({ ...base, ask: null }), { verdict: "refuse", reason: "no-ask" });
  // A re-sign after a cut is not on the table — and costs no round.
  assert.deepEqual(
    assessNegotiation({ ...base, staying: true, contractStatus: "cut" }),
    { verdict: "refuse", reason: "no-contract" },
  );
  // Security: dear, not cheap.
  const sec = { ...base, ask: { kind: "security" }, steps: 1, nextTier: null, p: 0.7 };
  assert.deepEqual(assessNegotiation(sec), { verdict: "grant", reason: "eligible", cutLine: 20, done: true });
  assert.equal(NEGOTIATION_P_SECURITY, 0.65);
  assert.deepEqual(assessNegotiation({ ...sec, p: 0.64 }), { verdict: "refuse", reason: "p" }, "0.64 does not buy security");
  assert.deepEqual(assessNegotiation({ ...sec, perf: { played: 82, production: 5 } }), { verdict: "refuse", reason: "evidence" }, "2 points a game does not buy security");
  assert.equal(NEGOTIATION_CUT_LINE, 20);
  assert.equal(NEGOTIATION_CAP, 2);
});

test("3. one tier = one step: a re-sign asks rotation once and strikes — negotiated trust exactly 50", () => {
  const h = settledHero("neg-one-1");
  const out = negotiate(h, h.reborn.player.teamId, { kind: "role", tier: "rotation" });
  assert.deepEqual(out.result, { verdict: "grant", reason: "eligible", tier: "rotation", done: true });
  assert.equal(out.reborn.player.negotiation.outcome, "struck");
  assert.equal(out.reborn.player.negotiation.negotiatedTrust, 50, "exactly the rotation floor, nothing else");
  assert.equal(out.reborn.player.negotiation.rounds, 1);
  assert.equal(out.reborn.player.transfer, undefined, "a re-sign moves nobody");
  assert.equal(h.reborn.player.negotiation, undefined, "the input is never mutated");
  const rolled = rolloverSeason(out.reborn, { year: h.year, players: ROWS }).reborn;
  assert.equal(rolled.player.teamId, h.reborn.player.teamId, "he stays");
  assert.equal(rolled.player.coachTrust, 50, "next season starts at exactly the negotiated floor");
  assert.equal(rolled.player.rotationRole, "rotation");
});

test("4. two tiers = two steps: round one grants rotation, round two strikes starter at exactly 75 — or take the interim deal", () => {
  const h = withOffers(STAR);
  const to = h.list[0].teamId;
  const first = negotiate(h, to, { kind: "role", tier: "starter" });
  assert.deepEqual(first.result, { verdict: "grant", reason: "eligible", tier: "rotation", done: false }, "round one buys one step");
  assert.equal(first.reborn.player.negotiation.outcome, "open");
  assert.equal(first.reborn.player.negotiation.grantedTier, "rotation");
  assert.equal(first.reborn.player.negotiation.negotiatedTrust, undefined, "nothing is struck yet");
  assert.equal(first.reborn.player.transfer, undefined, "no move until the deal is struck");
  const second = applyNegotiation(first.reborn, { players: ROWS, year: h.year, card: h.card, to, ask: { kind: "role", tier: "starter" } });
  assert.deepEqual(second.result, { verdict: "grant", reason: "eligible", tier: "starter", done: true });
  assert.equal(second.reborn.player.negotiation.outcome, "struck");
  assert.equal(second.reborn.player.negotiation.negotiatedTrust, 75, "exactly the starter floor, nothing else");
  assert.equal(second.reborn.player.negotiation.rounds, 2);
  assert.deepEqual(second.reborn.player.transfer, { year: h.year, from: h.reborn.player.teamId, to, motive: "offer" });
  assert.deepEqual(second.reborn.player.teamOffer, { year: h.year, to, p: h.list[0].p }, "a deal on an offer is an acceptance with better terms");
  assert.equal(second.reborn.timeline.events.at(-1).event, "offer_accepted");
  const rolled = rolloverSeason(settleContract(second.reborn, { year: h.year }).reborn, { year: h.year, players: ROWS }).reborn;
  assert.equal(rolled.player.teamId, to);
  assert.equal(rolled.player.coachTrust, 75, "next season starts at exactly the negotiated floor");
  assert.equal(rolled.player.rotationRole, "starter");
  // Or take the interim deal instead of pushing: one round, struck at rotation.
  const taken = applyNegotiation(first.reborn, { players: ROWS, year: h.year, card: h.card, to, ask: { kind: "role", tier: "starter" }, action: "take" });
  assert.deepEqual(taken.result, { verdict: "grant", reason: "taken", tier: "rotation", done: true });
  assert.equal(taken.reborn.player.negotiation.outcome, "struck");
  assert.equal(taken.reborn.player.negotiation.negotiatedTrust, 50);
  assert.equal(taken.reborn.player.negotiation.rounds, 1, "taking spends no round");
  const rolledTaken = rolloverSeason(settleContract(taken.reborn, { year: h.year }).reborn, { year: h.year, players: ROWS }).reborn;
  assert.equal(rolledTaken.player.coachTrust, 50);
});

test("5. the two-round cap binds: two refused rounds, and the third ask is a cap verdict that changes nothing", () => {
  // A team that does not want him enough (p < 0.40) refuses every round.
  let low = null;
  for (let i = 0; i < 40 && !low; i++) {
    const h = hero(`neg-cap-${i}`);
    for (const id of leagueLayout(h.year + 1).teamIds) {
      if (id === h.reborn.player.teamId) continue;
      const f = factsFor(h, id, { kind: "role", tier: "rotation" });
      if (f.p != null && f.p < NEGOTIATION_P_ROLE) { low = { ...h, teamId: id }; break; }
    }
  }
  assert.ok(low, "some hero has a team that does not want him");
  const first = negotiate(low, low.teamId, { kind: "role", tier: "rotation" });
  assert.deepEqual(first.result, { verdict: "refuse", reason: "p" });
  assert.equal(first.reborn.player.negotiation.outcome, "open");
  assert.equal(first.reborn.player.negotiation.rounds, 1);
  const second = applyNegotiation(first.reborn, { players: ROWS, year: low.year, card: low.card, to: low.teamId, ask: { kind: "role", tier: "rotation" } });
  assert.deepEqual(second.result, { verdict: "refuse", reason: "p" });
  assert.equal(second.reborn.player.negotiation.outcome, "closed", "two rounds spent, no deal");
  assert.equal(second.reborn.player.negotiation.rounds, 2);
  assert.equal(second.reborn.player.transfer, undefined, "a failed negotiation moves nobody");
  const third = applyNegotiation(second.reborn, { players: ROWS, year: low.year, card: low.card, to: low.teamId, ask: { kind: "role", tier: "rotation" } });
  assert.deepEqual(third.result, { verdict: "cap", reason: "cap" });
  assert.equal(third.reborn, second.reborn, "the cap verdict changes nothing");
  assert.equal(third.reborn.player.negotiation.rounds, 2, "no third round is recorded");
  // And the rounds are per team: the cap with them does not close the table with another team.
  const other = leagueLayout(low.year + 1).teamIds.find((id) => id !== low.reborn.player.teamId && id !== low.teamId);
  assert.equal(factsFor({ ...low, reborn: second.reborn }, other, { kind: "role", tier: "rotation" }).roundsUsed, 0, "rounds are tracked per team");
});

test("6. failure keeps the base offer: a refused second round leaves the offer standing — and the interim grant too", () => {
  const h = withOffers(SCORER); // gs 8: rotation evidence, not starter evidence
  const to = h.list[0].teamId;
  const first = negotiate(h, to, { kind: "role", tier: "starter" });
  assert.equal(first.result.verdict, "grant", "round one meets him at rotation");
  const second = applyNegotiation(first.reborn, { players: ROWS, year: h.year, card: h.card, to, ask: { kind: "role", tier: "starter" } });
  assert.deepEqual(second.result, { verdict: "refuse", reason: "evidence" }, "round two: 8 a game does not clear the starter expectation");
  assert.equal(second.reborn.player.negotiation.outcome, "closed");
  assert.equal(second.reborn.player.negotiation.grantedTier, "rotation", "the interim grant stands after a refusal");
  assert.equal(second.reborn.player.transfer, undefined);
  // The base offer is still his to take.
  assert.ok(offerCandidates(second.reborn, { players: ROWS, year: h.year, card: h.card }).some((t) => t.teamId === to), "the team still offers at base terms");
  const accepted = acceptOffer(second.reborn, { players: ROWS, year: h.year, card: h.card, to });
  assert.deepEqual(accepted.reborn.player.transfer, { year: h.year, from: h.reborn.player.teamId, to, motive: "offer" });
  // Or take the rotation grant instead of the base offer.
  const taken = applyNegotiation(second.reborn, { players: ROWS, year: h.year, card: h.card, to, ask: { kind: "role", tier: "starter" }, action: "take" });
  assert.equal(taken.reborn.player.negotiation.negotiatedTrust, 50, "the interim grant is still on the table after the cap");
});

test("7. one move per offseason: a struck deal, a trade request and an accepted offer share the slot, in every direction", () => {
  const h = withOffers(SCORER);
  const [pick] = tradeCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes" });
  assert.equal(negotiationBlocker(h.reborn, { year: h.year }), null);
  // Strike a re-sign: the trade and offer slots close.
  const settled = settledHero("neg-slot-1");
  const struck = negotiate(settled, settled.reborn.player.teamId, { kind: "role", tier: "rotation" });
  assert.equal(struck.reborn.player.negotiation.outcome, "struck");
  assert.equal(negotiationBlocker(struck.reborn, { year: h.year }), "used");
  assert.equal(offerBlocker(struck.reborn, { year: h.year }), "used");
  assert.throws(() => requestTrade(struck.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes", to: pick.teamId }), /unavailable: used/);
  assert.throws(() => acceptOffer(struck.reborn, { players: ROWS, year: h.year, card: h.card, to: h.list[0].teamId }), /unavailable: used/);
  // Strike on an offer: the same lock, through the team's offer record.
  const struckOffer = negotiate(h, h.list[0].teamId, { kind: "role", tier: "rotation" });
  assert.equal(negotiationBlocker(struckOffer.reborn, { year: h.year }), "used");
  assert.throws(() => requestTrade(struckOffer.reborn, { players: ROWS, year: h.year, card: h.card, motive: "fit", to: pick.teamId }), /unavailable: used/);
  // Ask first: the negotiation slot closes.
  const asked = requestTrade(h.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes", to: pick.teamId });
  assert.equal(negotiationBlocker(asked.reborn, { year: h.year }), "used");
  const slot = negotiate({ ...h, reborn: asked.reborn }, h.list[0].teamId, { kind: "role", tier: "rotation" });
  assert.deepEqual(slot.result, { verdict: "slot", reason: "used" });
  assert.equal(slot.reborn, asked.reborn, "a slot verdict spends no round and writes no record");
  // Accept first: the same.
  const accepted = acceptOffer(h.reborn, { players: ROWS, year: h.year, card: h.card, to: h.list[0].teamId });
  assert.equal(negotiationBlocker(accepted.reborn, { year: h.year }), "used");
  // But negotiating — rounds spent, no deal struck — never spends the slot by itself.
  const talking = negotiate(h, h.list[0].teamId, { kind: "role", tier: "starter" });
  assert.equal(talking.result.verdict, "grant", "round one grants the interim step");
  assert.equal(negotiationBlocker(talking.reborn, { year: h.year }), null, "an open negotiation is not a move");
  assert.equal(tradeBlocker(talking.reborn, { year: h.year }), null);
  assert.equal(offerBlocker(talking.reborn, { year: h.year }), null);
  // Next offseason the slot opens again.
  assert.equal(negotiationBlocker(struck.reborn, { year: h.year + 1 }), null);
  assert.equal(offerBlocker(struck.reborn, { year: h.year + 1 }), null);
});

test("8. security: a dear ask buys the cut line — cut only below 20 next season, for one season only", () => {
  // A cut hero who produced, negotiating security on an offer (the free-agent bonus lifts his p).
  let secured = null;
  for (let i = 0; i < 40 && !secured; i++) {
    const h = hero(`neg-sec-${i}`, 10, SCORER);
    h.reborn.player.freeAgency = { status: "tryout", sinceYear: h.year };
    const list = offerCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card });
    const to = list.find((t) => t.p >= NEGOTIATION_P_SECURITY)?.teamId;
    if (to) secured = { ...h, list, to };
  }
  assert.ok(secured, "some cut hero draws a team keen enough to guarantee him");
  const out = negotiate(secured, secured.to, { kind: "security" });
  assert.deepEqual(out.result, { verdict: "grant", reason: "eligible", cutLine: 20, done: true });
  assert.equal(out.reborn.player.negotiation.outcome, "struck");
  assert.equal(out.reborn.player.negotiation.cutLine, 20);
  assert.equal(out.reborn.player.negotiation.negotiatedTrust, undefined, "security buys no starting trust");
  const rolled = rolloverSeason(settleContract(out.reborn, { year: secured.year }).reborn, { year: secured.year, players: ROWS }).reborn;
  assert.equal(rolled.player.teamId, secured.to);
  assert.equal(rolled.player.coachTrust, carriedTrust(10), "security does not touch the carried trust");
  // Next season, at trust 25: a minimum deal, not a cut — without the deal it would be a cut.
  assert.equal(contractDecision(rolled, secured.year + 1).type, "minimum", "trust 25 clears the negotiated cut line of 20");
  const at19 = structuredClone(rolled);
  at19.player.coachTrust = 19;
  assert.equal(contractDecision(at19, secured.year + 1).type, "cut", "trust 19 does not clear even the negotiated line");
  const control = structuredClone(rolled);
  delete control.player.negotiation;
  assert.equal(contractDecision(control, secured.year + 1).type, "cut", "without the deal, trust 25 is a cut");
  // And the protection is one season only: the season after, trust 25 is a cut again.
  assert.equal(contractDecision(rolled, secured.year + 2).type, "cut", "the cut line is the negotiated one for the covered season only");
});

test("9. no negotiation, no change: the default path is bit-for-bit what it was", () => {
  const h = withOffers(SCORER);
  const [pick] = tradeCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes" });
  // A plain accepted offer still carries trust at the fixed 0.5 keep.
  const accepted = acceptOffer(h.reborn, { players: ROWS, year: h.year, card: h.card, to: h.list[0].teamId });
  const rolled = rolloverSeason(settleContract(accepted.reborn, { year: h.year }).reborn, { year: h.year, players: ROWS }).reborn;
  assert.equal(rolled.player.coachTrust, carriedTrust(40), "no negotiation: the fixed keep, untouched");
  // A plain re-sign still carries trust over as it was.
  const settled = settledHero("neg-default-1");
  const stayed = rolloverSeason(settled.reborn, { year: settled.year, players: ROWS }).reborn;
  assert.equal(stayed.player.coachTrust, 40, "no negotiation: trust carries on the same team, untouched");
  const low = structuredClone(stayed);
  low.player.coachTrust = 25;
  assert.equal(contractDecision(low, settled.year + 1).type, "cut", "no negotiation: trust 25 next season is a cut at 30");
  // A refused trade request still leaves the slot exactly as #10 left it.
  const asked = requestTrade(h.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes", to: pick.teamId });
  assert.equal(offerBlocker(asked.reborn, { year: h.year }), "used");
});

test("10. old saves: no negotiation field, no deal shown; a last-year deal does not block this year", () => {
  const h = withOffers(SCORER);
  assert.equal(h.reborn.player.negotiation, undefined, "a save that never negotiated has no field");
  assert.equal(negotiationBlocker(h.reborn, { year: h.year }), null);
  assert.equal(factsFor(h, h.list[0].teamId, { kind: "role", tier: "rotation" }).roundsUsed, 0);
  const stale = structuredClone(h.reborn);
  stale.player.negotiation = { year: h.year - 1, to: h.list[0].teamId, ask: { kind: "role", tier: "rotation" }, rounds: 2, roundsByTeam: { [h.list[0].teamId]: 2 }, outcome: "struck", grantedTier: "rotation", negotiatedTrust: 50 };
  assert.equal(negotiationBlocker(stale, { year: h.year }), null, "last year's deal is history, not a lock");
  assert.equal(factsFor({ ...h, reborn: stale }, h.list[0].teamId, { kind: "role", tier: "rotation" }).roundsUsed, 0, "last year's rounds do not carry over");
  const rolled = rolloverSeason(settleContract(stale, { year: h.year }).reborn, { year: h.year, players: ROWS }).reborn;
  assert.equal(rolled.player.coachTrust, 40, "a stale deal does not set next season's trust");
});

test("11. a cut hero cannot negotiate a re-sign — and asking costs no round", () => {
  const h = hero("neg-cut-1", 10, SCORER);
  const cut = settleContract(h.reborn, { year: h.year }).reborn;
  assert.equal(cut.player.contractStatus, "cut");
  const out = negotiate({ ...h, reborn: cut }, cut.player.teamId, { kind: "role", tier: "rotation" });
  assert.deepEqual(out.result, { verdict: "refuse", reason: "no-contract" });
  assert.equal(out.reborn, cut, "a refusal that is not a round changes nothing");
  assert.equal(out.reborn.player.negotiation, undefined);
  // But the same hero can negotiate with a team that offered — that is the way back.
  const list = offerCandidates(cut, { players: ROWS, year: h.year, card: h.card });
  assert.ok(list.length >= 1, "a cut hero who produced still draws offers to negotiate on");
  // And asking for three tiers up is not a round either: nothing to negotiate, nothing recorded.
  // A trust-30 hero settles as a minimum deal but moves at the carried trust (28, garbage) — three steps from starter.
  const far = hero("neg-far-1", 30, SCORER);
  const settledFar = settleContract(far.reborn, { year: far.year }).reborn;
  assert.equal(settledFar.player.contractStatus, "minimum");
  assert.equal(roleForTrust(carriedTrust(30)), "garbage", "a mover at trust 30 starts at garbage");
  const otherTeam = leagueLayout(far.year + 1).teamIds.find((id) => id !== far.reborn.player.teamId);
  const tooFar = negotiate({ ...far, reborn: settledFar }, otherTeam, { kind: "role", tier: "starter" });
  assert.deepEqual(tooFar.result, { verdict: "refuse", reason: "too-far" }, "garbage -> starter is three steps");
  assert.equal(tooFar.reborn, settledFar, "a too-far ask spends no round and writes no record");
});

test("12. the gate, read from real rosters: an offer is the team's decision, and the negotiation never re-rolls it", () => {
  const h = withOffers(SCORER);
  const to = h.list[0].teamId;
  // The negotiation reads the same `p` the offer was made on — no second roll, no new dice.
  const f = factsFor(h, to, { kind: "role", tier: "rotation" });
  assert.equal(f.p, h.list[0].p, "the negotiation reads the offer's own p");
  assert.equal(f.heroSkill, Math.round(skillOf(tryoutType(h.card), h.card)));
  assert.ok(f.facts.supply < f.heroSkill, "the team lacks what he does — that is why they offered");
  // Striking on a team that never offered is refused, not silently allowed — pick a stranger keen
  // enough that the ask would grant (p clears 0.40, evidence clears rotation), so the strike is reached.
  let stranger = null;
  for (const id of leagueLayout(h.year + 1).teamIds) {
    if (id === h.reborn.player.teamId || h.list.some((t) => t.teamId === id)) continue;
    const f = factsFor(h, id, { kind: "role", tier: "rotation" });
    if (f.p != null && f.p >= NEGOTIATION_P_ROLE) { stranger = id; break; }
  }
  assert.ok(stranger, "some team wants him but did not offer (no need for what he does)");
  assert.throws(() => negotiate(h, stranger, { kind: "role", tier: "rotation" }), /not one of the teams that offered/);
});
