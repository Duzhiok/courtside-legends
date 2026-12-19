import test from "node:test";
import assert from "node:assert/strict";
import { cutPlayer, executeThreeTeamTrade, executeTrade } from "../js/engine/seasonMarket.js";
import { listPlayerForTrade, listedPlayerIds } from "../js/engine/tradeProposals.js";
import { listingPref, setListingPref } from "../js/engine/tradeListing.js";

// B258 finding (2): a listed player's listing + sale preference survived
// being traded/cut, so reacquiring him later silently revived the old
// listing (proposals target him first again with no user action).

function player(id, ovr, salary = 100) {
  return { id, name: id, season: 1994, ovr2k: ovr, ratingSource: "anchor", salary, age: 28 };
}

function fixture() {
  return {
    year: 1994,
    dayIndex: 20,
    phase: "regular",
    userTeamId: "USER",
    teams: {
      USER: { name: "我方", players: [player("star", 86, 160), player("keep", 80, 120), ...Array.from({ length: 7 }, (_, i) => player(`u${i}`, 70, 50))] },
      T2: { name: "二方", players: [player("t2mid", 85, 150), ...Array.from({ length: 8 }, (_, i) => player(`t2_${i}`, 68, 45))] },
      T3: { name: "三方", players: [player("t3role", 85, 150), ...Array.from({ length: 8 }, (_, i) => player(`t3_${i}`, 68, 45))] },
    },
    playerSeason: {},
    tradeLog: [],
    draftAssets: [],
    freeAgents: [],
  };
}

function listWithPref(st, id) {
  assert.equal(listPlayerForTrade(st, id).ok, true);
  assert.equal(setListingPref(st, id, "picks").ok, true);
}

test("trading a listed player clears his listing and preference, others stay", () => {
  const st = fixture();
  listWithPref(st, "star");
  listWithPref(st, "keep");
  const res = executeTrade(st, { giveIds: ["star"], wantIds: ["t2mid"], cpuTeamId: "T2" });
  assert.equal(res.ok, true, res.reason);
  assert.deepEqual(listedPlayerIds(st), ["keep"]);
  assert.equal(listingPref(st, "star"), "any");
  assert.equal(listingPref(st, "keep"), "picks");
});

test("cutting a listed player clears his listing and preference", () => {
  const st = fixture();
  listWithPref(st, "star");
  const res = cutPlayer(st, "star");
  assert.equal(res.ok, true, res.reason);
  assert.deepEqual(listedPlayerIds(st), []);
  assert.equal(listingPref(st, "star"), "any");
});

test("three-team trade clears the outgoing listed player", () => {
  const st = fixture();
  listWithPref(st, "star");
  const res = executeThreeTeamTrade(st, {
    giveIds: ["star"], team2Id: "T2", team2PlayerIds: ["t2mid"], team3Id: "T3", team3PlayerIds: ["t3role"],
  });
  assert.equal(res.ok, true, res.reason);
  assert.deepEqual(listedPlayerIds(st), []);
  assert.equal(listingPref(st, "star"), "any");
});

test("a refused trade keeps the listing intact", () => {
  const st = fixture();
  listWithPref(st, "star");
  const res = executeTrade(st, { giveIds: ["star"], wantIds: ["nope"], cpuTeamId: "T2" });
  assert.equal(res.ok, false);
  assert.deepEqual(listedPlayerIds(st), ["star"]);
  assert.equal(listingPref(st, "star"), "picks");
});
