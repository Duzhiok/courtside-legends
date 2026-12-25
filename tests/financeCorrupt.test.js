import test from "node:test";
import assert from "node:assert/strict";
import { currentCoachSalary, settleCoachFinances } from "../js/career/finance.js";
import { createCoachProfile } from "../js/career/coachProfile.js";
import { COACH_BASE_SALARY } from "../js/career/balance.js";

// B323: corrupt-save money paths in finance.js. A hand-edited/imported save can
// carry a non-number offer salary or a pending investment in an asset class
// that does not exist (ensureCoachProfile shape-checks only). Neither may
// poison cash or soft-lock the seasonal settlement.

function rootWithCoach(coachOverrides = {}, storyOverrides = {}) {
  return {
    leagueCareer: { season: { year: 1996 } },
    story: { eventLog: [], employment: { status: "active" }, timelineDivergence: 0, ...storyOverrides },
    coach: createCoachProfile(coachOverrides),
  };
}

const rootWithSalary = (salary, coachOverrides = {}) =>
  rootWithCoach(coachOverrides, { employment: { status: "renewed", offer: { salary } } });

test("anchor: a valid renewal salary and a known-asset settlement are unchanged", () => {
  assert.equal(currentCoachSalary(rootWithSalary(20)), 20);
  const root = rootWithSalary(20, { cash: 100, pendingInvestments: [{ assetId: "bonds", amount: 10, placedYear: 1995 }] });
  const settled = settleCoachFinances(root, () => 0.5);
  assert.equal(settled.coach.cash, 100 + 20 + 10 * 1.03);
  assert.deepEqual(settled.coach.pendingInvestments, []);
});

test("a corrupt offer salary falls back to the base salary instead of poisoning cash", () => {
  for (const salary of ["20", NaN, Infinity, -50, null, {}, []]) {
    assert.equal(currentCoachSalary(rootWithSalary(salary)), COACH_BASE_SALARY, `salary=${String(salary)}`);
  }
  // The NaN case used to settle cash to NaN, which ensureCoachProfile then
  // read as 0 on the next load -- the whole savings silently wiped.
  const settled = settleCoachFinances(rootWithSalary(NaN, { cash: 100 }), () => 0.5);
  assert.equal(settled.coach.cash, 100 + COACH_BASE_SALARY);
});

test("a pending investment in an unknown asset class refunds its principal instead of soft-locking settlement", () => {
  const root = rootWithSalary(20, {
    cash: 100,
    pendingInvestments: [{ assetId: "tulip-bulbs", amount: 30, placedYear: 1995 }],
  });
  const settled = settleCoachFinances(root, () => 0.5);
  assert.equal(settled.coach.cash, 100 + 20 + 30);
  assert.deepEqual(settled.coach.pendingInvestments, []);
  const entry = settled.story.eventLog.find((e) => e.type === "finances-settled");
  assert.deepEqual(entry.settledInvestments, [{ assetId: "tulip-bulbs", amount: 30, roll: 0, proceeds: 30 }]);
});

test("known positions still roll when an unknown one rides along", () => {
  const root = rootWithSalary(20, {
    cash: 0,
    pendingInvestments: [
      { assetId: "nope", amount: 10, placedYear: 1995 },
      { assetId: "bonds", amount: 10, placedYear: 1995 },
    ],
  });
  const settled = settleCoachFinances(root, () => 0.5);
  assert.equal(settled.coach.cash, 20 + 10 + 10 * 1.03);
});
