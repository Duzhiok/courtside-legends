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

// B289: B287 finding 2 -- save validation does not cover entry level, so a
// null/malformed entry inside eventLog / seasonHistory / transactions /
// coach.stints crashed derived reporting and queueing outright. Corrupt
// entries must be skipped at read sites (the stored ledger is not rewritten);
// well-formed saves are byte-identical. Finding 3 (careerDecisions
// relationships string-concat, same pattern B287 fixed in applyEffects) is
// covered by the last test.

import { buildCareerReport, deriveEnding } from "../js/story/eventEngine.js";
import { buildEndingShareCard } from "../js/story/endingShareCard.js";
import { applyInboxEffects } from "../js/career/careerDecisions.js";

const validSeason = {
  year: 1991, teamId: "BOS", teamName: "凯尔特人",
  record: { w: 50, l: 32 }, finish: "champion", championId: "BOS", transactions: [],
};

test("null/malformed eventLog entries do not crash report or queueing", () => {
  const root = rootFixture({
    eventLog: [null, "junk", 42, { type: "story-choice", eventId: "other", choiceId: "x", year: 1990 }],
  });
  assert.equal(buildCareerReport(root).choices, 1);
  const next = queueNextStoryEvent(root, { year: 1991 });
  assert.equal(next.story.pendingDecision?.eventId, "first-year-owner-test");
  const queued = queueStoryEvent(root, "first-year-owner-test", { year: 1991 });
  assert.equal(queued.story.pendingDecision?.eventId, "first-year-owner-test");
  // Stored ledger is not rewritten by the read paths.
  assert.equal(root.story.eventLog.length, 4);
});

test("null/malformed seasonHistory entries do not crash report or deriveEnding", () => {
  const root = rootFixture();
  root.leagueCareer.management.seasonHistory = [null, validSeason, "junk"];
  const report = buildCareerReport(root);
  assert.equal(report.seasonCount, 1);
  assert.equal(report.championships, 1);
  assert.equal(report.bestSeason.year, 1991);
  assert.equal(deriveEnding(root).id, "history-maker");
  assert.equal(root.leagueCareer.management.seasonHistory.length, 3);
});

test("share card skips null season/transaction entries, keeps real trades", () => {
  const root = rootFixture({ ending: { id: "history-maker", label: "历史改写者", tone: "success" } });
  root.leagueCareer.management.seasonHistory = [
    null,
    { ...validSeason, transactions: [null, "junk", { type: "trade", year: 1991, description: "换回核心" }] },
  ];
  const card = buildEndingShareCard(root);
  assert.equal(card.seasonCount, 1);
  assert.equal(card.signatureTrades.length, 1);
  assert.match(card.signatureTrades[0].description, /换回核心/);
});

test("retired legacy card skips null stint entries", () => {
  const root = rootFixture({
    ending: { id: "history-maker", label: "历史改写者", tone: "success" },
    employment: { status: "retired", age: 65 },
  });
  root.coach = {
    age: 65,
    reputation: 0,
    stints: [null, "junk", {
      teamId: "BOS", startYear: 1994, endYear: 1998, seasons: 5, wins: 250, losses: 160, championships: 1,
    }],
  };
  const card = buildEndingShareCard(root);
  assert.equal(card.stints.length, 1);
  assert.equal(card.seasonCount, 5);
  assert.equal(card.record.w, 250);
});

test("careerDecisions corrupted string relationship does not concatenate (B287 finding 3)", () => {
  const next = applyInboxEffects(
    { trust: 50, mediaPressure: 0, divergence: 0, relationships: { owner: "5", gm: 3 }, flags: {} },
    { relationship: { owner: 2, gm: 1 } },
  );
  assert.equal(next.relationships.owner, 2);
  assert.equal(typeof next.relationships.owner, "number");
  assert.equal(next.relationships.gm, 4);
});

// B292: B287 findings 4/6/7 (+5, same file/pattern) -- numeric fields the
// save validator does not cover: employment.contractYears /
// tenureStartSeasonCount (string maxSeasons, NaN seasonsIntoContract),
// trust/pressure read raw (string makes every threshold comparison false),
// story.startYear non-integer (tenureYear NaN, events silently never fire),
// share-card wins/losses string-concat and rankedSeasons NaN sort, and
// contractResult printing "undefined" for missing offer/age fields.
// Sanitize at read/computation only; stored ledgers are not rewritten.

test("corrupted employment years do not poison the career report (B287 finding 4)", () => {
  const root = rootFixture({
    employment: { status: "active", contractYears: "5", tenureStartSeasonCount: "x" },
  });
  root.leagueCareer.management.seasonHistory = [validSeason];
  const report = buildCareerReport(root);
  assert.equal(report.maxSeasons, 5);
  assert.equal(typeof report.maxSeasons, "number");
  assert.equal(report.seasonsIntoContract, 1);
});

test("string trust/pressure do not make every ending threshold false (B287 finding 4)", () => {
  const root = rootFixture({ frontOfficeTrust: "high", mediaPressure: "low", timelineDivergence: "x" });
  const report = buildCareerReport(root);
  assert.equal(report.frontOfficeTrust, 0);
  assert.equal(report.mediaPressure, 0);
  assert.equal(report.timelineDivergence, 0);
  // trust sanitizes to 0, which is <= 20: departed-under-pressure, not the
  // all-thresholds-false unfinished ending a raw string produced.
  assert.equal(deriveEnding(root).id, "dismissed");
});

test("out-of-range trust clamps to 0..100 in the career report (B293)", () => {
  assert.equal(buildCareerReport(rootFixture({ frontOfficeTrust: 150 })).frontOfficeTrust, 100);
  assert.equal(buildCareerReport(rootFixture({ frontOfficeTrust: -5 })).frontOfficeTrust, 0);
});

test("non-integer startYear does not silently stop story events (B287 finding 6)", () => {
  const root = rootFixture({ startYear: "1991x" });
  const next = queueNextStoryEvent(root, { year: 1991 });
  assert.equal(next.story.pendingDecision?.eventId, "first-year-owner-test");
  // Stored startYear is not rewritten by the read path.
  assert.equal(root.story.startYear, "1991x");
});

test("string/NaN season records do not concat or destabilize the share card (B287 finding 7)", () => {
  const root = rootFixture({ ending: { id: "history-maker", label: "历史改写者", tone: "success" } });
  root.leagueCareer.management.seasonHistory = [
    { ...validSeason, year: 1991, record: { w: "50", l: 32 } },
    { ...validSeason, year: 1992, record: { w: Number.NaN, l: 40 }, championId: "LAL" },
    { ...validSeason, year: 1993, record: { w: 60, l: 22 }, championId: "LAL" },
  ];
  const report = buildCareerReport(root);
  assert.equal(report.bestSeason.year, 1993);
  const card = buildEndingShareCard(root);
  assert.equal(card.record.w, 60);
  assert.equal(card.record.l, 94);
  assert.equal(typeof card.record.w, "number");
});

test("contractResult missing offer/age fields do not print undefined (B287 finding 5)", () => {
  const renewed = rootFixture({
    ending: { id: "history-maker", label: "历史改写者", tone: "success" },
    employment: { status: "renewed", offer: {} },
  });
  renewed.leagueCareer.management.seasonHistory = [validSeason];
  const card = buildEndingShareCard(renewed);
  assert.doesNotMatch(card.contract.text, /undefined/);
  assert.doesNotMatch(card.contract.textEn, /undefined/);
  const retired = rootFixture({
    ending: { id: "history-maker", label: "历史改写者", tone: "success" },
    employment: { status: "retired" },
  });
  retired.leagueCareer.management.seasonHistory = [validSeason];
  const retiredCard = buildEndingShareCard(retired);
  assert.doesNotMatch(retiredCard.contract.text, /undefined/);
  assert.doesNotMatch(retiredCard.contract.textEn, /undefined/);
});

test("valid employment/record/offer values report exactly as before (B292 anchor)", () => {
  const root = rootFixture({
    employment: {
      status: "renewed", contractYears: 4, tenureStartSeasonCount: 1,
      offer: { id: "rebuild-extension", years: 4, salary: 7, authority: 88 },
    },
    ending: { id: "history-maker", label: "历史改写者", tone: "success" },
  });
  root.leagueCareer.management.seasonHistory = [
    validSeason,
    { ...validSeason, year: 1992, record: { w: 40, l: 42 }, championId: "LAL" },
  ];
  const report = buildCareerReport(root);
  assert.equal(report.maxSeasons, 4);
  assert.equal(report.seasonsIntoContract, 1);
  assert.equal(report.frontOfficeTrust, 50);
  assert.equal(report.bestSeason.year, 1991);
  const card = buildEndingShareCard(root);
  assert.equal(card.record.w, 90);
  assert.equal(card.record.l, 74);
  assert.match(card.contract.text, /4 年 · 薪资 7 · 权限 88/);
  const next = queueNextStoryEvent(rootFixture(), { year: 1991 });
  assert.equal(next.story.pendingDecision?.eventId, "first-year-owner-test");
});
