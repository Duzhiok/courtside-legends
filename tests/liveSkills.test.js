// Task E: the live-game signature adapter (js/engine/liveSkills.js). Rules on a stand-in sim (exact, no dice), then the real engine for the seam.
import test from "node:test";
import assert from "node:assert/strict";
import { createLiveSkills } from "../js/engine/liveSkills.js";
import { SKILL_PACKS } from "../js/data/skills.js";
import { signatureOption } from "../js/reborn/agency.js";
import { SIGNATURE_BUDGET } from "../js/reborn/signature.js";
import { buildGame, driveGame } from "../scripts/measure/lib/coachGames.mjs";

const SIG = Object.keys(SKILL_PACKS).find((id) => SKILL_PACKS[id].signature && SKILL_PACKS[id].kind === "offense");

/** A stand-in sim: just the fields the adapter reads and writes. */
function fakeSim(over = {}) {
  const star = { id: "star", name: "Star", skills: [SIG] };
  const mate = { id: "mate", name: "Mate", skills: [] };
  const bench = { id: "bench", name: "Bench", skills: [SIG] };
  const side = { roster: [star, mate, bench], onCourt: [star, mate] };
  return {
    running: true, quarter: 1, clock: 400, possession: "home", youSide: "home", activeSignatureUses: 0,
    requestedBallHandlerId: null, requestedSignature: null, onTick: () => {},
    you: () => side, side, star, mate, bench, ...over,
  };
}
const engineTakesIt = (sim, fired) => { sim.requestedBallHandlerId = null; sim.requestedSignature.fired = fired; }; // what the engine does in our possession

test("a signature owner's random proc is turned off; nobody else is touched", () => {
  const sim = fakeSim();
  createLiveSkills({ sim });
  assert.deepEqual(sim.star.activeSignatures, [SIG]);
  assert.deepEqual(sim.bench.activeSignatures, [SIG], "the bench owner too: he may come on");
  assert.equal(sim.mate.activeSignatures, undefined);
});

test("arm: every refusal has its own reason, and a refusal changes nothing", () => {
  const sim = fakeSim();
  const live = createLiveSkills({ sim });
  assert.deepEqual(createLiveSkills({ sim: null }).arm("star", SIG), { ok: false, reason: "no_sim" });
  assert.equal(live.arm("mate", SIG).reason, "not_owned");
  assert.equal(live.arm("star", "not_a_move").reason, "not_owned");
  assert.equal(live.arm("bench", SIG).reason, "not_on_court");
  assert.equal(live.arm("ghost", SIG).reason, "not_on_court");
  assert.equal(sim.requestedBallHandlerId, null);
  assert.equal(sim.requestedSignature, null);
  sim.activeSignatureUses = SIGNATURE_BUDGET;
  assert.equal(live.arm("star", SIG).reason, "budget");
  sim.activeSignatureUses = 0;
  sim.running = false;
  assert.equal(live.arm("star", SIG).reason, "game_over");
  sim.running = true;
  assert.deepEqual(live.arm("star", SIG), { ok: true, playerId: "star", id: SIG });
  assert.equal(sim.requestedBallHandlerId, "star");
  assert.deepEqual(sim.requestedSignature, { playerId: "star", id: SIG, fired: false });
  assert.equal(live.arm("star", SIG).reason, "pending", "one request at a time");
});

test("settle: waits for our possession; a fired move spends the budget, a refused one spends nothing", () => {
  const sim = fakeSim();
  const live = createLiveSkills({ sim, auto: false });
  live.arm("star", SIG);
  assert.equal(live.settle(), null, "the ball handler request is still there: our possession has not come");
  assert.equal(sim.activeSignatureUses, 0);
  engineTakesIt(sim, true);
  const res = live.settle();
  assert.deepEqual([res.fired, res.cancelled, res.playerId], [true, false, "star"]);
  assert.equal(sim.activeSignatureUses, 1);
  assert.equal(sim.requestedSignature, null, "the seam is cleared");
  assert.equal(live.settle(), null, "settling twice does not spend twice");
  live.arm("star", SIG);
  engineTakesIt(sim, false);
  assert.equal(live.settle().fired, false);
  assert.equal(sim.activeSignatureUses, 1, "the ball moved on / a turnover came first: nothing spent");
  assert.equal(live.status().pending, null);
});

test("a pending request is dropped, never charged, when he leaves the floor, the period ends or the game is over", () => {
  for (const [name, change, reason] of [
    ["subbed", (s) => { s.side.onCourt = [s.mate]; }, "subbed_out"],
    ["period", (s) => { s.quarter = 2; }, "period_ended"],
    ["game", (s) => { s.running = false; }, "game_over"],
  ]) {
    const sim = fakeSim();
    const live = createLiveSkills({ sim });
    live.arm("star", SIG);
    change(sim);
    const res = live.settle();
    assert.equal(res.cancelled, true, name);
    assert.equal(res.reason, reason, name);
    assert.equal(sim.requestedBallHandlerId, null, `${name}: the ball-handler request is cleared`);
    assert.equal(sim.requestedSignature, null, name);
    assert.equal(sim.activeSignatureUses, 0, name);
  }
  const sim = fakeSim();
  const live = createLiveSkills({ sim });
  live.arm("star", SIG);
  assert.equal(live.cancel().reason, "cancelled");
  assert.equal(live.cancel(), null, "nothing pending: nothing to cancel");
});

test("autopilot: arms a clear edge on OUR possession only, within the budget, and can be switched off", () => {
  const edge = (margin) => () => ({ id: SIG, margin });
  const sim = fakeSim();
  const live = createLiveSkills({ sim, optionOf: edge(0.5) });
  sim.possession = "away";
  live.afterStep();
  assert.equal(live.status().pending, null, "the next possession is theirs");
  sim.possession = "home";
  live.afterStep();
  assert.equal(live.status().pending.auto, true);
  const small = fakeSim();
  const quiet = createLiveSkills({ sim: small, optionOf: edge(0.1) });
  quiet.afterStep();
  assert.equal(quiet.status().pending, null, "not a clear edge early");
  small.quarter = 4;
  quiet.afterStep();
  assert.ok(quiet.status().pending, "a smaller edge is enough in the 4th");
  const off = fakeSim();
  const manual = createLiveSkills({ sim: off, optionOf: edge(0.9), auto: false });
  manual.afterStep();
  assert.equal(manual.status().pending, null);
  manual.setAuto(true);
  manual.afterStep();
  assert.ok(manual.status().pending);
  const spent = fakeSim({ activeSignatureUses: SIGNATURE_BUDGET });
  const none = createLiveSkills({ sim: spent, optionOf: edge(0.9) });
  none.afterStep();
  assert.equal(none.status().pending, null, "the budget is gone");
});

test("autopilot gives up after three refused attempts", () => {
  const sim = fakeSim();
  const live = createLiveSkills({ sim, optionOf: () => ({ id: SIG, margin: 0.9 }) });
  let armed = 0;
  for (let i = 0; i < 8; i += 1) {
    live.afterStep();
    if (live.status().pending) { armed += 1; engineTakesIt(sim, false); }
  }
  assert.equal(armed, 3);
  assert.equal(sim.activeSignatureUses, 0);
});

test("attach wraps onTick once: settle first, then the screen's own handler", () => {
  const sim = fakeSim();
  const order = [];
  sim.onTick = () => order.push("ui");
  const live = createLiveSkills({ sim, onResult: () => order.push("result"), auto: false });
  live.attach().attach();
  live.arm("star", SIG);
  engineTakesIt(sim, true);
  sim.onTick({});
  assert.deepEqual(order, ["result", "ui"], "wrapped exactly once");
});

test("attach is idempotent: the autopilot reads the floor once a tick, not once per wrapper", () => {
  const sim = fakeSim();
  let reads = 0;
  const live = createLiveSkills({ sim, optionOf: () => { reads += 1; return null; } });
  live.attach().attach().attach();
  sim.onTick({});
  assert.equal(reads, 1, "one owner on the floor, one read");
});

test("with the budget spent the autopilot arms nothing, however big the edge", () => {
  const sim = fakeSim({ activeSignatureUses: SIGNATURE_BUDGET });
  const live = createLiveSkills({ sim, optionOf: () => ({ id: SIG, margin: 9 }) });
  live.afterStep();
  assert.equal(live.status().pending, null);
});

test("real engine: the budget is never exceeded and equals the moves the engine really fired", () => {
  let fired = 0;
  let games = 0;
  for (let g = 0; g < 14; g += 1) {
    const sim = buildGame(2016, g, null, "live-skills-t");
    const live = createLiveSkills({ sim, optionOf: signatureOption });
    driveGame(sim, live.afterStep);
    const mine = live.results().filter((r) => r.fired).length;
    assert.equal(sim.activeSignatureUses, mine, `game ${g}: uses == fired moves`);
    assert.ok(sim.activeSignatureUses <= SIGNATURE_BUDGET);
    assert.equal(sim.requestedSignature, null);
    assert.equal(sim.requestedBallHandlerId, null);
    fired += mine;
    games += 1;
  }
  assert.ok(fired > 0, `the autopilot fired in ${games} real games`);
});

test("the neutral path: the driver without the adapter is runFast, bit for bit", () => {
  const box = (s) => JSON.stringify([s.score, s.home.roster.map((p) => p.stats), s.away.roster.map((p) => p.stats)]);
  for (const g of [0, 1, 2]) {
    const a = buildGame(2016, g, null, "live-skills-n"); a.runFast();
    const b = buildGame(2016, g, null, "live-skills-n"); driveGame(b);
    assert.equal(box(a), box(b));
  }
});
