import test from "node:test";
import assert from "node:assert/strict";
import { GameSim } from "../js/engine/sim.js";
import { seededStream, hashSeed } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import { TEMPO_OPTIONS } from "../js/engine/gameplan.js";
import { PACE_TUNING, runningFit, rushCostScale, scaleTempoCosts, chaseUrgency, chasePaceMult } from "../js/engine/paceFit.js";

const tempo = (id) => TEMPO_OPTIONS.find((t) => t.id === id);
const five = (speed, fatigue = 0) => Array.from({ length: 5 }, () => ({ speed, fatigue }));

test("runningFit: speed and freshness both matter; it is the B4 comeback formula, unchanged", () => {
  assert.equal(runningFit(five(35)), 0);
  assert.equal(runningFit(five(70, 0)), 1);
  assert.ok(runningFit(five(70, 60)) < runningFit(five(70, 10)), "a tired lineup runs worse");
  assert.ok(runningFit(five(50)) < runningFit(five(65)), "a slow lineup runs worse");
  const old = (court) => {
    const avg = (key, fb) => court.reduce((n, p) => n + (Number(p[key]) || fb), 0) / Math.max(1, court.length);
    return Math.max(0, Math.min(1, (avg("speed", 50) - 35) / 35)) * Math.max(0, Math.min(1, (78 - avg("fatigue", 0)) / 40));
  };
  for (const c of [five(52, 30), five(77, 45), [{ speed: 60 }, { speed: 80, fatigue: 20 }, {}], []]) assert.equal(runningFit(c), old(c));
});

test("rush cost: 1 at the reference, falls as the lineup runs better, stays inside its bounds", () => {
  const t = PACE_TUNING;
  assert.ok(Math.abs(rushCostScale(t.rushRefFit) - 1) < 1e-12);
  assert.ok(rushCostScale(0.9) < rushCostScale(0.7) && rushCostScale(0.7) < rushCostScale(0.5));
  assert.equal(rushCostScale(0), t.rushMax);
  assert.equal(rushCostScale(1), Math.max(t.rushMin, 1 + t.rushSlope * (t.rushRefFit - 1)));
});

test("scaleTempoCosts scales only the COSTS of a tempo; a tempo without costs is returned untouched", () => {
  for (const id of ["normal", "grind"]) assert.equal(scaleTempoCosts(tempo(id), 0.2), tempo(id), `${id} has no cost`);
  const push = tempo("push");
  const slow = scaleTempoCosts(push, 0.4), fast = scaleTempoCosts(push, 0.95);
  assert.ok(slow.makeBonus < push.makeBonus && fast.makeBonus > push.makeBonus, "make: slow pays more, fast pays less");
  assert.ok(slow.openBonus < push.openBonus && fast.openBonus > push.openBonus);
  assert.ok(slow.tovMult > push.tovMult && fast.tovMult < push.tovMult && fast.tovMult > 1, "turnovers still go up, just by less");
  assert.equal(slow.paceMult, push.paceMult, "the possessions it buys are not a cost");
  assert.ok(Math.abs(scaleTempoCosts(push, PACE_TUNING.rushRefFit).makeBonus - push.makeBonus) < 1e-12);
  assert.equal(scaleTempoCosts(null, 0.5), null);
});

test("chase pace follows the urgency (clock per point of deficit) and the lineup", () => {
  assert.ok(chaseUrgency(8, 60) > chaseUrgency(2, 180), "down 8 with a minute left is more urgent than down 2 with three");
  assert.ok(chaseUrgency(3, 1000) === 0 && chaseUrgency(5, 0) === 1);
  const fit = 0.7;
  assert.ok(chasePaceMult(8, 60, fit) > chasePaceMult(4, 60, fit) && chasePaceMult(4, 60, fit) > chasePaceMult(2, 180, fit));
  assert.ok(chasePaceMult(6, 60, 0.9) > chasePaceMult(6, 60, 0.5), "a team that can run speeds up more");
  for (const [d, c, f] of [[1, 240, 0], [9, 5, 1], [5, 70, 0.7]]) {
    const m = chasePaceMult(d, c, f);
    assert.ok(m >= 1 && m <= 1 + PACE_TUNING.chaseGain * PACE_TUNING.chaseMax * PACE_TUNING.chaseFitMax + 1e-9, `${d}/${c}/${f}: ${m}`);
  }
});

// ---- engine side ----

// B214: this half used to read a hand-picked seed family ("b26chase2", the widest margin of four scanned prefixes) and a 0.3 s margin that the picked family cleared by 0.01 s;
// five other prefixes read 0.25-1.50 s, so the test only passed on the one it was picked for. The effect is real but small next to a possession's own noise (a 90-game run cannot
// separate it), so the claim is pinned where it is exact instead: the engine draws a possession's length as draw / pace, and the chase multiplier is one factor of pace.

/** The home team, down `deficit` with 2:30 left in the fourth, on its next possession: the multiplier the engine chose and the seconds it spent. Same seed, same state, only the score moves, so the draw is the same. */
function chaseStep(seed, deficit) {
  const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(seed)), onEvent() {}, onTick() {}, onEnd() {} });
  sim.running = true;
  sim.quarter = 4; sim.clock = 150; sim.score = { home: 70, away: 70 + deficit }; sim.possession = "home";
  for (let n = 0; n < 6; n += 1) {
    sim.step(); if (sim.paused) sim.setPaused(false);
    const c = sim.home.temp?.lateChase;
    if (c?.paceBoost && c.paceMult !== undefined) return { mult: c.paceMult, used: sim._lastPossessionSec };
  }
  return null;
}
const CLAMP = { lo: 4, hi: 11 }; // a chase possession is clamped to these seconds (sim.js usedLo/usedHi): a clamped one has lost the draw, so it says nothing about the multiplier
const unclamped = (r) => r && r.used > CLAMP.lo + 1e-9 && r.used < CLAMP.hi - 1e-9;

test("engine: the chase multiplier is graded by the deficit, and the engine spends exactly that multiplier (the same draw takes 1/mult of the time)", () => {
  const deficits = [3, 6, 9];
  let compared = 0;
  for (let i = 0; i < 10; i += 1) {
    const runs = deficits.map((d) => chaseStep(`chase-pair|${i}`, d));
    assert.ok(runs.every(Boolean), `seed ${i}: the chase script is on at every one of ${deficits}`);
    assert.ok(runs[0].mult < runs[1].mult && runs[1].mult < runs[2].mult, `seed ${i}: a bigger hole is chased harder (${runs.map((r) => r.mult.toFixed(2))})`);
    assert.ok(runs.every((r) => r.mult > 1 && r.mult < 1.7), "inside the multiplier's bounds");
    for (let a = 0; a < runs.length; a += 1) for (let b = a + 1; b < runs.length; b += 1) {
      if (!unclamped(runs[a]) || !unclamped(runs[b])) continue;
      // used = draw / pace and pace carries the multiplier: the same draw makes used * mult the same number at any deficit
      assert.ok(Math.abs(runs[a].used * runs[a].mult - runs[b].used * runs[b].mult) < 1e-9, `seed ${i}: ${runs[a].used.toFixed(3)}s x ${runs[a].mult.toFixed(3)} vs ${runs[b].used.toFixed(3)}s x ${runs[b].mult.toFixed(3)}`);
      compared += 1;
    }
  }
  assert.ok(compared >= 10, `only ${compared} unclamped pairs: the check would be vacuous`);
});

// (only the multiplier is bounded here: the trailing side may be the one defending in this possession, and then the length just spent is the other side's, which no chase clamp applies to)
test("engine: real games produce chase possessions, inside the multiplier's bounds", () => {
  let rows = 0;
  for (let g = 0; g < 30; g += 1) {
    const sim = new GameSim({ home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`chase-real|${g}`)), onEvent() {}, onTick() {}, onEnd() {} });
    sim.running = true;
    for (let n = 0; sim.running && n < 2000; n += 1) {
      sim.step(); if (sim.paused) sim.setPaused(false);
      for (const side of [sim.home, sim.away]) {
        const c = side.temp?.lateChase;
        if (!(c?.paceBoost && c.paceMult !== undefined && !c.needThree)) continue;
        rows += 1;
        assert.ok(c.paceMult > 1 && c.paceMult < 1.7, `mult ${c.paceMult}`);
      }
    }
  }
  assert.ok(rows > 50, `only ${rows} chase possessions in 30 games`);
});

// Pushing a slow lineup costs it turnovers: a difference of means over whole games, so it is judged as one, not against a margin tuned to a seed family. The per-game noise (sd ~3.9) is
// large next to the effect (~1.2 a game, flat in the lineup's speed because the cost is bounded), so the claim is "the gap is more than two standard errors", with the numbers in the message.
// (The earlier form, `gap > 0.6` on a re-measured 240 games, was re-measured three times after GameSim changes moved the seeded streams; four unrelated prefixes at 360 games read z 2.6-6.4.)
function turnoversPerGame(tempoId, speed, games) {
  const out = [];
  for (let g = 0; g < games; g += 1) {
    const home = realTeam("CHI", 1996);
    for (const p of home.players) p.speed = speed;
    home.gameplan = { ...(home.gameplan || {}), tempo: tempoId };
    const sim = new GameSim({ home, away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`b26push|${g}`)), onEvent() {}, onTick() {}, onEnd() {} });
    sim.runFast();
    out.push(sim.home.roster.reduce((a, p) => a + (p.stats.tov || 0), 0));
  }
  return out;
}
const meanOf = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const varOf = (xs) => { const m = meanOf(xs); return xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1); };

test("engine: pushing costs a slow lineup more turnovers than a fast one (a gap of more than two standard errors)", () => {
  // 720 a side, not 360: after AC7 coverage moved the trajectory the first 360 read gap 0.56 +- 0.30
  // (z 1.9, CI 50476829584) — thin sample, not a weaker cost: the same stream at 720/1080/1440 reads
  // gap 0.85/0.79/0.76 with z 4.1/4.7/5.2, coverage on. The 2-SE line is unchanged.
  const G = 720;
  const slow = turnoversPerGame("push", 36, G), fast = turnoversPerGame("push", 92, G);
  const gap = meanOf(slow) - meanOf(fast), se = Math.sqrt(varOf(slow) / G + varOf(fast) / G);
  assert.ok(gap > 2 * se, `push gap slow - fast ${gap.toFixed(2)} +- ${se.toFixed(2)} (z ${(gap / se).toFixed(1)}) over ${G} games a side`);
});
