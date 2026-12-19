import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { loadSampleRoster } = await import("./helpers/sampleRoster.js");
const PLAYERS = await loadSampleRoster();
const { poolById, resolvePlayers } = await import("../js/data/account.js");

// B250: the id -> card index over the full roster is cached per pool array
// instead of rebuilt (~5ms over 23,448 cards) on every resolve/codex/pull.
// These tests pin reuse, invalidation, and exact old-Map semantics.

const card = (id, bref = id) => ({ id, bref });

test("same pool array reuses the same index object", () => {
  const pool = [card("a"), card("b"), card("c")];
  assert.equal(poolById(pool), poolById(pool));
  assert.equal(poolById(pool).get("b"), pool[1]);
});

test("appending to the pool rebuilds the index (tests push onto PLAYERS)", () => {
  const pool = [card("a"), card("b")];
  assert.equal(poolById(pool).has("c"), false);
  pool.push(card("c"));
  assert.equal(poolById(pool).get("c"), pool[2]);
});

test("truncating or replacing an end element rebuilds the index", () => {
  const pool = [card("a"), card("b"), card("c")];
  poolById(pool);
  pool[2] = card("z");
  assert.equal(poolById(pool).has("c"), false);
  assert.equal(poolById(pool).get("z"), pool[2]);
  pool.length = 1;
  assert.equal(poolById(pool).size, 1);
  assert.equal(poolById(pool).has("b"), false);
});

test("duplicate ids keep the last card, exactly like the old Map build", () => {
  const first = card("dup", "first");
  const last = card("dup", "last");
  const pool = [first, card("x"), last];
  assert.equal(poolById(pool).get("dup"), last);
  assert.equal(poolById(pool).size, 2);
});

test("a different pool array gets its own index", () => {
  const a = [card("same", "a")];
  const b = [card("same", "b")];
  assert.equal(poolById(a).get("same").bref, "a");
  assert.equal(poolById(b).get("same").bref, "b");
});

test("resolvePlayers preserves order, duplicates and missing-id filtering", () => {
  assert.ok(PLAYERS.length > 100, "sample roster loaded");
  const [one, two] = [PLAYERS[10], PLAYERS[500]];
  const resolved = resolvePlayers([two.id, "missing-id", one.id, two.id], null, PLAYERS);
  assert.deepEqual(resolved.map((p) => p.id), [two.id, one.id, two.id]);
  // Second call hits the cached index and returns identical cards.
  const again = resolvePlayers([two.id, "missing-id", one.id, two.id], null, PLAYERS);
  assert.deepEqual(again, resolved);
});
