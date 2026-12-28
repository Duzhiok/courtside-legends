// B401 follow-up: the rotation autopilot sits the man who is most over HIS OWN minute budget.
// The two denominators of that comparison were swapped (a man's minutes were divided by the OTHER man's target), so when every starter had the same minutes (they
// do, after the opening stint) it always chose the biggest target: a man budgeted 10 minutes played on while the 36-minute star was the one sat first, and a
// manager's target for a bench-band man did not bite. Measured on real seasons: scripts/measure/gm-minutes-dose.mjs (before/after in docs/implementation).
import test from "node:test";
import assert from "node:assert/strict";
import { GameSim } from "../js/engine/sim.js";
import { seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";

const NINE_MINUTES_IN = 12 * 60 - 9 * 60; // seconds left in Q1 with nine minutes played

function gameWith(targets) {
  const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(7), onEvent() {} });
  sim._quiet = true;
  sim.quarter = 1;
  sim.clock = NINE_MINUTES_IN;
  const side = sim.home;
  side.onCourt.forEach((p, i) => { p.stats.min = 9; p.targetMinutes = targets[i]; p.fatigue = 0; });
  for (const p of side.bench) { p.stats.min = 0; p.targetMinutes = 20; p.injuredGames = 0; }
  return { sim, side, ids: side.onCourt.map((p) => p.id) };
}

test("equal minutes on the floor: the man on the SMALL budget is sat first, not the star on the big one", () => {
  const { sim, side, ids } = gameWith([10, 36, 36, 36, 36]);
  sim.autoRotateByMinutes(side);
  const stillOn = new Set(side.onCourt.map((p) => p.id));
  assert.equal(stillOn.has(ids[0]), false, "9 minutes against a 10-minute budget is way over pace: he sits");
  for (const id of ids.slice(1)) assert.equal(stillOn.has(id), true, "9 minutes of a 36-minute budget is under pace: the stars stay");
});

test("the budget is each man's own: the same 9 minutes on a 36 budget does not sit him, on a 10 budget it does (the swap picked by target, not by minutes over target)", () => {
  const big = gameWith([36, 36, 36, 36, 36]);
  big.sim.autoRotateByMinutes(big.side);
  assert.deepEqual(big.side.onCourt.map((p) => p.id), big.ids, "everybody is under pace: nobody moves");
  const small = gameWith([36, 36, 36, 36, 10]);
  small.sim.autoRotateByMinutes(small.side);
  assert.equal(small.side.onCourt.some((p) => p.id === small.ids[4]), false, "the last man (the one on 10) is the one who sits, wherever he is in the five");
  assert.equal(small.side.onCourt.length, 5);
});
