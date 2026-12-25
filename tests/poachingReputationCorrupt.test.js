// B319: fallback code-review rotation (careerWorkout/playerPool/careerTimeline/
// careerContracts/poaching/careerScouting/careerLockerRoom). The one fix:
// poaching.js read coach reputation raw, so a corrupt save value (NaN, a string,
// Infinity) slipped past the low-reputation gate (NaN < POACH_MIN_REPUTATION is
// false) and poachChance returned NaN -- and rng() >= NaN is false, so the
// "nobody is guaranteed an offer" roll fired EVERY time. Corrupt reputation now
// falls back to the existing COACH_START_REPUTATION default (below the poach
// bar); nothing is fabricated. Valid inputs stay byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import {
  COACH_START_REPUTATION, POACH_ACCEPT_REPUTATION_DELTA, POACH_BASE_CHANCE,
  POACH_MAX_CHANCE, POACH_MIN_REPUTATION,
} from "../js/career/balance.js";
import {
  acceptPoachOffer, maybeCreatePoachOffer, poachBlocker, poachChance,
} from "../js/modes/poaching.js";
import { poachReadyRoot, rootWithPoachRoll } from "./helpers/careerFixtures.js";

const withReputation = (root, reputation) => ({ ...root, coach: { ...root.coach, reputation } });

test("anchor: valid reputation gates and chances are unchanged", () => {
  assert.equal(poachChance(POACH_MIN_REPUTATION - 1), 0);
  assert.equal(poachChance(POACH_MIN_REPUTATION), POACH_BASE_CHANCE);
  assert.equal(poachChance(100), POACH_MAX_CHANCE);
  assert.equal(poachBlocker(poachReadyRoot()), null);
  assert.equal(poachBlocker(poachReadyRoot({ reputation: POACH_MIN_REPUTATION - 1 })), "low-reputation");
});

test("poachChance: corrupt reputation is no chance, never NaN", () => {
  for (const reputation of [NaN, undefined, null, "80", Infinity, -Infinity, {}]) {
    assert.equal(poachChance(reputation), 0, `reputation ${String(reputation)}`);
  }
});

test("poachBlocker: corrupt saved reputation falls back below the poach bar", () => {
  const ready = poachReadyRoot();
  for (const reputation of [NaN, "80", Infinity, null, {}]) {
    assert.equal(poachBlocker(withReputation(ready, reputation)), "low-reputation", `reputation ${String(reputation)}`);
  }
});

test("maybeCreatePoachOffer: corrupt reputation never guarantees an offer", () => {
  for (const reputation of [NaN, "80", Infinity]) {
    for (let i = 0; i < 10; i++) {
      const root = withReputation(poachReadyRoot(), reputation);
      const candidate = { ...root, story: { ...root.story, storyId: `s${i}` } };
      assert.equal(maybeCreatePoachOffer(candidate), candidate, `reputation ${String(reputation)} story s${i}`);
    }
  }
});

test("acceptPoachOffer: corrupt reputation settles finite from the start default", () => {
  const offered = rootWithPoachRoll(poachReadyRoot(), maybeCreatePoachOffer, true);
  const signed = acceptPoachOffer(withReputation(offered, NaN));
  assert.equal(signed.coach.reputation, COACH_START_REPUTATION + POACH_ACCEPT_REPUTATION_DELTA);
});
