/** B401 follow-up (GM8): a club's reputation is earned from what it really did, says nothing on thin evidence, and moves nothing by itself. */
import test from "node:test";
import assert from "node:assert/strict";
import { RULE, recentSeasons, teamReputation, wordRecord } from "../js/career/teamReputation.js";
import { lockerBoard } from "../js/modes/careerLockerRoom.js";
import { reputationHtml } from "../js/ui/lockerRoomHtml.js";
import { lockerCareer as career } from "./helpers/lockerRoomFixture.js";

const seasons = (...finishes) => finishes.map((finish, i) => ({ year: 2020 + i, finish }));
const ids = (input) => teamReputation(input).map((r) => r.id);

test("your word: silent until enough promises are settled, then earned one way or the other", () => {
  assert.deepEqual(ids({ word: { kept: 3, broken: 0 } }), [], `${RULE.minPromises - 1} promises say nothing`);
  assert.deepEqual(ids({ word: { kept: 3, broken: 1 } }), ["keepsWord"], "exactly the bar: 3 of 4 = 75%");
  assert.deepEqual(ids({ word: { kept: 2, broken: 2 } }), [], "half and half is no reputation");
  assert.deepEqual(ids({ word: { kept: 1, broken: 3 } }), ["breaksWord"]);
  assert.deepEqual(ids({ word: { kept: 3, broken: 2 } }), [], "60% is in between");
  assert.deepEqual(ids({}), []);
});

test("a broken promise real minutes made up for no longer counts against the club, but stays in the evidence", () => {
  const word = { kept: 1, broken: 3, forgiven: { a: 2, b: 1 } };
  assert.deepEqual(wordRecord(word), { kept: 1, broken: 3, forgiven: 3 });
  const [rep] = teamReputation({ word });
  assert.equal(rep.id, "keepsWord", "1 kept, 0 still owed");
  assert.deepEqual(rep.evidence, { kept: 1, broken: 3, forgiven: 3 });
  assert.equal(wordRecord({ kept: 0, broken: 1, forgiven: { a: 9 } }).forgiven, 1, "forgiven can never exceed broken");
});

test("results: a tradition needs seasons, a fluke title is not one, the bad label is earned too", () => {
  assert.deepEqual(ids({ seasonHistory: seasons("champion", "champion") }), [], "two seasons say nothing");
  assert.deepEqual(ids({ seasonHistory: seasons("champion", "playoffs", "finals") }), ["champion"]);
  assert.deepEqual(ids({ seasonHistory: seasons("playoffs", "playoffs", "finals", "playoffs", "playoffs") }), ["contender"], "no title: a contender, not a title club");
  assert.deepEqual(ids({ seasonHistory: seasons("lottery", "champion", "lottery", "lottery", "lottery") }), ["outside"], "one title in a barren run is not a title club: the club is still shut out");
  assert.deepEqual(ids({ seasonHistory: seasons("lottery", "champion", "playoffs", "lottery", "lottery") }), [], "2 of 5 postseasons with a title: neither a tradition nor shut out");
  assert.deepEqual(ids({ seasonHistory: seasons("lottery", "lottery", "lottery", "lottery", "playoffs") }), ["outside"]);
  assert.deepEqual(ids({ seasonHistory: seasons("lottery", "playoffs", "lottery") }), []);
  const [rep] = teamReputation({ seasonHistory: seasons("champion", "playoffs", "finals") });
  assert.deepEqual(rep.evidence, { seasons: 3, postseason: 3, titles: 1 });
});

test("only the latest window of seasons is read, in year order, and junk entries are ignored", () => {
  const old = seasons("lottery", "lottery", "lottery", "lottery", "lottery", "lottery", "lottery"); // 2020-2026
  const recent = [2027, 2028, 2029, 2030, 2031].map((year) => ({ year, finish: "playoffs" }));
  assert.equal(recentSeasons([...recent, ...old]).length, RULE.seasonWindow);
  assert.deepEqual(ids({ seasonHistory: [...recent.reverse(), ...old] }), ["contender"], "the bad old years fall out of the window whatever order they are stored in");
  assert.deepEqual(ids({ seasonHistory: [null, 3, { year: 2020 }, { finish: "champion" }, { year: "x", finish: "champion" }, ...seasons("playoffs")] }), []);
  assert.deepEqual(ids({ seasonHistory: "no", word: { kept: "many", broken: -4 } }), []);
});

test("both at once: results first, your word after; the list is plain data", () => {
  const all = teamReputation({ word: { kept: 1, broken: 4 }, seasonHistory: seasons("finals", "playoffs", "champion") });
  assert.deepEqual(all.map((r) => r.id), ["champion", "breaksWord"]);
  const bad = teamReputation({ word: { kept: 1, broken: 4 }, seasonHistory: seasons("lottery", "lottery", "lottery") });
  assert.deepEqual(bad.map((r) => r.id), ["outside", "breaksWord"], "the order does not depend on whether the results are good or bad");
});

test("the locker-room board carries it, read off the saved book and the season history", () => {
  const c = career();
  assert.deepEqual(lockerBoard(c).reputation, [], "a fresh career has earned nothing");
  const earned = { ...c, management: { ...c.management, lockerRoom: { kept: 5, broken: 1 }, seasonHistory: seasons("finals", "playoffs", "playoffs") } };
  assert.deepEqual(lockerBoard(earned).reputation.map((r) => r.id), ["contender", "keepsWord"]);
});

test("the html says each one with its evidence in both languages, and nothing at all when nothing is earned", () => {
  const rep = teamReputation({ word: { kept: 1, broken: 4, forgiven: { a: 1 } }, seasonHistory: seasons("champion", "playoffs", "playoffs") });
  const zh = reputationHtml(rep, "zh");
  const en = reputationHtml(rep, "en");
  assert.match(zh, /冠军传统.*最近 3 个赛季进入季后赛 3 次、夺冠 1 次/);
  assert.match(zh, /不兑现承诺.*兑现 1 次、违约 4 次（已用真实出场弥补 1 次）/);
  assert.match(en, /A title club.*last 3 seasons: 3 postseasons, 1 title/);
  assert.match(en, /Breaks its word.*kept 1, broken 4 \(1 made up for with real minutes\)/);
  assert.equal((zh.match(/data-team-reputation=/g) || []).length, 2);
  assert.doesNotMatch(zh + en, /NaN|undefined|\[object/);
  assert.equal(reputationHtml([], "zh"), "");
  assert.equal(reputationHtml(undefined, "en"), "");
  assert.equal(reputationHtml([{ id: "__proto__" }, { id: "constructor" }, null], "en"), "", "an unknown id is never rendered");
});
