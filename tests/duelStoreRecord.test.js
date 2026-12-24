/**
 * B285 — duel record sanitization. A corrupted stored record (hand-edited
 * save, partial cloud restore, older buggy write) must not crash
 * finishDuel or corrupt the counters: readDuelRecord already normalized
 * `defeated`/`games` to arrays, but a null entry inside `games` made
 * recordDuelResult throw on `g.duelId`, and a string `wins` turned
 * `wins += 1` into string concatenation ("5" -> "51").
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readDuelRecord, recordDuelResult } from "../js/duel/duelStore.js";

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

const win = {
  duelId: "duel-new",
  legendBref: "jordami01",
  legendName: "Jordan",
  challengerId: "card-1",
  challengerName: "Challenger",
  won: true,
  scoreA: 11,
  scoreB: 7,
};

test("B285: corrupted account duel record is sanitized on read", () => {
  const account = {
    duel: {
      wins: "5",
      losses: -2,
      defeated: ["jordami01", 42, null, ""],
      games: [null, "junk", { duelId: "duel-old", won: true }],
    },
  };
  const record = readDuelRecord(account, fakeStorage());
  assert.equal(record.wins, 5);
  assert.equal(record.losses, 0);
  assert.deepEqual(record.defeated, ["jordami01"]);
  assert.deepEqual(record.games, [{ duelId: "duel-old", won: true }]);
});

test("B285: recording over a corrupted record neither throws nor concatenates wins", () => {
  const account = { duel: { wins: "5", losses: Number.NaN, defeated: [], games: [null] } };
  const { record, duplicate } = recordDuelResult(account, win, { save: () => {}, storage: fakeStorage() });
  assert.equal(duplicate, false);
  assert.equal(record.wins, 6);
  assert.equal(record.losses, 0);
  assert.equal(record.games[0].duelId, "duel-new");
  assert.deepEqual(record.defeated, ["jordami01"]);
});

test("B285: corrupted guest record in storage is sanitized the same way", () => {
  const storage = fakeStorage({
    cls_duel_record_v1: JSON.stringify({ wins: "3", losses: 1.9, defeated: [null], games: [null, { duelId: "duel-old" }] }),
  });
  const record = readDuelRecord(null, storage);
  assert.equal(record.wins, 3);
  assert.equal(record.losses, 1);
  assert.deepEqual(record.defeated, []);
  assert.equal(record.games.length, 1);

  const { record: after } = recordDuelResult(null, win, { save: () => {}, storage });
  assert.equal(after.wins, 4);
  assert.equal(readDuelRecord(null, storage).wins, 4);
});
