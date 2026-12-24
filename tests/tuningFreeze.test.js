import test from "node:test";
import assert from "node:assert/strict";
import { HIGHLIGHT_BLOCKS, HIGHLIGHT_SCORING, HIGHLIGHT_THREES, HIGHLIGHT_TRIPLE_DOUBLE } from "../js/core/tuning.js";

test("B297 tuning highlight constants are frozen against accidental mutation", () => {
  assert.equal(Object.isFrozen(HIGHLIGHT_SCORING), true);
  for (const tier of HIGHLIGHT_SCORING) assert.equal(Object.isFrozen(tier), true);
  for (const c of [HIGHLIGHT_BLOCKS, HIGHLIGHT_THREES, HIGHLIGHT_TRIPLE_DOUBLE]) assert.equal(Object.isFrozen(c), true);
  assert.throws(() => { HIGHLIGHT_BLOCKS.min = 99; }, TypeError);
  assert.equal(HIGHLIGHT_BLOCKS.min, 5);
  assert.deepEqual(HIGHLIGHT_SCORING.map((t) => t.id), ["pts40", "pts30"], "values unchanged");
});
