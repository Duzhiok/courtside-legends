import test from "node:test";
import assert from "node:assert/strict";
import { matchesQuery, searchCards, searchPeople } from "../js/data/cardSearch.js";

// B248: haystacks are cached per card object and ovrOf is scored once per
// match. These tests pin that the cache can never serve a stale haystack
// and that ranking (ties included) is exactly the old comparator's order.

const card = (id, bref, name, season, ovr) => ({ id, bref, name, nameEn: name, season, ovr });

test("cached haystack re-indexes when a card is renamed in place", () => {
  const c = card("x-2000-aaa", "xxxxxx01", "Alpha One", 2000, 80);
  assert.equal(matchesQuery(c, "alpha"), true);
  c.name = "Beta Two";
  c.nameEn = "Beta Two";
  assert.equal(matchesQuery(c, "alpha"), false);
  assert.equal(matchesQuery(c, "beta"), true);
  c.bref = "jordami01"; // aliases/nickname derive from bref
  assert.equal(matchesQuery(c, "乔丹"), true);
});

test("ovrOf runs once per matched card, not twice per comparison", () => {
  const pool = Array.from({ length: 200 }, (_, i) =>
    card(`smith${i}-19${50 + (i % 50)}-aaa`, `smith${i}`, `Sam Smith ${i}`, 1950 + (i % 50), 50 + (i % 47)));
  let calls = 0;
  const found = searchCards(pool, "smith", { limit: Infinity, ovrOf: (p) => { calls += 1; return p.ovr; } });
  assert.equal(found.length, 200);
  assert.equal(calls, 200);
});

test("ranking order is unchanged: ovr, then season, then pool order on full ties", () => {
  const pool = [
    card("a-1990", "aaaaaa01", "Tie Player", 1990, 90),
    card("b-1995", "bbbbbb01", "Tie Player", 1995, 90),
    card("c-1995", "cccccc01", "Tie Player", 1995, 90),
    card("d-1980", "dddddd01", "Tie Player", 1980, 95),
    card("e-2020", "eeeeee01", "Tie Player", 2020, 70),
  ];
  const ovrOf = (p) => p.ovr;
  assert.deepEqual(
    searchCards(pool, "tie", { limit: Infinity, ovrOf }).map((p) => p.id),
    ["d-1980", "b-1995", "c-1995", "a-1990", "e-2020"],
  );
  // Repeat searches (warm haystack cache) return the identical order.
  assert.deepEqual(
    searchCards(pool, "tie", { limit: Infinity, ovrOf }).map((p) => p.id),
    ["d-1980", "b-1995", "c-1995", "a-1990", "e-2020"],
  );
  assert.equal(searchPeople(pool, "tie", { ovrOf })[0].best.id, "d-1980");
});
