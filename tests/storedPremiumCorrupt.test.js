// B265 (B258 findings ⑦⑧): storedPremium must not throw on a corrupt/imported
// save whose saved.items is not an array or holds null/non-object entries --
// app.js and premiumMarketView call it on market screens, so one bad entry
// used to break those screens. And tradeListing's picks shape must return
// offer: null (not undefined) for an empty team, per its documented contract.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLAYERS, cardForRow } from "../js/data/players.js";
import { refreshPremium, storedPremium } from "../js/career/premiumMarket.js";
import { shapeOffer } from "../js/engine/tradeListing.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
if (!PLAYERS.length) PLAYERS.push(...ROWS.map(cardForRow)); // node never loads the pool lazily

const lcg = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); };

/** A career with one real stored premium offer, ready to corrupt. */
function careerWithStored() {
  const c = { kind: "career", gold: 5000, team: { players: [] }, used: new Set(), shop: [] };
  const r = refreshPremium(c, "player_allstar", { rng: lcg(7) });
  assert.ok(r.ok && r.offer.items.length === 1);
  return { c, featuredId: r.offer.items[0].id, price: r.offer.items[0].price };
}

test("storedPremium: non-array saved.items reads as an empty offer, same shape, no throw", () => {
  for (const bad of [{}, "junk", 42, null, undefined]) {
    const { c } = careerWithStored();
    c.premium.player_allstar.items = bad;
    const stored = storedPremium(c, "player_allstar");
    assert.deepEqual(stored, { kind: "player_allstar", items: [], refreshes: 1 }, `items=${JSON.stringify(bad)}`);
  }
});

test("storedPremium: null / non-object entries drop out, the valid entry survives untouched", () => {
  const { c, featuredId, price } = careerWithStored();
  c.premium.player_allstar.items = [null, "junk", 42, undefined, { id: featuredId, price }, null];
  const stored = storedPremium(c, "player_allstar");
  assert.equal(stored.items.length, 1);
  assert.equal(stored.items[0].id, featuredId);
  assert.equal(stored.items[0].price, price);
  assert.equal(stored.items[0].affordable, true);
  assert.equal(stored.refreshes, 1);
});

test("storedPremium: a normal stored offer reads back exactly as before", () => {
  const { c, featuredId, price } = careerWithStored();
  const stored = storedPremium(c, "player_allstar");
  assert.deepEqual(stored.items.map((x) => [x.id, x.price, x.affordable]), [[featuredId, price, true]]);
  assert.equal(stored.kind, "player_allstar");
  assert.equal(stored.refreshes, 1);
});

test("tradeListing picks shape: an empty team returns offer === null, not undefined", () => {
  const shaped = shapeOffer("picks", { players: [] }, { id: "wing" });
  assert.equal(shaped.offer, null);
  assert.equal(shaped.prospect, null);
  assert.equal(shaped.pickDelta, 2);
});

test("tradeListing picks shape: a non-empty team still sends its cheapest player", () => {
  const cheap = { id: "cheap", salary: 20 };
  const dear = { id: "dear", salary: 140 };
  const shaped = shapeOffer("picks", { players: [dear, cheap] }, { id: "wing" });
  assert.equal(shaped.offer, cheap);
  assert.equal(shaped.pickDelta, 2);
});
