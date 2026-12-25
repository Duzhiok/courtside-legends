import test from "node:test";
import assert from "node:assert/strict";
import {
  availableAssetClasses,
  canAffordInvestment,
  investmentForecast,
  investmentForecastAccuracy,
  placeInvestment,
  rollInvestmentReturn,
  settleCoachFinances,
} from "../js/career/finance.js";
import { foldBatch, settleGame } from "../js/career/gameRewards.js";
import { furnitureLeg, netWorthLine } from "../js/career/netWorth.js";
import { INVESTMENT_FORECAST_MIN_ACCURACY } from "../js/career/balance.js";

// B336: fallback review of finance.js / netWorth.js / gameRewards.js.
// canAffordHouse already treats corrupt cash (string/Infinity/NaN) as not
// money (B324), but canAffordInvestment only checked the amount: Infinity
// cash could place investments forever (cash stayed Infinity, settlement
// then paid proceeds on top -- silent money creation), and string cash was
// coerced. Same non-finite pattern in gameRewards' num(): Number(Infinity)
// || 0 stays Infinity, so a corrupt score fabricated a win with an infinite
// margin and a corrupt stat line carried Infinity pts/score.

test("anchor: valid cash still affords and places an investment unchanged", () => {
  assert.equal(canAffordInvestment({ cash: 100 }, 50), true);
  assert.equal(canAffordInvestment({ cash: 40 }, 50), false);
  const placed = placeInvestment({ cash: 100, pendingInvestments: [] }, "bonds", 50, 1996);
  assert.equal(placed.cash, 50);
  assert.deepEqual(placed.pendingInvestments, [{ assetId: "bonds", amount: 50, placedYear: 1996 }]);
});

test("corrupt cash is not money for investments either", () => {
  for (const cash of [Infinity, -Infinity, NaN, "100", null, undefined, {}]) {
    assert.equal(canAffordInvestment({ cash }, 50), false, `cash=${String(cash)}`);
    assert.throws(
      () => placeInvestment({ cash }, "bonds", 50, 1996),
      /not enough cash/,
      `cash=${String(cash)}`,
    );
  }
  assert.equal(canAffordInvestment(null, 50), false);
});

test("anchor: a valid finished game settles unchanged", () => {
  const report = settleGame(
    {
      score: { home: 101, away: 90 },
      home: { name: "H", roster: [{ id: "p", name: "P", stats: { min: 30, pts: 25, reb: 5, ast: 4 } }] },
      away: { name: "A" },
    },
    "home",
  );
  assert.equal(report.won, true);
  assert.equal(report.margin, 11);
  assert.equal(report.lines[0].pts, 25);
  assert.ok(Number.isFinite(report.lines[0].score));
});

test("non-finite score/stat values fall back to 0 instead of fabricating a win", () => {
  const report = settleGame(
    {
      score: { home: Infinity, away: 90 },
      home: { name: "H", roster: [{ id: "p", name: "P", stats: { min: 10, pts: Infinity } }] },
      away: { name: "A" },
    },
    "home",
  );
  assert.equal(report.score.you, 0);
  assert.equal(report.won, false);
  assert.equal(report.margin, -90);
  assert.equal(report.lines[0].pts, 0);
  assert.ok(Number.isFinite(report.lines[0].score));
});

// B337: trivial safe subset of B336 findings ③-⑥. String numbers are not
// stats/money/years, corrupt foldBatch reports must not throw or fabricate
// totals, settleCoachFinances(null) must not throw, -Infinity divergence is
// not perfect accuracy, fractional furniture counts do not display.


test("B337 anchor: valid foldBatch / finance / netWorth inputs unchanged", () => {
  const report = settleGame(
    {
      score: { home: 101, away: 90 },
      home: { name: "H", roster: [{ id: "p", name: "P", stats: { min: 30, pts: 25, reb: 5, ast: 4 } }] },
      away: { name: "A" },
    },
    "home",
  );
  report.rewards.playerXp = [{ id: "p", name: "P", xp: 5, total: 5, progress: 0.5, capped: false, leveled: [{ attribute: "shooting", from: 72, to: 73 }] }];
  report.rewards.highlights = [{ id: "p", name: "P", tags: ["clutch"], gain: 3 }];
  report.rewards.coachXp = { xp: 10, parts: [{ id: "upset" }], leveledUp: 1, level: 2, progress: 0.5, perkPoints: 1 };
  report.rewards.goal = { done: 2, goals: [{}, {}, {}] };
  const folded = foldBatch([report]);
  assert.equal(folded.games, 1);
  assert.equal(folded.wins, 1);
  assert.equal(folded.pointDiff, 11);
  assert.equal(folded.growth[0].xp, 5);
  assert.equal(folded.highlights[0].gain, 3);
  assert.equal(folded.coachXp.xp, 10);
  assert.equal(folded.coachXp.upsets, 1);
  assert.equal(folded.goals.done, 2);
  assert.equal(investmentForecastAccuracy(0), 1);
  assert.ok(availableAssetClasses(2020).length > 0);
  assert.deepEqual(furnitureLeg(["sofa", "sofa"]), { count: 1, value: furnitureLeg(["sofa"]).value });
  assert.match(netWorthLine({ house: null, furniture: { count: 3, value: 700 }, cash: null, total: 700 }), /×3/);
});

test("B337 ③ string numbers are not stats or scores; null roster entries do not throw", () => {
  const report = settleGame(
    {
      score: { home: "101", away: 90 },
      home: {
        name: "H",
        roster: [null, "x", { id: "p", name: "P", stats: { min: "30", pts: "25" } }, { id: "q", name: "Q", stats: { min: 10, pts: 8 } }],
      },
      away: { name: "A" },
    },
    "home",
  );
  assert.equal(report.score.you, 0);
  assert.equal(report.won, false);
  assert.deepEqual(report.lines.map((l) => l.id), ["q"]);
  assert.equal(settleGame({ score: "101-90", home: { roster: [] }, away: {} }, "home"), null);
  assert.equal(settleGame({ score: { home: 1, away: 0 }, home: { roster: [] }, away: "A" }, "home"), null);
});

test("B337 ④ foldBatch corrupt reports neither throw nor fabricate totals", () => {
  for (const bad of [null, undefined, "x", 42, {}]) {
    assert.equal(foldBatch(bad).games, 0, `reports=${String(bad)}`);
  }
  const folded = foldBatch([
    null,
    { won: true }, // no score: corrupt, skipped not counted as a win
    {
      won: true, tied: false, margin: "11", score: { you: "101", opp: 90 }, opponentName: 7,
      stars: "x", lines: [null, { id: "p", name: "P", pts: "25", reb: 5, ast: Infinity, score: "9" }],
      rewards: {
        epiphanies: "x", heat: "x", hot: 5,
        highlights: [null, { id: "p", name: "P", tags: "clutch", gain: "3" }, { id: "q", name: "Q", tags: ["a"], gain: Infinity }],
        playerXp: [null, { id: "p", name: "P", xp: "5", leveled: null }, { id: "q", name: "Q", xp: Infinity, leveled: [null, { attribute: "speed", from: 70, to: 71 }] }],
        coachXp: { xp: "10", parts: "upset", leveledUp: "1", level: 2, progress: 0.5, perkPoints: 1 },
        goal: { done: "2", goals: [{}, {}] },
      },
    },
    { won: false, tied: false, margin: -4, score: { you: 80, opp: 84 }, opponentName: "B", stars: [], lines: null, rewards: null },
  ]);
  assert.equal(folded.games, 2);
  assert.equal(folded.wins, 1);
  assert.equal(folded.losses, 1);
  assert.equal(folded.pointDiff, -4);
  assert.equal(folded.log[0].you, 0);
  assert.equal(folded.log[0].star, null);
  assert.deepEqual(folded.epiphanies, []);
  assert.deepEqual(folded.heat, []);
  assert.deepEqual(folded.hot, []);
  assert.equal(folded.highlights.find((h) => h.id === "p").gain, 0);
  assert.deepEqual(folded.highlights.find((h) => h.id === "p").tags, []);
  assert.equal(folded.highlights.find((h) => h.id === "q").gain, 0);
  assert.equal(folded.growth.find((g) => g.id === "p").xp, 0);
  assert.equal(folded.growth.find((g) => g.id === "q").xp, 0);
  assert.equal(folded.growth.find((g) => g.id === "q").leveled.length, 1);
  assert.equal(folded.leaders[0].ppg, 0);
  assert.equal(folded.coachXp.xp, 0);
  assert.equal(folded.coachXp.upsets, 0);
  assert.equal(folded.coachXp.leveledUp, 0);
  assert.equal(folded.goals.done, 0);
  assert.equal(folded.goals.total, 2);
});

test("B337 ⑤ settleCoachFinances corrupt root/cash/positions/rng do not throw or mint", () => {
  assert.equal(settleCoachFinances(null), null);
  assert.equal(settleCoachFinances(undefined), undefined);
  assert.equal(settleCoachFinances("x"), "x");
  const noStory = settleCoachFinances({ coach: { cash: "100", mood: "50", pendingInvestments: [null, { assetId: "bonds", amount: "50" }, { assetId: "bonds", amount: Infinity }] } });
  assert.ok(Number.isFinite(noStory.coach.cash));
  assert.ok(Number.isFinite(noStory.coach.mood));
  assert.deepEqual(noStory.coach.pendingInvestments, []);
  assert.equal(noStory.story.eventLog.length, 1);
  assert.equal(investmentForecastAccuracy(-Infinity), INVESTMENT_FORECAST_MIN_ACCURACY);
  assert.equal(investmentForecastAccuracy(Infinity), INVESTMENT_FORECAST_MIN_ACCURACY);
  assert.equal(investmentForecastAccuracy("5"), INVESTMENT_FORECAST_MIN_ACCURACY);
  assert.deepEqual(availableAssetClasses("2020"), []);
  assert.deepEqual(availableAssetClasses(Infinity), []);
  for (const rng of [() => NaN, () => Infinity, () => "0.5", null, "x"]) {
    assert.ok(Number.isFinite(investmentForecast("bonds", 10, rng)), `rng=${String(rng)}`);
    assert.equal(rollInvestmentReturn("bonds", rng), 0, `rng=${String(rng)}`);
  }
});

test("B337 ⑥ fractional furniture count and non-string ids do not display/count", () => {
  assert.match(netWorthLine({ house: null, furniture: { count: 2.5, value: 100 }, cash: null, total: 100 }), /×2 /);
  assert.deepEqual(furnitureLeg([42, null, {}, "sofa"]), { count: 1, value: furnitureLeg(["sofa"]).value });
});
