import test from "node:test";
import assert from "node:assert/strict";
import {
  clearCorruptStoryPending, queueNextStoryEvent, queueStoryEvent, resolveStoryEvent,
} from "../js/story/eventEngine.js";

// B287: save validation (js/data/saveRoot.js validateTimeTravelStory) checks
// frontOfficeTrust/mediaPressure/timelineDivergence are finite numbers, but
// story.relationships is only checked to be an object -- its values are
// unvalidated. A corrupted/hand-edited save with relationships.owner = "5"
// therefore loads, and applyEffects' (value || 0) + delta concatenated
// strings ("5" + 2 = "52", then "522", ...), persisting forever because the
// corrupted value still passes validation on every later save.

function rootFixture(storyOverrides = {}) {
  return {
    activeMode: "timeTravel",
    leagueCareer: {
      season: { year: 1991 },
      management: { seasonHistory: [] },
    },
    story: {
      startYear: 1991,
      currentChapter: "prologue",
      frontOfficeTrust: 50,
      mediaPressure: 20,
      timelineDivergence: 0,
      relationships: { owner: 0, gm: 0, coach: 0, players: 0, media: 0 },
      flags: {},
      eventLog: [],
      pendingDecision: null,
      ending: null,
      ...storyOverrides,
    },
  };
}

test("corrupted string relationship value does not concatenate on resolve", () => {
  const root = rootFixture({
    relationships: { owner: "5", gm: 0, coach: 0, players: 0, media: 0 },
  });
  const queued = queueStoryEvent(root, "first-year-owner-test", { year: 1991 });
  // protect-the-plan: relationship { owner: 2 }
  const resolved = resolveStoryEvent(queued, "protect-the-plan");
  assert.equal(resolved.story.relationships.owner, 2);
  assert.equal(typeof resolved.story.relationships.owner, "number");
});

test("non-finite relationship and counter values resolve to numbers, not NaN or strings", () => {
  const root = rootFixture({
    frontOfficeTrust: "50",
    mediaPressure: Number.NaN,
    timelineDivergence: {},
    relationships: { owner: {}, gm: Number.NaN, coach: 0, players: 0, media: 0 },
  });
  const queued = queueStoryEvent(root, "first-year-owner-test", { year: 1991 });
  const resolved = resolveStoryEvent(queued, "protect-the-plan");
  // protect-the-plan effects: trust +4, mediaPressure +2, divergence +2, owner +2
  assert.equal(resolved.story.frontOfficeTrust, 4);
  assert.equal(resolved.story.mediaPressure, 2);
  assert.equal(resolved.story.timelineDivergence, 2);
  assert.equal(resolved.story.relationships.owner, 2);
  // Untouched corrupted entries are preserved as-is (no silent rewrite).
  assert.ok(Number.isNaN(resolved.story.relationships.gm));
});

test("valid counters and relationships resolve exactly as before", () => {
  const root = rootFixture({
    relationships: { owner: 3, gm: -1, coach: 0, players: 0, media: 0 },
  });
  const queued = queueStoryEvent(root, "first-year-owner-test", { year: 1991 });
  const resolved = resolveStoryEvent(queued, "protect-the-plan");
  assert.equal(resolved.story.frontOfficeTrust, 54);
  assert.equal(resolved.story.mediaPressure, 22);
  assert.equal(resolved.story.timelineDivergence, 2);
  assert.deepEqual(resolved.story.relationships, { owner: 5, gm: -1, coach: 0, players: 0, media: 0 });
});

// B288: a pendingDecision whose eventId is not in the event pool (event
// removed in a later build, or a hand-edited save -- save validation only
// requires a non-empty string) soft-locked the career permanently:
// renderEvent's getStoryEvent threw with no catch, the continue button hid
// because a decision was pending, queueNextStoryEvent returned early on any
// pending, and resolve threw without clearing. The corrupt pending must be
// cleared (B281 precedent: only the unrenderable pending goes); every valid
// pending path is unchanged.

const corruptPending = { type: "story-event", eventId: "deleted-event", year: 1991 };

test("clearCorruptStoryPending clears an unknown-event pending, preserving the rest", () => {
  const root = rootFixture({ pendingDecision: corruptPending });
  const cleared = clearCorruptStoryPending(root);
  assert.equal(cleared.story.pendingDecision, null);
  assert.equal(cleared.story.frontOfficeTrust, 50);
  assert.deepEqual(cleared.story.eventLog, []);
  // Original root is not mutated.
  assert.deepEqual(root.story.pendingDecision, corruptPending);
});

test("clearCorruptStoryPending returns the same root for valid/other pendings", () => {
  const valid = queueStoryEvent(rootFixture(), "first-year-owner-test", { year: 1991 });
  assert.equal(clearCorruptStoryPending(valid), valid);
  const renewal = rootFixture({ pendingDecision: { type: "contract-renewal", year: 1996 } });
  assert.equal(clearCorruptStoryPending(renewal), renewal);
  const intro = rootFixture({ pendingDecision: "future-knowledge-intro" });
  assert.equal(clearCorruptStoryPending(intro), intro);
  const none = rootFixture();
  assert.equal(clearCorruptStoryPending(none), none);
});

test("queueNextStoryEvent unlocks a corrupt pending and queues the next real event", () => {
  const root = rootFixture({ pendingDecision: corruptPending });
  const next = queueNextStoryEvent(root, { year: 1991 });
  assert.equal(next.story.pendingDecision?.type, "story-event");
  assert.equal(next.story.pendingDecision?.eventId, "first-year-owner-test");
});

test("queueNextStoryEvent still returns the cleared root when nothing queues", () => {
  // startYear in the future: tenureYear is negative, no event qualifies.
  const root = rootFixture({ startYear: 2100, pendingDecision: corruptPending });
  const next = queueNextStoryEvent(root, { year: 1991 });
  assert.notEqual(next, root);
  assert.equal(next.story.pendingDecision, null);
});

test("resolveStoryEvent clears a corrupt pending instead of throwing forever", () => {
  const root = rootFixture({ pendingDecision: corruptPending });
  const resolved = resolveStoryEvent(root, "anything");
  assert.equal(resolved.story.pendingDecision, null);
  assert.equal(resolved.story.frontOfficeTrust, 50);
  assert.deepEqual(resolved.story.eventLog, []);
});

test("valid pending still blocks queueNextStoryEvent unchanged", () => {
  const valid = queueStoryEvent(rootFixture(), "first-year-owner-test", { year: 1991 });
  assert.equal(queueNextStoryEvent(valid, { year: 1991 }), valid);
});
