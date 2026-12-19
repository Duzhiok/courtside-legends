import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { overall } = await import("../js/data/players.js");
const { codexProgress } = await import("../js/data/accountRecycle.js");

// B257: codexProgress used to rebuild the distinct-person Set over all
// 23,448 cards and rescan the whole pool on every collection render
// (~5.1ms with a realistic binder). It now reads a per-pool cached index
// (distinct-person total + cards grouped by id). These tests pin exact
// equivalence with the old full-scan algorithm, cache invalidation, and
// duplicate-id semantics.

const card = (id, bref, ovr) => ({
  id, bref, season: 2000, name: bref, pos: "SF",
  ovr2k: ovr, ratingSource: "anchor", skills: [],
});

/** The pre-B257 algorithm, verbatim, as the reference oracle. */
function naiveCodexProgress(account, pool) {
  const byId = new Map(pool.map((p) => [p.id, p]));
  const ever = new Set([...(account.codex || []), ...(account.playerIds || [])]);
  const owned = new Set();
  for (const id of ever) if (byId.has(id)) owned.add(byId.get(id).bref);
  const total = new Set(pool.map((p) => p.bref)).size;
  const stars = new Set(
    pool.filter((p) => owned.has(p.bref) && ever.has(p.id) && overall(p) >= 90).map((p) => p.bref)
  );
  return { people: owned.size, total, cards: ever.size, superstars: stars.size };
}

test("matches the old full-scan algorithm on seeded accounts and pools", () => {
  let s = 987654321;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pool = Array.from({ length: 300 }, (_, i) =>
    card(`p${i % 173}-${1950 + (i % 70)}`, `person${i % 97}`, 55 + Math.floor(rnd() * 46))
  );
  for (let a = 0; a < 40; a++) {
    const pick = (n) =>
      Array.from({ length: n }, () => pool[Math.floor(rnd() * pool.length)].id);
    const account = {
      playerIds: pick(Math.floor(rnd() * 61)),
      codex: [...pick(Math.floor(rnd() * 200)), "unknown-1", "unknown-2"],
    };
    assert.deepEqual(codexProgress(account, pool), naiveCodexProgress(account, pool));
    // second call hits the cached index and must agree too
    assert.deepEqual(codexProgress(account, pool), naiveCodexProgress(account, pool));
  }
});

test("duplicate ids keep old semantics: last card names the person, every copy can star", () => {
  const pool = [
    card("x-2000", "aaa", 95),
    card("x-2000", "bbb", 70),
    card("y-2000", "bbb", 92),
    card("z-2000", "ccc", 60),
    card("w-2000", "aaa", 91),
  ];
  for (const account of [
    { playerIds: ["x-2000"], codex: ["y-2000", "nope"] },
    { playerIds: [], codex: ["w-2000", "z-2000"] },
    { playerIds: ["x-2000", "y-2000", "z-2000", "w-2000"], codex: [] },
  ]) {
    assert.deepEqual(codexProgress(account, pool), naiveCodexProgress(account, pool));
  }
});

test("appending, truncating, or replacing an end/middle card rebuilds the index", () => {
  const pool = [card("a-2000", "a", 95), card("b-2000", "b", 70), card("c-2000", "c", 70)];
  const account = { playerIds: ["a-2000"], codex: [] };
  assert.deepEqual(codexProgress(account, pool), { people: 1, total: 3, cards: 1, superstars: 1 });

  pool.push(card("d-2000", "d", 96));
  account.codex = ["d-2000"];
  assert.deepEqual(codexProgress(account, pool), naiveCodexProgress(account, pool));

  pool[pool.length - 1] = card("e-2000", "e", 60);
  assert.deepEqual(codexProgress(account, pool), naiveCodexProgress(account, pool));

  pool[pool.length >> 1] = card("f-2000", "f", 93);
  account.codex = ["f-2000"];
  assert.deepEqual(codexProgress(account, pool), naiveCodexProgress(account, pool));

  pool.length = 1;
  assert.deepEqual(codexProgress(account, pool), naiveCodexProgress(account, pool));
});

test("a different pool array gets its own index", () => {
  const a = [card("same-2000", "a", 95)];
  const b = [card("same-2000", "b", 60), card("other-2000", "c", 60)];
  const account = { playerIds: ["same-2000"], codex: [] };
  assert.deepEqual(codexProgress(account, a), { people: 1, total: 1, cards: 1, superstars: 1 });
  assert.deepEqual(codexProgress(account, b), { people: 1, total: 2, cards: 1, superstars: 0 });
  assert.deepEqual(codexProgress(account, a), { people: 1, total: 1, cards: 1, superstars: 1 });
});

test("overall is computed fresh: an in-place rating change moves the star count", () => {
  const star = card("s-2000", "s", 95);
  const pool = [star, card("t-2000", "t", 70)];
  const account = { playerIds: ["s-2000"], codex: [] };
  assert.equal(codexProgress(account, pool).superstars, 1);
  star.ovr2k = 80;
  assert.equal(codexProgress(account, pool).superstars, 0);
});

test("empty pool and empty account stay zeroed", () => {
  assert.deepEqual(codexProgress({}, []), { people: 0, total: 0, cards: 0, superstars: 0 });
  assert.deepEqual(
    codexProgress({ playerIds: ["a"], codex: ["b"] }, []),
    { people: 0, total: 0, cards: 2, superstars: 0 }
  );
  const pool = [card("a-2000", "a", 95)];
  assert.deepEqual(codexProgress({}, pool), { people: 0, total: 1, cards: 0, superstars: 0 });
});
