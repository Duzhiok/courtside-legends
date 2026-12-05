// Coach Personality 2.0, A5 (c): the defence-aggression plumbing. Measured (scripts/measure/defense-aggression-s0.mjs): the dial changes which scheme is played a lot and the
// points allowed a little (-1.4 / game at 100 vs 0), with no matching cost in fouls, steals or fatigue. So no coach carries it yet (see the design doc); the plumbing is exact at neutral.
import test from "node:test";
import assert from "node:assert/strict";
import { COACHES } from "../js/data/coaches.js";
import { COACH_STYLE_SOURCES, NEUTRAL, coachStyleFor } from "../js/data/coachStyle.js";
import { bumpRate, doubleThresholds } from "../js/engine/coachBehavior.js";
import { suggestDefenseScheme } from "../js/engine/sim.js";

const man = (o) => ({ id: o.id || "x", scoring: 60, fgPct: 45, hot: 0, stats: { pts: 0 }, heightCm: 195, strength: 60, ...o });

test("neutral is exact: the engine's old 0.4 bump gate and its 22-point / heat-2 double", () => {
  assert.equal(bumpRate(null), 0.4);
  assert.equal(bumpRate(NEUTRAL), 0.4);
  assert.deepEqual(doubleThresholds(null), { pts: 22, hot: 2 });
  assert.deepEqual(doubleThresholds(NEUTRAL), { pts: 22, hot: 2 });
  const star = man({ stats: { pts: 20 } });
  assert.equal(suggestDefenseScheme([star], 0).scheme, "focus", "20 points is below the old line");
  assert.equal(suggestDefenseScheme([man({ stats: { pts: 22 } })], 0).scheme, "double");
  assert.equal(suggestDefenseScheme([man({ hot: 2 })], 0).scheme, "double");
  assert.equal(suggestDefenseScheme([man({ stats: { pts: 30 } })], -8).scheme, "focus", "protecting a lead: no double, as before");
});

test("the dial moves the gate and the lines, inside bounds", () => {
  assert.ok(bumpRate({ defenseAggression: 100 }) > 0.7 && bumpRate({ defenseAggression: 100 }) <= 0.75);
  assert.ok(bumpRate({ defenseAggression: 0 }) < 0.1 && bumpRate({ defenseAggression: 0 }) >= 0.05);
  assert.deepEqual(doubleThresholds({ defenseAggression: 100 }), { pts: 16, hot: 1 });
  assert.deepEqual(doubleThresholds({ defenseAggression: 0 }), { pts: 28, hot: 3 });
  const seventeen = man({ stats: { pts: 17 } });
  assert.equal(suggestDefenseScheme([seventeen], 0, doubleThresholds({ defenseAggression: 100 })).scheme, "double", "an aggressive coach doubles at 17");
  assert.equal(suggestDefenseScheme([man({ stats: { pts: 25 } })], 0, doubleThresholds({ defenseAggression: 0 })).scheme, "focus", "a conservative one waits");
});

test("no coach carries the dial yet: measured as a one-sided gain with no cost, it waits for an engine cost (design doc)", () => {
  for (const c of COACHES) assert.equal(coachStyleFor(c)?.defenseAggression ?? 50, 50, c.id);
  for (const e of COACH_STYLE_SOURCES) assert.equal(e.inferred?.defenseAggression, undefined, e.id);
});
