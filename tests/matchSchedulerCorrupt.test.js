// B304: js/match/presentation review — corrupt clock / beat input must not
// poison or crash playback. A NaN tick used to poison lastTickMs so every
// later tick advanced exactly one beat regardless of elapsed time; a beat
// with a missing/NaN/negative durationMs was advanced past on the first
// tick (a scoring beat flashed for ~1ms, breaking "scoring beats are never
// skipped"); a null beat entry threw out of load(). Same shape in
// arenaCues: now() returning NaN set lastRoar/lastWhistle to NaN and the
// rate limit never applied again. Valid input paths are unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { createPlaybackScheduler } from "../js/match/presentation/scheduler.js";
import { createArenaCues } from "../js/match/presentation/arenaCues.js";

function harness(opts = {}) {
  const seen = [];
  const skipped = [];
  const ended = [];
  const sched = createPlaybackScheduler({
    clock: () => 0,
    onBeat: (beat) => seen.push(beat.kind),
    onSkip: (beat) => skipped.push(beat.kind),
    onPlayEnd: (play) => ended.push(play),
    ...opts,
  });
  return { sched, seen, skipped, ended };
}

const beat = (kind, durationMs) => ({ kind, durationMs });

test("tick(NaN) / tick(Infinity) are no-ops and do not poison later ticks", () => {
  const { sched, seen, ended } = harness();
  sched.load({ beats: [beat("pass", 500), beat("score", 1000)] });
  assert.deepEqual(seen, ["pass"]);
  sched.tick(NaN);
  sched.tick(Infinity);
  sched.tick(-Infinity);
  assert.deepEqual(seen, ["pass"], "non-finite tick must not advance a beat");
  assert.equal(sched.currentBeat().kind, "pass");
  sched.tick(499);
  assert.deepEqual(seen, ["pass"], "pass beat still owed its full 500ms");
  sched.tick(500);
  assert.deepEqual(seen, ["pass", "score"]);
  sched.tick(1499);
  assert.equal(ended.length, 0);
  sched.tick(1500);
  assert.equal(ended.length, 1);
  assert.equal(sched.isIdle(), true);
});

test("a clock() that returns NaN at load heals on the first finite tick", () => {
  const { sched, seen } = harness({ clock: () => NaN });
  sched.load({ beats: [beat("pass", 500), beat("score", 1000)] });
  sched.tick(100);
  assert.deepEqual(seen, ["pass"], "first finite tick must not spuriously advance");
  sched.tick(599);
  assert.deepEqual(seen, ["pass"]);
  sched.tick(600);
  assert.deepEqual(seen, ["pass", "score"]);
});

test("missing/NaN/negative durationMs falls back to the beat floor, scoring beat is shown", () => {
  for (const durationMs of [undefined, NaN, -5, 0, "1000", Infinity]) {
    const { sched, seen, ended } = harness();
    sched.load({ beats: [{ kind: "score", durationMs }, beat("hold", 400)] });
    assert.deepEqual(seen, ["score"], `durationMs=${String(durationMs)}`);
    sched.tick(50);
    assert.deepEqual(seen, ["score"], `score beat flashed past for durationMs=${String(durationMs)}`);
    sched.tick(200);
    assert.deepEqual(seen, ["score", "hold"]);
    sched.tick(600);
    assert.equal(ended.length, 1);
  }
});

test("null / non-object beat entries are skipped, surrounding beats still play", () => {
  const { sched, seen, ended } = harness();
  sched.load({ beats: [null, beat("score", 1000), "junk", 42, beat("hold", 400)] });
  assert.deepEqual(seen, ["score"]);
  sched.tick(1000);
  assert.deepEqual(seen, ["score", "hold"]);
  sched.tick(1400);
  assert.equal(ended.length, 1);
  assert.equal(sched.isIdle(), true);
});

test("a play of only malformed beats ends cleanly instead of throwing", () => {
  const { sched, seen, ended } = harness();
  sched.load({ beats: [null, undefined] });
  assert.deepEqual(seen, []);
  assert.equal(ended.length, 1);
  assert.equal(sched.isIdle(), true);
});

test("non-finite / non-positive minBeatMs falls back to the 120ms floor", () => {
  for (const minBeatMs of [NaN, Infinity, -1, 0, "120"]) {
    const { sched, seen, skipped } = harness({ minBeatMs });
    sched.load({ beats: [beat("pass", 100), beat("score", 1000)] });
    assert.deepEqual(skipped, ["pass"], `minBeatMs=${String(minBeatMs)}: 100ms pass beat is below the floor`);
    assert.deepEqual(seen, ["score"]);
  }
});

test("arenaCues: now() returning NaN neither roars nor breaks the rate limit", () => {
  let t = NaN;
  let swishes = 0;
  let roars = 0;
  let whistles = 0;
  const cues = createArenaCues({
    sfx: { swish: () => swishes++, roar: () => roars++, whistle: () => whistles++ },
    now: () => t,
  });
  cues.shotLanded({ made: true, pts: 2 });
  cues.foul();
  assert.equal(swishes, 1, "the swish is not clock-gated");
  assert.equal(roars, 0);
  assert.equal(whistles, 0);
  t = 10000;
  cues.shotLanded({ made: true, pts: 2 });
  cues.foul();
  assert.equal(roars, 1, "first finite clock reading roars");
  assert.equal(whistles, 1);
  t = 10100;
  cues.shotLanded({ made: true, pts: 2 });
  cues.foul();
  assert.equal(roars, 1, "rate limit still applies after a NaN reading");
  assert.equal(whistles, 1);
});

test("anchor: valid scheduler timing and arena roar gap are unchanged", () => {
  const { sched, seen, skipped, ended } = harness();
  sched.load({ beats: [beat("pass", 500), beat("score", 1000)] });
  sched.tick(500);
  sched.tick(1500);
  assert.deepEqual(seen, ["pass", "score"]);
  assert.deepEqual(skipped, []);
  assert.equal(ended.length, 1);

  let t = 0;
  let roars = 0;
  const cues = createArenaCues({ sfx: { swish() {}, roar: () => roars++ }, now: () => t });
  cues.shotLanded({ made: true, pts: 3 });
  t = 1000;
  cues.shotLanded({ made: true, pts: 3 });
  t = 1400;
  cues.shotLanded({ made: true, pts: 3 });
  assert.equal(roars, 2);
});
