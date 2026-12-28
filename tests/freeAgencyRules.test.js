/** B400-FA1: how a free agent chooses between clubs (career/freeAgency.js) -- pure rules, on real card characters. */
import test from "node:test";
import assert from "node:assert/strict";
import { FACTOR_IDS, FA_TUNING, askOf, capRefusal, cpuOffers, decide, factorWeights, makeOffer, offerRange, scoreOffer, trustOf, winPcts } from "../js/career/freeAgency.js";
import { overall } from "../js/data/players.js";
import { playerNeeds } from "../js/engine/playerNeeds.js";
import { league, moneyMan, titleChaser } from "./helpers/freeAgencyFixture.js";
import { card } from "./helpers/lockerRoomFixture.js";

const clubOf = (career, id) => career.season.teams[id];
const offerFor = (man, career, teamId, over = {}) => {
  const ask = { salary: man.salary, years: 3 };
  const offer = makeOffer({ card: man, teamId, team: clubOf(career, teamId), winPct: 0.5, salary: ask.salary, years: ask.years, ...over });
  return { ...offer, score: scoreOffer(man, offer, "seed") };
};
const characters = [titleChaser("title"), moneyMan("money"), { ...card("plain", 75), salary: 100 }, { ...card("kid", 70), age: 20, salary: 60 }];

test("every fact on an offer can only help it: a better record, more pay, a bigger role, a longer deal, a kept word never lower his score", () => {
  const base = league();
  for (const man of characters) {
    const worse = offerFor(man, base, "T0", { winPct: 0.3, salary: Math.round(man.salary * 0.9), years: 1, trust: 0.2 });
    const steps = {
      title: { winPct: 0.8 }, money: { salary: Math.round(man.salary * 1.3) }, stability: { years: 99 }, trust: { trust: 1 },
    };
    for (const [fact, change] of Object.entries(steps)) {
      const better = offerFor(man, base, "T0", { winPct: 0.3, salary: Math.round(man.salary * 0.9), years: 1, trust: 0.2, ...change });
      assert.ok(better.factors[fact] >= worse.factors[fact], `${man.id}: ${fact} factor must not fall`);
      assert.ok(better.score >= worse.score - 1e-9, `${man.id}: improving ${fact} lowered his score`);
    }
    // role: the same club with the man walking into a thinner rotation reads better than one stacked above him.
    const thin = league({ sizes: { T0: 3 } });
    assert.ok(offerFor(man, thin, "T0").factors.role >= offerFor(man, base, "T0").factors.role, `${man.id}: a bigger role must not read worse`);
  }
});

test("a longer deal reads strictly better on stability, and raises his score when stability matters to him", () => {
  const base = league();
  for (const man of characters) {
    const wanted = askOf(man).years;
    assert.ok(wanted >= 2, `${man.id}: the fixture must want more than one year for this to say anything`);
    const short = offerFor(man, base, "T0", { years: 1 });
    const full = offerFor(man, base, "T0", { years: wanted });
    assert.ok(full.factors.stability > short.factors.stability, `${man.id}: the ${wanted} years he wants must read better than 1`);
    assert.equal(full.factors.stability, 1);
    if (factorWeights(man).stability > 0) assert.ok(full.score > short.score, `${man.id}: a longer deal must raise his score when stability matters to him`);
  }
});

test("he weighs the facts by his own character: each fact is weighed by the need it speaks to, and a title-minded man follows the record", () => {
  // The mapping (a man's own needs carry jitter, so a single man's "which matters more" is not a rule; which need feeds which fact is).
  for (const man of characters) {
    const { dims } = playerNeeds(man, { overall: overall(man) });
    const weights = factorWeights(man);
    assert.equal(weights.title, dims.championship, `${man.id}: the record matters as much as he wants a title`);
    assert.equal(weights.money, dims.financial, `${man.id}: the pay matters as much as he is money-minded`);
    assert.equal(weights.role, (dims.roleAmbition + dims.development) / 2, `${man.id}: the role matters as much as he wants the ball and wants to grow`);
    assert.equal(weights.stability, dims.stability);
    assert.equal(weights.trust, dims.professionalism);
  }
  const base = league();
  const score = (man, over) => offerFor(man, base, "T0", { winPct: 0.4, salary: man.salary, ...over }).score;
  const chaserMan = titleChaser("t");
  const recordGain = score(chaserMan, { winPct: 0.8 }) - score(chaserMan, {}); // title factor 0.3 -> 1.0
  const payGain = score(chaserMan, { salary: Math.round(chaserMan.salary * 1.3) }) - score(chaserMan, {}); // money factor 0.4 -> 1.0
  assert.ok(recordGain > payGain, `a title-minded man is moved more by a contender (${recordGain}) than by money (${payGain})`);

  // And the choice that follows.
  const chaser = titleChaser("t");
  const winner = offerFor(chaser, base, "T0", { winPct: 0.8 });
  const poor = offerFor(chaser, base, "T1", { winPct: 0.3, salary: Math.round(chaser.salary * 1.3) });
  assert.equal(decide(chaser, [winner, poor]).winner.teamId, "T0", "a title-minded man takes the contender even at a 30% discount");
  assert.equal(decide(chaser, [winner, poor]).reason, "title");

  const greedy = moneyMan("m");
  const cheap = offerFor(greedy, base, "T0", { winPct: 0.8 });
  const rich = offerFor(greedy, base, "T1", { winPct: 0.5, salary: Math.round(greedy.salary * 1.3) });
  assert.equal(decide(greedy, [cheap, rich]).winner.teamId, "T1", "a money-minded man takes the better pay over the better record");
  assert.equal(decide(greedy, [cheap, rich]).reason, "money");
});

test("an offer that reads below the floor is turned down even when it is the only one", () => {
  const man = titleChaser("t");
  const hopeless = offerFor(man, league(), "T0", { winPct: 0.05, salary: Math.round(man.salary * 0.9), years: 1, trust: 0 });
  assert.ok(hopeless.score < FA_TUNING.floor, `fixture: this offer must read badly (got ${hopeless.score})`);
  const verdict = decide(man, [hopeless]);
  assert.equal(verdict.winner, null);
  assert.equal(decide(man, []).winner, null, "nobody bidding is no deal");
});

test("the same inputs always give the same score (no random stream is touched)", () => {
  const man = characters[2];
  const a = offerFor(man, league(), "T1");
  const b = offerFor(man, league(), "T1");
  assert.equal(a.score, b.score);
});

test("a CPU club bids with a roster spot and a rotation place for him, whatever its payroll; the user's club alone is held to the cap", () => {
  const man = { ...card("fa", 85), salary: 150 };
  const open = league();
  const bids = (career, taken = new Set()) => cpuOffers(career.season, man, { records: winPcts(career.season.standings), taken, seed: "s" }).map((o) => o.teamId);
  assert.deepEqual(bids(open).sort(), ["T0", "T1", "T2"], "the user's own club never bids against the user");
  assert.deepEqual(bids(open, new Set(["T0"])).sort(), ["T1", "T2"], "a club that already signed someone is out, so is the one he walked from");
  assert.ok(!bids(league({ sizes: { T1: 15 } })).includes("T1"), "a full roster cannot take him");
  assert.ok(bids(league({ salaries: { T2: 300 } })).includes("T2"), "a CPU payroll is no limit: the game starts every CPU club over the line (cpuCapBlocksTrade)");
  const stacked = league();
  for (const team of Object.values(stacked.season.teams)) team.players = team.players.map((p, i) => ({ ...p, ...card(p.id, 99 - i), salary: 100 }));
  assert.deepEqual(bids(stacked), [], "he would not make any of these rotations (the 8 best are all better)");
});

test("the user's club keeps signFreeAgent's three rules: a roster spot, the hard limit, and over the soft cap only a small deal", () => {
  const room = league().season.teams.T3; // 10 men at 100 = 1000
  assert.equal(capRefusal(room, 150), null);
  assert.equal(capRefusal(league({ sizes: { T3: 15 } }).season.teams.T3, 50), "roster");
  const tight = league({ salaries: { T3: 220 } }).season.teams.T3; // 2200: under the hard limit of 2300, over the soft cap of 2000
  assert.equal(capRefusal(tight, 90), null, "a small deal still fits over the soft cap");
  assert.equal(capRefusal(tight, 91), "cap");
  assert.equal(capRefusal(tight, 101), "apron", "and nothing takes the payroll past the hard limit");
  assert.equal(capRefusal(league({ salaries: { T3: 260 } }).season.teams.T3, 10), "apron");
});

test("at most three clubs bid, the best-reading ones", () => {
  const big = league();
  big.season.teams.T4 = { ...big.season.teams.T2, id: "T4" };
  big.season.teams.T5 = { ...big.season.teams.T2, id: "T5" };
  const man = { ...card("fa", 85), salary: 150 };
  const records = { T0: 0.9, T1: 0.8, T2: 0.7, T4: 0.1, T5: 0.2 };
  const offers = cpuOffers(big.season, man, { records, seed: "s" });
  assert.equal(offers.length, FA_TUNING.clubsPerMan);
  assert.ok(offers.every((o) => ["T0", "T1", "T2"].includes(o.teamId)));
});

test("the user's choices run from 90% to 130% of what he asks, and up to a year more than he wants", () => {
  const range = offerRange(titleChaser("t"));
  assert.equal(range.salaries[0], Math.round(120 * 0.9));
  assert.equal(range.salaries.at(-1), Math.round(120 * 1.3));
  assert.equal(range.years.at(-1), range.ask.years + 1);
  assert.ok(range.salaries.includes(range.ask.salary), "his asking price is one of the choices");
});

test("trust is promises kept over promises made, neutral with none; win shares read the standings", () => {
  assert.equal(trustOf(0, 0), 0.5);
  assert.equal(trustOf(3, 1), 0.75);
  assert.equal(trustOf(-5, "x"), 0.5);
  assert.deepEqual(winPcts({ A: { w: 3, l: 1 }, B: { w: 0, l: 0 }, C: null }), { A: 0.75, B: 0.5, C: 0.5 });
  assert.deepEqual(winPcts(undefined), {});
  assert.equal(FACTOR_IDS.length, 5);
});

test("the user's limits hold exactly at their edges: reaching the hard limit is allowed, being AT the soft cap is already over it", () => {
  const tight = league({ salaries: { T3: 220 } }).season.teams.T3; // 2200
  assert.equal(capRefusal(tight, 100), "cap", "2200 + 100 reaches 2300 exactly: not over the hard limit, but over the soft cap for a deal that size");
  assert.equal(capRefusal(league({ salaries: { T3: 190 } }).season.teams.T3, 100), null, "1900 + 100 = 2000, under the cap: fine");
  const atCap = league({ salaries: { T3: 200 } }).season.teams.T3; // exactly 2000
  assert.equal(capRefusal(atCap, 90), null);
  assert.equal(capRefusal(atCap, 91), "cap", "a payroll AT the cap is over it: only a small deal");
});

test("a CPU club needs him to be one of its four best: the fourth place bids, the fifth does not", () => {
  const season = league().season; // every CPU club: 90, 86, 82, 78, 74 ...
  const bidders = (ovr) => cpuOffers(season, { ...card(`m${ovr}`, ovr), salary: 100 }, { records: {}, seed: "s" }).map((o) => o.teamId);
  assert.ok(bidders(80).includes("T0"), "an 80 is the club's 4th best (90, 86, 82 above)");
  assert.ok(!bidders(76).includes("T0"), "a 76 is its 5th best: filler, so no bid");
});

test("what the window's own note says about the CPU clubs is what they do: a club far over every cap still bids, a full roster or a man outside its best four does not", () => {
  const man = titleChaser("star");
  const season = (career) => career.season;
  const rich = league({ salaries: { T0: 900, T1: 900, T2: 900 } });
  const bidders = (career) => cpuOffers(season(career), man, { records: {}, seed: "s" }).map((offer) => offer.teamId);
  assert.ok(bidders(rich).length > 0, "a club on a payroll far over any cap still bids: the note says so");
  assert.equal(FA_TUNING.rotationRank, 4, "the note says four: change both together");
  const full = league({ sizes: { T0: 15, T1: 15, T2: 15 } });
  assert.deepEqual(bidders(full), [], "no roster room, no bid");
});
