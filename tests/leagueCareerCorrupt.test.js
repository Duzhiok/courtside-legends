import assert from "node:assert/strict";
import test from "node:test";

import {
  annualSummary,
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
