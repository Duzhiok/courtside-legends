// B305: trivial subset of B304's recorded findings 5/6/7 — malformed
// presentation input must degrade, not throw or fabricate. mergePresentationEvents
// threw not-iterable on a non-array object and accepted NaN quarter/clock
// (sort comparator returned NaN, unstable order); choreograph threw on
// non-array events, spread a string score into a char-index object, and a
// NaN score made the winner comparison all-false so away "won" and
// celebrated; openingHolder(null) threw (default param only guards
// undefined). Valid input paths are unchanged. Still recorded from B304:
// score passthrough design (5), jitter re-seeding / spotOf side (6),
// id 0/empty-string holder (7), and 8/9/10.
import test from "node:test";
import assert from "node:assert/strict";
import { mergePresentationEvents } from "../js/match/presentation/normalizer.js";
import { choreograph } from "../js/match/presentation/choreographer.js";
import { openingHolder } from "../js/match/presentation/ballOwner.js";
import { buildCannedFeed } from "../js/match/presentation/cannedFeed.js";

const raw = (quarter, clock, extra = {}) => ({
  type: "score", text: "x", quarter, clock, score: { home: 2, away: 0 }, possession: "home", ...extra,
});

test("mergePresentationEvents treats non-array inputs as empty instead of throwing", () => {
  assert.deepEqual(mergePresentationEvents({}, {}), []);
  assert.deepEqual(mergePresentationEvents("nope", 42), []);
  assert.deepEqual(mergePresentationEvents(null, null), []);
  const out = mergePresentationEvents([raw(1, 700)], { bogus: true });
  assert.equal(out.length, 1, "valid side still merges when the other side is malformed");
});

test("NaN quarter/clock events are dropped so merge order stays deterministic", () => {
  const out = mergePresentationEvents([
    raw(1, 700, { text: "later-clock" }),
    raw(NaN, 690, { text: "nan-quarter" }),
    raw(1, NaN, { text: "nan-clock" }),
    raw(1, 710, { text: "earlier-clock" }),
  ]);
  assert.deepEqual(out.map((e) => e.text), ["earlier-clock", "later-clock"]);
  assert.deepEqual(out.map((e) => e.seq), [0, 1]);
});

test("choreograph treats non-array events as empty instead of throwing", () => {
  for (const bad of [{}, "nope", 42, null]) {
    const result = choreograph(bad, { seed: 7 });
    assert.deepEqual(result.plays, []);
    assert.equal(result.totalDurationMs, 0);
  }
});

function matchEndEvent(score) {
  const feed = buildCannedFeed({});
  const events = mergePresentationEvents(feed.rawEvents, feed.domainEvents);
  const end = events.find((e) => e.kind === "match_end");
  return { ...end, score };
}

test("a non-plain-object score is not spread into the beat", () => {
  for (const bad of ["4-0", [4, 0], 4, true]) {
    const beat = choreograph([matchEndEvent(bad)], { seed: 7 }).plays[0].beats[0];
    assert.deepEqual(beat.score, { home: 0, away: 0 }, `score ${JSON.stringify(bad)} falls back to the existing default`);
  }
});

test("a NaN score fabricates no winner at match end; a real winner still celebrates", () => {
  const nanBeat = choreograph([matchEndEvent({ home: NaN, away: 0 })], { seed: 7 }).plays[0].beats[0];
  assert.ok(nanBeat.players.length > 0);
  assert.ok(
    nanBeat.players.every((p) => p.keyframes.every((k) => k.anim !== "celebrate")),
    "NaN comparison must not default to an away win",
  );
  const realBeat = choreograph([matchEndEvent({ home: 4, away: 0 })], { seed: 7 }).plays[0].beats[0];
  assert.ok(realBeat.players.some((p) => p.side === "home" && p.keyframes[0].anim === "celebrate"));
  assert.ok(realBeat.players.every((p) => p.side !== "away" || p.keyframes[0].anim !== "celebrate"));
});

test("openingHolder is null-safe", () => {
  assert.equal(openingHolder(null), null);
  assert.equal(openingHolder(null, 0), null);
  assert.equal(openingHolder("nope", 0), null);
  assert.equal(openingHolder(undefined), null);
});

test("anchor: valid merge + choreograph output is unchanged", () => {
  const feed = buildCannedFeed({});
  const events = mergePresentationEvents(feed.rawEvents, feed.domainEvents);
  assert.equal(events.length, 11);
  const result = choreograph(events, { seed: 20261116 });
  assert.equal(result.plays.length, 3);
  const endBeat = result.plays.at(-1).beats.at(-1);
  assert.equal(endBeat.kind, "match_end");
  assert.deepEqual(endBeat.score, { home: 4, away: 0 });
});
