/**
 * B345: trivial safe subset of the B344 recorded findings ③-⑤
 * (careerAchievements.js / careerHistory.js / careerTimeline.js).
 * Pure corrupt-input guards: valid inputs stay byte-identical (anchor),
 * corrupt inputs fall back to the existing default/empty/refusal shapes
 * and never fabricate a title, a promise kept/broken verdict, a game
 * number, or a season end.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  architectUnlocked, careerCompletions, completionFromRoot, recordCareerCompletion,
} from "../js/career/careerAchievements.js";
import {
  careerSummary, choiceTrail, describeHistoryEntry, historyFor, promiseRecord,
} from "../js/career/careerHistory.js";
import {
  advanceTimeline, describeTimelineStop, describeTimelineTarget,
  nextTimelineTarget, nextWeekBoundary,
} from "../js/career/careerTimeline.js";
import { createInbox, defaultInboxState } from "../js/career/careerInbox.js";

const settled = (overrides = {}) => ({
  type: "promise-settled", promiseId: "p1", fulfilled: true,
  avgCorePts: 18, gamesObserved: 5, year: 2026, gameIndex: 4, ...overrides,
});
const choice = (overrides = {}) => ({
  type: "story-choice", eventId: "core-demands-touches", choiceId: "promise-touches",
  year: 2026, gameIndex: 0, effects: { trust: 2 }, ...overrides,
});

test("anchor: valid inputs unchanged across the three modules", async () => {
  const account = { careerCompletions: [{ careerId: "c1", role: "COACH" }] };
  recordCareerCompletion(account, { careerId: "g1", role: "GM" });
  assert.equal(account.careerCompletions.length, 2);
  assert.equal(architectUnlocked(account), true);
  assert.equal(architectUnlocked({ careerCompletions: [] }, { devOverride: true }), true);
  assert.equal(careerCompletions(account).length, 2);

  const inbox = { history: [choice(), settled()], promises: [{ status: "open" }] };
  assert.equal(historyFor(inbox, { kind: "story-choice" }).length, 1);
  assert.deepEqual(choiceTrail(inbox), [{
    eventId: "core-demands-touches", choiceId: "promise-touches",
    gameIndex: 0, year: 2026, trustDelta: 2,
  }]);
  assert.deepEqual(promiseRecord(inbox), { kept: 1, broken: 0, open: 1 });
  assert.match(describeHistoryEntry(settled(), "zh"), /2026 赛季 第 5 场：承诺兑现（核心场均 18 分，观察 5 场）/);
  assert.match(describeHistoryEntry(settled({ fulfilled: false }), "en"), /promise broken/);
  assert.deepEqual(
    careerSummary(inbox, { divergence: 3, trust: 40, relationships: { core: 5 } },
      { wins: 10, losses: 4, games: 14 }),
    {
      games: 14, wins: 10, losses: 4, choices: 1, promisesKept: 1,
      promisesBroken: 0, promisesOpen: 1, divergence: 3, trust: 40,
      relationships: { core: 5 },
    },
  );

  assert.equal(nextWeekBoundary(0), 4);
  assert.deepEqual(nextTimelineTarget({ gameIndex: 0, gamesTotal: 82 }),
    { type: "week", gameIndex: 4, detail: { week: 2 } });
  assert.deepEqual(nextTimelineTarget({ gameIndex: 82, gamesTotal: 82 }),
    { type: "season-end", gameIndex: 82, detail: null });
  assert.equal(describeTimelineTarget({ type: "week", detail: { week: 2 } }, "zh"), "模拟到第 2 周");
  assert.equal(describeTimelineTarget({ type: "season-end", detail: null }, "en"), "Sim to season end");
  assert.equal(describeTimelineStop({ type: "game", detail: { game: 4 } }, "zh"), "打完了第 5 场。");
  assert.equal(describeTimelineStop({ type: "week", detail: { week: 2 } }, "en"),
    "Week 2 is here — check the inbox and training.");

  const out = await advanceTimeline(createInbox({ teamId: "CHI" }), defaultInboxState(), {
    playOne: async ({ gameIndex }) => ({ report: { game: gameIndex, won: true, corePts: 20 } }),
    speed: "next-game", gameIndex: 0, gamesTotal: 82,
  });
  assert.equal(out.stoppedAt.type, "game");
  assert.equal(out.gameIndex, 1);
});

test("③ empty careerId refused; primitive account never throws", () => {
  const account = { careerCompletions: [] };
  recordCareerCompletion(account, { careerId: "", role: "COACH" });
  assert.deepEqual(account.careerCompletions, [], "empty careerId records nothing");
  for (const junk of ["account", 42, true]) {
    assert.equal(recordCareerCompletion(junk, { careerId: "c1", role: "COACH" }), junk);
  }
});

test("③ devOverride only opens on boolean true; null opts tolerated", () => {
  const locked = { careerCompletions: [] };
  for (const devOverride of ["false", "true", 1, {}, []]) {
    assert.equal(architectUnlocked(locked, { devOverride }), false, String(devOverride));
  }
  assert.equal(architectUnlocked(locked, null), false);
  assert.equal(architectUnlocked(locked, "junk"), false);
});

test("③ completionFromRoot reason is string-or-null", () => {
  const root = {
    identity: { currentRole: "COACH" },
    leagueCareer: { careerId: "career-1", season: { year: 2001 } },
    story: { employment: { status: "retired", reason: { code: 7 } }, ending: { id: "retired" } },
    coach: { stints: [{ teamId: "LAL", startYear: 1998, seasons: 2, wins: 90, losses: 74, championships: 0 }] },
  };
  assert.equal(completionFromRoot(root).reason, null);
  root.story.employment.reason = 42;
  assert.equal(completionFromRoot(root).reason, null);
  root.story.employment.reason = "voluntary";
  assert.equal(completionFromRoot(root).reason, "voluntary");
});

test("③ careerCompletions returns a copy, not the save's live array", () => {
  const account = { careerCompletions: [{ careerId: "c1", role: "COACH" }] };
  const list = careerCompletions(account);
  list.push({ careerId: "g1", role: "GM" });
  assert.equal(account.careerCompletions.length, 1, "mutating the result cannot pollute the save");
  assert.equal(architectUnlocked(account), false);
});

test("④ null/non-object history entries never throw or count", () => {
  const inbox = {
    history: [null, undefined, "story-choice", 42, choice(), settled()],
    promises: [null, "open", { status: "open" }],
  };
  assert.equal(historyFor(inbox, { kind: "story-choice" }).length, 1);
  assert.equal(choiceTrail(inbox).length, 1);
  assert.deepEqual(promiseRecord(inbox), { kept: 1, broken: 0, open: 1 });
  assert.equal(promiseRecord(null).open, 0);
  assert.deepEqual(promiseRecord({ history: [], promises: "open" }),
    { kept: 0, broken: 0, open: 0 });
  assert.equal(careerSummary(null, null).choices, 0);
});

test("④ corrupt fulfilled fabricates neither kept nor broken", () => {
  for (const fulfilled of ["false", "true", 1, 0, null, undefined]) {
    const inbox = { history: [settled({ fulfilled })], promises: [] };
    assert.deepEqual(promiseRecord(inbox), { kept: 0, broken: 0, open: 0 }, String(fulfilled));
    const line = describeHistoryEntry(settled({ fulfilled }), "zh");
    assert.doesNotMatch(line, /承诺兑现|承诺违约/, String(fulfilled));
    assert.match(line, /承诺已结算/, String(fulfilled));
  }
});

test("④ describeHistoryEntry corrupt numbers never print through", () => {
  assert.equal(describeHistoryEntry(null), "");
  assert.equal(describeHistoryEntry("entry"), "");
  assert.equal(describeHistoryEntry(42), "");
  const neg = describeHistoryEntry(settled({ gameIndex: -5 }), "zh");
  assert.doesNotMatch(neg, /第 -4 场/);
  const junk = describeHistoryEntry(
    settled({ year: "x", avgCorePts: Infinity, gamesObserved: "5" }), "zh");
  assert.doesNotMatch(junk, /Infinity|x 赛季|观察 5 场/);
  assert.match(junk, /核心场均 0 分，观察 0 场/);
  const trust = describeHistoryEntry(choice({ effects: { trust: "2" } }), "zh");
  assert.doesNotMatch(trust, /信任/);
  const trustInf = describeHistoryEntry(choice({ effects: { trust: Infinity } }), "zh");
  assert.doesNotMatch(trustInf, /Infinity/);
  assert.equal(describeHistoryEntry({ type: { evil: 1 }, year: 2026 }), "");
});

test("④ careerSummary/choiceTrail numeric passthrough guarded", () => {
  const inbox = { history: [choice({ gameIndex: -1, year: "x", effects: { trust: Infinity } })], promises: [] };
  assert.deepEqual(choiceTrail(inbox), [{
    eventId: "core-demands-touches", choiceId: "promise-touches",
    gameIndex: null, year: null, trustDelta: 0,
  }]);
  const sum = careerSummary(inbox,
    { divergence: Infinity, trust: "40", relationships: ["a"] },
    { wins: "10", losses: -1, games: Infinity });
  assert.deepEqual(
    { games: sum.games, wins: sum.wins, losses: sum.losses, divergence: sum.divergence, trust: sum.trust, relationships: sum.relationships },
    { games: 0, wins: 0, losses: 0, divergence: 0, trust: 25, relationships: {} },
  );
  assert.equal(careerSummary(inbox, { trust: NaN }, null).trust, 25);
});

test("⑤ nextWeekBoundary/nextTimelineTarget corrupt inputs fall back", () => {
  for (const gamesPerWeek of [0, NaN, "4", -4, 2.5, Infinity]) {
    assert.equal(nextWeekBoundary(0, gamesPerWeek), 4, String(gamesPerWeek));
  }
  assert.deepEqual(nextTimelineTarget(null),
    { type: "week", gameIndex: 4, detail: { week: 2 } });
  assert.deepEqual(nextTimelineTarget({ gameIndex: NaN, gamesTotal: 82 }),
    { type: "week", gameIndex: 4, detail: { week: 2 } });
  assert.deepEqual(nextTimelineTarget({ gameIndex: 80, gamesTotal: "82" }),
    { type: "season-end", gameIndex: 82, detail: null });
  assert.deepEqual(nextTimelineTarget({ gameIndex: "80", gamesTotal: Infinity }),
    { type: "week", gameIndex: 4, detail: { week: 2 } });
});

test("⑤ describe target/stop corrupt detail never fabricates a label", () => {
  assert.equal(describeTimelineTarget({ type: "week" }, "zh"), null);
  assert.equal(describeTimelineTarget({ type: "week", detail: { week: "2" } }, "zh"), null);
  assert.equal(describeTimelineTarget({ type: "mystery" }, "zh"), null);
  assert.equal(describeTimelineTarget("week", "zh"), null);
  assert.equal(describeTimelineStop({ type: "game", detail: { game: "5" } }, "zh"), null);
  assert.equal(describeTimelineStop({ type: "game", detail: { game: NaN } }, "zh"), null);
  assert.equal(describeTimelineStop({ type: "game", detail: { game: -1 } }, "zh"), null);
  assert.equal(describeTimelineStop({ type: "week", detail: { week: "2" } }, "zh"), null);
  assert.equal(describeTimelineStop("game", "zh"), null);
  assert.equal(
    describeTimelineStop({ type: "event", detail: { title: { x: 1 } } }, "zh"),
    "有新的职业事件需要你决定：。",
  );
});

test("⑤ advanceTimeline corrupt pending/index/total never fabricates a stop", async () => {
  const play = async ({ gameIndex }) => ({ report: { game: gameIndex, won: true, corePts: 20 } });
  // pending missing / non-array / corrupt entries: no fabricated event stop.
  for (const pending of [undefined, "event", [null, "junk", 42]]) {
    const inbox = { ...createInbox({ teamId: "CHI" }), pending };
    const out = await advanceTimeline(inbox, defaultInboxState(), {
      playOne: play, speed: "next-event", gameIndex: 0, gamesTotal: 2,
    });
    assert.notEqual(out.stoppedAt.type, "event", String(pending));
    assert.equal(out.reports.length, 2, String(pending));
  }
  // Corrupt gameIndex/gamesTotal normalize; Infinity total cannot loop forever.
  const out = await advanceTimeline(createInbox({ teamId: "CHI" }), defaultInboxState(), {
    playOne: play, speed: "next-game", gameIndex: NaN, gamesTotal: Infinity,
  });
  assert.equal(out.stoppedAt.type, "game");
  assert.equal(out.gameIndex, 1);
  // Null inbox is a refusal, not a fabricated season end.
  await assert.rejects(
    advanceTimeline(null, defaultInboxState(), { playOne: play, speed: "next-game" }),
    TypeError,
  );
});

test("⑤ advanceTimeline early exhaustion is not a fabricated season end", async () => {
  const out = await advanceTimeline(createInbox({ teamId: "CHI" }), defaultInboxState(), {
    playOne: async () => null, speed: "next-event", gameIndex: 10, gamesTotal: 82,
  });
  assert.equal(out.reports.length, 0);
  assert.equal(out.stoppedAt.type, "exhausted");
  assert.equal(out.stoppedAt.gameIndex, 10);
  assert.equal(describeTimelineStop(out.stoppedAt, "zh"), null);
  // Genuinely reaching the total still reports season end.
  const done = await advanceTimeline(createInbox({ teamId: "CHI" }), defaultInboxState(), {
    playOne: async ({ gameIndex }) => ({ report: { game: gameIndex, won: true, corePts: 20 } }),
    speed: "next-event", gameIndex: 81, gamesTotal: 82,
  });
  assert.equal(done.stoppedAt.type, "season-end");
  assert.equal(done.gameIndex, 82);
});
