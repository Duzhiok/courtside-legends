/**
 * B459 slice 2: payrollWalks, the rule that lets a CPU club shed the worst value-for-money re-signings when its projected payroll is over its line.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { CPU_PAYROLL_CORE, CPU_PAYROLL_MIN_KEEP, payrollWalks } from "../js/modes/cpuPayroll.js";

const man = (bref, overall, salary, ask = salary) => ({ bref, overall, salary, ask });
/** 15 men: five core (90..82), ten others; the expiring ones are given separately. */
const rosterOf = (extra = []) => [
  ...[90, 88, 86, 84, 82].map((o, i) => man(`core${i}`, o, 200)),
  ...Array.from({ length: 10 }, (_, i) => man(`rot${i}`, 70 - i, 100)),
  ...extra,
];

test("under the line nobody walks", () => {
  const roster = rosterOf();
  const stayers = [man("rot0", 70, 100, 110)];
  const out = payrollWalks({ payroll: 2000, roster, stayers, line: 2350 });
  assert.deepEqual(out.walks, []);
  assert.equal(out.projected, 2010);
});

test("over the line, the lowest rating per salary asked walks first, until the payroll is back under", () => {
  const roster = rosterOf();
  // rot0: 70/140=0.50, rot1: 69/300=0.23, rot2: 68/120=0.57 -> rot1 is the worst value, then rot0
  const stayers = [man("rot0", 70, 100, 140), man("rot1", 69, 100, 300), man("rot2", 68, 100, 120)];
  const out = payrollWalks({ payroll: 2300, roster, stayers, line: 2350 });
  // projected = 2300 + 40 + 200 + 20 = 2560 -> rot1 walks (-300) = 2260 <= 2350
  assert.deepEqual(out.walks, ["rot1"]);
  assert.equal(out.projected, 2260);
  const tighter = payrollWalks({ payroll: 2300, roster, stayers, line: 2200 });
  assert.deepEqual(tighter.walks, ["rot1", "rot0"]);
});

test("a core man is never let go for money, however dear", () => {
  const roster = rosterOf();
  const stayers = [man("core0", 90, 200, 900)];
  const out = payrollWalks({ payroll: 3000, roster, stayers, line: 2000 });
  assert.deepEqual(out.walks, []);
  assert.equal(CPU_PAYROLL_CORE, 5);
});

test("the club keeps at least the minimum number of men", () => {
  const roster = rosterOf(); // 15 men
  const stayers = [man("rot0", 70, 100, 300), man("rot1", 69, 100, 300), man("rot2", 68, 100, 300), man("rot3", 67, 100, 300)];
  const out = payrollWalks({ payroll: 3000, roster, stayers, line: 1000 });
  assert.equal(out.walks.length, 15 - CPU_PAYROLL_MIN_KEEP);
  assert.equal(CPU_PAYROLL_MIN_KEEP, 13);
});

test("a roster already at the minimum sheds nobody", () => {
  const roster = rosterOf().slice(0, 13);
  const out = payrollWalks({ payroll: 3000, roster, stayers: [man("rot0", 70, 100, 300)], line: 1000 });
  assert.deepEqual(out.walks, []);
});

test("equal value breaks the tie by bref, so the answer does not depend on input order", () => {
  const roster = rosterOf();
  const a = [man("rot1", 69, 100, 200), man("rot0", 69, 100, 200)];
  const one = payrollWalks({ payroll: 2400, roster, stayers: a, line: 2450 });
  const two = payrollWalks({ payroll: 2400, roster, stayers: [...a].reverse(), line: 2450 });
  assert.deepEqual(one.walks, two.walks);
  assert.deepEqual(one.walks, ["rot0"]);
});
