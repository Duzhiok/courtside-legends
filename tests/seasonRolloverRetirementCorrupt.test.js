// B318: B313 ⑨⑩ trivial corrupt-input subset -- seasonRollover + retirement.
// Corrupt/missing input falls back to existing sealed/default shapes; nothing
// (salary, aging, history) is fabricated. Valid inputs stay byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { settleSeasonRollover } from "../js/modes/seasonRollover.js";
import { previewLegacy, retireCoach, settleCoachAge } from "../js/modes/retirement.js";
import { YEAR, poachReadyRoot, withHistory } from "./helpers/careerFixtures.js";

const withStory = (root, patch) => ({ ...root, story: { ...root.story, ...patch } });
const withoutStints = (root) => {
  const coach = { ...root.coach };
  delete coach.stints;
  return { ...root, coach };
};

test("anchor: a valid rollover and valid aging/legacy/retirement are unchanged", () => {
  const root = poachReadyRoot();
  const out = settleSeasonRollover(root, { year: YEAR });
  assert.equal(out.root.coach.age, root.coach.age + 1);
  assert.ok(out.settledFinances && out.settledReputation);
  const aged = settleCoachAge(root);
  assert.equal(aged.coach.age, root.coach.age + 1);
  assert.equal(aged.story.eventLog.at(-1).year, YEAR - 1);
  assert.ok(previewLegacy(root).seasons >= 1);
  assert.equal(retireCoach(root).story.employment.status, "retired");
});

test("⑨ rollover with null root / missing story returns the sealed shape, no throw", () => {
  assert.deepEqual(settleSeasonRollover(null, { year: YEAR }), { root: null });
  assert.deepEqual(settleSeasonRollover(undefined, { year: YEAR }), { root: undefined });
  const noStory = { coach: { age: 40 } };
  assert.deepEqual(settleSeasonRollover(noStory, { year: YEAR }), { root: noStory });
  const badStory = { story: "corrupt" };
  assert.deepEqual(settleSeasonRollover(badStory, { year: YEAR }), { root: badStory });
});

test("⑨ rollover with missing/non-array eventLog does not throw in the pipeline or recap", () => {
  for (const eventLog of [undefined, null, "corrupt", 42]) {
    const root = withStory(poachReadyRoot(), { eventLog });
    const out = settleSeasonRollover(root, { year: YEAR });
    assert.ok(out.root && typeof out.root === "object");
    assert.ok(Array.isArray(out.root.story.eventLog), "log rebuilt as an array");
  }
});

test("⑩ settleCoachAge tolerates non-array eventLog and null log entries", () => {
  const root = poachReadyRoot();
  for (const eventLog of ["corrupt", 42, [null, undefined, { type: "other" }]]) {
    const aged = settleCoachAge(withStory(root, { eventLog }));
    assert.equal(aged.coach.age, root.coach.age + 1);
    assert.equal(aged.story.eventLog.at(-1).type, "coach-aged");
  }
});

test("⑩ settleCoachAge does not age when the last season has no usable year", () => {
  const root = poachReadyRoot();
  for (const last of [{ teamId: "LAL" }, { year: undefined }, { year: NaN }, { year: "1994" }, null, "corrupt"]) {
    const history = [...root.leagueCareer.management.seasonHistory, last];
    const corrupt = withHistory(root, history);
    assert.equal(settleCoachAge(corrupt), corrupt, "no identifiable season -> no aging, no year=undefined log entry");
  }
});

test("⑩ retireCoach tolerates missing/non-array eventLog", () => {
  const root = poachReadyRoot();
  for (const eventLog of [undefined, null, "corrupt"]) {
    const retired = retireCoach(withStory(root, { eventLog }));
    assert.equal(retired.story.employment.status, "retired");
    assert.equal(retired.story.eventLog.at(-1).type, "retired");
  }
});

test("⑩ previewLegacy/retireCoach tolerate coach.stints missing (ensureCoachProfile does not clean it)", () => {
  const root = withoutStints(poachReadyRoot());
  assert.ok(previewLegacy(root).seasons >= 1, "live stint still counted");
  const retired = retireCoach(root);
  assert.equal(retired.story.employment.status, "retired");
  assert.equal(retired.coach.stints.at(-1).reason, "retired");
});
