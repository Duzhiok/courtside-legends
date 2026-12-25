/**
 * B344: fallback code-review rotation over careerAchievements.js,
 * careerTimeline.js and careerHistory.js. Corrupt completion records
 * (null/non-object entries, string/Infinity/boolean championships) must
 * fall back to the existing empty/locked shapes -- never throw, never
 * fabricate an Architect/Dynasty title. Valid inputs stay byte-identical
 * (anchor test).
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  architectProgress, architectTitlesFor, architectUnlocked, recordCareerCompletion,
} from "../js/career/careerAchievements.js";

const unlocked = (extra = []) => ({
  careerCompletions: [
    { careerId: "c1", role: "COACH", prestige: false, championships: 0 },
    { careerId: "g1", role: "GM", prestige: false, championships: 0 },
    ...extra,
  ],
});

test("anchor: valid completion records unchanged", () => {
  assert.deepEqual(architectProgress(unlocked()), { coach: true, gm: true, completed: 2 });
  assert.equal(architectUnlocked(unlocked()), true);
  assert.deepEqual(architectTitlesFor(unlocked()).map((t) => t.id), ["architect"]);
  const dynasty = unlocked([{ careerId: "a1", role: "GM_COACH", prestige: true, championships: 1 }]);
  assert.deepEqual(
    architectTitlesFor(dynasty).map((t) => t.id),
    ["architect", "dynasty-master", "basketball-immortal"],
  );
  const account = unlocked();
  recordCareerCompletion(account, { careerId: "c1", role: "COACH" });
  assert.equal(account.careerCompletions.length, 2, "duplicate careerId never double-awarded");
});

test("null/non-object completion entries never throw or count", () => {
  for (const junk of [null, undefined, "COACH", 42, true]) {
    const account = { careerCompletions: [junk, { careerId: "c1", role: "COACH" }] };
    assert.deepEqual(
      architectProgress(account),
      { coach: true, gm: false, completed: 1 },
      String(junk),
    );
    assert.equal(architectUnlocked(account), false, String(junk));
    assert.deepEqual(architectTitlesFor(account), [], String(junk));
  }
  const withNulls = unlocked([null, "junk"]);
  assert.deepEqual(architectTitlesFor(withNulls).map((t) => t.id), ["architect"]);
  const account = { careerCompletions: [null, { careerId: "c1", role: "COACH" }] };
  recordCareerCompletion(account, { careerId: "g1", role: "GM" });
  assert.equal(account.careerCompletions.length, 3, "record appends past corrupt entries");
  recordCareerCompletion(account, { careerId: "g1", role: "GM" });
  assert.equal(account.careerCompletions.length, 3, "still idempotent");
});

test("corrupt championships never fabricate the Dynasty Master title", () => {
  for (const championships of ["1", Infinity, true, [1], 1.5, NaN, -1, null]) {
    const account = unlocked([{ careerId: "a1", role: "GM_COACH", prestige: true, championships }]);
    assert.deepEqual(
      architectTitlesFor(account).map((t) => t.id),
      ["architect", "basketball-immortal"],
      String(championships),
    );
  }
});
