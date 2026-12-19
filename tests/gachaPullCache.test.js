// B254: pullCard prepares its banner source / band buckets / relative
// ratings once per pool instead of re-filtering and re-rating all 23,448
// cards on every draw. These tests pin the cache contract: reuse while the
// pool is unchanged, rebuild on append / middle swap / sampled in-place OVR
// edit / different ovrOf, and candidate order identical to the uncached
// filter (pool order inside each band, wishlist and fallback unchanged).
import test from "node:test";
import assert from "node:assert/strict";
import { freshGachaState, pullCard } from "../js/data/gacha.js";

const card = (id, ovr, extra = {}) => ({ id, bref: id.split("-")[0], ovr, season: 2000, team: "CHI", raw: {}, ...extra });
const ovrOf = (p) => p.ovr;
// rollBand: rng 0.001 lands myth (p 0.008); 0.999 lands common. Second rng
// value is the pickOne index roll (wishlist check consumes one only when a
// wishlist card is among the candidates).
const scripted = (...values) => {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
};

test("second pull on an unchanged pool does not re-rate the pool", () => {
  const pool = Array.from({ length: 500 }, (_, i) => card(`p${i}-x`, 50 + (i % 45)));
  let calls = 0;
  const counting = (p) => {
    calls += 1;
    return p.ovr;
  };
  pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.999, 0), ovrOf: counting });
  const cold = calls;
  assert.ok(cold >= 500, `cold pull rates the pool (got ${cold})`);
  calls = 0;
  pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.999, 0), ovrOf: counting });
  // Sampled validation (first/middle/last) + the pulled card's real OVR.
  assert.ok(calls <= 5, `warm pull must not re-rate the pool (got ${calls})`);
});

test("candidate order inside a band stays pool order (pick index unchanged)", () => {
  const pool = [card("a-1", 60), card("b-1", 97), card("c-1", 61), card("d-1", 62), card("e-1", 63)];
  // Common band candidates in pool order: a, c, d, e. Index roll 0.5 -> d.
  const pull = pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.999, 0.5), ovrOf });
  assert.equal(pull.player.id, "d-1");
  const again = pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.999, 0.99), ovrOf });
  assert.equal(again.player.id, "e-1");
});

test("appending a card rebuilds: the new card can be pulled", () => {
  const pool = [card("a-1", 60), card("b-1", 61), card("c-1", 62)];
  const before = pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.001, 0), ovrOf });
  assert.equal(before.player.id, "a-1", "no myth card yet: nearest lower band down to common");
  pool.push(card("z-1", 99));
  const after = pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.001, 0), ovrOf });
  assert.equal(after.player.id, "z-1", "appended myth card must not be hidden by a stale cache");
});

test("swapping the middle card rebuilds", () => {
  const pool = [card("a-1", 60), card("b-1", 61), card("c-1", 62), card("d-1", 63), card("e-1", 64)];
  pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.999, 0), ovrOf });
  pool[2] = card("z-1", 99);
  const pull = pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.001, 0), ovrOf });
  assert.equal(pull.player.id, "z-1");
});

test("in-place OVR edit of a sampled card rebuilds", () => {
  const pool = [card("a-1", 60), card("b-1", 61), card("c-1", 62)];
  pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.999, 0), ovrOf });
  pool[0].ovr = 99;
  const pull = pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.001, 0), ovrOf });
  assert.equal(pull.player.id, "a-1");
  assert.equal(pull.band.id, "myth");
});

test("a different ovrOf is not served the previous rater's buckets", () => {
  const pool = [card("a-1", 60), card("b-1", 61)];
  pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.999, 0), ovrOf });
  const inflated = (p) => p.ovr + 40;
  const pull = pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.001, 0), ovrOf: inflated });
  assert.equal(pull.band.id, "myth", "inflated rater puts both cards in myth");
});

test("era banner and standard banner cache separately on the same pool", () => {
  const pool = [
    card("old-1", 60, { season: 1965 }),
    card("new-1", 99, { season: 2020 }),
    card("old-2", 61, { season: 1966 }),
  ];
  const era = { id: "era-1960", kind: "era", decade: 1960 };
  const eraPull = pullCard({ pool, gacha: freshGachaState(), banner: era, rng: scripted(0.999, 0), ovrOf });
  assert.ok(eraPull.player.id.startsWith("old-"), "era pool holds only 1960s cards");
  assert.equal(eraPull.relative, true);
  const stdPull = pullCard({ pool, gacha: freshGachaState(), banner: { id: "standard", kind: "standard" }, rng: scripted(0.001, 0), ovrOf });
  assert.equal(stdPull.player.id, "new-1", "standard pool still sees the myth card");
  assert.equal(stdPull.relative, false);
  const eraAgain = pullCard({ pool, gacha: freshGachaState(), banner: era, rng: scripted(0.999, 0), ovrOf });
  assert.equal(eraAgain.player.id, eraPull.player.id, "warm era pull is deterministic");
});

test("wishlist redirect still applies on a warm cache", () => {
  const pool = [card("a-1", 60), card("wish-1", 61), card("c-1", 62)];
  pullCard({ pool, gacha: freshGachaState(), rng: scripted(0.999, 0), ovrOf });
  const gacha = { ...freshGachaState(), wishlist: "wish" };
  // band roll, wishlist redirect roll (< 0.3), pick roll.
  const pull = pullCard({ pool, gacha, rng: scripted(0.999, 0.1, 0), ovrOf });
  assert.equal(pull.wishHit, true);
  assert.equal(pull.player.id, "wish-1");
});

test("empty pool still throws, and a banner with no matches falls back to the pool", () => {
  assert.throws(() => pullCard({ pool: [], gacha: freshGachaState(), rng: scripted(0.5), ovrOf }), /卡池为空/);
  const pool = [card("a-1", 99), card("b-1", 60)];
  const era = { id: "era-1960", kind: "era", decade: 1960 };
  const pull = pullCard({ pool, gacha: freshGachaState(), banner: era, rng: scripted(0.001, 0), ovrOf });
  assert.equal(pull.player.id, "a-1");
  assert.equal(pull.relative, false);
});
