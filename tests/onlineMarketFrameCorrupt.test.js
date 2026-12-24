import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marketRoster, marketListings, joinedTeams, normalizeFrame } from "../js/online/inbound.js";

// B302 (B299 findings 2 and 3): renderMarket threw on a missing/non-array
// roster or listings and on a listing without a card; the joined handler
// threw without home/away; renderFrame threw without score/timeouts/
// onCourt. Malformed server input must degrade to empty/blank renders —
// never crash message handling, never fabricate players or scores — while
// well-formed input passes through byte-identical. The pure guards live in
// js/online/inbound.js so they run under plain node (the client module
// touches the DOM at import).

const card = { id: "c1", name: "阿强", pos: "PG", ovr: 80 };
const listing = { id: 7, seller: "bob", price: 50, card };

test("valid market roster/listings pass through exactly", () => {
  assert.deepEqual(marketRoster({ roster: [card] }), [card]);
  assert.deepEqual(marketListings({ listings: [listing] }), [listing]);
  assert.deepEqual(marketRoster({ roster: [] }), []);
  assert.deepEqual(marketListings({ listings: [] }), []);
});

test("missing/non-array roster and listings degrade to empty, never throw", () => {
  for (const bad of [null, undefined, 42, "market", {}, { roster: null }, { roster: "c1" }, { roster: { 0: card } }]) {
    assert.deepEqual(marketRoster(bad), [], JSON.stringify(bad));
  }
  for (const bad of [null, undefined, {}, { listings: null }, { listings: "x" }, { listings: 3 }]) {
    assert.deepEqual(marketListings(bad), [], JSON.stringify(bad));
  }
});

test("null roster entries and card-less listings are skipped, valid ones kept", () => {
  assert.deepEqual(marketRoster({ roster: [null, card, 42, "x"] }), [card]);
  assert.deepEqual(
    marketListings({ listings: [null, { id: 1, price: 5 }, { id: 2, card: null }, { id: 3, card: "x" }, listing] }),
    [listing]
  );
});

test("joined without home/away yields empty teams, valid teams pass through", () => {
  const home = { name: "主队", roster: [{ id: "p1", name: "甲" }] };
  const away = { name: "客队", roster: [{ id: "p2", name: "乙" }] };
  assert.deepEqual(joinedTeams({ home, away }), { home, away });
  for (const bad of [null, undefined, {}, { home: null }, { home: "x", away: 42 }]) {
    assert.deepEqual(joinedTeams(bad), {
      home: { name: "", roster: [] },
      away: { name: "", roster: [] },
    }, JSON.stringify(bad));
  }
  // Non-array roster / null entries cannot crash the rosterById build.
  assert.deepEqual(joinedTeams({ home: { name: "主队", roster: "p1" }, away: { name: "客队", roster: [null, { id: "p2" }] } }), {
    home: { name: "主队", roster: [] },
    away: { name: "客队", roster: [{ id: "p2" }] },
  });
});

const player = { id: "p1", playPos: "PG", stats: { pts: 2, reb: 1, ast: 0 }, fatigue: 90 };
const side = { name: "主队", chem: 70, morale: 60, fit: 80, onCourt: [player], bench: [] };
const frame = {
  home: side,
  away: { ...side, name: "客队" },
  score: { home: 10, away: 8 },
  timeouts: { home: 5, away: 6 },
  quarter: 1,
  clock: 600,
  possession: "home",
};

test("valid frame normalizes to identical render values", () => {
  const f = normalizeFrame(frame);
  assert.equal(f.home.name, "主队");
  assert.equal(f.away.name, "客队");
  assert.deepEqual(f.score, { home: 10, away: 8 });
  assert.deepEqual(f.timeouts, { home: 5, away: 6 });
  assert.deepEqual(f.home.onCourt, [player]);
  assert.deepEqual(f.home.bench, []);
  assert.equal(f.home.chem, 70);
  assert.equal(f.quarter, 1);
  assert.equal(f.clock, 600);
});

test("frame missing score/timeouts/onCourt degrades blank, never fabricates", () => {
  for (const bad of [null, undefined, 42, "frame", [frame]]) {
    assert.equal(normalizeFrame(bad), null, String(bad));
  }
  const f = normalizeFrame({});
  assert.deepEqual(f.score, { home: "", away: "" });
  assert.deepEqual(f.timeouts, { home: "", away: "" });
  assert.deepEqual(f.home, { name: "", chem: "", morale: "", fit: "", onCourt: [], bench: [] });
  assert.deepEqual(f.away.onCourt, []);
  // Malformed pieces: string score, NaN timeouts, non-array onCourt, null players.
  const g = normalizeFrame({
    home: { name: "主队", onCourt: "p1", bench: [null, player] },
    away: null,
    score: "10-8",
    timeouts: { home: NaN, away: Infinity },
  });
  assert.deepEqual(g.score, { home: "", away: "" });
  assert.deepEqual(g.timeouts, { home: "", away: "" });
  assert.deepEqual(g.home.onCourt, []);
  assert.deepEqual(g.home.bench, [player]);
  assert.equal(g.away.name, "");
});

test("client wires the guards into renderMarket, joined and renderFrame", () => {
  const src = readFileSync(new URL("../js/online/client.js", import.meta.url), "utf8");
  assert.match(src, /marketRoster\(m\)/, "renderMarket guards roster");
  assert.match(src, /marketListings\(m\)/, "renderMarket guards listings");
  assert.match(src, /joinedTeams\(msg\)/, "joined guards home/away");
  assert.match(src, /normalizeFrame\(/, "renderFrame guards frame shape");
  assert.doesNotMatch(src, /m\.roster\s*\n?\s*\.map/, "no unguarded m.roster.map");
  assert.doesNotMatch(src, /m\.listings\s*\n?\s*\.map/, "no unguarded m.listings.map");
});
