import test from "node:test";
import assert from "node:assert/strict";
import { createConnectionGuard } from "../js/online/inbound.js";
import { diffFrame } from "../js/online/delta.js";

// B303 / B299 ⑥⑧: a superseded socket's late close/message events must not
// fire after reconnect, and diffFrame must degrade on malformed frames
// instead of throwing. Valid single-connection / valid-frame behavior is
// byte-identical.

test("connection guard: only the latest adopted socket is current", () => {
  const guard = createConnectionGuard();
  const first = {};
  const second = {};
  const isFirstCurrent = guard.adopt(first);
  assert.equal(isFirstCurrent(), true);
  assert.equal(guard.isCurrent(first), true);
  const isSecondCurrent = guard.adopt(second);
  // The old socket's late close/message now reads as stale.
  assert.equal(isFirstCurrent(), false);
  assert.equal(guard.isCurrent(first), false);
  assert.equal(isSecondCurrent(), true);
  assert.equal(guard.isCurrent(second), true);
});

test("connection guard: nothing is current before the first adopt", () => {
  const guard = createConnectionGuard();
  assert.equal(guard.isCurrent({}), false);
  assert.equal(guard.isCurrent(null), false);
});

function player(id, pts = 0) {
  return { id, playPos: "PG", fatigue: 90, hot: 0, mood: 0, injuredGames: 0, injuryStatus: "", stats: { pts, reb: 0 } };
}

function frame() {
  return {
    type: "frame",
    tick: 1,
    quarter: 1,
    clock: 600,
    possession: "home",
    paused: false,
    breakReason: null,
    score: { home: 10, away: 8 },
    timeouts: { home: 6, away: 6 },
    momentum: { side: null, points: 0, streak: 0 },
    home: { name: "H", chem: 50, fit: 50, morale: 50, focusId: null, tactic: null, onCourt: [player("h1", 4)], bench: [player("h2")] },
    away: { name: "A", chem: 50, fit: 50, morale: 50, focusId: null, tactic: null, onCourt: [player("a1", 2)], bench: [] },
  };
}

test("valid frames still diff exactly (anchor)", () => {
  const prev = frame();
  const next = frame();
  next.tick = 2;
  next.clock = 590;
  next.score = { home: 12, away: 8 };
  next.home.onCourt = [player("h1", 6)];
  assert.deepEqual(diffFrame(prev, next), {
    type: "frame_delta",
    tick: 2,
    clock: 590,
    score: { home: 12 },
    home: { players: { h1: { id: "h1", stats: { pts: 6 } } } },
  });
  assert.equal(diffFrame(prev, frame()), null);
});

test("diffFrame tolerates missing sides without throwing or fabricating", () => {
  const prev = frame();
  const next = frame();
  next.tick = 2;
  next.clock = 590;
  delete next.home;
  delete prev.away;
  const patch = diffFrame(prev, next);
  assert.equal(patch.clock, 590);
  assert.equal("home" in patch, false);
  assert.equal("away" in patch, false);
});

test("diffFrame tolerates missing/non-array onCourt and bench", () => {
  const prev = frame();
  const next = frame();
  next.tick = 2;
  next.home = { ...next.home, onCourt: "h1" };
  delete next.away.bench;
  assert.doesNotThrow(() => diffFrame(prev, next));
  const patch = diffFrame(prev, next);
  // Malformed sides are skipped, not diffed into invented membership.
  assert.equal(patch === null || !("home" in patch), true);
  assert.equal(patch === null || !("away" in patch), true);
});

test("diffFrame tolerates null players and non-object frames", () => {
  const prev = frame();
  const next = frame();
  next.tick = 2;
  next.home.onCourt = [null, player("h1", 4)];
  prev.home.bench = [null];
  assert.doesNotThrow(() => diffFrame(prev, next));
  assert.equal(diffFrame(null, frame()), null);
  assert.equal(diffFrame(frame(), null), null);
  assert.equal(diffFrame("frame", 42), null);
});
