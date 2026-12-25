import test from "node:test";
import assert from "node:assert/strict";
import { newCup, restoreCup, exportCup, START_PICKS } from "../js/modes/tournamentFlow.js";

// B313: restoreCup is the save gate for the legacy knockout cup, but picksAllowed
// passed through as `Number(p.picksAllowed) || START_PICKS` -- Infinity (a crafted
// save's 1e999), negatives and fractions all survived. Infinity makes app.js
// draftCupRound's `while (team.players.length < picksAllowed)` drain the whole
// card pool into one team; a negative allowance can never draft five starters,
// so the cup can never start a match. Legit values start at START_PICKS and grow
// by one per round won, so they live in [START_PICKS, START_PICKS + rounds].
const rawCup = (picksAllowed) => {
  const raw = exportCup(newCup(4, "corrupt-picks")); // 4 entrants, 2 rounds
  for (const p of raw.players) p.picksAllowed = picksAllowed;
  return raw;
};
const restoredPicks = (picksAllowed) => restoreCup(rawCup(picksAllowed))?.players.map((p) => p.picksAllowed);

test("anchor: a legit picksAllowed round-trips byte-identical", () => {
  assert.deepEqual(restoredPicks(START_PICKS), [5, 5, 5, 5]);
  assert.deepEqual(restoredPicks(START_PICKS + 1), [6, 6, 6, 6], "one round won");
  assert.deepEqual(restoredPicks(undefined), [5, 5, 5, 5], "missing already fell back to START_PICKS");
});

test("Infinity picksAllowed (crafted 1e999) is bounded, not a pool-draining draft loop", () => {
  const picks = restoredPicks(Infinity);
  assert.ok(picks.every((n) => Number.isInteger(n) && n >= START_PICKS && n <= START_PICKS + 2), `got ${picks}`);
});

test("a huge finite picksAllowed is capped at START_PICKS + rounds", () => {
  assert.deepEqual(restoredPicks(1e9), [7, 7, 7, 7]);
});

test("negative / below-starter picksAllowed falls back to a draftable allowance", () => {
  assert.deepEqual(restoredPicks(-3), [5, 5, 5, 5]);
  assert.deepEqual(restoredPicks(2), [5, 5, 5, 5], "fewer than five starters can never start a match");
});

test("fractional picksAllowed floors to a whole number of picks", () => {
  assert.deepEqual(restoredPicks(5.9), [5, 5, 5, 5]);
  assert.deepEqual(restoredPicks(6.5), [6, 6, 6, 6]);
});
