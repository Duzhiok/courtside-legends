import assert from "node:assert/strict";
import test from "node:test";

import {
  advanceCareerOffseason,
  annualSummary,
  applyRecommendation,
  clearManualOverride,
  createLeagueCareer,
  makeCareerDraftPick,
  prepareCareerOffseason,
  recordCareerEvent,
  recoverCareerPhase,
  setManualOverride,
  suggestCareerDraftPick,
  transactionDescription,
  upgradeLeagueCareerManagement,
} from "../js/modes/leagueCareer.js";
import { capabilityForOverrideCategory } from "../js/career/careerGuards.js";

test("anchor: valid inputs are unchanged", () => {
  const career = setManualOverride(
    { manualOverrides: {}, recommendations: {} },
    "notes",
    "k",
    "v",
  );
  assert.equal(career.manualOverrides.notes.k, "v");
  assert.equal(
    transactionDescription({ type: "trade", give: [{ name: "Out" }], get: [{ name: "In" }] }, "en"),
    "Opponent: sent Out, got In",
  );
  const summary = annualSummary({
    year: 2026,
    userTeamId: "A",
    standings: { A: { w: 50, l: 32 } },
    playoffs: { championId: "A" },
    teams: { A: { name: "Aces" } },
  });
  assert.equal(summary.finish, "champion");
  assert.deepEqual(summary.record, { w: 50, l: 32 });
});

test("setManualOverride key __proto__ is stored as data, not a prototype swap", () => {
  const career = setManualOverride(
    { manualOverrides: {}, recommendations: {} },
    "notes",
    "__proto__",
    { polluted: 1 },
  );
  assert.equal(Object.hasOwn(career.manualOverrides.notes, "__proto__"), true);
  assert.equal(Object.getPrototypeOf(career.manualOverrides.notes), Object.prototype);
  assert.equal(JSON.parse(JSON.stringify(career.manualOverrides)).notes.__proto__.polluted, 1);
  assert.equal({}.polluted, undefined);
});

test("upgrade/record/recover tolerate corrupt non-array history and management", () => {
  const upgraded = upgradeLeagueCareerManagement({
    season: { phase: "regular", year: 2026 },
    history: "ab",
    manualOverrides: "xy",
    recommendations: 7,
    management: { draftHistory: "ab", seasonHistory: "cd", developmentPlans: "ef" },
  });
  assert.deepEqual(upgraded.history, []);
  assert.deepEqual(upgraded.manualOverrides, {});
  assert.deepEqual(upgraded.management.draftHistory, []);
  assert.deepEqual(upgraded.management.seasonHistory, []);
  assert.deepEqual(upgraded.management.developmentPlans, {});

  const recorded = recordCareerEvent({ history: "ab" }, { type: "x" }, 1);
  assert.deepEqual(recorded.history, [{ type: "x", at: 1 }]);

  const recovered = recoverCareerPhase({
    management: { draft: { year: 2026, status: "complete" } },
    season: { phase: "done", year: 2026 },
    history: "ab",
    phase: "regular",
  });
  assert.equal(recovered.phase, "draft");
});

test("transactionDescription tolerates null entry and non-array give/get", () => {
  assert.equal(transactionDescription(null), "未知职员");
  assert.equal(transactionDescription(null, "en"), "Unknown staff");
  assert.equal(
    transactionDescription({ type: "trade", give: "ab", get: null }, "en"),
    "Opponent: sent —, got —",
  );
});

test("annualSummary never fabricates a champion without a real team/record", () => {
  assert.throws(
    () =>
      annualSummary({
        year: 2026,
        userTeamId: null,
        standings: { null: { w: 1, l: 2 } },
        playoffs: {},
        teams: {},
      }),
    /valid user-team record/,
  );
  assert.throws(
    () =>
      annualSummary({
        year: 2026,
        userTeamId: "A",
        standings: { A: { w: -5, l: 2 } },
        playoffs: { championId: "A" },
        teams: {},
      }),
    /valid user-team record/,
  );
  assert.throws(() => annualSummary(null), /valid user-team record/);
});

test("prepareCareerOffseason tolerates null seasonHistory entries", () => {
  // A null entry must not crash the duplicate check; the run then reaches
  // the summary step, which rejects the missing record with its own error.
  assert.throws(
    () =>
      prepareCareerOffseason({
        season: { phase: "done", year: 2026 },
        management: { seasonHistory: [null, "junk"] },
      }),
    /valid user-team record/,
  );
});

test("draft picks without a corrupt order fall to the not-your-turn refusal", () => {
  assert.throws(
    () =>
      makeCareerDraftPick(
        { season: { userTeamId: "A" }, management: { draft: { status: "in_progress" } } },
        "p1",
      ),
    /not the user's turn/,
  );
  assert.throws(
    () =>
      suggestCareerDraftPick(
        {
          season: { userTeamId: "A" },
          role: "COACH",
          management: { draft: { status: "in_progress", order: "A", currentPick: 0, prospects: "x" } },
        },
        "p1",
      ),
    /not the user's turn/,
  );
});

test("createLeagueCareer ignores corrupt non-string ids", () => {
  const career = createLeagueCareer({
    kind: "franchise",
    season: { phase: "regular" },
    careerId: { evil: true },
    storyId: 42,
  });
  assert.equal(typeof career.careerId, "string");
  assert.equal(career.storyId, null);
});

// B333: trivially-safe subset of B332's recorded unrepaired findings.

test("B333 anchor: gated categories still gate, corrupt management still refuses legacy advance", () => {
  assert.equal(capabilityForOverrideCategory("rotation"), "setRotation");
  assert.throws(
    () => setManualOverride({ role: "GM", manualOverrides: {}, recommendations: {} }, "rotation", "k", 1),
    /排兵布阵/,
  );
  // advanceCareerOffseason with a corrupt (non-object) management shape
  // keeps the safe managed refusal; treating it as an unmanaged legacy
  // career would bypass the staged draft/offseason flow.
  const refused = advanceCareerOffseason({ season: { phase: "done" }, management: "junk" });
  assert.equal(refused.result.ok, false);
});

test("B333 ① prototype categories are ungated, not inherited capabilities", () => {
  for (const category of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
    assert.equal(capabilityForOverrideCategory(category), null, category);
  }
  // A GM (no coaching capabilities) may use these ungated categories;
  // before the fix the inherited value read as a required capability.
  let career = { role: "GM", manualOverrides: {}, recommendations: {} };
  career = setManualOverride(career, "__proto__", "k", "v");
  assert.equal(Object.hasOwn(career.manualOverrides, "__proto__"), true);
  assert.equal(career.manualOverrides["__proto__"].k, "v");
  assert.equal(Object.getPrototypeOf(career.manualOverrides), Object.prototype);
  career = clearManualOverride(career, "constructor", "k");
  career = applyRecommendation(career, "toString", { k: "v" });
  assert.equal(career.recommendations.toString.k, "v");
  assert.equal({}.polluted, undefined);
});

test("B333 ③ only finite-number years count in phase recovery and offseason prep", () => {
  // Both years corrupt strings: equal, but not finite numbers — no recovery.
  const stringYears = recoverCareerPhase({
    management: { draft: { year: "2026", status: "in_progress" } },
    season: { phase: "done", year: "2026" },
    history: [],
    phase: "regular",
  });
  assert.equal(stringYears.phase, "regular");
  // A string event year must not count as a completed offseason blocking
  // recovery of a real numeric draft.
  const stringEvent = recoverCareerPhase({
    management: { draft: { year: 2026, status: "complete" } },
    season: { phase: "done", year: 2026 },
    history: [{ type: "offseason-completed", year: "2027" }],
    phase: "regular",
  });
  assert.equal(stringEvent.phase, "draft");
  // Preparing an offseason with a corrupt year refuses up front instead
  // of writing a string/NaN year (and at=NaN) into summary and history.
  for (const year of ["2026", Number.NaN, null]) {
    assert.throws(
      () =>
        prepareCareerOffseason({
          season: { phase: "done", year },
          management: { seasonHistory: [] },
        }),
      /finite number/,
      String(year),
    );
  }
});

test("B333 ④ annualSummary sanitizes corrupt awards/finalsMvp/teamName/year", () => {
  const summary = annualSummary({
    year: "2026",
    userTeamId: "A",
    standings: { A: { w: 50, l: 32 } },
    playoffs: { championId: { evil: true } },
    teams: { A: { name: { evil: true } } },
    league: { labels: { A: 42 } },
    awards: {
      mvp: { playerId: {}, name: 42, teamId: [] },
      dpoy: "junk",
      roy: { playerId: "p1", name: "Real Rookie", teamId: 42 },
    },
    finalsMvp: { id: {}, name: "Finals Star", teamId: "A" },
    tradeLog: [
      { type: "sign", name: "X", year: "2026", day: 3 },
    ],
  });
  assert.equal(summary.year, null);
  assert.equal(summary.teamName, "A");
  assert.equal(summary.championId, null);
  assert.equal(summary.finish, "lottery");
  assert.equal(summary.awards.mvp, null);
  assert.equal(summary.awards.dpoy, null);
  assert.deepEqual(summary.awards.roy, { playerId: "p1", name: "Real Rookie", teamId: null });
  assert.deepEqual(summary.awards.finalsMvp, { playerId: null, name: "Finals Star", teamId: "A" });
  assert.deepEqual(summary.transactions, []);

  const noFmvp = annualSummary({
    year: 2026,
    userTeamId: "A",
    standings: { A: { w: 1, l: 2 } },
    playoffs: {},
    teams: { A: { name: "Aces" } },
    finalsMvp: "junk",
    tradeLog: [
      { type: "sign", name: "Neg", year: 2026, day: -3 },
      { type: "sign", name: "Ok", year: 2026, day: 5 },
    ],
  });
  assert.equal(noFmvp.awards.finalsMvp, null);
  assert.deepEqual(noFmvp.transactions.map((entry) => entry.day), [0, 5]);
});

test("B333 ④ championship trophy wins must be non-negative integers", () => {
  const base = {
    year: 2026,
    userTeamId: "A",
    standings: { A: { w: 60, l: 22 } },
    teams: { A: { name: "Aces", players: [{ name: "Star" }] }, B: { name: { evil: true } } },
  };
  const corrupt = annualSummary({
    ...base,
    playoffs: {
      championId: "A",
      finals: { winnerId: "A", high: { id: "A" }, low: { id: "B" }, winsHigh: -1, winsLow: 2.5 },
    },
  });
  assert.equal(corrupt.trophy.seriesScore, "0-0");
  assert.equal(corrupt.trophy.opponentName, "B");
  const valid = annualSummary({
    ...base,
    teams: { A: { name: "Aces", players: [{ name: "Star" }] }, B: { name: "Bees" } },
    playoffs: {
      championId: "A",
      finals: { winnerId: "A", high: { id: "A" }, low: { id: "B" }, winsHigh: 4, winsLow: 2 },
    },
  });
  assert.equal(valid.trophy.seriesScore, "4-2");
  assert.equal(valid.trophy.opponentName, "Bees");
});

test("B333 ⑤ applyRecommendation prototype keys stay own data", () => {
  const recommendations = JSON.parse('{"__proto__":{"polluted":1},"k":"v"}');
  const career = applyRecommendation(
    { manualOverrides: {}, recommendations: {} },
    "__proto__",
    recommendations,
  );
  assert.equal(Object.hasOwn(career.recommendations, "__proto__"), true);
  assert.equal(Object.getPrototypeOf(career.recommendations), Object.prototype);
  assert.equal(
    JSON.parse(JSON.stringify(career.recommendations))["__proto__"].__proto__.polluted,
    1,
  );
  assert.equal({}.polluted, undefined);
});
