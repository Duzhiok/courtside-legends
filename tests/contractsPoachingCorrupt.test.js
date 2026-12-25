// B321: B319 findings ④⑤ trivial subset. careerContracts read a corrupt
// roster raw (non-array players / null entries threw in answers and in the
// locker board it consults), startRollover had no contractsOn/null guard,
// settle threw on a null card, a duplicate bref's later stance overwrote the
// best man's answer, finishRollover threw on corrupt working/rollover/
// leavers/freeAgents and duplicated repeat leavers in the pool, and a
// corrupt market estimate made the board's ask NaN. poaching (reputation
// already fixed in B319) threw on non-array eventLog / null log entries and
// on spreading a missing log, concatenated a string frontOfficeTrust
// ("50" + 5 clamped to 100), falsely expired an offer whose year (or the
// season's) was missing and logged year=undefined, and threw inside
// generateInterviewOffers when every club was excluded. Corrupt inputs now
// fall back to each function's existing defaults/empty/refusal shapes;
// nothing is fabricated and valid inputs stay byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { contractBoard, finishRollover, startRollover } from "../js/modes/careerContracts.js";
import { CONTRACT_RULE } from "../js/engine/contractTerms.js";
import {
  acceptPoachOffer, declinePoachOffer, expirePoachOffer, maybeCreatePoachOffer, poachBlocker,
} from "../js/modes/poaching.js";
import { POACH_DECLINE_TRUST_BONUS, POACH_SIGNING_TRUST_BONUS } from "../js/career/balance.js";
import { historicalSeason } from "../js/data/historicalSeasons.js";
import { card } from "./helpers/lockerRoomFixture.js";
import { YEAR as POACH_YEAR, poachReadyRoot, rootWithPoachRoll } from "./helpers/careerFixtures.js";

const YEAR = 2030;
const withDeal = (c, yearsRemaining, salary = 100) => ({
  ...c, salary,
  contract: { kind: "standard", signedYear: YEAR - 2, salary, years: yearsRemaining + 2, yearsRemaining },
});
const star = (id) => ({ ...card(id, 90), age: 33, intangibles: { winningImpact: 100 } });

function career(players, { record = { w: 41, l: 41 }, ...season } = {}) {
  return {
    management: {},
    season: {
      year: YEAR, userTeamId: "B", contractRule: CONTRACT_RULE,
      teams: { B: { id: "B", name: "B", players } },
      standings: { B: record }, playerSeason: {}, freeAgents: [], schedule: [],
      ...season,
    },
  };
}
const roster = () => [
  withDeal(card("star", 90), 1, 200), withDeal(card("vet", 66), 1, 90),
  ...[58, 56, 54, 52, 50, 48].map((base, i) => withDeal(card(`b${i}`, base), 3, 60)),
];

const withStory = (root, patch) => ({ ...root, story: { ...root.story, ...patch } });
const offered = () => rootWithPoachRoll(poachReadyRoot(), maybeCreatePoachOffer, true);

test("anchor: valid board, rollover and poach answers are unchanged", () => {
  const board = contractBoard(career(roster()));
  assert.deepEqual(board.expiring.map((x) => [x.bref, x.salary, x.ask]), [["star", 200, 141], ["vet", 90, 148]]);
  const rollover = startRollover(career(roster()));
  const deal = rollover.settle(withDeal(card("vet", 66), 1, 90), { teamId: "B", year: YEAR + 1, seed: 1 });
  assert.equal(deal.salary, 103);
  assert.deepEqual(rollover.notes.map((n) => [n.bref, n.outcome, n.salary]), [["vet", "resigned", 103]]);
  const root = offered();
  assert.equal(expirePoachOffer(root), root, "same year: still live");
  assert.equal(declinePoachOffer(withStory(root, { frontOfficeTrust: 98 })).story.frontOfficeTrust, 100);
  assert.equal(poachBlocker(poachReadyRoot()), null);
});

test("contractBoard: non-array players / null and junk entries never throw, real men still listed", () => {
  for (const bad of ["starvet", { 0: withDeal(card("star", 90), 1) }, 42]) {
    assert.deepEqual(contractBoard(career(bad)).expiring, [], String(bad));
  }
  const mixed = contractBoard(career([null, "junk", 42, ...roster(), null]));
  assert.deepEqual(mixed.expiring.map((x) => x.bref), ["star", "vet"]);
});

test("contractBoard: a corrupt estimate never makes ask NaN; negative salary keeps its floor", () => {
  const corrupt = { ...withDeal(card("star", 90), 1, 200), market: { salaryMult: "x" } };
  const [entry] = contractBoard(career([corrupt, ...roster().slice(1)])).expiring;
  assert.ok(Number.isFinite(entry.ask), `ask ${entry.ask}`);
  assert.equal(entry.ask, entry.salary, "falls back to the salary already on the card");
  const [negative] = contractBoard(career([withDeal(card("star", 90), 1, -500), ...roster().slice(1)])).expiring;
  assert.equal(negative.salary, 25);
  assert.ok(Number.isFinite(negative.ask) && negative.ask >= 0);
});

test("startRollover: null career / rule off is the inert nothing-to-do rollover", () => {
  for (const bad of [null, undefined, {}, career(roster(), { contractRule: undefined })]) {
    const rollover = startRollover(bad);
    assert.deepEqual(rollover.leavers, []);
    assert.deepEqual(rollover.notes, []);
    const deal = rollover.settle(withDeal(card("star", 90), 1, 200), { teamId: "B", year: YEAR + 1, seed: 1 });
    assert.equal(deal.salary, 200, "renewed at his price, no stance, no note");
    assert.deepEqual(rollover.notes, []);
  }
});

test("settle: null/junk card and missing context never throw or fabricate a deal", () => {
  const rollover = startRollover(career(roster()));
  assert.equal(rollover.settle(null, { teamId: "B", year: YEAR + 1, seed: 1 }), null);
  assert.equal(rollover.settle("junk", { teamId: "B", year: YEAR + 1, seed: 1 }), null);
  assert.equal(rollover.settle(withDeal(card("cpu", 80), 1, 150)), null, "no context: no year to sign in");
  assert.deepEqual(rollover.notes, []);
});

test("settle: a duplicate bref keeps the best man's answer; a leaver's note salary floors at 0", () => {
  const players = [
    withDeal(star("star"), 1, -500),
    withDeal({ ...card("star", 60), id: "star2" }, 1, 50),
    ...[58, 56, 54, 52, 50, 48, 46, 44].map((base, i) => withDeal(card(`b${i}`, base), 3, 60)),
  ];
  const rollover = startRollover(career(players, { record: { w: 15, l: 67 } }));
  const deal = rollover.settle(withDeal(star("star"), 1, -500), { teamId: "B", year: YEAR + 1, seed: 1 });
  assert.equal(deal, null, "the title-minded star walks; his weaker namesake does not overrule him");
  assert.deepEqual(rollover.notes.map((n) => [n.outcome, n.salary]), [["left", 0]]);
});

test("finishRollover: corrupt working/rollover/leavers/freeAgents fall back, repeat leavers land once", () => {
  assert.equal(finishRollover(null, { leavers: [], notes: [] }, YEAR + 1), null);
  const noSeason = { management: {} };
  assert.equal(finishRollover(noSeason, { leavers: [], notes: [] }, YEAR + 1), noSeason);
  const noRollover = finishRollover(career(roster()), null, YEAR + 1);
  assert.deepEqual(noRollover.season.freeAgents, []);
  assert.deepEqual(noRollover.management.contracts, { year: YEAR + 1, notes: [] });
  const messy = career(roster());
  messy.season.freeAgents = [null, "junk", card("star", 90), card("fa", 70)];
  const done = finishRollover(messy, {
    leavers: [null, withDeal(card("star", 90), 1), withDeal(card("star", 90), 1), "junk"],
    notes: [{ bref: "star" }],
  }, YEAR + 1);
  assert.deepEqual(done.season.freeAgents.map((c) => c.bref), ["star", "fa"]);
  assert.equal(done.season.freeAgents[0].contract, undefined, "a walked man's deal is gone");
  const badPool = career(roster(), { freeAgents: "fa" });
  assert.deepEqual(
    finishRollover(badPool, { leavers: [withDeal(card("vet", 66), 1)], notes: [] }, YEAR + 1)
      .season.freeAgents.map((c) => c.bref),
    ["vet"],
  );
});

test("poachBlocker: corrupt eventLog never throws; a real recent offer still cools down", () => {
  for (const bad of ["poach-offer", {}, 42, [null], [null, "junk", 42]]) {
    assert.equal(poachBlocker(withStory(poachReadyRoot(), { eventLog: bad })), null, String(bad));
  }
  const cooled = withStory(poachReadyRoot(), {
    eventLog: [null, { type: "poach-offer", year: POACH_YEAR - 1 }],
  });
  assert.equal(poachBlocker(cooled), "cooldown");
});

test("maybeCreatePoachOffer: a missing eventLog starts a fresh log instead of throwing", () => {
  const hit = offered();
  const candidate = withStory(hit, { poachOffer: null });
  delete candidate.story.eventLog;
  const out = maybeCreatePoachOffer(candidate);
  assert.ok(out.story.poachOffer, "the same seeded roll still lands");
  assert.equal(out.story.eventLog.length, 1);
  assert.equal(out.story.eventLog[0].type, "poach-offer");
});

test("maybeCreatePoachOffer: every club excluded is no offer, never a throw", () => {
  const teams = historicalSeason(POACH_YEAR).teams.map((team) => team.id);
  for (let i = 0; i < 30; i++) {
    const base = poachReadyRoot({ reputation: 100 });
    const storyId = `${base.story.storyId}-burned${i}`;
    const candidate = {
      ...base,
      leagueCareer: { ...base.leagueCareer, storyId },
      story: { ...base.story, storyId },
      coach: { ...base.coach, stints: teams.map((teamId) => ({ teamId, reason: "poached" })) },
    };
    assert.equal(maybeCreatePoachOffer(candidate), candidate, storyId);
  }
});

test("expirePoachOffer: a missing year on either side never falsely expires or logs undefined", () => {
  const root = offered();
  const noOfferYear = withStory(root, { poachOffer: { ...root.story.poachOffer, year: undefined } });
  assert.equal(expirePoachOffer(noOfferYear), noOfferYear);
  const junkOffer = withStory(root, { poachOffer: "yes" });
  assert.equal(expirePoachOffer(junkOffer), junkOffer);
  const noSeasonYear = {
    ...root,
    leagueCareer: { ...root.leagueCareer, season: { ...root.leagueCareer.season, year: undefined } },
  };
  assert.equal(expirePoachOffer(noSeasonYear), noSeasonYear);
  const stale = {
    ...root,
    leagueCareer: { ...root.leagueCareer, season: { ...root.leagueCareer.season, year: POACH_YEAR + 1 } },
  };
  delete stale.story.eventLog;
  const cleared = expirePoachOffer(stale);
  assert.equal(cleared.story.poachOffer, null);
  assert.deepEqual(cleared.story.eventLog.map((e) => [e.type, e.year]), [["poach-expired", POACH_YEAR]]);
});

test("decline/accept: corrupt trust settles from the existing 0 base, never string concatenation", () => {
  const root = offered();
  for (const bad of ["50", NaN, Infinity, null, {}]) {
    assert.equal(
      declinePoachOffer(withStory(root, { frontOfficeTrust: bad })).story.frontOfficeTrust,
      POACH_DECLINE_TRUST_BONUS,
      String(bad),
    );
  }
  const noLog = offered();
  delete noLog.story.eventLog;
  assert.deepEqual(declinePoachOffer(noLog).story.eventLog.map((e) => e.type), ["poach-declined"]);
  assert.deepEqual(
    declinePoachOffer(withStory(root, { eventLog: "x" })).story.eventLog.map((e) => e.type),
    ["poach-declined"],
  );
  const corruptOfferTrust = withStory(root, { poachOffer: { ...root.story.poachOffer, trust: NaN } });
  assert.equal(acceptPoachOffer(corruptOfferTrust).story.frontOfficeTrust, POACH_SIGNING_TRUST_BONUS);
});
