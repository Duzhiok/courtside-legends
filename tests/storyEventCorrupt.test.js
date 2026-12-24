import test from "node:test";
import assert from "node:assert/strict";
import { queueStoryEvent, resolveStoryEvent } from "../js/story/eventEngine.js";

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
