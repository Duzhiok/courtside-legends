/**
 * B160 C5c: a trade request in the offseason. Three teams from the next season's real rosters, one request, an answer rolled on the facts
 * (never a promise), the move made when the next season starts, half of his standing carried, nothing lost on a refusal.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { overall } from "../js/data/players.js";
import { createRebornState } from "../js/reborn/identity.js";
import { nextSeasonCard, rolloverSeason, settleContract } from "../js/reborn/contract.js";
import { leagueLayout } from "../js/reborn/franchises.js";
import { rosterRows } from "../js/reborn/rosters.js";
import { buildSeason } from "../js/reborn/season.js";
import { tryoutType } from "../js/reborn/tryoutRules.js";
import {
  CANDIDATES, TRADE_MOTIVES, TRADE_TRUST_KEEP, applyTransfer, carriedTrust, interestLabel, interestOf, requestTrade, skillOf, teamFacts, tradeBlocker, tradeCandidates,
} from "../js/reborn/teamchange.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const hero = (seed = "trade-1", trust = 50) => {
  const start = createRebornState(seed, ROWS);
  start.player.coachTrust = trust;
  const year = start.player.seasonYear;
  const card = nextSeasonCard(start, { year: year + 1, players: ROWS });
  return { start, year, card };
};
const ask = (start, year, card, motive = "minutes") => {
  const [pick] = tradeCandidates(start, { players: ROWS, year, card, motive });
  return { pick, ...requestTrade(start, { players: ROWS, year, card, motive, to: pick.teamId }) };
};

test("1. he keeps half of what he had above camp, and a hero below camp starts at camp", () => {
  assert.equal(TRADE_TRUST_KEEP, 0.5);
  assert.equal(carriedTrust(25), 25);
  assert.equal(carriedTrust(50), 38);
  assert.equal(carriedTrust(80), 53);
  assert.equal(carriedTrust(100), 63);
  assert.equal(carriedTrust(10), 25, "a hero who sat at the end of the bench gets a fresh start, not his old number");
});

test("2. three teams for each of the three asks, never his own, each read from the next season's real rows", () => {
  const { start, year, card } = hero();
  for (const motive of TRADE_MOTIVES) {
    const teams = tradeCandidates(start, { players: ROWS, year, card, motive });
    assert.equal(teams.length, CANDIDATES, motive);
    assert.ok(teams.every((t) => t.teamId !== start.player.teamId), "not the team he is on");
    assert.ok(teams.every((t) => leagueLayout(year + 1).teamIds.includes(t.teamId)));
    assert.ok(teams.every((t) => t.p >= 0.15 && t.p <= 0.9 && ["good", "fair", "slim"].includes(t.interest)));
    assert.deepEqual(teams, tradeCandidates(start, { players: ROWS, year, card, motive }), "deterministic");
  }
  assert.throws(() => tradeCandidates(start, { players: ROWS, year, card, motive: "money" }), /motive is invalid/);
});

test("3. each ask picks by its own fact: the fewest minutes taken, the biggest hole he fills, the strongest eight", () => {
  const { start, year, card } = hero("trade-2");
  const type = tryoutType(card);
  const all = leagueLayout(year + 1).teamIds.filter((id) => id !== start.player.teamId)
    .map((id) => ({ id, f: teamFacts(rosterRows(ROWS, id, year + 1), card, type) })).filter((t) => t.f);
  const ids = (m) => tradeCandidates(start, { players: ROWS, year, card, motive: m }).map((t) => t.teamId);
  const best = (score) => all.map((t) => ({ id: t.id, s: score(t.f) })).sort((a, b) => b.s - a.s || a.id.localeCompare(b.id)).slice(0, 3).map((t) => t.id);
  assert.deepEqual(ids("minutes"), best((f) => -((f.rival ? f.rival.ovr : 0) + f.crowd / 100)));
  assert.deepEqual(ids("fit"), best((f) => skillOf(type, card) - f.supply));
  assert.deepEqual(ids("contender"), best((f) => f.strength));
  assert.notDeepEqual(ids("minutes"), ids("contender"), "the asks are different questions");
  const seen = tradeCandidates(start, { players: ROWS, year, card, motive: "minutes" })[0];
  assert.ok((seen.facts.rival?.ovr ?? 0) <= Math.min(...all.map((t) => t.f.rival?.ovr ?? 0)) + 1e-9, "the first is the team whose man in front of him is the weakest");
});

test("4. how much a team wants him: his overall against its weakest rotation man, a chance and never a certainty; a hero who was cut costs nothing", () => {
  const facts = { weakest: 60 };
  assert.equal(interestOf(60, facts), 0.5);
  assert.ok(interestOf(70, facts) > interestOf(55, facts));
  assert.equal(interestOf(99, facts), 0.9, "never a sure thing");
  assert.equal(interestOf(10, facts), 0.15, "never a sure no");
  assert.ok(interestOf(55, facts, { freeAgent: true }) - interestOf(55, facts) >= 0.2, "a free agent is easier to sign");
  assert.deepEqual([0.9, 0.5, 0.2].map(interestLabel), ["good", "fair", "slim"]);
  const { start, year, card } = hero("trade-3");
  const cut = structuredClone(start);
  cut.player.freeAgency = { status: "tryout", sinceYear: year };
  const a = tradeCandidates(start, { players: ROWS, year, card, motive: "minutes" })[0];
  const b = tradeCandidates(cut, { players: ROWS, year, card, motive: "minutes" })[0];
  assert.ok(b.p >= a.p, "the same team wants a cut hero at least as much");
});

test("5. one request an offseason; the team must be one of the three; the answer is recorded and replays the same", () => {
  const { start, year, card } = hero();
  assert.equal(tradeBlocker(start, { year }), null);
  assert.throws(() => requestTrade(start, { players: ROWS, year, card, motive: "minutes", to: start.player.teamId }), /not one of the teams offered/);
  const first = ask(start, year, card);
  assert.equal(tradeBlocker(first.reborn, { year }), "used");
  assert.equal(tradeBlocker(first.reborn, { year: year + 1 }), null, "next offseason he may ask again");
  assert.throws(() => requestTrade(first.reborn, { players: ROWS, year, card, motive: "fit", to: first.pick.teamId }), /unavailable: used/);
  assert.deepEqual(ask(start, year, card).result, first.result, "the same request gets the same answer");
  assert.equal(start.player.tradeRequest, undefined, "the input is never mutated");
});

test("6. over many heroes both answers happen, and each is recorded in the form a promise reads", () => {
  let yes = 0;
  let no = 0;
  for (let i = 0; i < 40; i++) {
    const { start, year, card } = hero(`trade-many-${i}`);
    const { reborn, result, pick } = ask(start, year, card);
    const last = reborn.timeline.events.at(-1);
    if (result.accepted) {
      yes += 1;
      assert.deepEqual(reborn.player.transfer, { year, from: start.player.teamId, to: pick.teamId, motive: "minutes" });
      assert.deepEqual({ event: last.event, to: last.to, year: last.year }, { event: "trade", to: pick.teamId, year });
    } else {
      no += 1;
      assert.equal(reborn.player.transfer, undefined, "a refusal moves nobody");
      assert.equal(last.event, "trade_request", "and is not a 'trade' a promise could settle on");
    }
    assert.equal(reborn.player.teamId, start.player.teamId, "nothing moves until the next season starts");
    assert.equal(reborn.player.coachTrust, start.player.coachTrust, "and nothing is lost by asking");
  }
  assert.ok(yes > 3 && no > 3, `a request is a chance, not a rule (${yes} yes, ${no} no of 40)`);
});

function accepted() {
  for (let i = 0; i < 80; i++) {
    const { start, year, card } = hero(`trade-ok-${i}`, 70);
    const out = ask(start, year, card);
    if (out.result.accepted) return { start, year, card, ...out };
  }
  throw new Error("no accepted request in 80 tries");
}

test("7. the move happens when the next season starts: new team, half the standing, a fresh contract, nothing of the old coach's chances", () => {
  const { year, reborn, pick } = accepted();
  reborn.player.ask = { boostLeft: 2, cooldownUntil: 99 };
  reborn.player.tryout = { year, week: 3, passed: true, boostLeft: 1 };
  reborn.player.review = { status: "trial" };
  const settled = settleContract(reborn, { year }).reborn;
  const rolled = rolloverSeason(settled, { year, players: ROWS }).reborn;
  assert.equal(rolled.player.teamId, pick.teamId);
  assert.equal(rolled.player.seasonYear, year + 1);
  assert.equal(rolled.player.coachTrust, carriedTrust(70));
  assert.equal(rolled.player.contractStatus, "camp");
  assert.equal(rolled.player.rotationRole, "bench", "38 is a bench hero: nobody is promised a start");
  for (const k of ["ask", "tryout", "review", "transfer", "freeAgency"]) assert.equal(rolled.player[k], undefined, `${k} does not follow him`);
  assert.equal(rolled.player.tradeRequest.accepted, true, "the record of the request stays");
  const startEvent = rolled.timeline.events.at(-1);
  assert.deepEqual({ event: startEvent.event, team: startEvent.team, year: startEvent.year }, { event: "season_start", team: pick.teamId, year: year + 1 });
});

test("8. a refusal changes nothing at the rollover; a cut hero who is refused is exactly as before (camp at 25, same team)", () => {
  let refused;
  for (let i = 0; i < 80 && !refused; i++) {
    const { start, year, card } = hero(`trade-no-${i}`, 70);
    const out = ask(start, year, card);
    if (!out.result.accepted) refused = { start, year, ...out };
  }
  const settled = settleContract(refused.reborn, { year: refused.year }).reborn;
  const rolled = rolloverSeason(settled, { year: refused.year, players: ROWS }).reborn;
  assert.equal(rolled.player.teamId, refused.start.player.teamId);
  assert.equal(rolled.player.coachTrust, 70, "his standing carries on the same team, as it always did");
  const cut = hero("trade-cut", 10);
  const settledCut = settleContract(cut.start, { year: cut.year }).reborn;
  assert.equal(settledCut.player.contractStatus, "cut");
  const back = rolloverSeason(settledCut, { year: cut.year, players: ROWS }).reborn;
  assert.deepEqual([back.player.teamId, back.player.coachTrust, back.player.contractStatus], [cut.start.player.teamId, 25, "camp"], "the old cut path is untouched");
  const copy = structuredClone(refused.reborn);
  copy.player.transfer = { year: refused.year - 1, from: "AAA", to: "BBB", motive: "fit" };
  assert.equal(applyTransfer(copy, refused.year), false, "a transfer recorded for another year is never carried out");
});

test("9. the season he joins is a real one on the new team: its schedule is the new team's, and he is on one roster only", () => {
  const { year, reborn, pick } = accepted();
  const rolled = rolloverSeason(settleContract(reborn, { year }).reborn, { year, players: ROWS }).reborn;
  const season = buildSeason(rolled, ROWS);
  assert.equal(season.year, year + 1);
  assert.ok(season.games.length > 70 && season.games.every((g) => g.homeId === pick.teamId || g.awayId === pick.teamId), "every game is the new team's");
  assert.ok(overall(nextSeasonCard(rolled, { year: year + 1, players: ROWS })) > 0);
});
