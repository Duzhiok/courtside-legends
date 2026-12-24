/**
 * GM4-S1 (B278): the whole offseason of a career built with the contract rule: creation stamps the league, the panel's board reads the real season,
 * and completing the offseason re-signs the men who stay, lets the others walk into the free-agent pool, and keeps the record of it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { completeCareerOffseason, createLeagueCareer, makeCareerDraftPick, prepareCareerOffseason } from "../js/modes/leagueCareer.js";
import { contractBoard, contractsOn } from "../js/modes/careerContracts.js";
import { CONTRACT_TUNING } from "../js/career/contracts.js";
import { CONTRACT_RULE, isExpiring, newContract, termYears } from "../js/engine/contractTerms.js";
import { signFreeAgent } from "../js/engine/seasonMarket.js";
import { card } from "./helpers/lockerRoomFixture.js";

const YEAR = 2030;
const IDS = ["A", "B", "C", "D"];
const withDeal = (c, yearsRemaining, salary = 100, signedYear = YEAR - 2) => ({ ...c, salary, contract: { kind: "standard", signedYear, salary, years: yearsRemaining + 2, yearsRemaining } });

/** A title-minded star: old, rated high, a winner (what playerNeeds reads for "championship"). */
const star = (id) => ({ ...card(id, 90), age: 33, intangibles: { winningImpact: 100 } });

function userRoster() {
  return [
    withDeal(star("star"), 1, 200),
    withDeal(card("mid", 70), 3, 120), // mid-contract: only his clock moves
    withDeal(card("vet", 66), 1, 90), // expiring, no strong feelings
    withDeal(card("bench", 60), 2, 70),
    withDeal(card("b5", 58), 4, 60), withDeal(card("b6", 56), 2, 60), withDeal(card("b7", 54), 2, 60), withDeal(card("b8", 52), 2, 60), withDeal(card("b9", 50), 2, 60),
  ];
}

/** A finished season of four clubs; the user's is B, with the record given. */
function doneSeason({ w = 15, l = 67 } = {}) {
  return {
    v: 2, phase: "done", year: YEAR, mode: "modern", seed: 77, userTeamId: "B", customNames: {},
    league: { teamIds: IDS, eastIds: ["A", "B"], westIds: ["C", "D"], labels: Object.fromEntries(IDS.map((id) => [id, id])), confById: { A: "East", B: "East", C: "West", D: "West" } },
    teams: Object.fromEntries(IDS.map((id) => [id, {
      id, name: id, isCpu: id !== "B",
      players: id === "B" ? userRoster() : [withDeal(card(`${id}-ace`, 75), 1, 150), withDeal(card(`${id}-sub`, 55), 3, 50)],
    }])),
    standings: Object.fromEntries(IDS.map((id) => [id, id === "B" ? { w, l, pf: 8000, pa: 8100 } : { w: 41, l: 41, pf: 8000, pa: 8000 }])),
    schedule: [], playerSeason: {}, resultsLog: [], tradeLog: [], freeAgents: [],
    awards: null,
    playoffs: { championId: "D", east: { series: [] }, west: { series: [] }, finals: { high: { id: "B" }, low: { id: "D" } } },
  };
}

function finishDraft(career) {
  let next = career;
  while (next.management.draft.status === "in_progress") {
    const roster = next.season.teams[next.season.userTeamId].players;
    next = makeCareerDraftPick(next, next.management.draft.prospects[0].prospectId, roster.length >= 15 ? { waivePlayerId: roster[0].id } : {});
  }
  return next;
}

/** Played-games rows so the benched and the played read as they should; everyone plays his usual. */
function withStats(career, rows = {}) {
  const next = structuredClone(career);
  for (const p of next.season.teams.B.players) next.season.playerSeason[`B:${p.id}`] = { stats: { gp: 82, min: 82 * (rows[p.bref] ?? 22), pts: 82 * 12, reb: 82 * 4, ast: 82 * 3 } };
  return next;
}

const make = (options = {}, season = doneSeason()) => createLeagueCareer({ kind: "franchise", careerId: "gm4", season, ...options });
/** The league's whole summer: the draft, then the deals settle. */
const summer = (career) => completeCareerOffseason(finishDraft(prepareCareerOffseason(career))).career;
const roster = (career, team = "B") => career.season.teams[team].players;
const find = (career, bref, team = "B") => roster(career, team).find((p) => p.bref === bref);

test("creation under the rule stamps the league in place; without it nothing is stamped", () => {
  const seasonObject = { ...doneSeason() };
  for (const team of Object.values(seasonObject.teams)) team.players = team.players.map((p) => ({ ...p, contract: undefined }));
  const on = make({ contracts: true }, seasonObject);
  assert.equal(on.season, seasonObject, "the career's season is the app's own object");
  assert.equal(contractsOn(on), true);
  assert.equal(on.season.contractRule, CONTRACT_RULE);
  assert.ok(roster(on).every((p) => p.contract?.yearsRemaining >= 1));
  const off = make({}, { ...doneSeason() });
  assert.equal(contractsOn(off), false);
  assert.equal(off.season.contractRule, undefined);
  assert.equal(contractBoard(off), null);
});

test("the board lists the men whose deal ends this season, best first, with what each would answer", () => {
  const career = withStats(make({ contracts: true }));
  const board = contractBoard(career);
  assert.deepEqual(board.expiring.map((x) => x.bref), ["star", "vet"]);
  assert.equal(board.ready, true);
  assert.equal(board.last, null);
  const [one, two] = board.expiring;
  assert.equal(one.stance.stays, false);
  assert.deepEqual(one.stance.reasons, [{ code: "losing", w: 15, l: 67 }]);
  assert.equal(two.stance.stays, true);
  assert.ok(one.ask > 0 && one.salary === 200 && one.years >= 1);
});

test("in the first weeks the board says it is too early instead of judging", () => {
  const early = make({ contracts: true }, doneSeason({ w: 3, l: 5 }));
  const board = contractBoard(withStats(early));
  assert.equal(board.ready, false);
  assert.equal(board.needGames, CONTRACT_TUNING.minTeamGames);
  assert.ok(board.expiring.every((x) => x.stance.early && x.stance.stays));
});

test("the summer: the man who stays signs a new deal, the title-minded star walks out of a losing club and lands in the free-agent pool", () => {
  const before = withStats(make({ contracts: true }));
  const after = summer(before);
  assert.equal(after.season.year, YEAR + 1);

  assert.equal(find(after, "star"), undefined, "he walked");
  const free = after.season.freeAgents.find((p) => p.bref === "star");
  assert.ok(free, "he is a free agent now");
  assert.equal(free.contract, undefined, "his deal is over");

  const vet = find(after, "vet");
  assert.ok(vet, "he stayed");
  assert.equal(vet.contract.signedYear, YEAR);
  assert.equal(vet.contract.yearsRemaining, vet.contract.years);
  assert.ok(vet.contract.yearsRemaining >= 1);
  assert.equal(vet.salary, vet.contract.salary);

  const mid = find(after, "mid");
  assert.equal(mid.contract.yearsRemaining, 2, "mid-contract: only his clock moves");
  assert.equal(mid.salary, 120, "and his salary stays what it was signed at");

  const { year, notes } = after.management.contracts;
  assert.equal(year, YEAR);
  assert.deepEqual(notes.map((n) => [n.bref, n.outcome]).sort(), [["star", "left"], ["vet", "resigned"]]);
  const left = notes.find((n) => n.bref === "star");
  assert.deepEqual(left.reasons, [{ code: "losing", w: 15, l: 67 }]);
  assert.equal(notes.find((n) => n.bref === "vet").salary, vet.salary);
});

test("the same summer on a winning club: the star stays", () => {
  const winning = withStats(make({ contracts: true }, doneSeason({ w: 55, l: 27 })));
  const after = summer(winning);
  assert.ok(find(after, "star"));
  assert.equal(after.season.freeAgents.some((p) => p.bref === "star"), false);
  assert.equal(after.management.contracts.notes.find((n) => n.bref === "star").outcome, "resigned");
});

test("a promise you broke walks a man out even from a club that wins", () => {
  const winning = withStats(make({ contracts: true }, doneSeason({ w: 55, l: 27 })));
  winning.management.lockerRoom = { talks: {}, kept: 0, broken: 1, promises: [{ id: "vet@10", bref: "vet", name: "vet", kind: "minutes", status: "broken", madeYear: YEAR, madeGame: 10 }] };
  const after = summer(winning);
  assert.equal(find(after, "vet"), undefined);
  assert.deepEqual(after.management.contracts.notes.find((n) => n.bref === "vet").reasons, [{ code: "broken", kind: "minutes" }]);
});

test("the CPU clubs renew into real contracts, so a man traded to you can expire", () => {
  const after = summer(withStats(make({ contracts: true })));
  const ace = find(after, "A-ace", "A");
  assert.ok(ace, "the CPU kept him");
  assert.ok(ace.contract.yearsRemaining >= 1 && ace.contract.yearsRemaining === ace.contract.years, "a fresh deal with years on it, not a husk at zero");
  assert.equal(ace.contract.signedYear, YEAR);
  assert.equal(after.season.freeAgents.some((p) => String(p.bref).includes("-ace")), false, "the CPU never lets a man walk");
});

test("the roster never falls under the minimum: the lowest-rated of the men who would walk stay, at a price", () => {
  const career = make({ contracts: true });
  const mine = roster(career);
  // Everybody's deal ends and everybody is promised-then-broken: nine men would walk from a nine-man club.
  for (const p of mine) p.contract = newContract({ year: YEAR - 2, years: 1, salary: p.salary });
  career.management.lockerRoom = { talks: {}, kept: 0, broken: mine.length, promises: mine.map((p) => ({ id: `${p.bref}@5`, bref: p.bref, name: p.bref, kind: "minutes", status: "broken", madeYear: YEAR, madeGame: 5 })) };
  const after = summer(withStats(career));
  const stayed = roster(after).filter((p) => !p.contract || p.contract.signedYear === YEAR);
  assert.ok(roster(after).length >= 8, `at least the minimum stays (${roster(after).length})`);
  const notes = after.management.contracts.notes;
  const reluctant = notes.filter((n) => n.tags.includes("reluctant"));
  assert.ok(reluctant.length >= 1);
  assert.ok(reluctant.every((n) => n.outcome === "resigned"));
  const walked = notes.filter((n) => n.outcome === "left").map((n) => n.bref);
  assert.ok(walked.includes("star"), "the best of them is never the one the safety net holds back");
  assert.ok(stayed.length >= 1);
});

test("a career without the rule is exactly the old summer: nobody walks and no record is kept", () => {
  const after = summer(withStats(make({}, doneSeason())));
  assert.ok(find(after, "star"), "auto-renewed, as it always was");
  assert.equal(after.management.contracts, undefined);
});

test("a free agent signed in such a season gets a deal of the length he asks, and he is not up the year he signs; in a plain season he gets none", () => {
  const after = summer(withStats(make({ contracts: true })));
  const star = after.season.freeAgents.find((p) => p.bref === "star");
  const signed = signFreeAgent(after.season, star.id, "zh", { career: after });
  assert.equal(signed.ok, true, signed.reason);
  const deal = find(after, "star").contract;
  assert.equal(deal.signedYear, after.season.year);
  assert.equal(deal.yearsRemaining, termYears(find(after, "star")));
  assert.equal(isExpiring(find(after, "star"), after.season.year), false);

  const plain = summer(withStats(make({}, doneSeason())));
  plain.season.freeAgents.push({ ...card("walkin", 60), salary: 50 });
  const walkin = plain.season.freeAgents.find((p) => p.bref === "walkin");
  assert.equal(signFreeAgent(plain.season, walkin.id, "zh", { career: plain }).ok, true);
  assert.equal(find(plain, "walkin").contract, undefined, "no rule, no contract: signing is what it always was");
});
