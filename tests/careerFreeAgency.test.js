/** B400-FA1: the free-agent window of a contracts career -- opened by the offseason, offered into, and settled before the first game. */
import test from "node:test";
import assert from "node:assert/strict";
import { completeCareerOffseason, createLeagueCareer, makeCareerDraftPick, prepareCareerOffseason } from "../js/modes/leagueCareer.js";
import { freeAgencyBoard, freeAgencyOpen, freeAgencyState, leanOf, resolveFreeAgency, setOffer, withdrawOffer } from "../js/modes/careerFreeAgency.js";
import { FA_TUNING } from "../js/career/freeAgency.js";
import { teamPayroll } from "../js/engine/seasonMarket.js";
import { overall } from "../js/data/players.js";
import { playerNeeds } from "../js/engine/playerNeeds.js";
import { renewedContract } from "../js/career/contracts.js";
import { startRollover } from "../js/modes/careerContracts.js";
import { SEASON_MAX_ROSTER } from "../js/engine/seasonMarket.js";
import { card } from "./helpers/lockerRoomFixture.js";
import { follow, recruitingBoard } from "../js/modes/careerRecruiting.js";
import { freeAgencyHtml } from "../js/ui/freeAgencyHtml.js";
import { league, moneyMan, titleChaser, windowOpen, YEAR } from "./helpers/freeAgencyFixture.js";

const find = (career, id) => Object.entries(career.season.teams).find(([, t]) => t.players.some((p) => p.id === id))?.[0] ?? null;
const inPool = (career, id) => career.season.freeAgents.some((p) => p.id === id);
const dealFor = (career, id) => Object.values(career.season.teams).flatMap((t) => t.players).find((p) => p.id === id);

test("with the rule off there is no window, whatever the offseason did", () => {
  const off = createLeagueCareer({ kind: "franchise", careerId: "off", season: league().season });
  assert.equal(freeAgencyState(off), null);
  assert.equal(freeAgencyBoard(off), null);
  assert.equal(resolveFreeAgency(off), off, "nothing to settle: the same career back");
});

test("nobody walking means no window and nothing to settle", () => {
  const career = windowOpen([]);
  assert.equal(career.management.freeAgency, null);
  assert.equal(freeAgencyOpen(career), false);
});

test("the board lists the men who walked with the clubs that would bid, never the club he walked from", () => {
  const man = titleChaser("star");
  const career = windowOpen([man], { from: { star: "T1" } });
  const board = freeAgencyBoard(career);
  assert.equal(board.open, true);
  assert.equal(board.men.length, 1);
  const [one] = board.men;
  assert.equal(one.fromName, "Club T1");
  assert.deepEqual(one.rivals.map((r) => r.teamId).sort(), ["T0", "T2"], "T1 turned him down once already; T3 is the user's");
  assert.equal(one.ask.salary, 120);
  assert.equal(one.offer, null, "no offer made yet");
  assert.equal(one.lean, "rival", "a title-minded man at the .200 club of the user's leans to a contender");
});

test("an offer is a deal from his range; anything else is refused, and so is any offer without the right to sign", () => {
  const career = windowOpen([titleChaser("star")]);
  const board = freeAgencyBoard(career);
  const { salaries, years } = board.men[0].range;
  const made = setOffer(career, "star", { salary: salaries.at(-1), years: years.at(-1) });
  assert.deepEqual(freeAgencyState(made).offers.star, { salary: salaries.at(-1), years: years.at(-1) });
  assert.equal(freeAgencyBoard(made).men[0].offer.salary, salaries.at(-1));
  assert.deepEqual(freeAgencyState(withdrawOffer(made, "star")).offers, {});
  assert.throws(() => setOffer(career, "star", { salary: 119, years: 1 }), /not a deal/);
  assert.throws(() => setOffer(career, "star", { salary: salaries[0], years: 99 }), /not a deal/);
  assert.throws(() => setOffer(career, "nobody", { salary: salaries[0], years: 1 }), /not on the market/);
  const coachOnly = { ...career, role: "COACH" };
  assert.throws(() => setOffer(coachOnly, "star", { salary: salaries[0], years: 1 }));
  assert.throws(() => setOffer(resolveFreeAgency(career), "star", { salary: salaries[0], years: 1 }), /no open/);
});

test("settling: a contender takes the title-minded man, and the club, the pool and the payroll all move with him", () => {
  const career = windowOpen([titleChaser("star")]);
  const before = structuredClone(career);
  const after = resolveFreeAgency(career);
  assert.deepEqual(career, before, "resolving returns a new career; the old one is untouched");
  const [result] = freeAgencyState(after).results;
  assert.equal(result.outcome, "club");
  assert.equal(result.teamId, "T0");
  assert.equal(result.reason, "title");
  assert.equal(find(after, "star"), "T0");
  assert.equal(inPool(after, "star"), false);
  const signed = dealFor(after, "star");
  assert.equal(signed.salary, result.salary);
  assert.equal(signed.contract.salary, result.salary);
  assert.equal(signed.contract.yearsRemaining, result.years);
  assert.equal(signed.contract.signedYear, YEAR, "signed this year: this year's offseason step does not count him early");
  assert.equal(freeAgencyState(after).status, "resolved");
  assert.equal(freeAgencyOpen(after), false);
  assert.equal(resolveFreeAgency(after), after, "settled once, settled for good");
});

test("the user's offer wins a man the rivals could not hold, and signs him like signFreeAgent would", () => {
  // Nobody else has room: the user is the only bidder, at a .600 club (so his offer clears the floor).
  const full = { T0: 15, T1: 15, T2: 15 };
  const open = windowOpen([moneyMan("m")], { sizes: full, records: { T0: 0.5, T1: 0.5, T2: 0.5, T3: 0.6 } });
  const range = freeAgencyBoard(open).men[0].range;
  const offered = setOffer(open, "m", { salary: range.salaries.at(-1), years: range.ask.years });
  const after = resolveFreeAgency(offered);
  const [result] = freeAgencyState(after).results;
  assert.equal(result.outcome, "you");
  assert.equal(find(after, "m"), "T3");
  assert.equal(dealFor(after, "m").contract.salary, range.salaries.at(-1));
  assert.equal(dealFor(after, "m").salary, range.salaries.at(-1), "the payroll reads the card's own salary, so the agreed price is the one he is paid");
  assert.equal(teamPayroll(after.season.teams.T3), teamPayroll(open.season.teams.T3) + range.salaries.at(-1));
  assert.deepEqual(after.season.tradeLog.at(-1), { type: "sign", year: YEAR, day: undefined, playerId: "m", name: "m", salary: range.salaries.at(-1) });
  assert.equal(after.season.teams.T3.players.length, 11);
});

test("with nobody else bidding and no offer from the user he stays on the shelf, still signable the old way", () => {
  const open = windowOpen([moneyMan("m")], { sizes: { T0: 15, T1: 15, T2: 15 } });
  const after = resolveFreeAgency(open);
  assert.equal(freeAgencyState(after).results[0].outcome, "unsigned");
  assert.equal(inPool(after, "m"), true);
  assert.equal(find(after, "m"), null);
});

test("a man will not sign for a club he cannot stand, however it asks", () => {
  // The user's club is last (.050) and every other club is full: a title-minded man turns down the only offer, at the lowest price and shortest deal.
  const open = windowOpen([titleChaser("star")], { sizes: { T0: 15, T1: 15, T2: 15 }, records: { T0: 0.5, T1: 0.5, T2: 0.5, T3: 0.05 } });
  const { salaries } = freeAgencyBoard(open).men[0].range;
  const after = resolveFreeAgency(setOffer(open, "star", { salary: salaries[0], years: 1 }));
  const [result] = freeAgencyState(after).results;
  assert.equal(result.outcome, "unsigned");
  assert.equal(result.offered, true, "the offer was made, and refused");
  assert.equal(find(after, "star"), null);
});

test("an offer the club can no longer afford when the window closes is withdrawn, and said so", () => {
  const open = windowOpen([moneyMan("m")], { sizes: { T0: 15, T1: 15, T2: 15 }, salaries: { T3: 190 } });
  assert.ok(teamPayroll(open.season.teams.T3) < 2800, "fixture: under the era soft cap (2031: 2800), so the offer fits when the window opens");
  const { salaries, ask } = freeAgencyBoard(open).men[0].range;
  const offered = setOffer(open, "m", { salary: salaries.at(-1), years: ask.years });
  const crowded = structuredClone(offered);
  crowded.season.teams.T3.players.forEach((p) => { p.salary = 400; }); // 10 x 400 = 4000, past the era hard cap 3220
  const after = resolveFreeAgency(crowded);
  const [result] = freeAgencyState(after).results;
  assert.equal(result.outcome, "unsigned");
  assert.equal(result.withdrawn, "apron");
  assert.equal(find(after, "m"), null, "he did not sign for a club that could not pay him");
});

test("a club signs at most one man in a window, the better man first, and no roster passes the limit", () => {
  const better = { ...titleChaser("better", 88) };
  const other = { ...titleChaser("other", 80) };
  // Only T0 has room, and plenty of it: nothing but the one-man rule keeps it from taking both.
  const open = windowOpen([other, better], { sizes: { T1: 15, T2: 15 } });
  assert.ok(open.season.teams.T0.players.length <= SEASON_MAX_ROSTER - 2, "fixture: room for both");
  const after = resolveFreeAgency(open);
  const results = Object.fromEntries(freeAgencyState(after).results.map((r) => [r.id, r]));
  assert.equal(results.better.outcome, "club");
  assert.equal(results.better.teamId, "T0");
  assert.equal(results.other.outcome, "unsigned", "T0 signed one man already");
  for (const team of Object.values(after.season.teams)) assert.ok(team.players.length <= SEASON_MAX_ROSTER);
  assert.equal(inPool(after, "other"), true);
});

test("a full roster passes the better man by", () => {
  const open = windowOpen([titleChaser("better", 88), titleChaser("other", 80)], { sizes: { T0: SEASON_MAX_ROSTER - 1, T1: 15, T2: 15 } });
  const after = resolveFreeAgency(open);
  assert.equal(after.season.teams.T0.players.length, SEASON_MAX_ROSTER);
  assert.equal(freeAgencyState(after).results.filter((r) => r.outcome === "club").length, 1);
});

test("the corrupt shapes a save can carry read as no window, not a throw", () => {
  const open = windowOpen([titleChaser("star")]);
  for (const bad of [undefined, "x", 5, [], { status: "open" }, { year: 2031, status: "open", candidates: "no", offers: [], records: 7, results: "no" }]) {
    const career = { ...open, management: { ...open.management, freeAgency: bad } };
    assert.doesNotThrow(() => freeAgencyBoard(career));
    assert.doesNotThrow(() => resolveFreeAgency(career));
  }
});

// -- the offseason: the window is opened by the real summer, and it is the CPU clubs' unhappy men that fill it --------------------------------------

const CLUBS = ["A", "B", "C", "D"];
const withDeal = (c, yearsRemaining, salary = 100) => ({ ...c, salary, contract: { kind: "standard", signedYear: YEAR - 2, salary, years: yearsRemaining + 2, yearsRemaining } });
const ten = (id, extra = {}) => Array.from({ length: 10 }, (_, i) => withDeal(card(`${id}${i}`, 80 - i * 3), 3, 90));

function doneSeason() {
  const teams = Object.fromEntries(CLUBS.map((id) => [id, { id, name: id, isCpu: id !== "B", players: ten(id) }]));
  // Club A finishes last and its best man is a title chaser whose deal is up: he walks.
  teams.A.players[0] = withDeal({ ...titleChaser("walker", 88), id: "walker", bref: "walker" }, 1, 200);
  // A money-minded man on the winning club C, deal up: he stays, at the market price (a CPU club does not pay the user's character markup).
  teams.C.players[4] = withDeal({ ...moneyMan("keeper", 65), id: "keeper", bref: "keeper" }, 1, 100);
  const record = { A: [12, 70], B: [41, 41], C: [60, 22], D: [45, 37] };
  return {
    v: 2, phase: "done", year: YEAR, mode: "modern", seed: 77, userTeamId: "B", customNames: {},
    league: { teamIds: CLUBS, eastIds: ["A", "B"], westIds: ["C", "D"], labels: Object.fromEntries(CLUBS.map((id) => [id, id])), confById: { A: "East", B: "East", C: "West", D: "West" } },
    teams, standings: Object.fromEntries(CLUBS.map((id) => [id, { w: record[id][0], l: record[id][1], pf: 8000, pa: 8000 }])),
    schedule: [], playerSeason: {}, resultsLog: [], tradeLog: [], freeAgents: [], awards: null,
    playoffs: { championId: "C", east: { series: [] }, west: { series: [] }, finals: { high: { id: "C" }, low: { id: "D" } } },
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

test("the summer: a CPU club's title-minded star walks out of a losing club and the window opens with him, remembering where he came from", () => {
  const career = createLeagueCareer({ kind: "franchise", careerId: "fa-summer", season: doneSeason(), contracts: true });
  const after = completeCareerOffseason(finishDraft(prepareCareerOffseason(career))).career;
  assert.equal(find(after, "walker"), null, "he walked out of A");
  const state = freeAgencyState(after);
  assert.equal(state.status, "open");
  assert.deepEqual(state.candidates.map((c) => c.id), ["walker"]);
  assert.equal(state.candidates[0].from, "A");
  assert.equal(state.records.A, 12 / 82, "last season's record, read before the standings reset");
  assert.equal(state.records.C, 60 / 82);
  const board = freeAgencyBoard(after);
  assert.ok(!board.men[0].rivals.some((r) => r.teamId === "A"), "A does not bid for the man who just walked out on it");
  // And the men who stay on CPU clubs still re-sign into real contracts at their market price.
  assert.ok(after.season.teams.C.players.every((p) => p.contract?.yearsRemaining >= 1));
  const keeper = dealFor(after, "keeper");
  assert.ok(playerNeeds(keeper, { overall: overall(keeper) }).focus.includes("financial"), "fixture: he is a money-minded man");
  assert.equal(find(after, "keeper"), "C", "he stayed");
});

test("a CPU club's man who stays re-signs at the market price; the same character on the user's club asks the markup of his character", () => {
  const season = doneSeason();
  const money = (id) => withDeal({ ...moneyMan(id, 65), id, bref: id }, 1, 100);
  season.teams.C.players[4] = money("cpuMan");
  season.teams.B.players[4] = money("userMan");
  const rollover = startRollover(createLeagueCareer({ kind: "franchise", careerId: "fa-price", season, contracts: true }));
  const args = { year: YEAR, seed: 5 };
  const market = (card) => renewedContract(card, { ...args, stance: null }).salary;
  const cpuCard = season.teams.C.players[4];
  const userCard = season.teams.B.players[4];
  assert.equal(rollover.settle(cpuCard, { teamId: "C", ...args }).salary, market(cpuCard), "a CPU club pays the market price");
  assert.ok(rollover.settle(userCard, { teamId: "B", ...args }).salary > market(userCard), "fixture: the user's money-minded man does ask more, so the comparison above means something");
});

test("the club he walked out of never gets him back, even when it is the best club in the league", () => {
  const star = titleChaser("star");
  const career = windowOpen([star], { from: { star: "T0" } }); // T0 won .800: the one a title-minded man would pick
  const [result] = freeAgencyState(resolveFreeAgency(career)).results;
  assert.equal(result.outcome, "club");
  assert.notEqual(result.teamId, "T0");
  assert.equal(find(resolveFreeAgency(career), "star"), result.teamId);
});

test("a club signs at most one man in a window: the second-best man goes elsewhere or stays unsigned", () => {
  const men = ["a", "b", "c", "d"].map((id) => titleChaser(id));
  const done = resolveFreeAgency(windowOpen(men));
  for (const id of ["T0", "T1", "T2"]) {
    assert.ok(done.season.teams[id].players.length <= 11, `${id} took on at most one of the four`);
  }
});

test("'neck and neck' is only said when the user is one of the two at the top: two CPU clubs a hair apart is not news to him", () => {
  const man = titleChaser("star");
  const open = windowOpen([man], { records: { T0: 0.8, T1: 0.8, T2: 0.1, T3: 0.2 } }); // T0 and T1 identical: only the tie-break tells them apart
  const { salaries } = freeAgencyBoard(open).men[0].range;
  const low = freeAgencyBoard(setOffer(open, "star", { salary: salaries[0], years: 1 })).men[0];
  assert.notEqual(low.lean, "close", "the user's low offer is nowhere near the top two");
  assert.equal(low.lean, "rival");
});

test("leanOf: 'close' only when the user is one of the two at the top and the gap is within the tie margin", () => {
  const v = (winner, second, margin) => ({ winner: winner && { teamId: winner }, second: second && { teamId: second }, margin });
  const gap = FA_TUNING.close;
  assert.equal(leanOf(v(null, "T0", 0), "T3", true), "none");
  assert.equal(leanOf(v("T0", "T1", gap / 2), "T3", true), "rival", "two CPU clubs a hair apart, the user an also-ran: not news to him");
  assert.equal(leanOf(v("T0", "T3", gap / 2), "T3", true), "close", "the user is second, a hair behind");
  assert.equal(leanOf(v("T3", "T0", gap / 2), "T3", true), "close", "the user is first, a hair ahead");
  assert.equal(leanOf(v("T0", "T3", gap * 3), "T3", true), "rival");
  assert.equal(leanOf(v("T3", "T0", gap * 3), "T3", true), "you");
  assert.equal(leanOf(v("T0", "T1", gap / 2), "T3", false), "rival", "no offer from the user: never 'close'");
});

test("settling clears the user's offers: a closed window keeps no pending deal behind", () => {
  const open = windowOpen([titleChaser("star")]);
  const [salary] = freeAgencyBoard(open).men[0].range.salaries;
  const offered = setOffer(open, "star", { salary, years: 1 });
  assert.deepEqual(Object.keys(freeAgencyState(offered).offers), ["star"], "the offer is there while the window is open");
  assert.deepEqual(freeAgencyState(resolveFreeAgency(offered)).offers, {}, "and gone once it is settled");
});

test("B400-R1, the whole loop: follow a CPU club's star, meet him in a real game, he walks in the real summer, and the window shows what you learned", () => {
  const season = doneSeason();
  season.schedule = [[{ homeId: "B", awayId: "A", played: true }]];
  season.playerSeason = { "A:walker": { teamId: "A", bref: "walker", stats: { gp: 30, min: 900, pts: 600, reb: 150, ast: 90 } } };
  const watching = follow(createLeagueCareer({ kind: "franchise", careerId: "loop", season, contracts: true }), "walker");
  assert.equal(recruitingBoard(watching).entries[0].teamName, "A");

  const after = completeCareerOffseason(finishDraft(prepareCareerOffseason(watching))).career;
  assert.equal(find(after, "walker"), null, "he walked out of A in the real summer");
  const [entry] = recruitingBoard(after).entries;
  assert.deepEqual([entry.status, entry.levelId, entry.metYears], ["free", "acquaintance", [YEAR]], "still on your list, now a free agent, and the meeting was written down before the season's numbers reset");
  const man = freeAgencyBoard(after).men.find((one) => one.id === "walker");
  assert.equal(man.recruit.levelId, "acquaintance");
  assert.deepEqual(man.recruit.needs, ["championship"], "what you learned from meeting him: the one thing that stands out most");
  assert.ok(freeAgencyState(after).candidates.some((one) => one.id === "walker" && one.from === "A"), "he is in the window, remembering the club he walked from");
  assert.match(freeAgencyHtml(freeAgencyBoard(after), { lang: "en" }), /You have been following him \(bond: Acquaintance\)/);
});
