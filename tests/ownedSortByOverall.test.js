import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { sortByOverallDesc } = await import("../js/data/account.js");
const { lineupIds } = await import("../js/data/accountRecycle.js");
const { overall } = await import("../js/data/players.js");

// B382: decorate-sort replaced `sort((a, b) => overall(b) - overall(a))` at the
// three owned-collection sites (accountToTeam, lastDrawJourney, lineupIds).
// Output must be identical to the old comparator, ties included (stable sort).

function card(id, ovr) {
  return {
    id, bref: id, season: 2024, name: id, team: "DEN", pos: "SF", age: 27, heightCm: 201,
    ovr2k: ovr, ratingSource: "anchor", skills: [], speed: 70, strength: 65, stamina: 70, block: 60,
    three: 60, mid: 62, paint: 62, pass: 65, iq: 65, rebound: 55, defense: 60, steal: 55, scoring: 65, clutch: 60,
  };
}

test("sortByOverallDesc matches the old comparator exactly, ties keep input order", () => {
  let s = 42;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  // Quantized ratings -> many exact overall ties across 500 cards.
  const cards = Array.from({ length: 500 }, (_, i) => card(`c${i}`, 50 + 5 * Math.floor(rnd() * 10)));
  const expected = [...cards].sort((a, b) => overall(b) - overall(a));
  assert.deepEqual(sortByOverallDesc(cards).map((c) => c.id), expected.map((c) => c.id));
});

test("sortByOverallDesc handles empty/single and does not mutate its input", () => {
  assert.deepEqual(sortByOverallDesc([]), []);
  const one = [card("a", 80)];
  assert.deepEqual(sortByOverallDesc(one).map((c) => c.id), ["a"]);
  const cards = [card("low", 60), card("high", 95), card("mid", 75)];
  assert.deepEqual(sortByOverallDesc(cards).map((c) => c.id), ["high", "mid", "low"]);
  assert.deepEqual(cards.map((c) => c.id), ["low", "high", "mid"]);
});

test("lineupIds top-12 picks the same cards as the old comparator, ties included", () => {
  // 20 owned cards, ratings quantized so the 12th-place cut falls inside a tie.
  const pool = Array.from({ length: 20 }, (_, i) => card(`p${i}`, 95 - 5 * Math.floor(i / 4)));
  const account = { id: "acc1", playerIds: pool.map((c) => c.id), cardMods: {} };
  const expected = new Set(
    [...pool].sort((a, b) => overall(b) - overall(a)).slice(0, 12).map((c) => c.id)
  );
  assert.deepEqual(lineupIds(account, pool), expected);
});
