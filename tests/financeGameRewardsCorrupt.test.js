import test from "node:test";
import assert from "node:assert/strict";
import { canAffordInvestment, placeInvestment } from "../js/career/finance.js";
import { settleGame } from "../js/career/gameRewards.js";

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
