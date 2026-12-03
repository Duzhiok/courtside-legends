/**
 * #10 team offers, first playable slice (?exp=offers): the gate, the cap, the shared slot, the record.
 *
 * The gate is the point (owner ruling 2026-12-02): `p >= 0.40` alone fires for everyone, so an offer
 * needs willingness AND need AND proof — `interestOf` clears 0.40, he is better at his kind than
 * their best at his position line, and this season's log shows he played real minutes and produced
 * (points + rebounds + assists a played game). A just-cut 2-a-game hero draws nobody; a playmaker
 * who scores nothing but dishes 7 a game still proves it. Accepting is the team's decision (no
 * second roll) and shares the one-move offseason slot with asking for a trade; declining costs
 * nothing and is kept as career history on the timeline.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { overall } from "../js/data/players.js";
import { createRebornState } from "../js/reborn/identity.js";
import { nextSeasonCard, rolloverSeason, settleContract } from "../js/reborn/contract.js";
import { leagueLayout } from "../js/reborn/franchises.js";
import { collectEvidence } from "../js/reborn/promiseEvidence.js";
import { rosterRows } from "../js/reborn/rosters.js";
import { carriedTrust, interestOf, requestTrade, skillOf, teamFacts, tradeBlocker, tradeCandidates } from "../js/reborn/teamchange.js";
import { OFFER_MIN_GAMES, OFFER_MIN_PRODUCTION, OFFER_P_FLOOR, acceptOffer, declineOffer, declinedOfferTeams, offerBlocker, offerCandidates, offerQualifies, seasonPerformance } from "../js/reborn/teamOffers.js";
import { tryoutType } from "../js/reborn/tryoutRules.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

/** A season log, game by game, for the year just played. */
const log = (year, games, per) => Array.from({ length: games }, (_, i) => ({
  year, game: i + 1, min: per.min, pts: per.pts, reb: per.reb ?? 0, ast: per.ast ?? 0, stl: 0, blk: 0, started: !!per.started, won: false,
}));
const SCORER = { min: 25, pts: 12, reb: 4, ast: 3 }; // production 19: proved it
const PLAYMAKER = { min: 25, pts: 0, reb: 5, ast: 7 }; // production 12, zero points: proved it without scoring
const FRINGE = { min: 20, pts: 2, reb: 1, ast: 1 }; // production 4: the just-cut 2-a-game hero
const UNPROVEN = { min: 25, pts: 3, reb: 2, ast: 0 }; // production 5: one short of proof

const hero = (seed, trust = 50, per = SCORER, games = 82) => {
  const reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = trust;
  const year = reborn.player.seasonYear;
  reborn.player.seasonLog = log(year, games, per);
  const card = nextSeasonCard(reborn, { year: year + 1, players: ROWS });
  return { reborn, year, card };
};
/** A hero with at least one offer (roster luck varies by seed, so search — the assertions are on the hero found). */
function withOffers(per = SCORER, count = 1) {
  for (let i = 0; i < 40; i++) {
    const h = hero(`offers-with-${per.pts}-${per.ast}-${i}`, 50, per);
    const list = offerCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card });
    if (list.length >= count) return { ...h, list };
  }
  throw new Error("no hero with offers in 40 tries");
}
const candidates = (h) => offerCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card });

test("1. season performance reads the season just played, played games only: DNP and playoff lines are not games", () => {
  const { reborn, year } = hero("offers-perf-1");
  reborn.player.seasonLog.push(
    ...Array.from({ length: 5 }, (_, i) => ({ year, game: 83 + i, min: 0, pts: 0, reb: 0, ast: 0 })),
    ...Array.from({ length: 3 }, (_, i) => ({ year, game: 91 + i, min: 25, pts: 30, reb: 9, ast: 9, po: true })),
  );
  const perf = seasonPerformance(reborn, year);
  assert.equal(perf.played, 82);
  assert.equal(perf.avgPts, 12);
  assert.equal(perf.production, 19, "points + rebounds + assists a played game");
  assert.equal(perf.starts, 0);
  const fresh = createRebornState("offers-perf-2", ROWS);
  assert.deepEqual(seasonPerformance(fresh, fresh.player.seasonYear), { played: 0, avgPts: 0, avgReb: 0, avgAst: 0, production: 0, starts: 0 }, "no log, no proof");
  assert.equal(seasonPerformance(reborn, year + 1).played, 0, "another year's log is not this season's proof");
});

test("2. the gate: a just-cut 2-a-game hero draws nobody, and a hero one production short of proof draws nobody either", () => {
  for (let i = 0; i < 20; i++) {
    const cut = hero(`offers-fringe-${i}`, 10, FRINGE);
    assert.equal(candidates(cut).length, 0, `fringe hero ${i} must draw no team`);
    const short = hero(`offers-short-${i}`, 50, UNPROVEN);
    assert.equal(candidates(short).length, 0, `production 5 (one short of ${OFFER_MIN_PRODUCTION}) draws nobody`);
    const brief = hero(`offers-brief-${i}`, 50, SCORER, 5);
    assert.equal(candidates(brief).length, 0, `five hot games are not a season (under ${OFFER_MIN_GAMES} played)`);
  }
  assert.equal(OFFER_P_FLOOR, 0.4);
});

test("3. a productive hero gets at most three offers, never his own team, each one clearing the whole gate, deterministically", () => {
  for (let i = 0; i < 20; i++) {
    const h = hero(`offers-many-${i}`, 50, SCORER);
    const list = candidates(h);
    assert.ok(list.length <= 3, `at most 3 offers (${list.length})`);
    assert.ok(list.every((t) => t.teamId !== h.reborn.player.teamId), "never his own team");
    assert.ok(list.every((t) => leagueLayout(h.year + 1).teamIds.includes(t.teamId)));
    for (const t of list) {
      assert.ok(t.p >= OFFER_P_FLOOR, `p ${t.p} clears the floor`);
      assert.ok(skillOf(tryoutType(h.card), h.card) > t.facts.supply, "he is better at his kind than their best at his line");
      assert.ok(["good", "fair", "slim"].includes(t.interest));
    }
    assert.deepEqual(list, candidates(h), "the same season reads the same offers");
  }
  const { list } = withOffers(SCORER, 2);
  assert.ok(list.length >= 2, "some productive hero does draw offers");
});

test("4. rank is by real team need + fit: the top three are the three where he is most better than what they have", () => {
  const h = withOffers(SCORER, 3);
  const type = tryoutType(h.card);
  const heroSkill = skillOf(type, h.card);
  const heroOvr = overall(h.card);
  const all = leagueLayout(h.year + 1).teamIds.filter((id) => id !== h.reborn.player.teamId)
    .map((id) => ({ id, f: teamFacts(rosterRows(ROWS, id, h.year + 1), h.card, type) })).filter((t) => t.f)
    .map((t) => ({ ...t, p: interestOf(heroOvr, t.f, {}) }))
    .filter((t) => t.p >= OFFER_P_FLOOR && heroSkill > t.f.supply && seasonPerformance(h.reborn, h.year).production >= OFFER_MIN_PRODUCTION)
    .map((t) => ({ ...t, score: (heroSkill - t.f.supply) + (heroOvr - (t.f.rival ? t.f.rival.ovr : heroOvr)) }))
    .sort((a, b) => b.score - a.score || b.p - a.p || a.id.localeCompare(b.id))
    .slice(0, 3).map((t) => t.id);
  assert.deepEqual(h.list.map((t) => t.teamId), all, "the card shows the three keenest teams, in order");
  assert.ok(h.list.every((t, i, xs) => i === 0 || t.score <= xs[i - 1].score), "scores do not rise down the list");
});

test("5. a playmaker who scores nothing still proves it with assists; a scorer's proof is points — production, not points alone", () => {
  const { card, list } = withOffers(PLAYMAKER);
  assert.ok(list.length >= 1, "0 points, 7 assists a game is a season that earns offers");
  assert.ok(list.every((t) => skillOf(tryoutType(card), card) > t.facts.supply));
});

test("6. cut heroes: the free-agent bonus is the same path, and the same proof is still required", () => {
  const h = withOffers(SCORER);
  const cut = structuredClone(h.reborn);
  cut.player.freeAgency = { status: "tryout", sinceYear: h.year };
  const cutList = offerCandidates(cut, { players: ROWS, year: h.year, card: h.card });
  assert.ok(cutList.length >= 1, "a cut hero who produced still draws offers — the way back, not just the tryout");
  const plain = new Map(h.list.map((t) => [t.teamId, t.p]));
  for (const t of cutList) {
    if (plain.has(t.teamId)) assert.ok(t.p >= plain.get(t.teamId), "the same team wants a cut hero at least as much");
  }
  for (let i = 0; i < 20; i++) {
    const cutFringe = hero(`offers-cut-fringe-${i}`, 10, FRINGE);
    cutFringe.reborn.player.freeAgency = { status: "tryout", sinceYear: cutFringe.year };
    assert.equal(candidates(cutFringe).length, 0, "cut + 2 a game still draws nobody: the tryout is his way back");
    assert.equal(cutFringe.reborn.player.freeAgency.status, "tryout", "nothing about the scan touches the tryout");
  }
});

test("7. one move per offseason: accepting an offer and asking for a trade share the slot, in both directions", () => {
  const h = withOffers(SCORER, 2);
  assert.equal(offerBlocker(h.reborn, { year: h.year }), null);
  assert.equal(tradeBlocker(h.reborn, { year: h.year }), null);
  // Ask first: the offer slot closes.
  const [pick] = tradeCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes" });
  const asked = requestTrade(h.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes", to: pick.teamId });
  assert.equal(offerBlocker(asked.reborn, { year: h.year }), "used");
  assert.throws(() => acceptOffer(asked.reborn, { players: ROWS, year: h.year, card: h.card, to: h.list[0].teamId }), /unavailable: used/);
  // Accept first: the trade slot closes.
  const accepted = acceptOffer(h.reborn, { players: ROWS, year: h.year, card: h.card, to: h.list[0].teamId });
  assert.equal(offerBlocker(accepted.reborn, { year: h.year }), "used");
  assert.throws(() => requestTrade(accepted.reborn, { players: ROWS, year: h.year, card: h.card, motive: "fit", to: pick.teamId }), /unavailable: used/);
  // Next offseason the slot opens again, either way.
  assert.equal(offerBlocker(accepted.reborn, { year: h.year + 1 }), null);
  assert.equal(offerBlocker(asked.reborn, { year: h.year + 1 }), null);
});

test("8. accept is the team's decision, no second roll: the record, the transfer and the timeline event, nothing moved yet", () => {
  const h = withOffers(SCORER, 2);
  const [first, second] = h.list;
  assert.throws(() => acceptOffer(h.reborn, { players: ROWS, year: h.year, card: h.card, to: h.reborn.player.teamId }), /not one of the teams that offered/);
  const out = acceptOffer(h.reborn, { players: ROWS, year: h.year, card: h.card, to: first.teamId });
  assert.deepEqual(out.result, { p: first.p, to: first.teamId });
  assert.deepEqual(out.reborn.player.teamOffer, { year: h.year, to: first.teamId, p: first.p });
  assert.deepEqual(out.reborn.player.transfer, { year: h.year, from: h.reborn.player.teamId, to: first.teamId, motive: "offer" });
  const last = out.reborn.timeline.events.at(-1);
  assert.deepEqual(last, { year: h.year, event: "offer_accepted", from: h.reborn.player.teamId, to: first.teamId, motive: "offer" });
  assert.equal(out.reborn.player.teamId, h.reborn.player.teamId, "nothing moves until the next season starts");
  assert.equal(h.reborn.player.teamOffer, undefined, "the input is never mutated");
  assert.throws(() => acceptOffer(out.reborn, { players: ROWS, year: h.year, card: h.card, to: second.teamId }), /unavailable: used/, "one move only");
  assert.equal(collectEvidence(out.reborn).filter((r) => r.kind === "trade").length, 0, "an accepted offer is not a `trade` event, so it never settles a 'trade me' promise");
});

test("9. the move happens when the next season starts — including for a cut hero, whose tryout is replaced by the offer", () => {
  const cut = hero(`offers-cut-move-1`, 10, SCORER);
  const cutList = offerCandidates(cut.reborn, { players: ROWS, year: cut.year, card: cut.card });
  assert.ok(cutList.length >= 1, "a cut hero who produced has an offer to take");
  const out = acceptOffer(cut.reborn, { players: ROWS, year: cut.year, card: cut.card, to: cutList[0].teamId });
  const settled = settleContract(out.reborn, { year: cut.year }).reborn;
  assert.equal(settled.player.contractStatus, "cut", "the contract still settles as cut — the offer is the way back, not a re-sign");
  const rolled = rolloverSeason(settled, { year: cut.year, players: ROWS }).reborn;
  assert.equal(rolled.player.teamId, cutList[0].teamId);
  assert.equal(rolled.player.seasonYear, cut.year + 1);
  assert.equal(rolled.player.coachTrust, carriedTrust(10), "half of nothing above camp is camp");
  assert.equal(rolled.player.contractStatus, "camp");
  assert.equal(rolled.player.freeAgency, undefined, "the tryout does not follow him to the new team");
  assert.deepEqual(rolled.player.teamOffer, { year: cut.year, to: cutList[0].teamId, p: cutList[0].p }, "the record of the offer stays");
});

test("10. decline costs nothing, consumes nothing, and is kept as career history — the same team twice is one event", () => {
  const h = withOffers(SCORER, 2);
  const [first, second] = h.list;
  const declined = declineOffer(h.reborn, { players: ROWS, year: h.year, card: h.card, to: first.teamId });
  assert.deepEqual(declined.result, { to: first.teamId, declined: true });
  const last = declined.reborn.timeline.events.at(-1);
  assert.deepEqual(last, { year: h.year, event: "offer_declined", from: h.reborn.player.teamId, to: first.teamId, motive: "offer" });
  assert.equal(declined.reborn.player.teamOffer, undefined, "declining records history, not a move");
  assert.equal(declined.reborn.player.transfer, undefined);
  assert.equal(offerBlocker(declined.reborn, { year: h.year }), null, "the slot is still open");
  assert.deepEqual(declinedOfferTeams(declined.reborn, { year: h.year }), [first.teamId]);
  // The other offer is still his to take.
  const accepted = acceptOffer(declined.reborn, { players: ROWS, year: h.year, card: h.card, to: second.teamId });
  assert.equal(accepted.reborn.player.teamOffer.to, second.teamId);
  // But the declined one is closed.
  assert.throws(() => acceptOffer(declined.reborn, { players: ROWS, year: h.year, card: h.card, to: first.teamId }), /already declined/);
  const again = declineOffer(declined.reborn, { players: ROWS, year: h.year, card: h.card, to: first.teamId });
  assert.deepEqual(again.result, { to: first.teamId, declined: false });
  assert.equal(again.reborn, declined.reborn, "the second decline changes nothing");
  assert.equal(again.reborn.timeline.events.filter((e) => e.event === "offer_declined").length, 1, "one refusal, one event");
  assert.equal(h.reborn.player.teamOffer, undefined, "the input is never mutated");
  assert.throws(() => declineOffer(h.reborn, { players: ROWS, year: h.year, card: h.card, to: h.reborn.player.teamId }), /not one of the teams that offered/);
});

test("11. the gate, unit by unit: each condition alone vetoes, and all four together pass", () => {
  const facts = { supply: 60, rival: { ovr: 55 } };
  const proven = { played: 82, production: 10 };
  assert.equal(offerQualifies(0.5, facts, 65, proven), true);
  assert.equal(offerQualifies(0.39, facts, 65, proven), false, "below the 0.40 willingness floor");
  assert.equal(offerQualifies(0.5, { supply: 65, rival: { ovr: 55 } }, 65, proven), false, "no better at his kind than their best: no need");
  assert.equal(offerQualifies(0.5, facts, 65, { played: 5, production: 10 }), false, "five games are not a season");
  assert.equal(offerQualifies(0.5, facts, 65, { played: 82, production: 4 }), false, "2 points a game is not proof");
  assert.equal(offerQualifies(0.5, facts, 65, { played: 82, production: 6 }), true, "exactly at the proof line passes");
});

test("12. old saves: no offer field, no offer shown; a last-year offer does not block this year", () => {
  const h = withOffers(SCORER);
  assert.equal(h.reborn.player.teamOffer, undefined, "a save that never took an offer has no field");
  assert.equal(offerBlocker(h.reborn, { year: h.year }), null);
  const stale = structuredClone(h.reborn);
  stale.player.teamOffer = { year: h.year - 1, to: h.list[0].teamId, p: 0.5 };
  assert.equal(offerBlocker(stale, { year: h.year }), null, "last year's offer is history, not a lock");
  const out = acceptOffer(stale, { players: ROWS, year: h.year, card: h.card, to: h.list[0].teamId });
  assert.equal(out.reborn.player.teamOffer.year, h.year, "this year's acceptance overwrites the stale record");
});
