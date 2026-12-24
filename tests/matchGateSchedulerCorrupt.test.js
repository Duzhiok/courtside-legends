// B306: trivial subset of B304's recorded findings 8/10 (plus the same-shape
// hud:null from 9). uiGate: maxPending NaN made the queue unbounded,
// release(NaN) never released, and defer(non-function) threw synchronously
// with the gate off but was swallowed with it on. Scheduler: a throwing
// onPlayEnd orphaned the pending play (silently overwritten by the next
// load), a throwing onBeat propagated out of load()/tick(), and every
// create*/choreograph/buildCannedFeed threw on null opts (default params
// only guard undefined). Valid input paths are unchanged. Still recorded
// from B304: uiGate out-of-order seq (documented assumption), matchView
// loadPlays malformed/silent queue drop + unhandled rejected promises (9),
// cannedFeed teamSnap unknown id (internal-only callers) (10).
import test from "node:test";
import assert from "node:assert/strict";
import { createUiGate } from "../js/match/presentation/uiGate.js";
import { createPlaybackScheduler } from "../js/match/presentation/scheduler.js";
import { createArenaCues } from "../js/match/presentation/arenaCues.js";
import { createMatchPresentationView } from "../js/match/presentation/matchView.js";
import { choreograph } from "../js/match/presentation/choreographer.js";
import { buildCannedFeed } from "../js/match/presentation/cannedFeed.js";

const quiet = async (fn) => {
  const orig = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = orig;
  }
};

test("uiGate maxPending NaN/Infinity falls back to the bounded default", () => {
  for (const maxPending of [NaN, Infinity, "many", null]) {
    const gate = createUiGate({ maxPending });
    gate.setEnabled(true);
    const seen = [];
    for (let i = 0; i < 130; i++) gate.defer(i, () => seen.push(i));
    assert.equal(gate.pending, 120, `maxPending ${String(maxPending)} must stay bounded`);
    assert.equal(gate.forced, 10);
    assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], "oldest forced out first");
  }
});

test("uiGate release(NaN) shows everything held instead of holding forever", () => {
  const gate = createUiGate();
  gate.setEnabled(true);
  const seen = [];
  gate.defer(3, () => seen.push(3));
  gate.defer(7, () => seen.push(7));
  gate.release(NaN);
  assert.deepEqual(seen, [3, 7], "corrupt cursor: nothing is ever lost, only shown");
  assert.equal(gate.pending, 0);
});

test("uiGate defer(non-function) is a no-op whether the gate is on or off", () => {
  const gate = createUiGate();
  assert.equal(gate.defer(1, null), false, "gate off: no synchronous throw");
  assert.equal(gate.defer(1, "paint"), false);
  gate.setEnabled(true);
  assert.equal(gate.defer(1, undefined), false, "gate on: not queued");
  assert.equal(gate.pending, 0);
  const seen = [];
  gate.defer(1, () => seen.push(1));
  gate.release(1);
  assert.deepEqual(seen, [1], "valid entries still run");
});

test("scheduler: throwing onPlayEnd does not orphan the pending play", async () => {
  await quiet(() => {
    const seen = [];
    const sched = createPlaybackScheduler({
      clock: () => 0,
      onBeat: (beat, play) => seen.push(play.id),
      onPlayEnd: () => { throw new Error("follower failed"); },
    });
    sched.load({ id: "a", beats: [{ kind: "score", durationMs: 100 }] });
    assert.equal(sched.load({ id: "b", beats: [{ kind: "score", durationMs: 100 }] }), "queued");
    sched.tick(100); // ends a (onPlayEnd throws), must still start b
    assert.deepEqual(seen, ["a", "b"], "pending play starts despite the throwing callback");
    assert.equal(sched.pendingCount(), 0);
    sched.tick(200);
    assert.equal(sched.isIdle(), true);
  });
});

test("scheduler: throwing onBeat/onSkip/onDrop/onInterrupt never break playback", async () => {
  await quiet(() => {
    const boom = () => { throw new Error("follower failed"); };
    const sched = createPlaybackScheduler({
      clock: () => 0, onBeat: boom, onSkip: boom, onDrop: boom, onInterrupt: boom,
    });
    assert.equal(sched.load({ beats: [{ kind: "pass", durationMs: 500 }, { kind: "score", durationMs: 100 }] }), "playing");
    sched.load({ beats: [{ kind: "score", durationMs: 100 }] }); // queued; compresses current
    sched.load({ beats: [{ kind: "score", durationMs: 100 }] }); // replaces waiter -> onDrop throws
    assert.equal(sched.droppedCount, 1);
    sched.tick(1000); // skips pass (onSkip throws), ends play, starts waiter
    assert.equal(sched.isPlaying(), true);
    assert.equal(sched.interrupt(), true, "onInterrupt throwing still stops everything");
    assert.equal(sched.isIdle(), true);
    assert.equal(sched.pendingCount(), 0);
  });
});

test("null opts degrade to defaults in every create*/choreograph/buildCannedFeed", () => {
  assert.equal(createUiGate(null).pending, 0);
  const sched = createPlaybackScheduler(null);
  assert.equal(sched.isIdle(), true);
  assert.equal(sched.load({ beats: [{ kind: "score", durationMs: 100 }] }), "playing");
  assert.doesNotThrow(() => createArenaCues(null).shotLanded({ made: true, pts: 2 }));
  assert.deepEqual(choreograph([], null).plays, []);
  const feed = buildCannedFeed(null);
  assert.ok(Array.isArray(feed.rawEvents) && feed.rawEvents.length > 0, "canned feed still built");
  const view = createMatchPresentationView({ view3d: { render: () => {} }, hud: null });
  assert.doesNotThrow(() => view.setHud({ home: 2, away: 0 }, 700, 1), "hud null must not throw in setHud");
});

test("anchor: valid gate/scheduler behaviour is unchanged", () => {
  const gate = createUiGate({ maxPending: 3 });
  gate.setEnabled(true);
  const seen = [];
  for (let i = 0; i < 6; i++) gate.defer(i, () => seen.push(i));
  assert.deepEqual(seen, [0, 1, 2]);
  gate.release(4);
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
  const ended = [];
  const sched = createPlaybackScheduler({ clock: () => 0, onPlayEnd: (p) => ended.push(p.id) });
  sched.load({ id: "a", beats: [{ kind: "score", durationMs: 100 }] });
  sched.tick(100);
  assert.deepEqual(ended, ["a"]);
  assert.equal(sched.isIdle(), true);
});
