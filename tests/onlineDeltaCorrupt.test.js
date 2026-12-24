import test from "node:test";
import assert from "node:assert/strict";
import { applyFrameDelta } from "../js/online/delta.js";

// B299: frame_delta patches arrive over the wire; a malformed patch (buggy or
// hostile server) must not throw inside the client's message handler and must
// not corrupt the last good frame. Valid patches stay byte-identical.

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

test("valid patch still applies exactly", () => {
  const next = applyFrameDelta(frame(), {
    type: "frame_delta",
    tick: 2,
    clock: 590,
    score: { home: 12 },
    home: { chem: 55, players: { h1: { id: "h1", fatigue: 88, stats: { pts: 6 } } } },
  });
  assert.equal(next.tick, 2);
  assert.equal(next.clock, 590);
  assert.deepEqual(next.score, { home: 12, away: 8 });
  assert.equal(next.home.chem, 55);
  assert.equal(next.home.onCourt[0].fatigue, 88);
  assert.equal(next.home.onCourt[0].stats.pts, 6);
  assert.equal(next.home.onCourt[0].stats.reb, 0);
});

test("non-object team patch is ignored, not a throw", () => {
  for (const bad of ["x", 42, true, ["home"]]) {
    const next = applyFrameDelta(frame(), { type: "frame_delta", tick: 2, home: bad });
    assert.equal(next.home.name, "H");
    assert.equal(next.home.onCourt[0].id, "h1");
  }
});

test("malformed players / membership lists do not throw or corrupt", () => {
  const next = applyFrameDelta(frame(), {
    type: "frame_delta",
    tick: 2,
    home: { players: { h1: null, h2: "junk" }, onCourt: "h1", bench: 7 },
    away: { players: "nope", onCourt: [null, "a1"] },
  });
  assert.equal(next.home.onCourt[0].stats.pts, 4);
  assert.equal(next.home.bench[0].id, "h2");
  assert.deepEqual(next.away.onCourt.map((p) => p.id), ["a1"]);
});

test("non-object score/timeouts/momentum patches do not corrupt", () => {
  const next = applyFrameDelta(frame(), {
    type: "frame_delta",
    tick: 2,
    score: "12-8",
    timeouts: [6, 6],
    momentum: 3,
  });
  assert.deepEqual(next.score, { home: 10, away: 8 });
  assert.deepEqual(next.timeouts, { home: 6, away: 6 });
  assert.deepEqual(next.momentum, { side: null, points: 0, streak: 0 });
});

test("corrupt previous frame sides do not throw", () => {
  const prev = frame();
  prev.home = null;
  prev.away = { name: "A" }; // no onCourt/bench arrays
  const next = applyFrameDelta(prev, {
    type: "frame_delta",
    tick: 2,
    home: { chem: 60 },
    away: { chem: 61, players: { a9: { id: "a9", stats: { pts: 1 } } }, onCourt: ["a9"] },
  });
  assert.equal(next.home.chem, 60);
  assert.deepEqual(next.home.onCourt, []);
  assert.equal(next.away.onCourt[0].id, "a9");
});
