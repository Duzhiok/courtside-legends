/**
 * B346: js/reborn/fastForward.js same-pattern season-end fabrication that
 * B345 fixed in careerTimeline.js advanceTimeline (recorded skipped in
 * BACKLOG B345). Pure corrupt-input guards: valid inputs stay
 * byte-identical (anchor), corrupt inputs fall back to the existing
 * default/empty/refusal shapes and never fabricate a season end, a
 * training week, a rival, or a role.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  weekForGameIndex,
  isKeyGame,
  gameStop,
  nextFastForwardTarget,
  describeFastForwardTarget,
  describeFastForwardEvent,
  fastForward,
} from "../js/reborn/fastForward.js";

const reborn = () => ({ player: { teamId: "CHI", training: { week: 1 } }, rivalries: null });
const seasonAt = (index, n = 8) => ({
  index,
  year: 1997,
  games: Array.from({ length: n }, (_, i) => ({ homeId: "CHI", awayId: "BOS", day: i + 1 })),
});
const report = (overrides = {}) => ({ roleBefore: "garbage", roleAfter: "garbage", ...overrides });
/** playOne stub: advances season.index like playGame, canned report. */
const advancing = (overrides = {}) => async (current, season) => {
  season.index += 1;
  return { reborn: current, report: report(overrides) };
};

test("anchor: valid run to the schedule end still reports season-end", async () => {
  const season = seasonAt(0, 3);
  const out = await fastForward(reborn(), season, [], { playOne: advancing() });
  assert.deepEqual(out.stoppedAt, { type: "season-end", gameIndex: 3, detail: null });
  assert.equal(out.reports.length, 3);
  assert.deepEqual(nextFastForwardTarget(reborn(), seasonAt(8), []),
    { type: "season-end", gameIndex: 8, detail: null });
  assert.equal(describeFastForwardTarget({ type: "season-end", detail: null }), "模拟到赛季结束");
  assert.equal(describeFastForwardEvent({ type: "season-end", detail: null }), "赛季打完了，去结算合同。");
  assert.equal(weekForGameIndex(4), 2);
});

test("fastForward: playOne exhausting early is exhausted, never season-end", async () => {
  const season = seasonAt(0);
  const out = await fastForward(reborn(), season, [], {
    playOne: async (current, s) => (s.index >= 2 ? null : advancing()(current, s)),
  });
  assert.deepEqual(out.stoppedAt, { type: "exhausted", gameIndex: 2, detail: null });
  assert.equal(out.reports.length, 2);
  assert.equal(describeFastForwardEvent(out.stoppedAt), null);
});

test("fastForward: corrupt season/index/games never fabricate season-end or throw", async () => {
  for (const season of [null, "x", { index: 0, year: 1997, games: null }, { index: 0, year: 1997, games: "abc" }]) {
    const out = await fastForward(reborn(), season, [], { playOne: advancing() });
    assert.equal(out.stoppedAt.type, "exhausted", JSON.stringify(season));
    assert.deepEqual(out.reports, []);
  }
  for (const index of [NaN, Infinity, "5", -1, 2.5, null, undefined]) {
    const out = await fastForward(reborn(), seasonAt(index), [], { playOne: advancing() });
    assert.equal(out.stoppedAt.type, "exhausted", String(index));
    assert.deepEqual(out.reports, []);
  }
  // Integer overshoot is a finished schedule; gameIndex clamps to its length.
  const done = await fastForward(reborn(), seasonAt(90), [], { playOne: advancing() });
  assert.deepEqual(done.stoppedAt, { type: "season-end", gameIndex: 8, detail: null });
});

test("fastForward: corrupt playOne output stops exhausted, keeps state, no throw", async () => {
  for (const ret of [{}, { report: null }, { reborn: reborn() }, "x", 42]) {
    const season = seasonAt(0);
    const input = reborn();
    const out = await fastForward(input, season, [], {
      playOne: async (current, s) => { s.index += 1; return ret; },
    });
    assert.equal(out.stoppedAt.type, "exhausted", JSON.stringify(ret));
    assert.equal(out.reborn, input);
    assert.deepEqual(out.reports, []);
  }
  // Report without reborn: the game counts, the state is kept, run continues.
  const season = seasonAt(0, 2);
  const input = reborn();
  const out = await fastForward(input, season, [], {
    playOne: async (current, s) => { s.index += 1; return { report: report() }; },
  });
  assert.equal(out.stoppedAt.type, "season-end");
  assert.equal(out.reborn, input);
  assert.equal(out.reports.length, 2);
});

test("fastForward: a playOne that never advances cannot loop forever", async () => {
  let calls = 0;
  const out = await fastForward(reborn(), seasonAt(0), [], {
    // Cap so the pre-fix unbounded loop fails red instead of hanging.
    playOne: async (current) => { calls += 1; return calls > 50 ? null : { reborn: current, report: report() }; },
  });
  assert.equal(calls, 1);
  assert.equal(out.stoppedAt.type, "exhausted");
  assert.equal(out.reports.length, 1);
});

test("fastForward: corrupt report fields fabricate no stop", async () => {
  const season = seasonAt(0, 2);
  const out = await fastForward(reborn(), season, [], {
    playOne: advancing({ roleBefore: "garbage", roleAfter: 42, rivalry: { formed: "x" } }),
  });
  assert.equal(out.stoppedAt.type, "season-end");
});

test("nextFastForwardTarget: corrupt season/index/games fall back, never throw", () => {
  for (const season of [null, "x", { index: 0, year: 1997, games: null }, { index: 0, year: 1997, games: "abc" }]) {
    assert.deepEqual(nextFastForwardTarget(reborn(), season, []),
      { type: "exhausted", gameIndex: 0, detail: null }, JSON.stringify(season));
  }
  // Corrupt index reads as 0 (B345 nextTimelineTarget口径): prediction
  // restarts from the first game instead of fabricating season-end.
  const fromZero = nextFastForwardTarget(reborn(), seasonAt(0), []);
  for (const index of [NaN, Infinity, "5", -1, 2.5, null]) {
    assert.deepEqual(nextFastForwardTarget(reborn(), seasonAt(index), []), fromZero, String(index));
  }
  // Corrupt reborn does not throw on the training/game-stop checks.
  assert.doesNotThrow(() => nextFastForwardTarget(null, seasonAt(0), []));
  assert.doesNotThrow(() => nextFastForwardTarget({ player: null }, seasonAt(0), []));
});

test("describeFastForwardTarget: unknown/corrupt detail is null, never season-end label", () => {
  for (const target of [
    { type: "exhausted", detail: null }, { type: "bogus" }, "x", 42,
    { type: "training", detail: null }, { type: "training", detail: { week: "3" } },
    { type: "training", detail: { week: 0 } }, { type: "rivalry", detail: null },
    { type: "rivalry", detail: {} }, { type: "key-game", detail: null },
    { type: "key-game", detail: {} },
  ]) {
    assert.equal(describeFastForwardTarget(target), null, JSON.stringify(target));
  }
  assert.equal(describeFastForwardTarget({ type: "training", detail: { week: 3 } }), "模拟到第 3 周训练");
  assert.equal(describeFastForwardTarget({ type: "key-game", detail: { opp: "LAL", oppLabel: "LAL" } }),
    "模拟到硬仗（vs LAL）");
});

test("describeFastForwardEvent: corrupt detail is null, never prints undefined", () => {
  for (const event of [
    { type: "training", detail: {} }, { type: "training", detail: { week: "3" } },
    { type: "role", detail: {} }, { type: "role", detail: { roleAfter: 42 } },
    { type: "rivalry", detail: null }, { type: "rivalry-formed", detail: {} },
    { type: "key-game", detail: null }, "x", 42,
  ]) {
    assert.equal(describeFastForwardEvent(event), null, JSON.stringify(event));
  }
  assert.equal(describeFastForwardEvent({ type: "training", detail: { week: 2 } }),
    "第 2 周训练时间到了，选一个训练方向再继续。");
  assert.equal(describeFastForwardEvent({ type: "exhausted", detail: null }), null);
});

test("weekForGameIndex / gameStop / isKeyGame: corrupt inputs fall back", () => {
  for (const index of [NaN, -1, "8", 2.5, Infinity, null]) {
    assert.equal(weekForGameIndex(index), 1, String(index));
  }
  assert.equal(gameStop(null, [], { homeId: "CHI", awayId: "BOS" }, { year: 1997 }), null);
  assert.equal(gameStop(reborn(), [], { homeId: "CHI", awayId: "BOS" }, null), null);
  assert.equal(gameStop(reborn(), [], "x", { year: 1997 }), null);
  assert.equal(isKeyGame([], "x", "CHI", 1997), false);
  assert.equal(isKeyGame(null, { homeId: "CHI", awayId: "LAL" }, "CHI", 1997), false);
});
