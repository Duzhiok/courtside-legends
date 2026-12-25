import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLAYERS, cardForRow } from "../js/data/players.js";
import { COACHES } from "../js/data/coaches.js";
import {
  canAffordHouse, buyHouse, availableAssetClasses, investmentForecastAccuracy,
  placeInvestment, settleCoachFinances,
} from "../js/career/finance.js";
import { INVESTMENT_FORECAST_MIN_ACCURACY } from "../js/career/balance.js";
import { createCoachProfile } from "../js/career/coachProfile.js";
import { furnitureLeg, netWorthReadout, netWorthLine } from "../js/career/netWorth.js";
import {
  previewPremium, bandCheapest, premiumBlocker, featuredCoachIds, featuredPlayerIds,
  storedPremium, takePremium, refreshPremium,
} from "../js/career/premiumMarket.js";
import { grantsForPrivileges, offerText } from "../js/career/contractOffers.js";
import { contractStance, renewedContract } from "../js/career/contracts.js";
import { careerCoachPrice, rollCareerCoachShop } from "../js/career/coachMarket.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
if (!PLAYERS.length) PLAYERS.push(...ROWS.map(cardForRow));

// B324: trivially-safe subset of the B323 review findings 1-6. Pure
// corrupt-input guards only; every valid path must stay byte-identical.

test("anchor: valid house/investment/premium/contract/coach paths are unchanged", () => {
  assert.equal(canAffordHouse({ cash: 20 }, "apartment"), true);
  assert.deepEqual(buyHouse({ cash: 25 }, "apartment"), { cash: 5, housing: "apartment" });
  assert.ok(availableAssetClasses(2100).length > 0);
  assert.equal(investmentForecastAccuracy(0), 1);
  assert.deepEqual(grantsForPrivileges(["自定义训练计划"]), ["setTrainingFocus"]);
  assert.deepEqual(offerText({ id: "x", title: "t", privileges: ["a"] }).privileges, ["a"]);
  assert.equal(careerCoachPrice({ hiddenTier: "bench", fame: 0 }), 70);
  const deal = renewedContract({ salary: 10, bref: "x", age: 28 }, { year: 2000, seed: 1, stance: { stays: true, markup: 1.15, years: 2 } });
  assert.equal(deal.salary, 12);
  assert.equal(deal.years, 2);
  const c = { kind: "career", gold: 5000, team: { players: [] }, used: new Set() };
  assert.equal(previewPremium("player_allstar", c, { rng: () => 0 }).items.length, 1);
});

test("finance: prototype house tiers and corrupt cash cannot buy a house", () => {
  for (const tierId of ["constructor", "__proto__", "toString"]) {
    assert.equal(canAffordHouse({ cash: 9999 }, tierId), false, tierId);
    assert.throws(() => buyHouse({ cash: 9999 }, tierId), RangeError, tierId);
  }
  for (const cash of ["9999", Infinity, NaN]) {
    assert.equal(canAffordHouse({ cash }, "apartment"), false, String(cash));
    assert.throws(() => buyHouse({ cash }, "apartment"), /not enough cash/, String(cash));
  }
});

test("finance: corrupt year/divergence/pending/eventLog do not leak or throw", () => {
  assert.deepEqual(availableAssetClasses(Infinity), []);
  assert.equal(investmentForecastAccuracy(NaN), INVESTMENT_FORECAST_MIN_ACCURACY);
  const placed = placeInvestment({ cash: 100, pendingInvestments: {} }, "bonds", 10, 1995);
  assert.deepEqual(placed.pendingInvestments, [{ assetId: "bonds", amount: 10, placedYear: 1995 }]);
  const placed2 = placeInvestment({ cash: 100, pendingInvestments: "ab" }, "bonds", 10, 1995);
  assert.equal(placed2.pendingInvestments.length, 1);
  for (const eventLog of [{}, "x", [null, 5]]) {
    const root = {
      leagueCareer: { season: { year: 1996 } },
      story: { eventLog, employment: { status: "active" } },
      coach: createCoachProfile({ cash: 100, housing: "constructor" }),
    };
    const settled = settleCoachFinances(root, () => 0.5);
    assert.ok(Number.isFinite(settled.coach.cash), JSON.stringify(eventLog));
    assert.ok(Array.isArray(settled.story.eventLog));
  }
});

test("netWorth: duplicate furniture counts once, prototype tier and corrupt legs read honestly", () => {
  const one = furnitureLeg(["sofa"]);
  const dup = furnitureLeg(["sofa", "sofa", "sofa"]);
  assert.deepEqual(dup, one);
  const readout = netWorthReadout({ housing: "constructor", cash: 10 }, null);
  assert.deepEqual(readout.house, { tierId: null, value: 0 });
  const line = netWorthLine({ house: { tierId: "constructor", value: NaN }, furniture: { count: "2", value: "x" }, cash: { value: Infinity }, total: NaN });
  assert.ok(!/NaN|Infinity|undefined/.test(line), line);
});

test("premiumMarket: prototype kinds take the unknown path, never throw", () => {
  const c = { kind: "career", gold: 5000, team: { players: [] } };
  for (const kind of ["constructor", "__proto__", "toString"]) {
    assert.throws(() => previewPremium(kind, c), /unknown premium kind/, kind);
    assert.equal(bandCheapest(kind, c), null, kind);
    assert.equal(premiumBlocker(kind, c), "unknown", kind);
    assert.equal(storedPremium({ ...c, premium: { [kind]: { items: [] } } }, kind), null, kind);
  }
});

test("premiumMarket: corrupt band shapes and stored offers do not throw or mint gold", () => {
  const base = { kind: "career", gold: 5000, team: { players: [] }, used: new Set() };
  assert.ok(previewPremium("player_allstar", { ...base, team: { players: "x" } }, { rng: () => 0 }).items.length >= 0);
  assert.ok(previewPremium("player_allstar", { ...base, team: { players: [null, 5] } }, { rng: () => 0 }).items.length >= 0);
  assert.ok(previewPremium("coach_famous", { ...base, coachShop: {} }, { rng: () => 0 }).items.length >= 0);
  assert.ok(previewPremium("skill_premium", { ...base, team: { players: [null] }, skillInventory: {} }, { rng: () => 0 }).items.length >= 0);
  assert.deepEqual(previewPremium("player_allstar", base, { rng: () => 0, pool: {} }).items, []);
  // rng out of range must not splice out undefined cards
  const wild = previewPremium("skill_legend", base, { rng: () => 1.5 });
  assert.ok(wild.items.every((x) => x && x.id));
  // featured ids over non-array items
  const feat = { premium: { coach_famous: { items: {} }, player_allstar: { items: "ab" } } };
  assert.deepEqual([...featuredCoachIds(feat)], []);
  assert.deepEqual([...featuredPlayerIds(feat)], []);
  // takePremium over corrupt items
  assert.equal(takePremium({ premium: { coach_famous: { items: {} } } }, "coach_famous", "x"), false);
  const c2 = { premium: { coach_famous: { items: [null, { id: "a" }] } } };
  assert.equal(takePremium(c2, "coach_famous", "a"), true);
  assert.deepEqual(c2.premium.coach_famous.items, [null]);
});

test("premiumMarket: corrupt stored price falls back to the live price; refresh counters stay numeric", () => {
  const coach = COACHES.find((x) => x.hiddenTier && !["hof", "nba50"].includes(x.hiddenTier));
  const c = {
    kind: "career", gold: 0, team: { players: [] }, hiredCoachIds: [], coachShop: [],
    premium: { coach_famous: { items: [{ id: coach.id, price: -50 }], refreshes: "2" } },
  };
  const stored = storedPremium(c, "coach_famous");
  assert.equal(stored.items.length, 1);
  assert.ok(stored.items[0].price > 0, "negative stored price must not survive");
  assert.equal(stored.items[0].affordable, false);
  const rich = { kind: "career", gold: 5000, team: { players: [] }, hiredCoachIds: [], coachShop: [], premium: "junk" };
  const refreshed = refreshPremium(rich, "coach_famous", { rng: () => 0 });
  assert.ok(refreshed.ok);
  assert.equal(rich.premium.coach_famous.refreshes, 1);
  const rich2 = { ...rich, premium: { coach_famous: { items: [], refreshes: "2" } } };
  assert.ok(refreshPremium(rich2, "coach_famous", { rng: () => 0 }).ok);
  assert.equal(rich2.premium.coach_famous.refreshes, 1);
});

test("contractOffers: prototype labels grant nothing, corrupt privileges read as none", () => {
  assert.deepEqual(grantsForPrivileges(["constructor", "__proto__", "toString"]), []);
  assert.deepEqual(offerText({ id: "x", title: "t", privileges: "ab" }).privileges, []);
  assert.deepEqual(offerText({ id: "x", title: "t", privileges: {} }).privileges, []);
});

test("contracts: corrupt stance/promises/card never throw or mint NaN salary", () => {
  assert.equal(contractStance().early, true);
  assert.equal(contractStance({ season: null, player: null }).early, true);
  const season = { year: 2000, userTeamId: "A", standings: { A: { w: 30, l: 10 } } };
  const player = { bref: "x", age: 28, salary: 10 };
  const stance = contractStance({ season, player, roster: [player], promises: "junk" });
  assert.equal(stance.stays, true);
  const stance2 = contractStance({ season, player, roster: [player], promises: [null, 5, { madeYear: 2000, bref: "x", status: "broken", kind: "minutes", madeGame: 3 }] });
  assert.equal(stance2.stays, false);
  assert.equal(renewedContract(null, { year: 2000, seed: 1 }), null);
  for (const markup of [NaN, Infinity, "2", -1, 0]) {
    const deal = renewedContract({ salary: 10, bref: "x", age: 28 }, { year: 2000, seed: 1, stance: { stays: true, markup, years: 2 } });
    assert.equal(deal.salary, 10, String(markup));
  }
  const deal = renewedContract({ salary: 10, bref: "x", age: 28 }, { year: 2000, seed: 1, stance: { stays: true, markup: 1, years: "junk" } });
  assert.ok(Number.isInteger(deal.years) && deal.years >= 1);
});

test("coachMarket: prototype hiddenTier prices at the unknown rate; corrupt shop inputs stay bounded", () => {
  for (const hiddenTier of ["constructor", "__proto__", "toString"]) {
    assert.equal(careerCoachPrice({ hiddenTier, fame: 0 }), 90, hiddenTier);
  }
  const c = { hiredCoachIds: {}, team: {} };
  assert.equal(rollCareerCoachShop(c, NaN, {}).length, 1);
  assert.equal(rollCareerCoachShop({ hiredCoachIds: "ab", team: {} }, Infinity, "ab").length, 1);
  assert.equal(rollCareerCoachShop({ hiredCoachIds: [], team: {} }, -5).length, 1);
});
